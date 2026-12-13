-- v12: 勉強タブの「続きから」。動画の再生リスト・本・過去問サイトなどの「次はここから」と、見ていた時間の記録。
--   study_tracks      … 続きカード(1つの講座・本・サイト = 1件)。items に再生リストの中身 [{n,title,url,chapter_id}]
--   study_track_logs  … 「どこからどこまで進んだか」と時間・ひとことメモの履歴(消さない)
-- 進める操作はすべて study_track_apply を通る。入口は3つ:
--   アプリ = study_api(合言葉つき) / Muse = 中継 muse-bridge の study → study_muse / claude.ai = execute_sql で study_track_apply を直接
create table if not exists study_tracks (
  id text primary key,
  subject_id text not null references study_subjects(id),
  name text not null,
  kind text not null default 'video' check (kind in ('video','book','web')),
  source_url text,                       -- 再生リスト・サイトの入口
  items jsonb not null default '[]',     -- [{n, title, url, chapter_id}]
  next_n int,                            -- 次にやる番号(1から)。全部終わったら items の数+1
  next_title text,
  next_url text,
  next_t int,                            -- 動画の途中(秒)
  started_at timestamptz,                -- 「続きから」を押した時刻(時間を測っている間だけ入る)
  sort int not null default 100,
  hidden boolean not null default false,
  updated_at timestamptz not null default now());

create table if not exists study_track_logs (
  id uuid primary key default gen_random_uuid(),
  track_id text not null references study_tracks(id),
  day date not null,
  from_n int,
  to_n int,
  minutes int check (minutes between 0 and 1440),
  note text,
  by_who text,
  record_id uuid,                        -- 時間を study_records に入れたときの行
  created_at timestamptz not null default now());
create index if not exists study_track_logs_track on study_track_logs(track_id, created_at desc);

alter table study_records add column if not exists track_id text;
alter table study_tracks enable row level security;
alter table study_track_logs enable row level security;

-- 書いた人の印。ふだん使う「科目」に趣味の音楽理論を足す
insert into study_subjects(id, name, kind, tag, material, sort) values
 ('music', '音楽理論', 'daily', '趣味', 'YouTube キズナアカリの音楽理論', 40)
on conflict (id) do nothing;

-- 文字のゆれをならす(全角半角・空白・記号)
create or replace function study_fold(s text) returns text language sql immutable as $$
  select lower(regexp_replace(normalize(coalesce(s,''), NFKC), '[\s　・、。,.!！?？「」『』【】()（）\[\]#＃|｜:：\-ー－~〜]', '', 'g'))
$$;

