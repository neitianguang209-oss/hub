-- ===== ToDo に「掃除」(くり返し)を足す =====
alter table public.todo_tasks drop constraint if exists todo_tasks_list_name_check;
do $c$ declare n text; begin
  for n in select conname from pg_constraint where conrelid='public.todo_tasks'::regclass and pg_get_constraintdef(oid) like '%list_name%' and contype='c' loop
    execute format('alter table public.todo_tasks drop constraint %I', n); end loop; end $c$;
alter table public.todo_tasks add constraint todo_tasks_list_name_check check (list_name in ('To Doリスト','作りたい・直したい','欲しいもの','掃除'));
alter table public.todo_tasks add column if not exists repeat_every int check (repeat_every between 1 and 60),
  add column if not exists repeat_unit text check (repeat_unit in ('day','week','month')),
  add column if not exists spawned_from uuid;

create or replace function public.todo_list_alias(p text) returns text language sql immutable set search_path to 'public' as $$
  select case when p in ('掃除リスト(月単位)','掃除リスト（月単位）','掃除リスト','掃除') then '掃除' else p end $$;

-- メモの「周期：…」からくり返しを読む
create or replace function public.todo_repeat_from_notes(p text) returns jsonb language sql immutable set search_path to 'public' as $$
  select case
    when p ~ '周期[：:]\s*週1回' then '{"e":1,"u":"week"}'::jsonb
    when p ~ '周期[：:]\s*月1回' then '{"e":1,"u":"month"}'::jsonb
    when p ~ '周期[：:]\s*\d+\s*[ヶかケカ箇]月に1回' then jsonb_build_object('e', (regexp_match(p, '周期[：:]\s*(\d+)'))[1]::int, 'u','month')
    when p ~ '周期[：:]\s*\d+\s*週間に1回' then jsonb_build_object('e', (regexp_match(p, '周期[：:]\s*(\d+)'))[1]::int, 'u','week')
    when p ~ '\d+[〜~]\d+週間に1回' then '{"e":2,"u":"week"}'::jsonb
  end $$;

create or replace function public.todo_row(t public.todo_tasks) returns jsonb language sql stable as $$
  select jsonb_strip_nulls(jsonb_build_object('id', t.id, 'list', t.list_name, 'title', t.title, 'notes', t.notes, 'due', t.due_date,
    'status', t.status, 'assignee', t.assignee, 'created_by', t.created_by, 'completed_by', t.completed_by,
    'completed_jst', to_char(t.completed_at at time zone 'Asia/Tokyo','YYYY-MM-DD HH24:MI'),
    'repeat_every', t.repeat_every, 'repeat_unit', t.repeat_unit)) $$;

-- くり返し: 完了したら次の回を作る。完了を取り消したら、手を付けていない次の回を引っ込める
create or replace function public.todo_repeat_before() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if old.status = '完了' and new.status not in ('完了','取り消し') then
    update todo_tasks set status = '取り消し', updated_at = now() where spawned_from = old.id and status not in ('完了','取り消し');
  end if;
  return new;
end $$;
create or replace function public.todo_repeat_after() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.status = '完了' and old.status not in ('完了','取り消し') and new.repeat_every is not null and new.repeat_unit is not null then
    insert into todo_tasks (list_name, title, notes, due_date, status, assignee, created_by, key, repeat_every, repeat_unit, spawned_from)
    values (new.list_name, new.title, new.notes,
      ((coalesce(new.completed_at, now()) at time zone 'Asia/Tokyo')::date
        + (new.repeat_every || ' ' || new.repeat_unit)::interval)::date,
      '未着手', new.assignee, new.created_by, new.key, new.repeat_every, new.repeat_unit, new.id)
    on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists todo_repeat_before_trg on public.todo_tasks;
create trigger todo_repeat_before_trg before update on public.todo_tasks for each row execute function public.todo_repeat_before();
drop trigger if exists todo_repeat_after_trg on public.todo_tasks;
create trigger todo_repeat_after_trg after update on public.todo_tasks for each row execute function public.todo_repeat_after();

-- 既存の関数は、リストの決まりだけを差し替える
do $do$
declare d text;
  procedure_missing text;
