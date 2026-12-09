-- v8 (2026-12-10) エンタメ: 星を0.5刻みに・視聴中の「どこまで見たか」メモ・見た日を直す
alter table entame_works drop constraint if exists entame_works_rating_check;
alter table entame_works alter column rating type numeric(2,1) using rating::numeric;
alter table entame_works add constraint entame_works_rating_check check (rating >= 0.5 and rating <= 5 and rating * 2 = trunc(rating * 2));
alter table entame_works add column if not exists progress_note text;

create or replace function public.entame_api(p_key text, p_action text, p_args jsonb DEFAULT '{}'::jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'extensions'
as $function$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_id uuid; r jsonb; v_week date; v_day date;
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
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
  elsif p_action in ('rate','week','poster','progress','log_date') then
    v_id := (a->>'work_id')::uuid;
    if not exists (select 1 from entame_works where id = v_id) then raise exception '作品が見つかりません'; end if;
    if p_action = 'rate' then
      update entame_works set rating = round(nullif(a->>'rating','')::numeric * 2) / 2,
        comment = case when a ? 'comment' then nullif(left(trim(a->>'comment'), 1000),'') else comment end, updated_by = 'user' where id = v_id;
    elsif p_action = 'week' then
      v_week := nullif(a->>'week_of','')::date;
      update entame_works set week_of = v_week, updated_by = 'user' where id = v_id;
    elsif p_action = 'progress' then
      update entame_works set progress_note = nullif(left(trim(a->>'progress_note'), 100),''), updated_by = 'user' where id = v_id;
    elsif p_action = 'log_date' then
      v_day := (a->>'watched_on')::date;
      if v_day > v_today or v_day < v_today - 365 then raise exception '見た日は1年前から今日までで'; end if;
      update entame_watch_log set watched_on = v_day where id = (a->>'id')::uuid and work_id = v_id;
      update entame_works set watched_at = v_day where id = v_id and status = 'watched' and watched_at is not null;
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
  if r ? 'work' then
    r := jsonb_set(r, '{log}', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.work_id = (r->'work'->>'id')::uuid and l.watched_on > current_date - 400), '[]'));
  end if;
  return r;
end $function$;
