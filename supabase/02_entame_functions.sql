create or replace function public.entame_log_after() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare c int; t int;
begin
  select greatest(0, watched_count + new.count_delta), watch_target into c, t from entame_works where id = new.work_id for update;
  update entame_works set
    watched_count = c,
    watched_at = case when c >= t then coalesce(watched_at, new.watched_on) end,
    status = case when new.count_delta < 0 and c = 0 then 'unwatched' else status end,
    updated_by = case new.reported_via when 'muse' then 'muse' when 'claude' then 'claude' else 'user' end
  where id = new.work_id;
  return new;
end $$;

-- 作品名の照合用(全角半角・空白・記号の違いを吸収)
create function public.entame_norm(t text) returns text language sql immutable set search_path to 'public' as $$
  select regexp_replace(lower(normalize(coalesce(t,''), NFKC)), '[\s・、。,.!?''’"“”:;&＆/\-‐－—–~〜×☆★【】「」『』()\[\]]', '', 'g')
$$;

-- 作品を1つに絞る。ぴったり一致が1件だけで、ほかに似た名前が無いときだけ ok
create function public.entame_find(p jsonb) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare q text := entame_norm(p->>'title'); ex uuid[]; cand jsonb; n int; w uuid;
begin
  if nullif(p->>'work_id','') is not null then
    select id into w from entame_works where id = (p->>'work_id')::uuid;
    if w is null then return jsonb_build_object('status','not_found'); end if;
    return jsonb_build_object('status','ok','id',w);
  end if;
  if length(q) = 0 then return jsonb_build_object('status','not_found','error','title か work_id が必要です'); end if;
  select array_agg(id) into ex from entame_works
   where entame_norm(title) = q or exists (select 1 from unnest(title_aliases) a where entame_norm(a) = q);
  select jsonb_agg(jsonb_build_object('work_id',id,'title',title,'release_year',release_year,'category',category,'watched',watched_count||'/'||watch_target) order by title), count(*)
    into cand, n from entame_works
   where id = any(coalesce(ex,'{}')) or (length(q) >= 2 and (
        entame_norm(title) like '%'||q||'%' or entame_norm(series_group) = q
        or exists (select 1 from unnest(title_aliases) a where entame_norm(a) like '%'||q||'%')));
  if cardinality(ex) = 1 and (n = 1 or coalesce((p->>'exact')::boolean,false)) then return jsonb_build_object('status','ok','id',ex[1]); end if;
  if n = 0 then return jsonb_build_object('status','not_found'); end if;
  return jsonb_build_object('status','ambiguous','candidates',cand);
end $$;

create function public.entame_row(w public.entame_works) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select to_jsonb(w) || jsonb_build_object('availability', (
    select jsonb_object_agg(a.service, jsonb_build_object('state',a.state,'ends_on',a.ends_on,'scope_note',a.scope_note,'source_url',a.source_url,'checked_at',a.checked_at,'checked_by',a.checked_by))
      from entame_availability a where a.work_id = w.id))
$$;

create function public.entame_load() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'works', coalesce((select jsonb_agg(entame_row(w) order by w.title) from entame_works w), '[]'),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.watched_on > current_date - 120), '[]'),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.changed_at desc) from entame_availability_history h where h.changed_on > current_date - 120), '[]'),
    'now', now())
$$;

-- 今月見る作品(画面の 4-3 と同じ順番)
create function public.entame_picks(p_today date, p_limit int default 5) returns table(wid uuid, wtitle text, reason text, rnk int)
language sql stable security definer set search_path to 'public' as $$
  with av as (
    select a.work_id,
      bool_or(a.state='subscription' and (a.ends_on is null or a.ends_on >= p_today)) any_sub,
      bool_or(a.service='unext' and a.state='subscription' and (a.ends_on is null or a.ends_on >= p_today)) unext,
      bool_or(a.service<>'unext' and a.state='subscription' and (a.ends_on is null or a.ends_on >= p_today)) other,
      min(a.ends_on) filter (where a.state='subscription' and a.ends_on between p_today and p_today+30) ends
    from entame_availability a group by a.work_id
  ), c as (
    select w.id, w.title, w.priority, w.commonness, w.trending_since, av.any_sub, av.ends, case
      when w.pinned_month = to_char(p_today,'YYYY-MM') then 1
      when w.status='watching' then 2
      when av.ends is not null then 3
      when p_today <= date '2026-12-25' and av.unext and not av.other then 4
      when w.priority='S' and w.status='unwatched' then 5
      when w.is_trending then 6 end grp
    from entame_works w join av on av.work_id=w.id where not w.hidden and w.status<>'watched'
  ), o as (
    select c.*, row_number() over (order by c.grp,
      case when c.grp=3 then c.ends end,
      case when c.grp=6 then c.trending_since end desc nulls last,
      c.priority = 'S' desc, c.priority = 'A' desc, c.commonness desc, c.any_sub desc, c.title) r
    from c where c.grp is not null
  )
  select o.id, o.title, (array['今月見るに固定','続きを見る','もうすぐ見放題終了','U-NEXTだけで見放題','Sランク','今話題'])[o.grp], o.r::int from o order by o.r limit p_limit
