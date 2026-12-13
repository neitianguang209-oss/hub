-- v11: 勉強タブ。科目・章ごとの「読んだ/解いた」・過去問の点数と毎日の記録。画面の入口は study_api(合言葉, 操作, 引数)
create table if not exists study_subjects (
  id text primary key,
  name text not null,
  kind text not null default 'chapters' check (kind in ('chapters','daily')),
  tag text,                -- 集中① / 長期 などの呼び名
  start_date date,
  exam_date date,
  material text,
  chapters jsonb not null default '[]',   -- [{id, name}]
  sort int not null default 100,
  hidden boolean not null default false,
  updated_at timestamptz not null default now());

create table if not exists study_marks (
  subject_id text not null references study_subjects(id),
  chapter_id text not null,
  read_on date,
  solved_on date,
  updated_at timestamptz not null default now(),
  primary key (subject_id, chapter_id));

-- kind: score = 過去問の点数(何問中何問) / daily = その日やった(分)。消すのは deleted に印(記録は残す)
create table if not exists study_records (
  id uuid primary key,
  subject_id text not null references study_subjects(id),
  kind text not null check (kind in ('score','daily')),
  day date not null,
  correct int check (correct between 0 and 1000),
  total int check (total between 1 and 1000),
  minutes int check (minutes between 0 and 1440),
  deleted boolean not null default false,
  updated_at timestamptz not null default now());

alter table study_subjects enable row level security;
alter table study_marks enable row level security;
alter table study_records enable row level security;

create or replace function study_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_id text; v_day date;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'load' then
    return jsonb_build_object(
      'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort, s.name) from study_subjects s where not s.hidden), '[]'),
      'marks', coalesce((select jsonb_agg(to_jsonb(m)) from study_marks m), '[]'),
      'records', coalesce((select jsonb_agg(to_jsonb(r) order by r.day, r.updated_at) from study_records r where not r.deleted), '[]'));
  end if;
  if v_label ilike 'muse%' then raise exception 'Muse はこの操作を使えません'; end if;
  v_day := coalesce(nullif(a->>'day','')::date, today);
  if p_action = 'mark' then
    -- step: read / solved。on が false なら外す
    if coalesce(a->>'step','') not in ('read','solved') then raise exception 'step は read か solved'; end if;
    insert into study_marks(subject_id, chapter_id) values (a->>'subject_id', a->>'chapter_id') on conflict do nothing;
    update study_marks set
      read_on = case when a->>'step' = 'read' then case when coalesce((a->>'on')::boolean, true) then coalesce(read_on, v_day) end else read_on end,
      solved_on = case when a->>'step' = 'solved' then case when coalesce((a->>'on')::boolean, true) then coalesce(solved_on, v_day) end else solved_on end,
      updated_at = now()
     where subject_id = a->>'subject_id' and chapter_id = a->>'chapter_id';
  elsif p_action = 'record' then
    insert into study_records(id, subject_id, kind, day, correct, total, minutes)
    values ((a->>'id')::uuid, a->>'subject_id', a->>'kind', v_day, (a->>'correct')::int, (a->>'total')::int, (a->>'minutes')::int)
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

-- 控え(週次バックアップ)に入れる
do $$ declare d text; begin
  d := pg_get_functiondef('app_backups_dump_part(text,text,integer)'::regprocedure);
  if position('study_subjects' in d) = 0 then
    d := replace(d, '''hub_health'',''hub_prefs'',', '''hub_health'',''hub_prefs'',''study_subjects'',''study_marks'',''study_records'',');
    if position('study_subjects' in d) = 0 then raise exception '控えの関数を書き換えられませんでした'; end if;
    execute d;
  end if;
end $$;

insert into study_subjects(id, name, kind, tag, start_date, exam_date, material, sort, chapters) values
 ('fp2', 'FP2級', 'chapters', '集中①', '2026-12-14', '2027-01-30', '『みんなが欲しかった! FPの教科書 2級』(2026-2027年版)・FP2級過去問道場・YouTube ほんださん', 10,
  '[{"id":"c1","name":"ライフプランニングと資金計画"},{"id":"c2","name":"リスク管理"},{"id":"c3","name":"金融資産運用"},{"id":"c4","name":"タックスプランニング"},{"id":"c5","name":"不動産"},{"id":"c6","name":"相続・事業承継"}]'),
 ('itpass', 'ITパスポート', 'chapters', '集中②', '2027-02-08', '2027-02-27', '『キタミ式イラストIT塾 ITパスポート』・ITパスポート過去問道場', 20,
  '[{"id":"c1","name":"ストラテジ系"},{"id":"c2","name":"マネジメント系"},{"id":"c3","name":"テクノロジ系"}]'),
 ('toeic', '英語(TOEIC)', 'daily', '長期', null, null, '『金のフレーズ』・abceed(1日15〜30分)', 30, '[]')
on conflict (id) do nothing;