create or replace function study_track_apply(p_action text, p_args jsonb, p_by text default 'app')
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare a jsonb := coalesce(p_args,'{}'); tr study_tracks; it jsonb; v_n int; v_url text; v_title text; v_t int;
  v_min int; v_ask boolean := false; v_day date; v_rec uuid; v_from int; v_note text; v_cnt int; v_q text;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  v_day := coalesce(nullif(a->>'day','')::date, today);
  if p_action = 'track' then
    if coalesce(a->>'id','') = '' or btrim(coalesce(a->>'name','')) = '' or coalesce(a->>'subject_id','') = '' then
      raise exception 'id・name・subject_id が必要です'; end if;
    if jsonb_typeof(coalesce(a->'items','[]')) <> 'array' then raise exception 'items は配列'; end if;
    select * into tr from study_tracks where id = a->>'id';
    -- 中身が空の items で、前の再生リストを消さない
    insert into study_tracks(id, subject_id, name, kind, source_url, items, next_n, sort)
    values (a->>'id', a->>'subject_id', left(btrim(a->>'name'),80), coalesce(nullif(a->>'kind',''),'video'),
      nullif(a->>'source_url',''), coalesce(a->'items','[]'), coalesce(nullif(a->>'next_n','')::int, 1), coalesce(nullif(a->>'sort','')::int, 100))
    on conflict (id) do update set subject_id = excluded.subject_id, name = excluded.name, kind = excluded.kind,
      source_url = coalesce(excluded.source_url, study_tracks.source_url),
      items = case when jsonb_array_length(excluded.items) > 0 then excluded.items else study_tracks.items end,
      sort = excluded.sort,
      hidden = case when p_by ilike 'muse%' then study_tracks.hidden else coalesce((a->>'hidden')::boolean, false) end,
      updated_at = now();
    -- 番号がまだ無い・新しく番号を指定したときは、そこを「次」にする
    if tr.id is null or a ? 'next_n' then
      perform study_track_apply('progress', jsonb_build_object('id', a->>'id', 'next_n', coalesce(nullif(a->>'next_n','')::int, 1), 'quiet', true), p_by);
    end if;
    return jsonb_build_object('ok', true);
  end if;

  select * into tr from study_tracks where id = a->>'id';
  if tr.id is null then
    -- 名前でも探せるようにする(Claude・Muse が id を覚えていないとき)
    select * into tr from study_tracks where not hidden and study_fold(name) like '%' || study_fold(a->>'name') || '%' and coalesce(a->>'name','') <> '' order by updated_at desc limit 1;
  end if;
  if tr.id is null then raise exception '続きカードが見つかりません(id か name)'; end if;

  if p_action = 'start' then
    update study_tracks set started_at = now(), updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true, 'url', tr.next_url, 't', tr.next_t);
  end if;

  if p_action = 'stop' then
    -- 進みは変えずに時間だけ付ける(minutes を省いたら測った分)
    v_min := nullif(a->>'minutes','')::int;
    if v_min is null and tr.started_at is not null then v_min := ceil(extract(epoch from now() - tr.started_at) / 60); end if;
    if v_min is not null and v_min > 0 then
      v_rec := gen_random_uuid();
      insert into study_records(id, subject_id, kind, day, minutes, track_id) values (v_rec, tr.subject_id, 'daily', v_day, least(v_min, 1440), tr.id);
      insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id)
      values (tr.id, v_day, tr.next_n, tr.next_n, least(v_min, 1440), nullif(left(a->>'note',500),''), p_by, v_rec);
    end if;
    update study_tracks set started_at = null, updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true, 'minutes', v_min);
  end if;

  if p_action = 'minutes' then
    -- 時間が分からなかった記録に、あとから分を入れる(log_id は logs の id)
    v_min := nullif(a->>'minutes','')::int;
    if v_min is null or v_min <= 0 or v_min > 1440 then raise exception 'minutes は 1〜1440'; end if;
    select day into v_day from study_track_logs where id = (a->>'log_id')::uuid and track_id = tr.id and minutes is null;
    if v_day is null then raise exception 'その記録はもう時間が入っています'; end if;
    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, track_id) values (v_rec, tr.subject_id, 'daily', v_day, v_min, tr.id);
    update study_track_logs set minutes = v_min, record_id = v_rec where id = (a->>'log_id')::uuid;
    return jsonb_build_object('ok', true);
  end if;

  if p_action <> 'progress' then raise exception 'unknown action %', p_action; end if;

  -- どこへ進むか: next_n(番号)> next_title(題で再生リストから探す)> next_url だけ
  v_cnt := jsonb_array_length(tr.items);
  v_n := nullif(a->>'next_n','')::int;
  if v_n is null and coalesce(a->>'next_title','') <> '' and v_cnt > 0 then
    v_q := study_fold(a->>'next_title');
    select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x
     where study_fold(x->>'title') = v_q limit 1;
    if v_n is null then
      select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x
       where length(v_q) >= 4 and (study_fold(x->>'title') like '%' || v_q || '%' or v_q like '%' || study_fold(x->>'title') || '%')
       order by abs(length(study_fold(x->>'title')) - length(v_q)) limit 1;
    end if;
  end if;
  if v_n is null and coalesce(a->>'next_url','') <> '' and v_cnt > 0 then
    select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x
     where x->>'url' <> '' and position(substring(x->>'url' from 'v=([A-Za-z0-9_-]{11})') in a->>'next_url') > 0 limit 1;
  end if;
  if v_n is null and coalesce(a->>'next_title','') = '' and coalesce(a->>'next_url','') = '' and nullif(a->>'next_page','') is null then
    raise exception '次の場所(next_n・next_title・next_url・next_page のどれか)が必要です。題で見つからないときは load の items から番号を選んでください';
  end if;
  if v_n is null and coalesce(a->>'next_title','') <> '' and v_cnt > 0 and nullif(a->>'next_url','') is null then
    raise exception '「%」を再生リストの中で見つけられませんでした。load の items から番号(next_n)を選んで送ってください', a->>'next_title';
  end if;

  if v_n is not null then
    select x into it from jsonb_array_elements(tr.items) x where (x->>'n')::int = v_n limit 1;
    v_title := coalesce(it->>'title', nullif(a->>'next_title',''), case when v_cnt > 0 and v_n > v_cnt then '全部終わりました' end);
    v_url := coalesce(nullif(a->>'next_url',''), it->>'url', case when v_n > v_cnt then tr.source_url end);
  else
    v_title := coalesce(nullif(a->>'next_title',''), case when a ? 'next_page' then 'p.' || (a->>'next_page') end);
    v_url := coalesce(nullif(a->>'next_url',''), tr.next_url, tr.source_url);
    v_n := nullif(a->>'next_page','')::int;
  end if;
  v_t := nullif(a->>'t','')::int;
  v_from := tr.next_n;

  if coalesce((a->>'quiet')::boolean, false) then
    update study_tracks set next_n = v_n, next_title = v_title, next_url = v_url, next_t = v_t, updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true);
  end if;

  -- 時間: 指定があればそれ。測っていたら押してから今まで(3時間を超えたら分からない扱いで、あとで聞く)
  v_min := nullif(a->>'minutes','')::int;
  if v_min is null and tr.started_at is not null then
    v_min := ceil(extract(epoch from now() - tr.started_at) / 60);
    if v_min > 180 then v_min := null; v_ask := true; end if;
  elsif v_min is null then v_ask := true;
  end if;
  if v_min is not null and v_min > 0 then
    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, track_id) values (v_rec, tr.subject_id, 'daily', v_day, least(v_min, 1440), tr.id);
  end if;
  v_note := nullif(left(btrim(coalesce(a->>'note','')),500),'');
  insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id)
  values (tr.id, v_day, v_from, v_n, case when v_min > 0 then least(v_min,1440) end, v_note, p_by, v_rec);

  update study_tracks set next_n = v_n, next_title = v_title, next_url = v_url, next_t = v_t, started_at = null, updated_at = now() where id = tr.id;

  -- 章の印: 再生リストで、ある章の動画を全部見終わったら、その章を「読んだ」にする
  if v_n is not null and v_cnt > 0 then
    insert into study_marks(subject_id, chapter_id, read_on)
    select tr.subject_id, c.chapter_id, v_day from (
      select x->>'chapter_id' chapter_id, max((x->>'n')::int) last_n from jsonb_array_elements(tr.items) x
       where coalesce(x->>'chapter_id','') <> '' group by 1) c
     where c.last_n < v_n
    on conflict (subject_id, chapter_id) do update set read_on = coalesce(study_marks.read_on, excluded.read_on), updated_at = now();
  end if;

  return jsonb_build_object('ok', true, 'track', tr.name, 'from_n', v_from, 'next_n', v_n, 'next_title', v_title,
    'next_url', v_url, 'minutes', v_min, 'ask_minutes', v_ask, 'total', v_cnt);