$$;

create function public.entame_summary() returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare d date := (now() at time zone 'Asia/Tokyo')::date;
begin
  return jsonb_build_object(
    'today', d,
    'watched_this_month', (select coalesce(sum(count_delta),0) from entame_watch_log where counts_for_pace and to_char(watched_on,'YYYY-MM') = to_char(d,'YYYY-MM')),
    'monthly_target', 4,
    'total', (select count(*) from entame_works where not hidden),
    'watched', (select count(*) from entame_works where not hidden and status='watched'),
    's_total', (select count(*) from entame_works where not hidden and priority='S'),
    's_remaining', (select count(*) from entame_works where not hidden and priority='S' and status<>'watched'),
    'recommend', (select jsonb_build_object('work_id',p.wid,'title',p.wtitle,'reason',p.reason,'services',
        (select jsonb_agg(a.service) from entame_availability a where a.work_id=p.wid and a.state='subscription' and (a.ends_on is null or a.ends_on>=d)),
        'min_watch_note', w.min_watch_note)
      from entame_picks(d,1) p join entame_works w on w.id=p.wid),
    'picks', (select jsonb_agg(jsonb_build_object('title',wtitle,'reason',reason) order by rnk) from entame_picks(d,5)));
end $$;

-- 画面用の入口(合言葉)
create function public.entame_api(p_key text, p_action text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; v_id uuid; w entame_works; v_delta int; v_log uuid; v_status text; a jsonb := coalesce(p_args,'{}'); v_today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'load' then return entame_load(); end if;
  -- Muse の合言葉では直接は書けない(中継 muse-bridge の fn "entame" を使う)
  if v_label ilike 'muse%' then raise exception 'Muse は中継の entame を使ってください'; end if;

  if p_action = 'save_work' then
    if nullif(a->>'id','') is null then
      if nullif(trim(a->>'title'),'') is null then raise exception '作品名が必要です'; end if;
      if exists (select 1 from entame_works where entame_norm(title)=entame_norm(a->>'title')) then raise exception '同じ名前の作品がもうあります(非表示の中も確認してください)'; end if;
      insert into entame_works(title, category, region, genre, priority, commonness, must_know, min_watch_note, watch_target, memo, release_year, series_group, title_aliases, updated_by)
      values (trim(a->>'title'), a->>'category', a->>'region', coalesce(a->>'genre',''), coalesce(a->>'priority','B'), coalesce((a->>'commonness')::int,1),
        coalesce((a->>'must_know')::boolean,false), coalesce(a->>'min_watch_note',''), coalesce((a->>'watch_target')::int,1), coalesce(a->>'memo',''),
        nullif(a->>'release_year','')::int, nullif(a->>'series_group',''), coalesce(array(select jsonb_array_elements_text(a->'title_aliases')),'{}'), 'user')
      returning id into v_id;
    else
      v_id := (a->>'id')::uuid;
      update entame_works e set
        title = coalesce(nullif(trim(a->>'title'),''), e.title),
        category = coalesce(a->>'category', e.category), region = coalesce(a->>'region', e.region),
        genre = coalesce(a->>'genre', e.genre), priority = coalesce(a->>'priority', e.priority),
        commonness = coalesce((a->>'commonness')::int, e.commonness), must_know = coalesce((a->>'must_know')::boolean, e.must_know),
        min_watch_note = coalesce(a->>'min_watch_note', e.min_watch_note), watch_target = coalesce((a->>'watch_target')::int, e.watch_target),
        memo = coalesce(a->>'memo', e.memo), hidden = coalesce((a->>'hidden')::boolean, e.hidden),
        title_aliases = case when a ? 'title_aliases' then array(select jsonb_array_elements_text(a->'title_aliases')) else e.title_aliases end,
        updated_by = 'user'
      where e.id = v_id;
    end if;
  else
    v_id := (a->>'work_id')::uuid;
    select * into w from entame_works where id = v_id for update;
    if w.id is null then raise exception '作品が見つかりません'; end if;
    if p_action = 'watch' then
      v_delta := coalesce((a->>'delta')::int, 1);
      v_log := coalesce(nullif(a->>'id','')::uuid, gen_random_uuid());
      if not exists (select 1 from entame_watch_log where id = v_log) then
        if v_delta < 0 and w.watched_count = 0 then raise exception 'まだ0本です'; end if;
        insert into entame_watch_log(id, work_id, count_delta, note, reported_via) values (v_log, v_id, v_delta, a->>'note', 'app');
      end if;
    elsif p_action = 'set_status' then
      v_status := a->>'status';
      if v_status is null or v_status not in ('unwatched','watching','watched') then raise exception 'status が違います'; end if;
      v_delta := case v_status when 'watched' then greatest(w.watch_target - w.watched_count, 0)
                   when 'unwatched' then -w.watched_count
                   else least(w.watch_target - 1 - w.watched_count, 0) end;
      -- 「前に見た分」の登録は今月の本数に数えない。戻すときは今月分の数えも外す
      if v_delta < 0 then update entame_watch_log set counts_for_pace = false where work_id = v_id and watched_on >= date_trunc('month', v_today)::date; end if;
      if v_delta <> 0 then
        insert into entame_watch_log(work_id, count_delta, counts_for_pace, note, reported_via) values (v_id, v_delta, false, '画面で状態を変更', 'app');
      end if;
      update entame_works set status = v_status, updated_by = 'user' where id = v_id;
    elsif p_action = 'pin' then
      update entame_works set pinned_month = nullif(a->>'month',''), updated_by='user' where id = v_id;
    elsif p_action = 'set_availability' then
      update entame_availability set state = a->>'state', ends_on = nullif(a->>'ends_on','')::date,
        scope_note = nullif(a->>'scope_note',''), source_url = nullif(a->>'source_url',''),
        checked_at = case when a->>'state' = 'unknown' and nullif(a->>'source_url','') is null then null else v_today end, checked_by = 'user'
      where work_id = v_id and service = a->>'service';
    else raise exception 'unknown action';
    end if;
  end if;
  return jsonb_build_object('work', (select entame_row(x) from entame_works x where x.id = v_id),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from entame_watch_log l where l.work_id = v_id and l.watched_on > current_date - 120),'[]'),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.changed_at desc) from entame_availability_history h where h.work_id = v_id and h.changed_on > current_date - 120),'[]'));
