-- 2026-12-03 ハブ v5: エンタメの分類(その他)・ポスター・★と一言・今週見よう・契約の期限、
-- ToDo の食材・日用品、健康の記録、通知の購読。
-- 既存の関数は名前を変えて残し(*_core)、新しい入口が足りない操作だけ受け持つ。

/* ---------- エンタメ ---------- */
alter table entame_works add column if not exists poster_url text;
alter table entame_works add column if not exists rating smallint check (rating between 1 and 5);
alter table entame_works add column if not exists comment text;
alter table entame_works add column if not exists week_of date;
alter table entame_works drop constraint if exists entame_works_category_check;
alter table entame_works add constraint entame_works_category_check check (category in ('movie','drama','anime','other','reality'));

-- 「恋リア」は「その他」の中のジャンルにする(Muse が reality で送ってきても その他 に入る)
create or replace function entame_reality_to_other() returns trigger language plpgsql as $$
begin
  if new.category = 'reality' then
    new.category := 'other';
    if coalesce(new.genre,'') = '' then new.genre := '恋愛リアリティ'; end if;
  end if;
  return new;
end $$;
drop trigger if exists entame_reality_to_other on entame_works;
create trigger entame_reality_to_other before insert or update of category on entame_works
  for each row execute function entame_reality_to_other();
update entame_works set category = 'reality' where category = 'reality';

-- 自分の契約の期限(U-NEXT の無料期間など)。作品の終了日がなくても「急ぎ」に出すため
create table if not exists entame_service_plan (
  service text primary key check (service in ('netflix','prime','unext','telasa')),
  until date, note text, updated_at timestamptz default now());
alter table entame_service_plan enable row level security;
insert into entame_service_plan(service, until, note) values ('unext', '2026-12-25', '無料期間') on conflict do nothing;

do $$ begin
  if not exists (select 1 from pg_proc where proname = 'entame_api_core') then
    alter function entame_api(text, text, jsonb) rename to entame_api_core;
  end if;
end $$;

create or replace function entame_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_id uuid; r jsonb; v_week date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'load' then
    return entame_load() || jsonb_build_object(
      'plans', coalesce((select jsonb_agg(to_jsonb(p)) from entame_service_plan p), '[]'),
      'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.watched_on > current_date - 400), '[]'));
  end if;
  if v_label ilike 'muse%' then raise exception 'Muse は中継の entame を使ってください'; end if;
  if p_action = 'save_work' then
    r := entame_api_core(p_key, p_action, a);
    v_id := (r->'work'->>'id')::uuid;
    if a ? 'poster_url' then
      update entame_works set poster_url = nullif(trim(a->>'poster_url'),'') where id = v_id;
      r := jsonb_set(r, '{work}', (select entame_row(x) from entame_works x where x.id = v_id));
    end if;
    return r;
  elsif p_action in ('rate','week','poster') then
    v_id := (a->>'work_id')::uuid;
    if not exists (select 1 from entame_works where id = v_id) then raise exception '作品が見つかりません'; end if;
    if p_action = 'rate' then
      update entame_works set rating = nullif(a->>'rating','')::smallint,
        comment = case when a ? 'comment' then nullif(left(trim(a->>'comment'), 300),'') else comment end, updated_by = 'user' where id = v_id;
    elsif p_action = 'week' then
      v_week := nullif(a->>'week_of','')::date;
      update entame_works set week_of = v_week, updated_by = 'user' where id = v_id;
    else
      if nullif(a->>'poster_url','') is not null and a->>'poster_url' !~ '^https://' then raise exception '画像は https:// のURLで'; end if;
      update entame_works set poster_url = nullif(trim(a->>'poster_url'),''), updated_by = 'user' where id = v_id;
    end if;
    return jsonb_build_object('work', (select entame_row(x) from entame_works x where x.id = v_id),
      'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.work_id = v_id), '[]'),
      'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.changed_at desc) from entame_availability_history h where h.work_id = v_id and h.changed_on > current_date - 120), '[]'));
  elsif p_action = 'plan' then
    if a->>'service' not in ('netflix','prime','unext','telasa') then raise exception 'service が違います'; end if;
    insert into entame_service_plan(service, until, note) values (a->>'service', nullif(a->>'until','')::date, nullif(a->>'note',''))
      on conflict (service) do update set until = excluded.until, note = excluded.note, updated_at = now();
    return jsonb_build_object('plans', coalesce((select jsonb_agg(to_jsonb(p)) from entame_service_plan p), '[]'));
  end if;
  r := entame_api_core(p_key, p_action, a);
  -- 1作品分の記録は期間で切らずに返す(視聴カレンダー用)
  if r ? 'work' then
    r := jsonb_set(r, '{log}', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.work_id = (r->'work'->>'id')::uuid and l.watched_on > current_date - 400), '[]'));
  end if;
  return r;
