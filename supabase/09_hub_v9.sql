-- v9(2026-12-11): 掃除のくり返しを「やった日から数える」をはっきりさせる・健康に気分と一言
-- 1) todo_set に done_on(やった日 YYYY-MM-DD)。完了にするときその日の正午(日本時間)を completed_at にする
--    → くり返しの次回は「やった日＋周期」(トリガー todo_repeat_after は completed_at から数える)
--    電波がなくて後から送られても、押した日で数えられる。未来の日・60日より前は受け付けない
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.todo_set(uuid,text,jsonb,text)'::regprocedure);
  if position('done_on' in d) = 0 then
    d := replace(d,
      'completed_at = case when v_st = ''完了'' then now() when v_st is not null then null else completed_at end,',
      'completed_at = case when v_st = ''完了'' then coalesce(case when coalesce(p->>''done_on'','''') ~ ''^\d{4}-\d{2}-\d{2}$''
           and (p->>''done_on'')::date between (now() at time zone ''Asia/Tokyo'')::date - 60 and (now() at time zone ''Asia/Tokyo'')::date
           then ((p->>''done_on'')::date + time ''12:00'') at time zone ''Asia/Tokyo'' end, now()) when v_st is not null then null else completed_at end,');
    if position('done_on' in d) = 0 then raise exception 'todo_set patch failed'; end if;
    execute d;
  end if;
end $do$;

-- 2) 健康: 気分(1〜5)と一言
alter table public.hub_health add column if not exists mood smallint check (mood between 1 and 5),
  add column if not exists note text check (char_length(note) <= 300);
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.hub_api(text,text,jsonb)'::regprocedure);
  if position('mood =' in d) = 0 then
    d := replace(d,
      'source = coalesce(nullif(a->>''source'',''''), ''app''), updated_at = now()',
      'mood = case when a ? ''mood'' then nullif(a->>''mood'','''')::numeric::smallint else mood end,
      note = case when a ? ''note'' then nullif(left(trim(a->>''note''),300),'''') else note end,
      source = coalesce(nullif(a->>''source'',''''), ''app''), updated_at = now()');
    if position('mood =' in d) = 0 then raise exception 'hub_api patch failed'; end if;
    execute d;
  end if;
end $do$;
