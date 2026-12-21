-- v20(2026-12-22): 「きょう」と「就活」に予定(面接・説明会)を出す / 過ぎた締切を「見送った・日付を決め直す」で片づける
-- 戻すとき: drop function hub_shukatsu_set(jsonb); alter function hub_shukatsu_set_core(jsonb) rename to hub_shukatsu_set;
--           hub_shukatsu_list は supabase/04 系の定義(events なし)に戻す

create or replace function public.hub_shukatsu_list()
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  with d as (select * from shukatsu_deadlines())
  select jsonb_build_object('items', coalesce((select jsonb_agg(x order by x->>'due' nulls last, x->>'time' nulls last, x->>'title') from (
    select jsonb_strip_nulls(jsonb_build_object('id','d:'||d.src_key, 'title', d.company||'　'||d.label,
       'due', (d.due_at at time zone 'Asia/Tokyo')::date, 'time', case when d.has_time then to_char(d.due_at at time zone 'Asia/Tokyo','HH24:MI') end,
       'url', d.url, 'mypage_id', d.mypage_id, 'source','就活アプリ')) x from d
    union all
    select jsonb_strip_nulls(jsonb_build_object('id','g:'||m.gtask_id, 'title', m.title, 'due', m.due_date, 'notes', left(m.notes,1500), 'source','ToDo')) from gtasks_mirror m
     where m.list_name = '就活' and m.status <> 'completed'
       and not exists (select 1 from gtasks_queue q where q.op='complete' and q.target_gtask_id = m.gtask_id and q.attempts < 5)
       and not exists (select 1 from gtasks_queue q where q.gtask_id = m.gtask_id and q.src_base is not null)
       and not exists (select 1 from d where m.due_date = (d.due_at at time zone 'Asia/Tokyo')::date and d.core <> '' and position(d.core in shukatsu_core(m.title)) > 0)
  ) u), '[]'),
  'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'company', e.company, 'title', e.title, 'body', left(e.body, 1500),
       'day', (e.due_at at time zone 'Asia/Tokyo')::date, 'time', to_char(e.due_at at time zone 'Asia/Tokyo','HH24:MI')) order by e.due_at, e.company)
     from (select distinct on (shukatsu_core(company), due_at) id, company, title, body, due_at from shukatsu_log
            where kind = '予定' and not coalesce(done,false)
              and (due_at at time zone 'Asia/Tokyo')::date between (now() at time zone 'Asia/Tokyo')::date and (now() at time zone 'Asia/Tokyo')::date + 60
            order by shukatsu_core(company), due_at, created_at desc) e), '[]'))
$function$;

alter function public.hub_shukatsu_set(jsonb) rename to hub_shukatsu_set_core;

create function public.hub_shukatsu_set(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare v_id text := p->>'id'; v_due text := p->>'due'; a text[]; v_row uuid; v_list jsonb; v_idx int; v_field text;
begin
  -- 締切の日付を決め直す(就活アプリの締切そのものを書きかえる)
  if p ? 'due' then
    if coalesce(v_due,'') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception '日付を入れてください'; end if;
    a := string_to_array(v_id, ':');
    if v_id like 'd:log:%' then
      update shukatsu_log set due_at = (v_due || ' ' || to_char(due_at at time zone 'Asia/Tokyo','HH24:MI'))::timestamp at time zone 'Asia/Tokyo', updated_at = now()
        where id = a[3]::uuid and kind = '締切';
      if not found then raise exception 'その締切がありません'; end if;
    elsif v_id like 'd:entry:%' then
      v_field := case a[4] when 'es' then 'deadline' when 'web' then 'webDeadline' when 'other' then 'otherDeadline' end;
      if v_field is null then raise exception 'id が違います'; end if;
      select id, data->'list' into v_row, v_list from shukatsu_items where kind='selection' order by created_at limit 1 for update;
      select ord-1 into v_idx from jsonb_array_elements(v_list) with ordinality t(e,ord) where e->>'id' = a[3];
      if v_idx is null then raise exception 'カードがありません'; end if;
      v_list := jsonb_set(v_list, array[v_idx::text], (v_list->v_idx) || jsonb_build_object(v_field, v_due, 'updatedAt', (extract(epoch from now())*1000)::bigint));
      update shukatsu_items set data = jsonb_set(data,'{list}', v_list), updated_at = now() where id = v_row;
    else raise exception 'この締切は日付を変えられません';
    end if;
    return hub_shukatsu_list();
  end if;
  perform hub_shukatsu_set_core(p);
  -- 「見送った」の印(記録の締切だけ持てる)
  if v_id like 'd:log:%' then
    update shukatsu_log set closed_as = case when coalesce((p->>'undo')::boolean,false) then null when p->>'closed' = '見送り' then '見送り' else closed_as end
      where id = (string_to_array(v_id, ':'))[3]::uuid;
  end if;
  return hub_shukatsu_list();
end $function$;

revoke all on function public.hub_shukatsu_set(jsonb) from public, anon, authenticated;
revoke all on function public.hub_shukatsu_set_core(jsonb) from public, anon, authenticated;
