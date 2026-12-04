-- ハブ v6(2026-12-04): 全端末共通の設定(リストの並び・通知するリスト)と、通知をリストごと・セクションごとに分ける
-- 適用済み。中身を変えたらこのファイルも直す

/* ---------- 全端末共通の設定(1キー1行) ---------- */
create table if not exists hub_prefs (
  key text primary key check (key ~ '^[a-z_]{1,40}$'),
  value jsonb not null,
  updated_at timestamptz default now());
alter table hub_prefs enable row level security;

create or replace function hub_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_day date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'health' then
    return jsonb_build_object('days', coalesce((select jsonb_agg(to_jsonb(h) order by h.day desc) from hub_health h where h.day > current_date - 800), '[]'));
  elsif p_action = 'prefs' then
    return jsonb_build_object('prefs', coalesce((select jsonb_object_agg(key, value) from hub_prefs), '{}'));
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
  elsif p_action = 'prefs_set' then
    if coalesce(a->>'key','') !~ '^[a-z_]{1,40}$' or not (a ? 'value') then raise exception 'key と value が必要です'; end if;
    insert into hub_prefs(key, value) values (a->>'key', a->'value')
      on conflict (key) do update set value = excluded.value, updated_at = now();
    return jsonb_build_object('prefs', coalesce((select jsonb_object_agg(key, value) from hub_prefs), '{}'));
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

/* ---------- 通知の中身。ToDo はリストごと、就活は就活アプリの締切(今日・明日) ---------- */
create or replace function hub_push_digest() returns jsonb language sql stable security definer set search_path to 'public' as $$
  with t as (select (now() at time zone 'Asia/Tokyo')::date d),
  lists as (
    select list_name, count(*) filter (where due_date < t.d) late, count(*) filter (where due_date = t.d) tod,
      min(title) filter (where due_date = t.d) one
    from todo_tasks, t where status not in ('完了','取り消し') and due_date <= t.d group by list_name, t.d),
  jobs as (
    select count(*) filter (where (x->>'due')::date = t.d) tod, count(*) filter (where (x->>'due')::date = t.d + 1) tmr,
      min(x->>'title') filter (where (x->>'due')::date = t.d) one_tod, min(x->>'title') filter (where (x->>'due')::date = t.d + 1) one_tmr
    from jsonb_array_elements(hub_shukatsu_list()->'items') x, t where x->>'due' is not null),
  eff as (
    select w.id, w.title, max(least(coalesce(a.ends_on, p.until), coalesce(p.until, a.ends_on))) last_end, bool_or(coalesce(a.ends_on, p.until) is null) open_end
    from entame_works w join entame_availability a on a.work_id = w.id and a.state = 'subscription'
    left join entame_service_plan p on p.service = a.service and p.until >= (select d from t)
    , t where not w.hidden and w.status <> 'watched' and (a.ends_on is null or a.ends_on >= t.d)
    group by w.id, w.title),
  ends as (select count(*) n, min(last_end) first_end, min(title) one from eff, t where not open_end and last_end between t.d and t.d + 3),
  hl as (select not exists (select 1 from hub_health, t where day = t.d - 1) missing)
  select jsonb_build_object(
    'lists', coalesce((select jsonb_agg(jsonb_build_object('list', list_name, 'late', late, 'today', tod, 'one', one)) from lists), '[]'),
    'jobs', (select jsonb_build_object('today', tod, 'tomorrow', tmr, 'one_today', one_tod, 'one_tomorrow', one_tmr) from jobs),
    'entame', case when (select n from ends) = 0 then null else '配信終了が近い作品 ' || (select n from ends) || '本(' || to_char((select first_end from ends), 'FMMM/FMDD') || 'まで・' || (select one from ends) || case when (select n from ends) > 1 then 'ほか' else '' end || ')' end,
    'health', case when (select missing from hl) then 'きのうの健康の記録がまだです' end)
$$;
revoke all on function hub_push_digest() from public, anon, authenticated;

-- 通知するリストの設定(全端末共通)も返す
create or replace function hub_push_job(p_secret text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if p_secret is null or p_secret is distinct from (select decrypted_secret from vault.decrypted_secrets where name = 'hub_push_cron') then raise exception 'bad secret'; end if;
  return jsonb_build_object(
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'hub_vapid_private'),
    'digest', hub_push_digest(),
    'notify_lists', (select value from hub_prefs where key = 'notify_lists'),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'prefs', prefs)) from hub_push_subs), '[]'));
end $$;
revoke all on function hub_push_job(text) from public, anon, authenticated;
grant execute on function hub_push_job(text) to service_role;

/* ---------- 週次バックアップの対象に hub_prefs を足す ---------- */
do $$ declare d text; begin
  d := pg_get_functiondef('app_backups_dump_part(text,text,integer)'::regprocedure);
  if position('''hub_prefs''' in d) = 0 and position('''hub_health'',' in d) > 0 then
    d := replace(d, '''hub_health'',', '''hub_health'',''hub_prefs'',');
    execute d;
  end if;
end $$;
