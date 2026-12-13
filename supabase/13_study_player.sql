-- v13: 勉強タブ「続きから」をアプリの中で再生する。カードごとの倍速(speed)・問題集(kind drill)。
--   アプリで閉じたときに自動で進みを記録するので、あとから同じ場所のスクショが届いても二重に数えない。
alter table study_tracks add column if not exists speed numeric(3,2) check (speed between 0.25 and 2);
alter table study_tracks drop constraint if exists study_tracks_kind_check;
alter table study_tracks add constraint study_tracks_kind_check check (kind in ('video','book','web','drill'));

do $$ declare d text; begin
  d := pg_get_functiondef('study_track_apply(text,jsonb,text)'::regprocedure);
  if position('''speed''' in d) = 0 then
    -- 倍速だけ変える
    d := replace(d, $q$  if p_action = 'start' then$q$, $q$  if p_action = 'speed' then
    update study_tracks set speed = least(2, greatest(0.25, nullif(a->>'speed','')::numeric)), updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'start' then$q$);
    -- 同じ場所へ進める(アプリで記録したあとにスクショが届いた)ときは何もしない
    d := replace(d, $q$  v_t := nullif(a->>'t','')::int;
  v_from := tr.next_n;$q$, $q$  v_t := nullif(a->>'t','')::int;
  v_from := tr.next_n;
  if v_n is not null and v_n = tr.next_n and tr.started_at is null and nullif(a->>'minutes','') is null
     and not coalesce((a->>'quiet')::boolean, false) then
    if v_t is not null then update study_tracks set next_t = v_t, updated_at = now() where id = tr.id; end if;
    return jsonb_build_object('ok', true, 'same', true, 'track', tr.name, 'next_n', v_n, 'next_title', v_title, 'total', v_cnt,
      'note', 'もうこの場所まで記録されています(アプリで閉じたときに記録済み)');
  end if;$q$);
    if position('''speed''' in d) = 0 or position('''same''' in d) = 0 then raise exception '書き換えられませんでした'; end if;
    execute d;
  end if;
end $$;

do $$ declare f text; d text; begin
  foreach f in array array['study_api(text,text,jsonb)', 'study_muse(text,jsonb)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('''speed''' in d) > 0 then continue; end if;
    d := replace(d, $q$('track','start','stop','progress','minutes')$q$, $q$('track','start','stop','progress','minutes','speed')$q$);
    d := replace(d, $q$('progress','start','stop','minutes','track')$q$, $q$('progress','start','stop','minutes','track','speed')$q$);
    if position('''speed''' in d) = 0 then raise exception '% を書き換えられませんでした', f; end if;
    execute d;
  end loop;
end $$;