end $$;

-- Muse 用(中継だけが呼べる)。削除・優先度S/Aの変更・must_know の変更の入口は無い
create function public.entame_muse(p_action text, p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare a jsonb := coalesce(p_args,'{}'); it jsonb; f jsonb; v_id uuid; w entame_works; res jsonb := '[]';
  v_today date := (now() at time zone 'Asia/Tokyo')::date; v_date date; v_delta int; v_host text; v_state text; v_checked date; v_new boolean;
begin
  if p_action = 'list' then
    return jsonb_build_object('works', coalesce((select jsonb_agg(entame_row(x) order by x.title) from entame_works x
      where not x.hidden
        and (nullif(a->>'q','') is null or entame_norm(x.title) like '%'||entame_norm(a->>'q')||'%' or entame_norm(x.series_group) = entame_norm(a->>'q')
             or exists (select 1 from unnest(x.title_aliases) t where entame_norm(t) like '%'||entame_norm(a->>'q')||'%'))
        and (nullif(a->>'status','') is null or x.status = a->>'status')
        and (nullif(a->>'priority','') is null or x.priority = a->>'priority')
        and (not coalesce((a->>'trending')::boolean,false) or x.is_trending)), '[]'));

  elsif p_action = 'summary' then return entame_summary();

  elsif p_action = 'watch' then
    f := entame_find(a);
    if f->>'status' <> 'ok' then return f || jsonb_build_object('note','まだ記録していません。本人に確認して work_id を付けて呼び直してください'); end if;
    select * into w from entame_works where id = (f->>'id')::uuid for update;
    v_date := coalesce(nullif(a->>'date','')::date, v_today);
    if v_date > v_today then raise exception '日付が未来です'; end if;
    if nullif(a->>'upto','') is not null then v_delta := (a->>'upto')::int - w.watched_count;
      if (a->>'upto')::int > 100 then raise exception 'upto が大きすぎます'; end if;
    elsif coalesce((a->>'all')::boolean,false) then v_delta := w.watch_target - w.watched_count;
    else v_delta := coalesce((a->>'count')::int, 1);
      if v_delta < 1 or v_delta > 50 then raise exception 'count は 1〜50'; end if;
    end if;
    if v_delta <= 0 then return jsonb_build_object('status','no_change','title',w.title,'watched',w.watched_count||'/'||w.watch_target,'note','もうその本数まで記録されています'); end if;
    if exists (select 1 from entame_watch_log l where l.work_id = w.id and l.reported_via='muse' and l.count_delta = v_delta and l.created_at > now() - interval '2 minutes') then
      return jsonb_build_object('status','dup','title',w.title,'note','同じ記録を直前に入れています');
    end if;
    insert into entame_watch_log(work_id, watched_on, count_delta, counts_for_pace, note, reported_via)
    values (w.id, v_date, v_delta, not coalesce((a->>'past')::boolean,false), nullif(a->>'note',''), 'muse');
    select * into w from entame_works where id = w.id;
    return jsonb_build_object('status','ok','title',w.title,'added',v_delta,'watched',w.watched_count||'/'||w.watch_target,'state',w.status,'min_watch_note',w.min_watch_note);

  elsif p_action in ('trending','introduced') then
    if jsonb_typeof(a->'items') is distinct from 'array' or jsonb_array_length(a->'items') = 0 then raise exception 'items が空です'; end if;
    if jsonb_array_length(a->'items') > 60 then raise exception '一度に60件まで'; end if;
    for it in select * from jsonb_array_elements(a->'items') loop
      f := entame_find(it);
      v_date := coalesce(nullif(it->>'date','')::date, v_today);
      v_new := false;
      if f->>'status' = 'ambiguous' then res := res || jsonb_build_array(f || jsonb_build_object('title',it->>'title','note','記録していません。work_id を付けて呼び直してください(別の作品なら正式名称と new:true)')); continue; end if;
      if f->>'status' = 'not_found' then
        if p_action = 'introduced' or coalesce(it->>'category','') not in ('movie','drama','anime') or coalesce(it->>'region','') not in ('japan','overseas') or nullif(trim(it->>'title'),'') is null then
          res := res || jsonb_build_array(jsonb_build_object('status','not_found','title',it->>'title','note','リストにありません。今話題として足すなら title(正式名称)・category(movie/drama/anime)・region(japan/overseas)・min_watch_note を付けてください(本・バラエティ・ドキュメンタリーは入れない)')); continue;
        end if;
        v_new := true;
      else v_id := (f->>'id')::uuid;
      end if;
      if v_new then
        insert into entame_works(title, category, region, genre, priority, commonness, min_watch_note, watch_target, memo, release_year, title_aliases, updated_by)
        values (trim(it->>'title'), it->>'category', it->>'region', coalesce(it->>'genre',''), 'B', 1,
          coalesce(nullif(it->>'min_watch_note',''), case it->>'category' when 'movie' then 'この1本' else '第1シーズン' end),
          greatest(coalesce((it->>'watch_target')::int,1),1), coalesce(it->>'memo',''), nullif(it->>'release_year','')::int,
          coalesce(array(select jsonb_array_elements_text(it->'title_aliases')),'{}'), 'muse') returning id into v_id;
      end if;
      if p_action = 'trending' then
        update entame_works set trending_since = case when is_trending then coalesce(trending_since, v_date) else v_date end,
          is_trending = true, trending_last_on = greatest(coalesce(trending_last_on, v_date), v_date),
          trending_note = coalesce(nullif(it->>'note',''), trending_note),
          muse_introduced = true, muse_introduced_at = coalesce(muse_introduced_at, v_date), updated_by='muse' where id = v_id;
      else
        update entame_works set muse_introduced = true, muse_introduced_at = coalesce(muse_introduced_at, nullif(it->>'date','')::date), updated_by='muse' where id = v_id;
      end if;
      res := res || jsonb_build_array(jsonb_build_object('status','ok','added_new', v_new, 'work_id', v_id, 'title', (select title from entame_works where id=v_id)));
    end loop;
    return jsonb_build_object('results', res);

  elsif p_action = 'trending_off' then
    if coalesce((a->>'stale')::boolean,false) then
      with u as (update entame_works set is_trending=false, updated_by='muse' where is_trending and coalesce(trending_last_on, trending_since, date '2000-01-01') < v_today - 31 returning title)
      select coalesce(jsonb_agg(title),'[]') into res from u;
      return jsonb_build_object('off', res);
    end if;
    f := entame_find(a);
    if f->>'status' <> 'ok' then return f; end if;
    select * into w from entame_works where id = (f->>'id')::uuid;
    if coalesce(w.trending_last_on, w.trending_since) > v_today - 31 then return jsonb_build_object('status','too_soon','title',w.title,'note','話題に出てから1か月たっていません'); end if;
    update entame_works set is_trending=false, updated_by='muse' where id = w.id;
    return jsonb_build_object('status','ok','title',w.title);

  elsif p_action = 'availability' then
    if jsonb_typeof(a->'items') is distinct from 'array' or jsonb_array_length(a->'items') = 0 then raise exception 'items が空です'; end if;
    for it in select * from jsonb_array_elements(a->'items') loop
      f := entame_find(it);
      if f->>'status' <> 'ok' then res := res || jsonb_build_array(f || jsonb_build_object('title',it->>'title')); continue; end if;
      v_state := it->>'state';
      v_host := case it->>'service' when 'netflix' then 'netflix\.com' when 'prime' then '(amazon\.co\.jp|primevideo\.com)' when 'unext' then '(unext\.jp|unext\.co\.jp)' when 'telasa' then 'telasa\.jp' end;
      v_checked := coalesce(nullif(it->>'checked_at','')::date, v_today);
      if v_host is null or coalesce(v_state,'') not in ('subscription','rental','none') then
        res := res || jsonb_build_array(jsonb_build_object('status','error','title',it->>'title','error','service は netflix/prime/unext/telasa、state は subscription/rental/none。確認できないものは書かない')); continue; end if;
      if coalesce(it->>'source_url','') !~ ('^https://([a-z0-9-]+\.)*' || v_host || '(/|$)') then
        res := res || jsonb_build_array(jsonb_build_object('status','error','title',it->>'title','error','source_url はそのサービスの公式ページ(https)にしてください')); continue; end if;
      if v_checked > v_today or v_checked < v_today - 14 then
        res := res || jsonb_build_array(jsonb_build_object('status','error','title',it->>'title','error','checked_at は直近2週間の確認日にしてください')); continue; end if;
      update entame_availability set state = v_state,
        ends_on = case when it ? 'ends_on' then nullif(it->>'ends_on','')::date else ends_on end,
        scope_note = coalesce(nullif(it->>'scope_note',''), scope_note),
        source_url = it->>'source_url', checked_at = v_checked, checked_by = 'muse'
      where work_id = (f->>'id')::uuid and service = it->>'service';
      res := res || jsonb_build_array(jsonb_build_object('status','ok','title',(select title from entame_works where id=(f->>'id')::uuid),'service',it->>'service','state',v_state));
    end loop;
    return jsonb_build_object('results', res);
  end if;
  raise exception 'unknown action';
end $$;

revoke execute on function public.entame_norm(text), public.entame_find(jsonb), public.entame_row(public.entame_works), public.entame_load(), public.entame_picks(date,int), public.entame_summary(), public.entame_muse(text,jsonb), public.entame_log_after() from public, anon, authenticated;
grant execute on function public.entame_muse(text,jsonb) to service_role;
grant execute on function public.entame_api(text,text,jsonb) to anon, authenticated;