begin
  -- todo_add
  select pg_get_functiondef('public.todo_add(jsonb,text)'::regprocedure) into d;
  d := replace(d, 'select l into v_list from unnest(array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'']) l where gtasks_norm(l) = gtasks_norm(v_list);',
    'select l into v_list from unnest(array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'']) l where gtasks_norm(l) = gtasks_norm(todo_list_alias(v_list));');
  d := replace(d, 'list_name は To Doリスト / 作りたい・直したい / 欲しいもの', 'list_name は To Doリスト / 作りたい・直したい / 欲しいもの / 掃除');
  d := replace(d, 'insert into todo_tasks (list_name, title, notes, due_date, assignee, created_by, key, status)
  values (v_list, v_title, v_notes, v_due, v_as, v_by, v_key, case when v_as <> ''本人'' and v_by = ''本人'' then ''依頼中'' else ''未着手'' end)
  returning * into t;',
  'insert into todo_tasks (list_name, title, notes, due_date, assignee, created_by, key, status, repeat_every, repeat_unit)
  values (v_list, v_title, v_notes, v_due, v_as, v_by, v_key, case when v_as <> ''本人'' and v_by = ''本人'' then ''依頼中'' else ''未着手'' end,
    coalesce(nullif(p->>''repeat_every'','''')::int, case when v_list = ''掃除'' then (todo_repeat_from_notes(v_notes)->>''e'')::int end),
    coalesce(nullif(p->>''repeat_unit'',''''), case when v_list = ''掃除'' then todo_repeat_from_notes(v_notes)->>''u'' end))
  returning * into t;');
  if d not like '%repeat_every%' or d not like '%todo_list_alias%' then raise exception 'todo_add patch failed'; end if;
  execute d;
  -- todo_set
  select pg_get_functiondef('public.todo_set(uuid,text,jsonb,text)'::regprocedure) into d;
  d := replace(d, 'updated_at = now()
   where id = p_id returning * into t;',
  'repeat_every = case when p ? ''repeat_every'' then nullif(p->>''repeat_every'','''')::int else repeat_every end,
    repeat_unit = case when p ? ''repeat_unit'' then nullif(p->>''repeat_unit'','''') else repeat_unit end,
    updated_at = now()
   where id = p_id returning * into t;');
  if d not like '%repeat_unit = case%' then raise exception 'todo_set patch failed'; end if;
  execute d;
  -- todo_list
  select pg_get_functiondef('public.todo_list(text,text,text,integer)'::regprocedure) into d;
  d := replace(d, 'gtasks_norm(t.list_name) = gtasks_norm(p_list)', 'gtasks_norm(t.list_name) = gtasks_norm(todo_list_alias(p_list))');
  if d not like '%todo_list_alias%' then raise exception 'todo_list patch failed'; end if;
  execute d;
  -- Google 側から来るもの
  select pg_get_functiondef('public.gtasks_queue_dedupe()'::regprocedure) into d;
  d := replace(d, 'new.list_name in (''To Doリスト'',''作りたい・直したい'',''欲しいもの'') then', 'new.list_name in (''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'',''掃除リスト(月単位)'') then');
  if d not like '%掃除リスト%' then raise exception 'queue patch failed'; end if;
  execute d;
  select pg_get_functiondef('public.gtasks_todo_add(jsonb,text)'::regprocedure) into d;
  d := replace(d, 'if gtasks_norm(v_req) in (gtasks_norm(''To Doリスト''), gtasks_norm(''作りたい・直したい''), gtasks_norm(''欲しいもの'')) then',
    'if gtasks_norm(todo_list_alias(v_req)) in (gtasks_norm(''To Doリスト''), gtasks_norm(''作りたい・直したい''), gtasks_norm(''欲しいもの''), gtasks_norm(''掃除'')) then');
  if d not like '%todo_list_alias%' then raise exception 'gtasks_todo_add patch failed'; end if;
  execute d;
  select pg_get_functiondef('public.gtasks_todo_list(text,text,integer)'::regprocedure) into d;
  d := replace(d, 'v_new text[] := array[''To Doリスト'',''作りたい・直したい'',''欲しいもの''];', 'v_new text[] := array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除''];');
  d := replace(d, 'gtasks_norm(case when p_list = ''ES締め切り'' then ''就活'' else p_list end)', 'gtasks_norm(case when p_list = ''ES締め切り'' then ''就活'' else todo_list_alias(p_list) end)');
  d := replace(d, 'where list_name <> all (v_new)
', 'where list_name <> all (v_new || ''掃除リスト(月単位)''::text)
');
  d := replace(d, 'from gtasks_mirror m where m.list_name <> all (v_new)', 'from gtasks_mirror m where m.list_name <> all (v_new || ''掃除リスト(月単位)''::text)');
  if (length(d) - length(replace(d, '掃除リスト(月単位)', ''))) < 2 * length('掃除リスト(月単位)') then raise exception 'gtasks_todo_list patch failed'; end if;
  execute d;
  select pg_get_functiondef('public.todo_from_google()'::regprocedure) into d;
  d := replace(d, 'm.list_name in (''To Doリスト'',''作りたい・直したい'',''欲しいもの'')', 'm.list_name in (''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除リスト(月単位)'')');
  if d not like '%掃除リスト%' then raise exception 'from_google patch failed'; end if;
  execute d;
end $do$;

-- ===== 就活の締切をハブで見て、済みにする(正本は就活アプリ) =====
create or replace function public.hub_shukatsu_list() returns jsonb language sql stable security definer set search_path to 'public' as $$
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
  ) u), '[]'))
$$;

create or replace function public.hub_shukatsu_set(p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_id text := p->>'id'; v_undo boolean := coalesce((p->>'undo')::boolean,false); a text[]; v_row uuid; v_list jsonb; v_idx int; v_e jsonb; v_gid text; v_title text; v_done jsonb;
begin
  if v_id like 'd:entry:%' then
    a := string_to_array(v_id, ':');  -- d, entry, カードID, es|web|other, 日付
    if v_undo then
      select id, data->'list' into v_row, v_list from shukatsu_items where kind='selection' order by created_at limit 1 for update;
      select ord-1 into v_idx from jsonb_array_elements(v_list) with ordinality t(e,ord) where e->>'id' = a[3];
      if v_idx is null then raise exception 'カードがありません'; end if;
      v_e := v_list->v_idx;
      select coalesce(jsonb_agg(x),'[]') into v_done from jsonb_array_elements(coalesce(v_e->'doneDue','[]')) x where x <> to_jsonb(a[4]||':'||a[5]);
      v_e := v_e || jsonb_build_object('doneDue', v_done, 'updatedAt', (extract(epoch from now())*1000)::bigint);
      update gtasks_queue set attempts = 99, last_error = 'ハブで完了を取り消し' where op='complete' and synced_at is null
         and target_gtask_id in (select gtask_id from gtasks_queue where src_base = 'entry:'||a[3]||':'||a[4]);
      update gtasks_queue set closed_at = null where op='insert' and src_base = 'entry:'||a[3]||':'||a[4];
      update shukatsu_items set data = jsonb_set(data,'{list}', jsonb_set(v_list, array[v_idx::text], v_e)), updated_at = now() where id = v_row;
    else
      perform shukatsu_entry_mark(a[3], a[4]);
    end if;
  elsif v_id like 'd:log:%' then
    a := string_to_array(v_id, ':');
    if v_undo then
      update gtasks_queue set attempts = 99, last_error = 'ハブで完了を取り消し' where op='complete' and synced_at is null
         and target_gtask_id in (select gtask_id from gtasks_queue where src_base = 'log:'||a[3]);
      update gtasks_queue set closed_at = null where op='insert' and src_base = 'log:'||a[3];
    end if;
    update shukatsu_log set done = not v_undo, updated_at = now() where id = a[3]::uuid and kind = '締切';
    if not found then raise exception 'その締切がありません'; end if;
  elsif v_id like 'g:%' then
    v_gid := substr(v_id, 3);
    if v_undo then
      delete from gtasks_queue where op='complete' and target_gtask_id = v_gid and synced_at is null;
      if not found then raise exception 'もう Google に送ったので戻せません(Google ToDo で戻してください)'; end if;
    else
      select title into v_title from gtasks_mirror where gtask_id = v_gid and list_name = '就活';
      if v_title is null then raise exception 'その ToDo がありません'; end if;
      perform gtasks_todo_complete(v_gid, v_title, '本人');
    end if;
  else raise exception 'id が違います';
  end if;
  return hub_shukatsu_list();
end $$;

create or replace function public.hub_shukatsu_add(p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_co text := btrim(coalesce(p->>'company','')); v_t text := coalesce(nullif(btrim(coalesce(p->>'title','')),''),'締切'); v_due text := coalesce(p->>'due',''); v_time text := coalesce(nullif(p->>'time',''),'00:00');
begin
  if v_co = '' then raise exception '会社名を入れてください'; end if;
  if v_due !~ '^\d{4}-\d{2}-\d{2}$' or v_time !~ '^\d{2}:\d{2}$' then raise exception '締切の日付を入れてください'; end if;
  if exists (select 1 from shukatsu_log where kind='締切' and not coalesce(done,false) and shukatsu_core(company)=shukatsu_core(v_co) and title = v_t
             and (due_at at time zone 'Asia/Tokyo')::date = v_due::date) then raise exception '同じ締切がもうあります'; end if;
  insert into shukatsu_log (id, company, kind, title, due_at, done, source, created_at, updated_at)
  values (gen_random_uuid(), v_co, '締切', v_t, (v_due||' '||v_time)::timestamp at time zone 'Asia/Tokyo', false, 'ハブ', now(), now());
  return hub_shukatsu_list();
end $$;

do $do$
declare d text;
begin
  select pg_get_functiondef('public.todo_api(text,text,jsonb)'::regprocedure) into d;
  d := replace(d, 'raise exception ''unknown action %'', p_action;',
    'if p_action = ''shukatsu'' then return hub_shukatsu_list();
  elsif p_action in (''shukatsu_done'',''shukatsu_add'') then
    if v_by <> ''本人'' then raise exception ''就活の締切は中継の shukatsu_entry か todo complete を使ってください''; end if;
    if p_action = ''shukatsu_done'' then return hub_shukatsu_set(p_args); end if;
    return hub_shukatsu_add(p_args);
  end if;
  raise exception ''unknown action %'', p_action;');
  if d not like '%hub_shukatsu_add%' then raise exception 'todo_api patch failed'; end if;
  execute d;
end $do$;
revoke execute on function public.todo_list_alias(text), public.todo_repeat_from_notes(text), public.todo_repeat_before(), public.todo_repeat_after(), public.hub_shukatsu_list(), public.hub_shukatsu_set(jsonb), public.hub_shukatsu_add(jsonb) from public, anon, authenticated;

-- ===== エンタメ: 恋リア(リアリティ番組)と、自分が足した作品 =====
alter table public.entame_works drop constraint entame_works_category_check;
alter table public.entame_works add constraint entame_works_category_check check (category in ('movie','drama','anime','reality'));
alter table public.entame_works add column if not exists own boolean not null default false;
do $do$
declare d text;
begin
  select pg_get_functiondef('public.entame_muse(text,jsonb)'::regprocedure) into d;
  d := replace(d, '(''movie'',''drama'',''anime'')', '(''movie'',''drama'',''anime'',''reality'')');
  d := replace(d, 'category(movie/drama/anime)', 'category(movie/drama/anime/reality=恋リアなど)');
  d := replace(d, '(本・バラエティ・ドキュメンタリーは入れない)', '(本は入れない。恋リアなどは reality)');
  d := replace(d, 'f := entame_find(a);
    if f->>''status'' <> ''ok'' then return f || jsonb_build_object(''note'',''まだ記録していません。本人に確認して work_id を付けて呼び直してください''); end if;',
  'f := entame_find(a);
    if (f->>''status'' = ''not_found'' or coalesce((a->>''new'')::boolean,false)) and coalesce(a->>''category'','''') in (''movie'',''drama'',''anime'',''reality'')
       and coalesce(a->>''region'','''') in (''japan'',''overseas'') and nullif(trim(a->>''title''),'''') is not null
       and not exists (select 1 from entame_works x where entame_norm(x.title) = entame_norm(a->>''title'')) then
      insert into entame_works(title, category, region, genre, priority, commonness, min_watch_note, watch_target, memo, release_year, own, status, updated_by)
      values (trim(a->>''title''), a->>''category'', a->>''region'', coalesce(a->>''genre'',''''), ''B'', 1,
        coalesce(nullif(a->>''min_watch_note'',''''), case a->>''category'' when ''movie'' then ''この1本'' else ''第1シーズン'' end),
        greatest(coalesce((a->>''watch_target'')::int,1),1), coalesce(a->>''memo'',''''), nullif(a->>''release_year'','''')::int, true,
        case when coalesce((a->>''interest'')::boolean,false) and not coalesce((a->>''watching'')::boolean,false) then ''unwatched'' else ''watching'' end, ''muse'')
      returning id into v_id;
      if coalesce((a->>''interest'')::boolean,false) or coalesce((a->>''watching'')::boolean,false) then
        return jsonb_build_object(''status'',''ok'',''added_new'',true,''work_id'',v_id,''title'',trim(a->>''title''));
      end if;
      f := jsonb_build_object(''status'',''ok'',''id'',v_id);
    elsif f->>''status'' = ''ok'' and (coalesce((a->>''interest'')::boolean,false) or coalesce((a->>''watching'')::boolean,false)) then
      update entame_works set own = true, status = case when coalesce((a->>''watching'')::boolean,false) and status = ''unwatched'' then ''watching'' else status end, updated_by=''muse'' where id = (f->>''id'')::uuid;
      return jsonb_build_object(''status'',''ok'',''work_id'',f->>''id'',''title'',(select title from entame_works where id=(f->>''id'')::uuid));
    end if;
    if f->>''status'' <> ''ok'' then return f || jsonb_build_object(''note'',''まだ記録していません。本人に確認して work_id を付けて呼び直してください(リストに無い作品は category と region を付けると足せます)''); end if;');
  if d not like '%interest%' or d not like '%reality%' then raise exception 'entame_muse patch failed'; end if;
  execute d;
  select pg_get_functiondef('public.entame_api(text,text,jsonb)'::regprocedure) into d;
  d := replace(d, 'returning id into v_id;
    else', 'returning id into v_id;
      update entame_works set own = true, status = case when a->>''status'' = ''watching'' then ''watching'' else ''unwatched'' end where id = v_id;
    else');
  if d not like '%own = true%' then raise exception 'entame_api patch failed'; end if;
  execute d;
end $do$;
