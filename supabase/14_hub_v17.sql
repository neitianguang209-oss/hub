-- v17(2026-12-17): 自分でリスト(タブ)を足せるように。名前は hub_prefs の custom_lists(全端末共通)。適用済み
create or replace function todo_list_names() returns text[] language sql stable security definer set search_path to 'public' as $$
  select array['To Doリスト','作りたい・直したい','欲しいもの','掃除','食材','日用品','本']
    || coalesce((select array_agg(e) from hub_prefs h, jsonb_array_elements_text(case when jsonb_typeof(h.value)='array' then h.value else '[]'::jsonb end) e
                  where h.key = 'custom_lists' and char_length(btrim(e)) between 1 and 20), '{}'::text[])
$$;
revoke all on function todo_list_names() from public, anon, authenticated;

alter table todo_tasks drop constraint if exists todo_tasks_list_name_check;
alter table todo_tasks add constraint todo_tasks_list_name_check check (char_length(btrim(list_name)) between 1 and 20);

-- todo_add / todo_set のリストの確かめを todo_list_names() に差し替える
do $$
declare f text; d text;
begin
  foreach f in array array['todo_add(jsonb,text)', 'todo_set(uuid,text,jsonb,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('todo_list_names()' in d) > 0 then continue; end if;
    d := replace(d, 'unnest(array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'',''食材'',''日用品'',''本'']) l', 'unnest(todo_list_names()) l');
    if position('todo_list_names()' in d) = 0 then raise exception '% を書き換えられませんでした', f; end if;
    execute d;
  end loop;
end $$;
