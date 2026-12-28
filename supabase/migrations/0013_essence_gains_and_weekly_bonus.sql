-- Essence earned over time, and the weekly essence bonus. Apply once in the Supabase SQL
-- editor, after 0012.

-- Every time a player earns essence by playing: duplicates of a booster (one row per booster)
-- and seal rewards paid in essence. Gifts are in `gifts`, the weekly bonus in `weekly_bonuses`.
-- The recap deletes rows older than two months.
create table public.essence_gains (
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount > 0),
  gained_at timestamptz not null default now()
);
create index essence_gains_gained_at_idx on public.essence_gains (gained_at);
create index essence_gains_user_id_idx on public.essence_gains (user_id);

-- The essence given to each player with the weekly recap. `week` is the Monday of the week: the
-- primary key makes sure nobody is paid twice for the same one.
create table public.weekly_bonuses (
  week date not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount > 0),
  primary key (week, user_id)
);
create index weekly_bonuses_user_id_idx on public.weekly_bonuses (user_id);

-- No policy: only the server reads and writes these.
alter table public.essence_gains enable row level security;
alter table public.weekly_bonuses enable row level security;
grant select, insert, delete on public.essence_gains to service_role;
grant select, insert on public.weekly_bonuses to service_role;

-- Same function as in 0007, plus the line that records the essence gained.
create or replace function public.open_booster(p_user uuid, p_cards text[], p_essences integer[], p_modes text[], p_caps integer[])
returns table (card text, outcome text, level integer)
language plpgsql
set search_path = ''
as $$
declare
  i integer;
  changed integer;
  gained integer := 0;
  today date := (now() at time zone 'Europe/Paris')::date;
begin
  if array_length(p_cards, 1) is distinct from array_length(p_essences, 1)
     or array_length(p_cards, 1) is distinct from array_length(p_modes, 1)
     or array_length(p_cards, 1) is distinct from array_length(p_caps, 1) then
    raise exception 'arrays differ in length';
  end if;

  update public.profiles
    set booster_anchor = greatest(booster_anchor, now() - interval '8 hours') + interval '1 hour',
        seal_days = seal_days + case when seal_last_day is distinct from today then 1 else 0 end,
        seal_last_day = today
    where id = p_user and booster_anchor <= now() - interval '1 hour';
  if not found then
    raise exception 'no_booster';
  end if;

  for i in 1 .. array_length(p_cards, 1) loop
    card := p_cards[i];
    level := null;
    insert into public.collection (user_id, card_id) values (p_user, p_cards[i])
      on conflict do nothing;
    get diagnostics changed = row_count;
    if changed = 1 then
      outcome := 'new';
    else
      outcome := 'essence';
      if p_modes[i] = 'rank' then
        update public.collection c set copies = c.copies + 1
          where c.user_id = p_user and c.card_id = p_cards[i] and c.copies < p_caps[i]
          returning c.copies into level;
        if found then outcome := 'rank'; end if;
      elsif p_modes[i] = 'chroma' then
        update public.collection c set chroma_picks = c.chroma_picks + 1
          where c.user_id = p_user and c.card_id = p_cards[i]
            and c.chroma_picks + cardinality(c.chromas) < p_caps[i];
        if found then outcome := 'chroma'; end if;
      end if;
      if outcome = 'essence' then
        gained := gained + p_essences[i];
      end if;
    end if;
    return next;
  end loop;

  if gained > 0 then
    update public.profiles set essence = essence + gained where id = p_user;
    insert into public.essence_gains (user_id, amount) values (p_user, gained);
  end if;
end;
$$;

-- Same function as in 0003, plus the line that records the essence gained.
create or replace function public.claim_seal(p_user uuid, p_day integer, p_card text, p_essence integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.profiles
    set seal_claimed_day = p_day, essence = essence + coalesce(p_essence, 0)
    where id = p_user
      and p_day = public.next_seal_milestone(seal_claimed_day)
      and p_day <= seal_days;
  if not found then
    raise exception 'no_seal';
  end if;
  if p_card is not null then
    insert into public.collection (user_id, card_id) values (p_user, p_card);
  end if;
  if p_essence > 0 then
    insert into public.essence_gains (user_id, amount) values (p_user, p_essence);
  end if;
end;
$$;

-- Pays the weekly bonus: p_amounts[i] to p_users[i]. A player already paid for that week gets
-- nothing more. Returns what everyone received for the week, so that running the recap again
-- shows the amounts really paid.
create function public.grant_weekly_bonus(p_week date, p_users uuid[], p_amounts integer[])
returns table (player uuid, bonus integer)
language sql
set search_path = ''
as $$
  with granted as (
    insert into public.weekly_bonuses (week, user_id, amount)
      select p_week, t.u, t.a from unnest(p_users, p_amounts) as t (u, a)
      on conflict do nothing
      returning user_id, amount
  )
  update public.profiles p set essence = p.essence + g.amount from granted g where p.id = g.user_id;

  select w.user_id, w.amount from public.weekly_bonuses w where w.week = p_week;
$$;

revoke execute on function public.grant_weekly_bonus(date, uuid[], integer[]) from public, anon, authenticated;
grant execute on function public.grant_weekly_bonus(date, uuid[], integer[]) to service_role;
