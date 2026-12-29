-- The boss of the week, the blows it takes, and the trophies.
-- Apply once in the Supabase SQL editor, after 0014.

-- One boss per week, written by the server the first time somebody needs it. `week` is the
-- Monday, `boss` a key of src/lib/boss.ts.
create table public.bosses (
  week date primary key,
  boss text not null,
  max_hp integer not null check (max_hp > 0),
  hp integer not null check (hp between 0 and max_hp),
  beaten_at timestamptz,
  last_hit uuid references public.profiles (id) on delete set null
);
create index bosses_last_hit_idx on public.bosses (last_hit);

-- One row per booster opened while the boss stands. `damage` is what was really taken off,
-- `seen` says whether the player has watched these cards strike on the boss page.
-- The recap deletes rows older than two months.
create table public.boss_hits (
  id bigint generated always as identity primary key,
  week date not null references public.bosses (week) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  cards text[] not null,
  damage integer not null check (damage > 0),
  seen boolean not null default false,
  hit_at timestamptz not null default now()
);
create index boss_hits_week_idx on public.boss_hits (week);
create index boss_hits_user_id_idx on public.boss_hits (user_id);

-- One per player who struck a boss that was beaten. `gold`: beaten before Saturday.
-- `seen` says whether the player has watched the victory.
create table public.trophies (
  week date not null references public.bosses (week) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  gold boolean not null,
  seen boolean not null default false,
  primary key (week, user_id)
);
create index trophies_user_id_idx on public.trophies (user_id);

-- No policy: only the server reads and writes these.
alter table public.bosses enable row level security;
alter table public.boss_hits enable row level security;
alter table public.trophies enable row level security;
grant select, insert, update on public.bosses to service_role;
grant select, insert, update, delete on public.boss_hits to service_role;
grant select, insert, update on public.trophies to service_role;

-- Takes `p_damage` off the boss of the week, and hands out the trophies if that kills it.
-- Returns the health left, -1 when it was already beaten, null when nobody has woken it yet.
create function public.hit_boss(p_week date, p_user uuid, p_cards text[], p_damage integer, p_gold_until timestamptz)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  standing integer;
begin
  -- The lock makes two boosters opened together strike one after the other.
  select b.hp into standing from public.bosses b where b.week = p_week for update;
  if not found then
    return null;
  end if;
  if standing = 0 then
    return -1;
  end if;

  insert into public.boss_hits (week, user_id, cards, damage)
    values (p_week, p_user, p_cards, least(p_damage, standing));
  standing := greatest(standing - p_damage, 0);
  update public.bosses
    set hp = standing, last_hit = p_user, beaten_at = case when standing = 0 then now() end
    where week = p_week;
  if standing = 0 then
    insert into public.trophies (week, user_id, gold)
      select distinct p_week, h.user_id, now() < p_gold_until from public.boss_hits h where h.week = p_week;
  end if;
  return standing;
end;
$$;

revoke execute on function public.hit_boss(date, uuid, text[], integer, timestamptz) from public, anon, authenticated;
grant execute on function public.hit_boss(date, uuid, text[], integer, timestamptz) to service_role;
