create table public.entame_works (
  id uuid primary key default gen_random_uuid(),
  title text not null unique,
  title_aliases text[] not null default '{}',
  release_year int,
  category text not null check (category in ('movie','drama','anime')),
  region text not null check (region in ('japan','overseas')),
  genre text not null default '',
  priority text not null default 'B' check (priority in ('S','A','B')),
  commonness int not null default 1 check (commonness between 1 and 3),
  must_know boolean not null default false,
  series_group text,
  min_watch_note text not null default '',
  watch_target int not null default 1 check (watch_target >= 1),
  watched_count int not null default 0 check (watched_count >= 0),
  status text not null default 'unwatched' check (status in ('unwatched','watching','watched')),
  watched_at date,
  is_trending boolean not null default false,
  trending_since date,
  trending_last_on date,
  trending_note text,
  muse_introduced boolean not null default false,
  muse_introduced_at date,
  pinned_month text check (pinned_month ~ '^\d{4}-\d{2}$'),
  memo text not null default '',
  hidden boolean not null default false,
  updated_by text not null default 'claude' check (updated_by in ('user','muse','claude')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.entame_availability (
  work_id uuid not null references public.entame_works(id) on delete cascade,
  service text not null check (service in ('netflix','prime','unext','telasa')),
  state text not null default 'unknown' check (state in ('subscription','rental','none','unknown')),
  ends_on date,
  scope_note text,
  source_url text,
  checked_at date,
  checked_by text check (checked_by in ('claude','muse','user')),
  updated_at timestamptz not null default now(),
  primary key (work_id, service),
  -- 確定(unknown以外)は出典URLと確認日が必須
  check (state = 'unknown' or (source_url is not null and checked_at is not null))
);
create table public.entame_availability_history (
  hid bigint generated always as identity primary key,
  work_id uuid not null references public.entame_works(id) on delete cascade,
  service text not null,
  old_state text, new_state text,
  old_ends_on date, new_ends_on date,
  changed_on date not null default (now() at time zone 'Asia/Tokyo')::date,
  changed_at timestamptz not null default now(),
  changed_by text
);
create table public.entame_watch_log (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.entame_works(id) on delete cascade,
  watched_on date not null default (now() at time zone 'Asia/Tokyo')::date,
  count_delta int not null default 1 check (count_delta <> 0),
  counts_for_pace boolean not null default true,
  note text,
  reported_via text not null default 'app' check (reported_via in ('muse','app','claude')),
  created_at timestamptz not null default now()
);
create index entame_watch_log_work on public.entame_watch_log(work_id);
create index entame_hist_work on public.entame_availability_history(work_id);

alter table public.entame_works enable row level security;
alter table public.entame_availability enable row level security;
alter table public.entame_availability_history enable row level security;
alter table public.entame_watch_log enable row level security;
revoke all on public.entame_works, public.entame_availability, public.entame_availability_history, public.entame_watch_log from anon, authenticated;

-- 見た本数から状態を決める(「視聴中」は0本でも選べる)
create function public.entame_works_before() returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.updated_at := now();
  if new.watched_count >= new.watch_target then
    new.status := 'watched';
    if new.watched_at is null then new.watched_at := (now() at time zone 'Asia/Tokyo')::date; end if;
  else
    if new.watched_count > 0 then new.status := 'watching';
    elsif new.status = 'watched' then new.status := 'unwatched';
    end if;
    new.watched_at := null;
  end if;
  return new;
end $$;
create trigger entame_works_before before insert or update on public.entame_works for each row execute function public.entame_works_before();

-- 作品を足したら4サービス分の「不明」を用意する
create function public.entame_works_after_insert() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into entame_availability(work_id, service)
  select new.id, s from unnest(array['netflix','prime','unext','telasa']) s on conflict do nothing;
  return new;
end $$;
create trigger entame_works_after_insert after insert on public.entame_works for each row execute function public.entame_works_after_insert();

-- 視聴の記録を足すと作品の本数・状態も更新(画面とMuseでずれないように)
create function public.entame_log_after() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  update entame_works set
    watched_count = greatest(0, watched_count + new.count_delta),
    watched_at = case when greatest(0, watched_count + new.count_delta) >= watch_target then coalesce(watched_at, new.watched_on) end,
    pinned_month = pinned_month,
    updated_by = case new.reported_via when 'muse' then 'muse' when 'claude' then 'claude' else 'user' end
  where id = new.work_id;
  return new;
end $$;
create trigger entame_log_after after insert on public.entame_watch_log for each row execute function public.entame_log_after();

-- 配信状況の変更履歴(一度も確認していない行の初回記入は「変化」に数えない)
create function public.entame_avail_before() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.updated_at := now();
  if new.state <> 'subscription' then new.ends_on := null; end if;
  if old.checked_at is not null and (old.state is distinct from new.state or old.ends_on is distinct from new.ends_on) then
    insert into entame_availability_history(work_id, service, old_state, new_state, old_ends_on, new_ends_on, changed_by)
    values (new.work_id, new.service, old.state, new.state, old.ends_on, new.ends_on, new.checked_by);
  end if;
  return new;
end $$;
create trigger entame_avail_before before update on public.entame_availability for each row execute function public.entame_avail_before();

create trigger keep_write_history_trg before update or delete on public.entame_works for each row execute function public.keep_write_history();
create trigger keep_write_history_trg before update or delete on public.entame_availability for each row execute function public.keep_write_history();
revoke execute on function public.entame_works_before(), public.entame_works_after_insert(), public.entame_log_after(), public.entame_avail_before() from public, anon, authenticated;
