-- v10: 買い物に「本」のリストを足す(食材・日用品・本・欲しいもの)。
-- 「消す」は今までの todo_set の 取り消し(記録は残る・本人だけ)をそのまま使うので、DB の変更はない。
alter table todo_tasks drop constraint if exists todo_tasks_list_name_check;
alter table todo_tasks add constraint todo_tasks_list_name_check
  check (list_name in ('To Doリスト','作りたい・直したい','欲しいもの','掃除','食材','日用品','本'));

do $$
declare f text; d text;
begin
  foreach f in array array['todo_add(jsonb,text)', 'todo_set(uuid,text,jsonb,text)', 'gtasks_todo_add(jsonb,text)', 'gtasks_todo_list(text,text,integer)', 'gtasks_queue_dedupe()'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('''本''' in d) > 0 then continue; end if;
    -- todo_add / todo_set のリストの並び
    d := replace(d, '''欲しいもの'',''掃除'',''食材'',''日用品'']', '''欲しいもの'',''掃除'',''食材'',''日用品'',''本'']');
    d := replace(d, '掃除 / 食材 / 日用品''', '掃除 / 食材 / 日用品 / 本''');
    -- 中継(Muse)と待ち行列から来た「本」も、このデータベースへ入れる
    d := replace(d, 'gtasks_norm(''欲しいもの''), gtasks_norm(''掃除''))', 'gtasks_norm(''欲しいもの''), gtasks_norm(''掃除''), gtasks_norm(''本''))');
    d := replace(d, 'v_new text[] := array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除''];', 'v_new text[] := array[''To Doリスト'',''作りたい・直したい'',''欲しいもの'',''掃除'',''本''];');
    d := replace(d, '''欲しいもの'',''掃除'',''掃除リスト(月単位)'')', '''欲しいもの'',''掃除'',''掃除リスト(月単位)'',''本'')');
    if position('''本''' in d) = 0 then raise exception '% を書き換えられませんでした', f; end if;
    execute d;
  end loop;
end $$;
