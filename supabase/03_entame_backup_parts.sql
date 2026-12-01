do $do$
declare d text;
begin
  select pg_get_functiondef('public.app_backups_dump_part(text,text,integer)'::regprocedure) into d;
  if d not like '%entame_works%' then
    d := replace(d, '''spotsave_heartbeat'',', '''entame_works'',''entame_availability'',''entame_availability_history'',''entame_watch_log'',''spotsave_heartbeat'',');
    execute d;
  end if;
end $do$;
