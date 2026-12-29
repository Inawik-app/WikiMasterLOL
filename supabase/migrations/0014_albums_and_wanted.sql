-- Album seals, wanted notices, and duplicates given to the friend who wants them.
-- Apply once in the Supabase SQL editor, after 0013.

-- --- Album seals ---------------------------------------------------------------

-- Seals won, kept even if cards are given away later. `album` is an id from src/lib/albums.ts,
-- `seal` goes from 0 (Bronze) to 3 (Maître), `paid` is the essence given for it.
create table public.album_seals (
  user_id uuid not null references public.profiles (id) on delete cascade,
  album text not null,
  seal smallint not null check (seal between 0 and 3),
  paid integer not null check (paid >= 0),
  reached_at timestamptz not null default now(),
  primary key (user_id, album, seal)
);
alter table public.album_seals enable row level security; -- no policy: the server only
grant select, insert on public.album_seals to service_role;

-- False until the seals a player had already reached have been written down, unpaid. Players who
-- arrive from now on start with no card, so all their seals are paid.
alter table public.profiles add column albums_ready boolean not null default false;
alter table public.profiles alter column albums_ready set default true;

-- Writes down seals and pays them; one already there is neither written nor paid again.
-- Returns the new ones.
create function public.record_album_seals(p_user uuid, p_albums text[], p_seals integer[], p_amounts integer[])
returns table (album_id text, seal_index integer, amount integer)
language plpgsql
set search_path = ''
as $$
begin
  return query
    with added as (
      insert into public.album_seals (user_id, album, seal, paid)
        select p_user, t.a, t.s, t.p from unnest(p_albums, p_seals, p_amounts) as t (a, s, p)
        on conflict do nothing
        returning album_seals.album, album_seals.seal, album_seals.paid
    ), credited as (
      update public.profiles
        set essence = essence + (select coalesce(sum(added.paid), 0) from added), albums_ready = true
        where id = p_user
    ), logged as (
      insert into public.essence_gains (user_id, amount)
        select p_user, sum(added.paid) from added having sum(added.paid) > 0
    )
    select added.album, added.seal::integer, added.paid from added;
end;
$$;

-- --- Wanted notices --------------------------------------------------------------

-- Up to three cards a player asks their friends for. `found_at` is set the moment the card
-- enters the player's collection, however it got there; the server then announces it and
-- deletes the row.
create table public.wanted (
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id text not null,
  pinned_at timestamptz not null default now(),
  found_at timestamptz,
  primary key (user_id, card_id)
);
create index wanted_card_id_idx on public.wanted (card_id) where found_at is null;
alter table public.wanted enable row level security; -- no policy: the server only
grant select, insert, update, delete on public.wanted to service_role;

-- Fails with already_owned or too_many.
create function public.pin_wanted(p_user uuid, p_card text, p_max integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- The lock makes two quick clicks wait for each other, so the limit holds.
  perform 1 from public.profiles where id = p_user for update;
  if exists (select 1 from public.collection where user_id = p_user and card_id = p_card) then
    raise exception 'already_owned';
  end if;
  if (select count(*) from public.wanted where user_id = p_user and found_at is null and card_id <> p_card) >= p_max then
    raise exception 'too_many';
  end if;
  insert into public.wanted (user_id, card_id) values (p_user, p_card)
    on conflict (user_id, card_id) do update set found_at = null;
end;
$$;

-- A gift moves a row (update), everything else inserts one.
create function public.close_wanted()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.wanted set found_at = now()
    where user_id = new.user_id and card_id = new.card_id and found_at is null;
  return new;
end;
$$;
create trigger on_collection_wanted
  after insert or update of user_id on public.collection
  for each row execute function public.close_wanted();

-- --- Wanted duplicates -------------------------------------------------------------

-- A duplicate just drawn that a friend wants: what it gave its owner ('essence' and how much,
-- 'rank' or 'chroma'), so that this can be taken back if the duplicate is given away.
create table public.duplicate_offers (
  user_id uuid not null references public.profiles (id) on delete cascade,
  card_id text not null,
  outcome text not null check (outcome in ('essence', 'rank', 'chroma')),
  essence integer not null default 0 check (essence >= 0),
  primary key (user_id, card_id)
);
alter table public.duplicate_offers enable row level security; -- no policy: the server only
grant select, insert, update, delete on public.duplicate_offers to service_role;

-- Gives the duplicate and takes back what it had given. The giver keeps their own card.
-- Fails with no_offer, not_friends, not_wanted, already_owned, or spent (the essence, rank or
-- chroma it gave is not there any more).
-- shortcut: the essence stays counted in `essence_gains`, so the weekly recap shows it as earned.
create function public.give_duplicate(p_from uuid, p_to uuid, p_card text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  offer record;
begin
  delete from public.duplicate_offers where user_id = p_from and card_id = p_card returning * into offer;
  if not found then
    raise exception 'no_offer';
  end if;
  if not exists (select 1 from public.friendships where user_id = p_from and friend_id = p_to) then
    raise exception 'not_friends';
  end if;
  if exists (select 1 from public.collection where user_id = p_to and card_id = p_card) then
    raise exception 'already_owned';
  end if;
  if not exists (select 1 from public.wanted where user_id = p_to and card_id = p_card and found_at is null) then
    raise exception 'not_wanted';
  end if;

  if offer.outcome = 'essence' then
    update public.profiles set essence = essence - offer.essence where id = p_from and essence >= offer.essence;
  elsif offer.outcome = 'rank' then
    update public.collection set copies = copies - 1 where user_id = p_from and card_id = p_card and copies > 1;
  else
    update public.collection set chroma_picks = chroma_picks - 1
      where user_id = p_from and card_id = p_card and chroma_picks > 0;
  end if;
  if not found then
    raise exception 'spent';
  end if;

  insert into public.collection (user_id, card_id) values (p_to, p_card);
  insert into public.gifts (from_id, to_id, cards, essence, card_ids) values (p_from, p_to, 1, 0, array[p_card]);
end;
$$;

revoke execute on function public.record_album_seals(uuid, text[], integer[], integer[]) from public, anon, authenticated;
revoke execute on function public.pin_wanted(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.give_duplicate(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.record_album_seals(uuid, text[], integer[], integer[]) to service_role;
grant execute on function public.pin_wanted(uuid, text, integer) to service_role;
grant execute on function public.give_duplicate(uuid, uuid, text) to service_role;