end $$;
revoke all on function study_track_apply(text, jsonb, text) from public, anon, authenticated;

-- 読む(アプリ・Muse・Claude 共通)
create or replace function study_load() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort, s.name) from study_subjects s where not s.hidden), '[]'),
    'marks', coalesce((select jsonb_agg(to_jsonb(m)) from study_marks m), '[]'),
    'records', coalesce((select jsonb_agg(to_jsonb(r) order by r.day, r.updated_at) from study_records r where not r.deleted), '[]'),
    'tracks', coalesce((select jsonb_agg(to_jsonb(t) order by t.sort, t.updated_at) from study_tracks t where not t.hidden), '[]'),
    'logs', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (
      select * from study_track_logs where created_at > now() - interval '120 days' order by created_at desc limit 300) l), '[]'))
$$;
revoke all on function study_load() from public, anon, authenticated;

-- Muse 用(中継 muse-bridge から service role で呼ぶ)。消す・隠すはできない
create or replace function study_muse(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d jsonb;
begin
  if p_action = 'load' then
    d := study_load();
    -- Muse には再生リストの中身は「次の前後」だけ返す(長くなるので)。全部ほしいときは args.full=true
    if not coalesce((p_args->>'full')::boolean, false) then
      d := jsonb_set(d, '{tracks}', coalesce((select jsonb_agg(to_jsonb(t) - 'items' || jsonb_build_object('items_total', jsonb_array_length(t.items),
        'items_near', (select coalesce(jsonb_agg(x order by (x->>'n')::int), '[]') from jsonb_array_elements(t.items) x where (x->>'n')::int between coalesce(t.next_n,1) - 2 and coalesce(t.next_n,1) + 3)))
        from study_tracks t where not t.hidden), '[]'));
      d := d - 'records' - 'marks';
    end if;
    return d;
  end if;
  if p_action not in ('progress','start','stop','minutes','track') then raise exception 'study で使える action: load / progress / start / stop / minutes / track'; end if;
  return study_track_apply(p_action, p_args, 'muse');
end $$;
revoke all on function study_muse(text, jsonb) from public, anon, authenticated;
grant execute on function study_muse(text, jsonb) to service_role;

-- アプリの入口(v11 の study_api に「続き」の操作を足す)
create or replace function study_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_id text; v_day date;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'load' then return study_load(); end if;
  if v_label ilike 'muse%' then raise exception 'Muse はこの操作を使えません'; end if;
  if p_action in ('track','start','stop','progress','minutes') then
    return study_track_apply(p_action, a, 'app');
  end if;
  v_day := coalesce(nullif(a->>'day','')::date, today);
  if p_action = 'mark' then
    if coalesce(a->>'step','') not in ('read','solved') then raise exception 'step は read か solved'; end if;
    insert into study_marks(subject_id, chapter_id) values (a->>'subject_id', a->>'chapter_id') on conflict do nothing;
    update study_marks set
      read_on = case when a->>'step' = 'read' then case when coalesce((a->>'on')::boolean, true) then coalesce(read_on, v_day) end else read_on end,
      solved_on = case when a->>'step' = 'solved' then case when coalesce((a->>'on')::boolean, true) then coalesce(solved_on, v_day) end else solved_on end,
      updated_at = now()
     where subject_id = a->>'subject_id' and chapter_id = a->>'chapter_id';
  elsif p_action = 'record' then
    insert into study_records(id, subject_id, kind, day, correct, total, minutes, track_id)
    values ((a->>'id')::uuid, a->>'subject_id', a->>'kind', v_day, (a->>'correct')::int, (a->>'total')::int, (a->>'minutes')::int, nullif(a->>'track_id',''))
    on conflict (id) do update set day = excluded.day, correct = excluded.correct, total = excluded.total,
      minutes = excluded.minutes, deleted = coalesce((a->>'deleted')::boolean, false), updated_at = now();
  elsif p_action = 'subject' then
    v_id := nullif(a->>'id','');
    if v_id is null or btrim(coalesce(a->>'name','')) = '' then raise exception 'id と name が必要です'; end if;
    insert into study_subjects(id, name, kind, tag, start_date, exam_date, material, chapters, sort)
    values (v_id, left(btrim(a->>'name'),60), coalesce(nullif(a->>'kind',''),'chapters'), nullif(a->>'tag',''),
      nullif(a->>'start_date','')::date, nullif(a->>'exam_date','')::date, nullif(left(a->>'material',300),''),
      coalesce(a->'chapters','[]'), coalesce((a->>'sort')::int, 100))
    on conflict (id) do update set name = excluded.name, tag = excluded.tag, start_date = excluded.start_date,
      exam_date = excluded.exam_date, material = excluded.material, chapters = excluded.chapters,
      hidden = coalesce((a->>'hidden')::boolean, false), updated_at = now();
  else
    raise exception 'unknown action %', p_action;
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function study_api(text, text, jsonb) to anon, authenticated;

-- 再生リストの読み込み(Edge Function study-playlist)が合言葉を確かめる
create or replace function study_key_ok(p_key text) returns boolean language sql stable security definer set search_path to 'public', 'extensions' as $$
  select exists(select 1 from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex'))
$$;
revoke all on function study_key_ok(text) from public, anon, authenticated;
grant execute on function study_key_ok(text) to service_role;

-- 上書き前を残す・週次の控えに入れる
do $$ begin
  if exists(select 1 from pg_proc where proname = 'keep_write_history') then
    drop trigger if exists keep_write_history_trg on study_tracks;
    create trigger keep_write_history_trg before update or delete on study_tracks for each row execute function keep_write_history();
  end if;
end $$;
do $$ declare d text; begin
  d := pg_get_functiondef('app_backups_dump_part(text,text,integer)'::regprocedure);
  if position('study_tracks' in d) = 0 then
    d := replace(d, '''study_subjects'',''study_marks'',''study_records'',', '''study_subjects'',''study_marks'',''study_records'',''study_tracks'',''study_track_logs'',');
    if position('study_tracks' in d) = 0 then raise exception '控えの関数を書き換えられませんでした'; end if;
    execute d;
  end if;
end $$;
