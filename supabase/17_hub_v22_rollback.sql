-- v22 を戻す(直す前の関数に戻してから、足した欄を外す)。v22 の後に入れた優先度・サブ項目は消えるので、先に控えを取ること
do $$ declare r record; begin
  for r in select def from bak.todo_fn_20270101 loop execute r.def; end loop;
end $$;
drop function if exists public.todo_priority(text), public.todo_subs(jsonb, boolean);
alter table public.todo_tasks drop column if exists priority, drop column if exists subs;