end $$;
grant execute on function entame_api(text, text, jsonb) to anon, authenticated;

-- Muse: 週報で「今月見る」に固定・見放題の終了日を入れる
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'entame_muse_core') then
    alter function entame_muse(text, jsonb) rename to entame_muse_core;
  end if;
end $$;
create or replace function entame_muse(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a jsonb := coalesce(p_args,'{}'); it jsonb; f jsonb; res jsonb := '[]'; v_month text;
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  if p_action = 'pin' then
    -- items: [{title|work_id}], month 省略で今月。最大5件。clear:true で今月の固定を外してから入れる
    v_month := coalesce(nullif(a->>'month',''), to_char(v_today, 'YYYY-MM'));
    if v_month !~ '^\d{4}-\d{2}$' then raise exception 'month は YYYY-MM'; end if;
    if jsonb_typeof(a->'items') is distinct from 'array' or jsonb_array_length(a->'items') > 5 then raise exception 'items は5件まで'; end if;
    if coalesce((a->>'clear')::boolean, false) then update entame_works set pinned_month = null, updated_by = 'muse' where pinned_month = v_month; end if;
    for it in select * from jsonb_array_elements(a->'items') loop
      f := entame_find(it);
      if f->>'status' <> 'ok' then res := res || jsonb_build_array(f || jsonb_build_object('title', it->>'title')); continue; end if;
      update entame_works set pinned_month = v_month, updated_by = 'muse' where id = (f->>'id')::uuid;
      res := res || jsonb_build_array(jsonb_build_object('status','ok','title',(select title from entame_works where id = (f->>'id')::uuid)));
    end loop;
    return jsonb_build_object('month', v_month, 'results', res);
  elsif p_action = 'ends' then
    -- items: [{title|work_id, service, ends_on, source_url}] 見放題の終了予定日(公式やニュースの出典つき)
    for it in select * from jsonb_array_elements(coalesce(a->'items','[]')) loop
      f := entame_find(it);
      if f->>'status' <> 'ok' then res := res || jsonb_build_array(f || jsonb_build_object('title', it->>'title')); continue; end if;
      if it->>'service' not in ('netflix','prime','unext','telasa') or nullif(it->>'ends_on','') is null or coalesce(it->>'source_url','') !~ '^https://' then
        res := res || jsonb_build_array(jsonb_build_object('status','bad','title',it->>'title','note','service・ends_on・source_url(https)が必要')); continue; end if;
      update entame_availability set state = 'subscription', ends_on = (it->>'ends_on')::date, source_url = it->>'source_url', checked_at = v_today, checked_by = 'muse'
        where work_id = (f->>'id')::uuid and service = it->>'service';
      res := res || jsonb_build_array(jsonb_build_object('status','ok','title',it->>'title','ends_on',it->>'ends_on'));
    end loop;
    return jsonb_build_object('results', res);
  end if;
  return entame_muse_core(p_action, a);
end $$;
revoke all on function entame_muse(text, jsonb) from public, anon, authenticated;
revoke all on function entame_muse_core(text, jsonb) from public, anon, authenticated;

/* ---------- ToDo: 食材・日用品 ---------- */
alter table todo_tasks drop constraint if exists todo_tasks_list_name_check;
alter table todo_tasks add constraint todo_tasks_list_name_check
  check (list_name in ('To Doリスト','作りたい・直したい','欲しいもの','掃除','食材','日用品'));
do $$ declare d text; begin
  d := pg_get_functiondef('todo_add(jsonb,text)'::regprocedure);
  if position('''食材''' in d) = 0 then
    d := replace(d, 'array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'']', 'array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'',''食材'',''日用品'']');
    d := replace(d, '欲しいもの / 掃除''', '欲しいもの / 掃除 / 食材 / 日用品''');
    execute d;
  end if;
  d := pg_get_functiondef('todo_from_google()'::regprocedure);
  if position('''食材''' in d) = 0 then
    d := replace(d, '''掃除リスト(月単位)'')', '''掃除リスト(月単位)'',''食材'',''日用品'')');
    execute d;
  end if;
end $$;

/* ---------- 健康・通知 ---------- */
create table if not exists hub_health (
  day date primary key,
  steps int check (steps between 0 and 200000),
  sleep_min int check (sleep_min between 0 and 1440),
  weight numeric(5,1) check (weight between 20 and 300),
  workout text,
  workout_min int check (workout_min between 0 and 600),
  source text default 'app',
  updated_at timestamptz default now());
alter table hub_health enable row level security;

create table if not exists hub_push_subs (
  endpoint text primary key,
  p256dh text not null, auth text not null,
  prefs jsonb default '{"todo":true,"entame":true,"health":true}',
  created_at timestamptz default now(), last_sent_at timestamptz, last_error text);
alter table hub_push_subs enable row level security;

create or replace function hub_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_day date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'health' then
    return jsonb_build_object('days', coalesce((select jsonb_agg(to_jsonb(h) order by h.day desc) from hub_health h where h.day > current_date - 400), '[]'));
  end if;
  if v_label ilike 'muse%' then raise exception 'Muse はこの操作を使えません'; end if;
  if p_action = 'health_set' then
    v_day := coalesce(nullif(a->>'day','')::date, (now() at time zone 'Asia/Tokyo')::date);
    -- 送られた欄だけ上書き(空文字はその欄を消す)。ショートカットから歩数だけ送るときも他は残る
    insert into hub_health(day) values (v_day) on conflict do nothing;
    update hub_health set
      steps = case when a ? 'steps' then nullif(a->>'steps','')::numeric::int else steps end,
      sleep_min = case when a ? 'sleep_min' then nullif(a->>'sleep_min','')::numeric::int else sleep_min end,
      weight = case when a ? 'weight' then nullif(a->>'weight','')::numeric else weight end,
      workout = case when a ? 'workout' then nullif(left(trim(a->>'workout'),200),'') else workout end,
      workout_min = case when a ? 'workout_min' then nullif(a->>'workout_min','')::numeric::int else workout_min end,
      source = coalesce(nullif(a->>'source',''), 'app'), updated_at = now()
    where day = v_day;
    return jsonb_build_object('day', (select to_jsonb(h) from hub_health h where h.day = v_day));
  elsif p_action = 'push_sub' then
    if coalesce(a->>'endpoint','') !~ '^https://' then raise exception 'endpoint が違います'; end if;
    insert into hub_push_subs(endpoint, p256dh, auth, prefs) values (a->>'endpoint', a->>'p256dh', a->>'auth', coalesce(a->'prefs', '{"todo":true,"entame":true,"health":true}'))
      on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, prefs = excluded.prefs, last_error = null;
    return jsonb_build_object('ok', true);
  elsif p_action = 'push_unsub' then
    delete from hub_push_subs where endpoint = a->>'endpoint';
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'unknown action %', p_action;
end $$;
revoke all on function hub_api(text, text, jsonb) from public;
grant execute on function hub_api(text, text, jsonb) to anon, authenticated;

/* ---------- 週次バックアップの対象に足す ---------- */
do $$ declare d text; begin
  d := pg_get_functiondef('app_backups_dump_part(text,text,integer)'::regprocedure);
  if position('''hub_health''' in d) = 0 then
    d := replace(d, '''entame_watch_log'',', '''entame_watch_log'',''entame_service_plan'',''hub_health'',');
    execute d;
  end if;
end $$;

/* ---------- 通知(毎朝 7:30 JST)。鍵は Vault の hub_vapid_private / hub_push_cron(このファイルには書かない) ---------- */
create or replace function hub_push_digest() returns jsonb language sql stable security definer set search_path to 'public' as $$
  with t as (select (now() at time zone 'Asia/Tokyo')::date d),
  late as (select count(*) n from todo_tasks, t where status not in ('完了','取り消し') and list_name <> '掃除' and due_date < t.d),
  tod as (select count(*) n, min(title) one from todo_tasks, t where status not in ('完了','取り消し') and list_name <> '掃除' and due_date = t.d),
  cln as (select count(*) n, min(title) one from todo_tasks, t where status not in ('完了','取り消し') and list_name = '掃除' and due_date <= t.d),
  eff as (
    select w.id, w.title, max(least(coalesce(a.ends_on, p.until), coalesce(p.until, a.ends_on))) last_end, bool_or(coalesce(a.ends_on, p.until) is null) open_end
    from entame_works w join entame_availability a on a.work_id = w.id and a.state = 'subscription'
    left join entame_service_plan p on p.service = a.service and p.until >= (select d from t)
    , t where not w.hidden and w.status <> 'watched' and (a.ends_on is null or a.ends_on >= t.d)
    group by w.id, w.title),
  ends as (select count(*) n, min(last_end) first_end from eff, t where not open_end and last_end between t.d and t.d + 3),
  hl as (select not exists (select 1 from hub_health, t where day = t.d - 1) missing)
  select jsonb_build_object(
    'todo', case when (select n from late) + (select n from tod) + (select n from cln) = 0 then null else
      concat_ws('・',
        case when (select n from late) > 0 then '期限切れ' || (select n from late) || '件' end,
        case when (select n from tod) > 0 then '今日まで' || (select n from tod) || '件(' || (select one from tod) || case when (select n from tod) > 1 then 'ほか' else '' end || ')' end,
        case when (select n from cln) > 0 then '掃除' || (select n from cln) || '件' end) end,
    'entame', case when (select n from ends) = 0 then null else '配信終了が近い作品 ' || (select n from ends) || '本(' || to_char((select first_end from ends), 'FMMM/FMDD') || 'まで)' end,
    'health', case when (select missing from hl) then 'きのうの健康の記録がまだです' end)
$$;
revoke all on function hub_push_digest() from public, anon, authenticated;

-- Edge Function hub-push が呼ぶ。合図の文字が合うときだけ、鍵・購読・中身を返す
create or replace function hub_push_job(p_secret text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if p_secret is null or p_secret is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'hub_push_cron') then raise exception 'bad secret'; end if;
  return jsonb_build_object(
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'hub_vapid_private'),
    'digest', hub_push_digest(),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'prefs', prefs)) from hub_push_subs), '[]'));
end $$;
revoke all on function hub_push_job(text) from public, anon, authenticated;
grant execute on function hub_push_job(text) to service_role;

create or replace function hub_push_result(p_secret text, p_endpoint text, p_error text, p_gone boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if p_secret is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'hub_push_cron') then raise exception 'bad secret'; end if;
  if p_gone then delete from hub_push_subs where endpoint = p_endpoint; return; end if;
  update hub_push_subs set last_sent_at = case when p_error is null then now() else last_sent_at end, last_error = p_error where endpoint = p_endpoint;
end $$;
revoke all on function hub_push_result(text, text, text, boolean) from public, anon, authenticated;
grant execute on function hub_push_result(text, text, text, boolean) to service_role;

select cron.unschedule('hub-push-morning') where exists (select 1 from cron.job where jobname = 'hub-push-morning');
select cron.schedule('hub-push-morning', '30 22 * * *', $$
  select net.http_post(
    url := 'https://gzayrjlhruhvklsidraw.supabase.co/functions/v1/hub-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hub-push', (select decrypted_secret from vault.decrypted_secrets where name = 'hub_push_cron')),
    body := '{}'::jsonb, timeout_milliseconds := 20000)
$$);
