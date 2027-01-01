-- v22(2027-01-01): ToDo に優先度(priority: 高/低。ふつうは空)とサブ項目(subs: [{"t":"題","d":true/false}])を足す
-- 控え: bak.todo_tasks_20270101(中身) と bak.todo_fn_20270101(直す前の関数の定義)
-- 戻すとき: 17_hub_v22_rollback.sql
create table bak.todo_tasks_20270101 as table public.todo_tasks;
create table bak.todo_fn_20270101 as
  select p.proname::text as name, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('todo_row','todo_add','todo_set','todo_repeat_after');
revoke all on bak.todo_tasks_20270101, bak.todo_fn_20270101 from public, anon, authenticated;

alter table public.todo_tasks add column priority text check (priority in ('高','低')), add column subs jsonb check (subs is null or jsonb_typeof(subs) = 'array');

-- 優先度の言葉をそろえる(ふつう・空 → null)
create function public.todo_priority(v text) returns text language plpgsql immutable set search_path to 'public' as $f$
begin
  v := btrim(coalesce(v,''));
  if v in ('高','低') then return v; end if;
  if v in ('','ふつう','普通','中') then return null; end if;
  raise exception 'priority は 高 / ふつう / 低';
end $f$;
-- サブ項目をそろえる(題のないものは捨てる・50件まで)
create function public.todo_subs(v jsonb, p_reset boolean default false) returns jsonb language plpgsql immutable set search_path to 'public' as $f$
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) = 'string' then v := coalesce(nullif(v #>> '{}', ''), '[]')::jsonb; end if;
  if jsonb_typeof(v) <> 'array' then raise exception 'subs は [{"t":"題","d":false}] の形で'; end if;
  return (select jsonb_agg(jsonb_build_object('t', left(btrim(e->>'t'), 200), 'd', not p_reset and coalesce(e->>'d','') = 'true') order by i)
    from (select e, i from jsonb_array_elements(v) with ordinality x(e, i) where btrim(coalesce(e->>'t','')) <> '' order by i limit 50) s);
end $f$;
revoke all on function public.todo_priority(text), public.todo_subs(jsonb, boolean) from public, anon, authenticated;

do $do$
declare d text;
  procedure_missing constant text := '想定した文字が見つからないので中止';
begin
  d := pg_get_functiondef('public.todo_row(public.todo_tasks)'::regprocedure);
  if position('''repeat_unit'', t.repeat_unit)' in d) = 0 then raise exception '%', procedure_missing; end if;
  execute replace(d, '''repeat_unit'', t.repeat_unit)', '''repeat_unit'', t.repeat_unit, ''priority'', t.priority, ''subs'', t.subs)');

  d := pg_get_functiondef('public.todo_add(jsonb,text)'::regprocedure);
  if position('status, repeat_every, repeat_unit)' in d) = 0 or position('->>''u'' end))' in d) = 0 then raise exception '%', procedure_missing; end if;
  d := replace(d, 'status, repeat_every, repeat_unit)', 'status, repeat_every, repeat_unit, priority, subs)');
  execute replace(d, '->>''u'' end))', '->>''u'' end),
    todo_priority(p->>''priority''), todo_subs(p->''subs''))');

  d := pg_get_functiondef('public.todo_set(uuid,text,jsonb,text)'::regprocedure);
  if position('else repeat_unit end,' in d) = 0 then raise exception '%', procedure_missing; end if;
  execute replace(d, 'else repeat_unit end,', 'else repeat_unit end,
    priority = case when p ? ''priority'' then todo_priority(p->>''priority'') else priority end,
    subs = case when p ? ''subs'' then todo_subs(p->''subs'') else subs end,');

  -- 次の回: 優先度は引きつぎ、サブ項目は全部未チェックで始める
  d := pg_get_functiondef('public.todo_repeat_after()'::regprocedure);
  if position('repeat_unit, spawned_from)' in d) = 0 or position('new.repeat_unit, new.id)' in d) = 0 then raise exception '%', procedure_missing; end if;
  d := replace(d, 'repeat_unit, spawned_from)', 'repeat_unit, spawned_from, priority, subs)');
  execute replace(d, 'new.repeat_unit, new.id)', 'new.repeat_unit, new.id, new.priority, todo_subs(new.subs, true))');
end $do$;
