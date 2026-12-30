"use server";

import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ddLoading, type FaceCard, type Look, thumb } from "@/components/CardFace";
import { type Family, MAX_WANTED, SEALS, sealPay, sealsReached } from "@/lib/albums";
import { boosterStock, drawBooster, ESSENCE, isGodPack } from "@/lib/booster";
import { type BossKey, BOSSES, bossByKey, bossWeek } from "@/lib/boss";
import { blowOf, bossArt, type BossBlow, bossOfWeek, hunters, strikeBoss } from "@/lib/bossfight";
import { type Card, type Chroma, RARITIES, type Rarity } from "@/lib/card";
import { albumById, cardById, cardPool, toFaceCard, toListCard } from "@/lib/catalogue";
import { announceCardRank, announceDiscovery, announceGift, announceGodPack, announceSeal, announceWantedFound } from "@/lib/discord";
import { CHROMA_PRICE, isSecret, nextSealMilestone, PRICE, sealReward, SECRET_RARITIES } from "@/lib/forge";
import { adminClient, currentUser, readAll } from "@/lib/supabase/server";
import { chancePerBooster, oddsText } from "@/lib/luck";
import { duplicateRule, isRanked, RANKS } from "@/lib/upgrades";

// Every action follows the same pattern: find out who is asking, decide here on the server,
// then let one database function record the result in a single transaction.

type Failure<Reason extends string> = { ok: false; reason: Reason | "signed-out" | "unavailable" };

async function session(): Promise<
  { user: { id: string }; admin: SupabaseClient; failure?: undefined } | { failure: "signed-out" | "unavailable" }
> {
  const user = await currentUser();
  if (!user) return { failure: "signed-out" };
  const admin = adminClient();
  if (!admin) return { failure: "unavailable" };
  // At most 120 actions a minute per player: far above normal play, low enough to stop a script.
  // If the counter itself fails, the action goes through.
  const { data: allowed } = await admin.rpc("rate_limit", { p_user: user.id, p_max: 120, p_seconds: 60 });
  if (allowed === false) return { failure: "unavailable" };
  return { user, admin };
}


const ANNOUNCED_CARD_RANK = 7; // Diamant: from there, a ranked skin climbing is worth telling

async function usernameOf(admin: SupabaseClient, userId: string) {
  const { data } = await admin.from("profiles").select("username").eq("id", userId).single();
  return (data?.username as string | undefined) ?? "Un joueur";
}

// Tells the group's Discord about the secret cards this player is the first to own.
// Rare by nature, so the extra requests only run a few times a week.
// `fromBooster`: the cards came out of a booster, so the announcement gives the odds.
async function celebrate(admin: SupabaseClient, userId: string, cardIds: (string | null)[], fromBooster = false) {
  if (!process.env.DISCORD_WEBHOOK_URL) return;
  const secret = cardIds.flatMap((id) => {
    const card = id ? cardById().get(id) : undefined;
    return card && isSecret(card.rarity) ? [card] : [];
  });
  if (!secret.length) return;
  const { data: profile } = await admin.from("profiles").select("username").eq("id", userId).single();
  for (const card of secret) {
    // The first player ever to get it, kept even after the card was given away (migration
    // 0012). Without that table, being its only owner is the best guess.
    const { data: first, error } = await admin.from("discoverers").select("user_id").eq("card_id", card.id).maybeSingle();
    if (error) {
      const { count } = await admin.from("collection").select("*", { count: "exact", head: true }).eq("card_id", card.id);
      if (count !== 1) continue;
    } else if (first?.user_id !== userId) continue;
    const odds = fromBooster
      ? {
          rarity: oddsText(chancePerBooster(card.rarity)),
          card: oddsText(chancePerBooster(card.rarity, cardPool()[card.rarity].length)),
        }
      : undefined;
    await announceDiscovery(profile?.username ?? "Un joueur", card, odds);
  }
}

async function ownedIds(admin: SupabaseClient, userId: string) {
  const rows = await readAll<{ card_id: string }>((from, to) =>
    admin.from("collection").select("card_id").eq("user_id", userId).order("card_id").range(from, to),
  );
  return new Set(rows.map((r) => r.card_id));
}

// A card of this rarity that the player does not own yet, or null when they have them all.
function randomMissing(rarity: Rarity, owned: Set<string>) {
  const missing = cardPool()[rarity].filter((id) => !owned.has(id));
  return missing.length ? missing[Math.floor(Math.random() * missing.length)] : null;
}

type ChromaRow = { card_id: string; chromas: number[]; chroma: number | null; chroma_picks: number };

// Turns every chroma earned by a duplicate into a random one the player does not have yet, and
// wears it. Updates `rows` to match. A failure leaves the pick for the next call.
// shortcut: one request per chroma, normally one or two per booster. Only the first visit of a
// player with old unspent picks makes more; group them in SQL if that ever becomes common.
async function spendPicks(admin: SupabaseClient, userId: string, rows: ChromaRow[]) {
  await Promise.all(
    rows.map(async (row) => {
      while (row.chroma_picks > 0) {
        const locked = (cardById().get(row.card_id)?.chromas ?? []).filter((c) => !row.chromas.includes(c.id));
        if (!locked.length) return;
        const { id } = locked[Math.floor(Math.random() * locked.length)];
        const { error } = await admin.rpc("unlock_chroma", { p_user: userId, p_card: row.card_id, p_chroma: id });
        if (error) return console.error("unlock_chroma failed:", error.code);
        row.chromas = [...row.chromas, id];
        row.chroma = id;
        row.chroma_picks--;
      }
    }),
  );
}

// Takes down the notices of this player whose card has just reached their collection (the
// database marks them), and tells the group. `giver`: the friend who gave the card.
// Returns the ids of the cards found.
async function closeWanted(admin: SupabaseClient, userId: string, giver?: string): Promise<string[]> {
  const { data } = await admin.from("wanted").delete().eq("user_id", userId).not("found_at", "is", null).select("card_id");
  if (!data?.length || !process.env.DISCORD_WEBHOOK_URL) return [];
  const player = await usernameOf(admin, userId);
  for (const { card_id } of data) {
    const card = cardById().get(card_id);
    if (card) await announceWantedFound(player, card, giver);
  }
  return data.map((row) => row.card_id);
}

// An album seal just won: the album, the seal (0 to 3) and the essence it paid.
export type FreshSeal = { album: string; seal: number; amount: number };

// Writes down and pays every album seal reached and not recorded yet. `have` counts the cards
// owned in each album, `seals` the seals won, `fresh` those of this very call.
// The first time, the seals a player already had are recorded without being paid, except those
// owed to `justGot`, the cards of the booster just opened.
// Null when it cannot be done (migration 0014 not applied): albums must not break a booster.
// shortcut: friends could pass the same cards around, each collecting the seals of an album.
// Count only the cards a player drew themselves if the group ever does that.
// Written among a player's seals once those they had already reached in the "theme" albums, added
// after the others, have been written down unpaid.
const THEMES_READY = "themes-ready";

async function settleSeals(admin: SupabaseClient, userId: string, justGot: string[] = []) {
  try {
    const [owned, stored, profile] = await Promise.all([
      ownedIds(admin, userId),
      readAll<{ album: string; seal: number }>((from, to) =>
        admin.from("album_seals").select("album, seal").eq("user_id", userId).order("album").order("seal").range(from, to),
      ),
      admin.from("profiles").select("albums_ready").eq("id", userId).single(),
    ]);
    if (profile.error) throw new Error("could not read the profile");
    const known = new Set(stored.map((row) => `${row.album}/${row.seal}`));
    const record = async (cards: Set<string>, paid: boolean, family?: Family): Promise<FreshSeal[]> => {
      const due: { album: string; seal: number; amount: number }[] = [];
      for (const album of albumById().values()) {
        if (family && album.family !== family) continue;
        const total = album.cards.length;
        const reached = sealsReached(album.cards.filter((c) => cards.has(c.id)).length, total);
        for (let seal = 0; seal < reached; seal++) {
          if (!known.has(`${album.id}/${seal}`)) due.push({ album: album.id, seal, amount: paid ? sealPay(seal, total) : 0 });
        }
      }
      if (paid && !due.length) return [];
      const { data, error } = await admin.rpc("record_album_seals", {
        p_user: userId,
        p_albums: due.map((d) => d.album),
        p_seals: due.map((d) => d.seal),
        p_amounts: due.map((d) => d.amount),
      });
      if (error) throw new Error("could not record the seals");
      for (const d of due) known.add(`${d.album}/${d.seal}`);
      return (data as { album_id: string; seal_index: number; amount: number }[]).map((row) => ({
        album: albumById().get(row.album_id)!.name,
        seal: row.seal_index,
        amount: row.amount,
      }));
    };
    const before = new Set([...owned].filter((id) => !justGot.includes(id)));
    if (!profile.data.albums_ready) await record(before, false);
    if (!known.has(`${THEMES_READY}/0`)) {
      await record(before, false, "theme");
      const { error } = await admin
        .from("album_seals")
        .upsert({ user_id: userId, album: THEMES_READY, seal: 0, paid: 0 }, { ignoreDuplicates: true });
      if (error) throw new Error("could not note the theme albums");
    }
    const fresh = await record(owned, true);
    return { owned, fresh, seals: known };
  } catch (error) {
    console.error("settleSeals failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

type Friend = { id: string; username: string };

// Among cards just drawn, those a friend has put up as wanted, with who wants them. A duplicate is
// written down as an offer with what it gave, so that `giveDuplicate` can take it back.
async function wantedByFriends(admin: SupabaseClient, userId: string, rows: { card: string; outcome: string }[]) {
  const wanted = new Map<string, Friend[]>();
  const { data } = await admin
    .from("wanted")
    .select("user_id, card_id")
    .in("card_id", rows.map((row) => row.card))
    .is("found_at", null)
    .neq("user_id", userId);
  if (!data?.length) return wanted;
  const friends = await friendIds(admin, userId).catch(() => new Set<string>());
  const asked = data.filter((row) => friends.has(row.user_id));
  if (!asked.length) return wanted;
  const offers = rows.filter((row) => row.outcome !== "new" && asked.some((a) => a.card_id === row.card));
  const [{ data: names }, { error }] = await Promise.all([
    admin.from("profiles").select("id, username").in("id", asked.map((a) => a.user_id)),
    offers.length
      ? admin.from("duplicate_offers").upsert(
          offers.map((row) => ({
            user_id: userId,
            card_id: row.card,
            outcome: row.outcome,
            essence: row.outcome === "essence" ? ESSENCE[cardById().get(row.card)!.rarity] : 0,
          })),
        )
      : { error: null },
  ]);
  if (error) return wanted;
  for (const row of asked) {
    const username = names?.find((n) => n.id === row.user_id)?.username ?? "Un ami";
    wanted.set(row.card_id, [...(wanted.get(row.card_id) ?? []), { id: row.user_id, username }]);
  }
  return wanted;
}

// --- Boosters ----------------------------------------------------------------

// `rank` is set when a duplicate raised the rank of a ranked skin, `chroma` when it
// unlocked a chroma; otherwise a duplicate gives `essence`.
// `fav`: a duplicate of a card the player had already marked as a favourite.
// `wantedBy`: a duplicate that friends are looking for; the player gives it or keeps what it gave.
// `chromas`: when the duplicate unlocked a chroma, everything the bench needs to show and change it.
export type OpenedCard = {
  card: FaceCard;
  isNew: boolean;
  essence: number;
  rank?: number;
  chroma?: boolean;
  fav?: boolean;
  wantedBy?: Friend[];
  soughtBy?: string[]; // a new card that friends are looking for: their names
  given?: string; // set by the bench: the friend this duplicate went to
  chromas?: WornChromas;
};
export type WornChromas = { options: Chroma[]; unlocked: number[]; chroma?: number };
// `boss`: what these cards did to the boss of the week, when there was one to strike.
export type BoosterResult = { ok: true; cards: OpenedCard[]; seals: FreshSeal[]; boss: BossBlow | null } | Failure<"empty">;

// Opens one booster. Nothing from the browser decides the content: the cards are drawn here,
// and the database checks the stock and records them in one go.
export async function openBooster(): Promise<BoosterResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };

  const cards = cardById();
  const drawn = drawBooster(cardPool());
  const rules = drawn.map((d) => duplicateRule(cards.get(d.id)!));
  const { data, error } = await s.admin.rpc("open_booster", {
    p_user: s.user.id,
    p_cards: drawn.map((d) => d.id),
    p_essences: drawn.map((d) => ESSENCE[d.rarity]),
    p_modes: rules.map((r) => r.mode),
    p_caps: rules.map((r) => r.cap),
  });
  if (error) {
    if (error.message.includes("no_booster")) return { ok: false, reason: "empty" };
    console.error("open_booster failed:", error.code);
    return { ok: false, reason: "unavailable" };
  }

  const rows = data as { card: string; outcome: "new" | "essence" | "rank" | "chroma"; level: number | null }[];
  // Discord announcements go out after the answer: the player does not wait for them.
  after(async () => {
    if (isGodPack(drawn.map((d) => d.rarity)) && process.env.DISCORD_WEBHOOK_URL) {
      await announceGodPack(await usernameOf(s.admin, s.user.id), drawn.map((d) => cards.get(d.id)!));
    }
    await celebrate(s.admin, s.user.id, rows.filter((row) => row.outcome === "new").map((row) => row.card), true);
    await closeWanted(s.admin, s.user.id);
    const climbed = rows.filter((row) => row.outcome === "rank" && (row.level ?? 0) >= ANNOUNCED_CARD_RANK);
    if (climbed.length && process.env.DISCORD_WEBHOOK_URL) {
      const player = await usernameOf(s.admin, s.user.id);
      for (const row of climbed) await announceCardRank(player, cards.get(row.card)!, RANKS[row.level! - 1]);
    }
  });
  const news = rows.filter((row) => row.outcome === "new").map((row) => row.card);
  const [, { data: owned }, wanted, albums, boss] = await Promise.all([
    // Kept for the weekly recap, which compares each player's draws with the odds.
    s.admin.from("draws").insert(drawn.map((d) => ({ user_id: s.user.id, card_id: d.id, rarity: d.rarity }))),
    // So that the bench shows the right star on a duplicate, and the chroma it unlocked.
    s.admin
      .from("collection")
      .select("card_id, favorite, chromas, chroma, chroma_picks")
      .eq("user_id", s.user.id)
      .in("card_id", rows.map((row) => row.card)),
    wantedByFriends(s.admin, s.user.id, rows),
    news.length ? settleSeals(s.admin, s.user.id, news) : null,
    strikeBoss(s.admin, s.user.id, drawn.map((d) => d.id)),
  ]);
  // A chroma earned by a duplicate a friend wants waits for the player's choice.
  await spendPicks(s.admin, s.user.id, ((owned ?? []) as ChromaRow[]).filter((row) => !wanted.has(row.card_id)));
  return {
    ok: true,
    seals: albums?.fresh ?? [],
    boss,
    cards: rows.map((row) => {
      const card = cards.get(row.card)!;
      return {
        card: toFaceCard(card),
        isNew: row.outcome === "new",
        essence: row.outcome === "essence" ? ESSENCE[card.rarity] : 0,
        rank: row.outcome === "rank" ? (row.level ?? undefined) : undefined,
        chroma: row.outcome === "chroma" || undefined,
        fav: owned?.some((o) => o.card_id === row.card && o.favorite) || undefined,
        wantedBy: row.outcome === "new" ? undefined : wanted.get(row.card),
        soughtBy: row.outcome === "new" ? wanted.get(row.card)?.map((friend) => friend.username) : undefined,
        chromas: (() => {
          const o = owned?.find((x) => x.card_id === row.card);
          return row.outcome === "chroma" && !wanted.has(row.card) && o && card.chromas?.length
            ? { options: card.chromas, unlocked: o.chromas as number[], chroma: (o.chroma as number | null) ?? undefined }
            : undefined;
        })(),
      };
    }),
  };
}

// --- Forge seal --------------------------------------------------------------

export type SealResult = { ok: true; card: FaceCard | null; essence: number } | Failure<"not-ready">;

// Collects the next seal reward: a card of the promised rarity that the player does not own.
export async function claimSeal(): Promise<SealResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };

  const { data: profile } = await s.admin.from("profiles").select("seal_days, seal_claimed_day").eq("id", s.user.id).single();
  if (!profile) return { ok: false, reason: "unavailable" };
  const day = nextSealMilestone(profile.seal_claimed_day);
  if (day > profile.seal_days) return { ok: false, reason: "not-ready" };

  const rarity = sealReward(day);
  const cardId = randomMissing(rarity, await ownedIds(s.admin, s.user.id));
  // Nothing left to give in this rarity: the reward is paid in essence, at the price of a forge.
  const essence = cardId ? 0 : PRICE[rarity];
  const { error } = await s.admin.rpc("claim_seal", { p_user: s.user.id, p_day: day, p_card: cardId, p_essence: essence });
  if (error) {
    if (error.message.includes("no_seal")) return { ok: false, reason: "not-ready" };
    console.error("claim_seal failed:", error.code);
    return { ok: false, reason: "unavailable" };
  }
  after(async () => {
    await celebrate(s.admin, s.user.id, [cardId]);
    await closeWanted(s.admin, s.user.id);
    if (process.env.DISCORD_WEBHOOK_URL) {
      await announceSeal(await usernameOf(s.admin, s.user.id), day, cardId ? cardById().get(cardId)! : null);
    }
  });
  return { ok: true, card: cardId ? toFaceCard(cardById().get(cardId)!) : null, essence };
}

// --- Spending essence ----------------------------------------------------------

export type PurchaseResult = { ok: true; card: FaceCard } | Failure<"not-enough" | "owned" | "not-for-sale" | "complete">;

async function pay(admin: SupabaseClient, userId: string, cardId: string, rarity: Rarity): Promise<PurchaseResult> {
  const { error } = await admin.rpc("spend_essence", { p_user: userId, p_card: cardId, p_price: PRICE[rarity] });
  if (error) {
    if (error.message.includes("not_enough_essence")) return { ok: false, reason: "not-enough" };
    if (error.code === "23505") return { ok: false, reason: "owned" }; // unique violation
    console.error("spend_essence failed:", error.code);
    return { ok: false, reason: "unavailable" };
  }
  after(async () => {
    await celebrate(admin, userId, [cardId]);
    await closeWanted(admin, userId);
  });
  return { ok: true, card: toFaceCard(cardById().get(cardId)!) };
}

// Below legendary: buy the exact card.
export async function buyCard(cardId: string): Promise<PurchaseResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const card = cardById().get(cardId);
  if (!card || isSecret(card.rarity)) return { ok: false, reason: "not-for-sale" };
  return pay(s.admin, s.user.id, card.id, card.rarity);
}

// From legendary up: forge a random card of the rarity, always one the player does not own.
export async function forgeCard(rarity: Rarity): Promise<PurchaseResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  if (!SECRET_RARITIES.includes(rarity)) return { ok: false, reason: "not-for-sale" };
  const cardId = randomMissing(rarity, await ownedIds(s.admin, s.user.id));
  if (!cardId) return { ok: false, reason: "complete" };
  return pay(s.admin, s.user.id, cardId, rarity);
}

type OwnedRow = ChromaRow & { first_obtained_at: string; favorite: boolean; copies: number };

// --- Collection ----------------------------------------------------------------

export type Revealed = { card: FaceCard; by: string };
// A card owned: when it was first obtained, whether it is a favourite, and its upgrades.
// `rank` only exists on ranked skins. `options` lists the chromas of a skin that has some;
// `unlocked` are the ones the player owns, `chroma` the one worn.
export type Owned = {
  id: string;
  at: string;
  fav: boolean;
  rank?: number;
  options?: Chroma[];
  unlocked?: number[];
  chroma?: number;
};
export type CollectionState = {
  owned: Owned[];
  // Secret cards the group has found, with the name of the first player who got each.
  revealed: Revealed[];
  // On a collection page: the cards owned below legendary (the rarer ones are in `revealed`).
  cards?: FaceCard[];
  // Every card at least one player of the group owns.
  discovered: string[];
  essence: number;
  // The cards this player has put up as wanted. Null when notices are not available.
  wanted: string[] | null;
};

// What this player may see. Secret cards nobody has found are not sent at all, so they cannot
// be read from the page; the browser only knows how many remain in each rarity.
// With `friendId`, `owned` is that friend's collection instead of the player's own.
// `withCards` adds the owned cards themselves, for the pages that do not ship the catalogue.
export async function collectionState(friendId?: string, withCards = false): Promise<CollectionState | null> {
  const s = await session();
  if (s.failure) return null;
  if (friendId && !(await friendIds(s.admin, s.user.id)).has(friendId)) return null;
  const [owned, discoveries, profile, wanted] = await Promise.all([
    readAll<OwnedRow>((from, to) =>
      s.admin
        .from("collection")
        .select("card_id, first_obtained_at, favorite, copies, chromas, chroma, chroma_picks")
        .eq("user_id", friendId ?? s.user.id)
        .order("card_id")
        .range(from, to),
    ),
    // ponytail: reads every discovery, then keeps the secret rarities. Fine for a group of
    // friends (at most one row per card); filter in SQL if the table grows large.
    readAll<{ card_id: string; username: string }>((from, to) =>
      s.admin.from("discoveries").select("card_id, username").order("card_id").range(from, to),
    ),
    s.admin.from("profiles").select("essence").eq("id", s.user.id).single(),
    s.admin.from("wanted").select("card_id").eq("user_id", s.user.id).is("found_at", null),
  ]);
  // Chromas earned before they were drawn at random are drawn now.
  if (!friendId) await spendPicks(s.admin, s.user.id, owned);
  const cards = cardById();
  const found = new Set(discoveries.map((d) => d.card_id));
  const revealed: Revealed[] = [];
  for (const d of discoveries) {
    const card = cards.get(d.card_id);
    if (card && isSecret(card.rarity)) revealed.push({ card: toListCard(card), by: d.username });
  }
  return {
    owned: owned.map((row) => {
      const card = cards.get(row.card_id);
      const ranked = card && isRanked(card);
      // A ranked skin climbs ranks instead of unlocking chromas.
      const options = !ranked && card?.chromas?.length ? card.chromas : undefined;
      return {
        id: row.card_id,
        at: row.first_obtained_at,
        fav: row.favorite,
        rank: ranked ? row.copies : undefined,
        options,
        unlocked: options && row.chromas,
        chroma: (options && row.chroma) ?? undefined,
      };
    }),
    revealed,
    cards: withCards
      ? owned.flatMap((row) => {
          const card = cards.get(row.card_id);
          return card && !isSecret(card.rarity) ? [toListCard(card)] : [];
        })
      : undefined,     discovered: discoveries.map((d) => d.card_id),
    essence: profile.data?.essence ?? 0,
    // A notice for a card nobody has found must not say here which card it is.
    wanted: wanted.data?.map((row) => row.card_id as string).filter((id) => found.has(id) || !isSecret(cards.get(id)?.rarity ?? "common")) ?? null,
  };
}

// Wears a chroma on one of the player's skins: one already unlocked, or null to go back to the original look.
export async function pickChroma(cardId: string, chromaId: number | null): Promise<{ ok: boolean }> {
  const s = await session();
  if (s.failure || typeof cardId !== "string") return { ok: false };
  const mine = s.admin.from("collection");
  if (chromaId === null) {
    const { error } = await mine.update({ chroma: null }).eq("user_id", s.user.id).eq("card_id", cardId);
    return { ok: !error };
  }
  // The filter on `chromas` makes this a no-op for a chroma that is still locked.
  const { data: worn, error } = await mine
    .update({ chroma: chromaId })
    .eq("user_id", s.user.id)
    .eq("card_id", cardId)
    .contains("chromas", [chromaId])
    .select("card_id");
  return { ok: !error && worn.length > 0 };
}

// Buys a chroma with essence, for a skin the player owns, and wears it.
export async function buyChroma(cardId: string, chromaId: number): Promise<{ ok: true } | Failure<"not-enough" | "not-for-sale">> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const card = typeof cardId === "string" ? cardById().get(cardId) : undefined;
  // Ranked skins climb ranks instead; and the chroma must be one of this skin's.
  if (!card || isRanked(card) || !card.chromas?.some((c) => c.id === chromaId)) return { ok: false, reason: "not-for-sale" };
  const { error } = await s.admin.rpc("buy_chroma", {
    p_user: s.user.id,
    p_card: cardId,
    p_chroma: chromaId,
    p_price: CHROMA_PRICE[card.rarity],
  });
  if (!error) return { ok: true };
  if (error.message.includes("not_enough_essence")) return { ok: false, reason: "not-enough" };
  if (error.message.includes("no_chroma")) return { ok: false, reason: "not-for-sale" };
  console.error("buy_chroma failed:", error.code);
  return { ok: false, reason: "unavailable" };
}

// Marks or unmarks one of the player's own cards as a favourite.
export async function setFavorite(cardId: string, favorite: boolean): Promise<{ ok: boolean }> {
  const s = await session();
  if (s.failure || typeof cardId !== "string") return { ok: false };
  const { error } = await s.admin
    .from("collection")
    .update({ favorite: favorite === true })
    .eq("user_id", s.user.id)
    .eq("card_id", cardId);
  if (error) console.error("setFavorite failed:", error.code);
  return { ok: !error };
}

// The full card, with its texts, when it is opened. A secret card is only given once a player
// has found it.
export async function cardDetail(cardId: string): Promise<FaceCard | null> {
  const card = typeof cardId === "string" ? cardById().get(cardId) : undefined;
  if (!card) return null;
  if (isSecret(card.rarity)) {
    const s = await session();
    if (s.failure) return null;
    const { data } = await s.admin.from("discoveries").select("card_id").eq("card_id", cardId).limit(1);
    if (!data?.length) return null;
  }
  return toFaceCard(card);
}

// --- Friends -------------------------------------------------------------------

export type Player = { id: string; username: string; avatar: string | null };
export type FriendsState = { friends: (Player & { cards: number })[]; others: Player[] };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function friendIds(admin: SupabaseClient, userId: string) {
  const { data, error } = await admin.from("friendships").select("friend_id").eq("user_id", userId);
  if (error) throw new Error("could not read the friends");
  return new Set(data.map((row) => row.friend_id as string));
}

// The player's friends with the size of their collection, and everyone else who plays.
// ponytail: lists every player of the game, fine for a group of friends. Add a search by
// name if the list ever gets long.
export async function friendsState(): Promise<FriendsState | null> {
  const s = await session();
  if (s.failure) return null;
  const [ids, profiles] = await Promise.all([
    friendIds(s.admin, s.user.id),
    s.admin.from("profiles").select("id, username, avatar_url").neq("id", s.user.id).order("username"),
  ]);
  if (profiles.error) throw new Error("could not read the players");
  const players: Player[] = profiles.data.map((p) => ({ id: p.id, username: p.username, avatar: p.avatar_url }));
  const friends = await Promise.all(
    players
      .filter((p) => ids.has(p.id))
      .map(async (p) => {
        const { count } = await s.admin.from("collection").select("*", { count: "exact", head: true }).eq("user_id", p.id);
        return { ...p, cards: count ?? 0 };
      }),
  );
  return { friends, others: players.filter((p) => !ids.has(p.id)) };
}

// Friendship needs no approval and goes both ways: both rows are written in one statement.
export async function addFriend(friendId: string): Promise<{ ok: boolean }> {
  const s = await session();
  if (s.failure || !UUID.test(friendId) || friendId === s.user.id) return { ok: false };
  const { error } = await s.admin.from("friendships").upsert([
    { user_id: s.user.id, friend_id: friendId },
    { user_id: friendId, friend_id: s.user.id },
  ]);
  if (error) console.error("addFriend failed:", error.code); // an unknown id breaks the foreign key
  return { ok: !error };
}

export async function removeFriend(friendId: string): Promise<{ ok: boolean }> {
  const s = await session();
  // The id goes into a filter written as text: nothing but a real id may pass.
  if (s.failure || !UUID.test(friendId)) return { ok: false };
  const { error } = await s.admin
    .from("friendships")
    .delete()
    .or(`and(user_id.eq.${s.user.id},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${s.user.id})`);
  if (error) console.error("removeFriend failed:", error.code);
  return { ok: !error };
}

export type GiftResult = { ok: true } | Failure<"not-friends" | "not-enough" | "already-owned" | "not-owned" | "empty">;

// Gives cards and essence to a friend. The database moves everything or nothing.
export async function giveToFriend(friendId: string, cardIds: string[], essence: number): Promise<GiftResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const cards = Array.isArray(cardIds) ? [...new Set(cardIds.filter((id) => typeof id === "string"))] : [];
  const amount = Number.isInteger(essence) && essence > 0 ? essence : 0;
  if (!UUID.test(friendId) || (!cards.length && !amount)) return { ok: false, reason: "empty" };

  const { error } = await s.admin.rpc("give", { p_from: s.user.id, p_to: friendId, p_cards: cards, p_essence: amount });
  if (error) {
    for (const [message, reason] of [
      ["not_friends", "not-friends"],
      ["not_enough_essence", "not-enough"],
      ["already_owned", "already-owned"],
      ["not_owned", "not-owned"],
    ] as const) {
      if (error.message.includes(message)) return { ok: false, reason };
    }
    console.error("give failed:", error.code);
    return { ok: false, reason: "unavailable" };
  }
  const { data: names } = await s.admin.from("profiles").select("id, username").in("id", [s.user.id, friendId]);
  const name = (id: string) => names?.find((p) => p.id === id)?.username ?? "Un joueur";
  // For the weekly recap and the notice shown to the receiver. Not vital either.
  await s.admin
    .from("gifts")
    .insert({ from_id: s.user.id, to_id: friendId, cards: cards.length, essence: amount, card_ids: cards });
  after(async () => {
    // A wanted card has its own, bigger message: the plain one only tells the rest of the gift.
    const found = await closeWanted(s.admin, friendId, name(s.user.id));
    const rest = cards.filter((id) => !found.includes(id)).length;
    if (rest || amount) await announceGift(name(s.user.id), name(friendId), rest, amount);
  });
  return { ok: true };
}

export type ReceivedGift = { from: string; cards: FaceCard[]; essence: number; at: string };

// The gifts this player has received and not yet acknowledged, oldest first.
export async function pendingGifts(): Promise<ReceivedGift[]> {
  const s = await session();
  if (s.failure) return [];
  const { data: gifts } = await s.admin
    .from("gifts")
    .select("from_id, card_ids, essence, given_at")
    .eq("to_id", s.user.id)
    .eq("seen", false)
    .order("given_at");
  if (!gifts?.length) return [];
  const { data: givers } = await s.admin.from("profiles").select("id, username").in("id", [...new Set(gifts.map((g) => g.from_id))]);
  const cards = cardById();
  return gifts.map((gift) => ({
    from: givers?.find((p) => p.id === gift.from_id)?.username ?? "Un joueur",
    cards: (gift.card_ids as string[]).flatMap((id) => {
      const card = cards.get(id);
      return card ? [toListCard(card)] : [];
    }),
    essence: gift.essence,
    at: gift.given_at,
  }));
}

// Marks as seen the gifts received up to `until` (the date of the last one shown).
export async function dismissGifts(until: string): Promise<void> {
  const s = await session();
  if (s.failure || typeof until !== "string" || Number.isNaN(Date.parse(until))) return;
  await s.admin.from("gifts").update({ seen: true }).eq("to_id", s.user.id).lte("given_at", until);
}

export type OpenedBooster = { at: string; cards: { name: string; rarity: Rarity }[] };

// The boosters this player opened lately, newest first, from the draw log (kept two months).
export async function boosterHistory(): Promise<OpenedBooster[] | null> {
  const s = await session();
  if (s.failure) return null;
  const { data, error } = await s.admin
    .from("draws")
    .select("card_id, rarity, drawn_at")
    .eq("user_id", s.user.id)
    .order("drawn_at", { ascending: false })
    .limit(1000); // 200 boosters
  if (error) return null;
  const cards = cardById();
  // The five cards of a booster are written together, with the same time.
  const boosters: OpenedBooster[] = [];
  for (const row of data) {
    if (boosters.at(-1)?.at !== row.drawn_at) boosters.push({ at: row.drawn_at, cards: [] });
    boosters.at(-1)!.cards.push({ name: cards.get(row.card_id)?.name ?? "Carte retirée", rarity: row.rarity });
  }
  // Least rare first, as on the bench.
  for (const booster of boosters) booster.cards.sort((x, y) => RARITIES.indexOf(x.rarity) - RARITIES.indexOf(y.rarity));
  return boosters;
}

// --- Albums --------------------------------------------------------------------

export type Cover = Pick<FaceCard, "image" | "dd" | "icon">;
export type AlbumSummary = {
  id: string;
  family: Family;
  name: string;
  have: number;
  total: number;
  seals: number; // how many are won, 0 to 4
  cover?: Cover;
};
// A secret card nobody has found, told only by its rarity and its place in an album.
export type HiddenCard = { rarity: Rarity; album: { id: string; name: string }; slot: number };
export type WantedCard = ({ card: FaceCard; hidden?: undefined } | { card?: undefined; hidden: HiddenCard }) & { pinnedAt: string };
export type FriendWanted = ({ card: FaceCard; hidden?: undefined } | { card?: undefined; hidden: HiddenCard }) & { friend: Friend; have: boolean };
export type AlbumsState = {
  albums: AlbumSummary[];
  fresh: FreshSeal[];
  essence: number;
  // Null when notices are not available: the page then leaves them out.
  wanted: { mine: WantedCard[]; friends: FriendWanted[] } | null;
};

// The art of an album: its champion or its team, else the rarest card the player owns in it,
// else a card everybody may see.
function coverOf(cards: Card[], owned: Set<string>): Cover | undefined {
  const open = cards.filter((c) => owned.has(c.id) || !isSecret(c.rarity));
  const rarest = (list: Card[]) =>
    list.reduce<Card | undefined>((a, b) => (a && RARITIES.indexOf(a.rarity) >= RARITIES.indexOf(b.rarity) ? a : b), undefined);
  const card =
    open.find((c) => c.type === "champion" || c.type === "team") ??
    rarest(open.filter((c) => owned.has(c.id) && !c.icon)) ??
    open.find((c) => !c.icon) ??
    open[0];
  return card && { image: card.image, dd: card.dd, icon: card.icon };
}

// Every album with the player's progress, the seals just won, and the wanted notices.
export async function albumsState(): Promise<AlbumsState | "unavailable" | null> {
  const s = await session();
  if (s.failure) return s.failure === "signed-out" ? null : "unavailable";
  const settled = await settleSeals(s.admin, s.user.id);
  const owned = settled?.owned ?? (await ownedIds(s.admin, s.user.id));
  const albums = [...albumById().values()].map((album): AlbumSummary => {
    const have = album.cards.filter((c) => owned.has(c.id)).length;
    const total = album.cards.length;
    // A seal won stays won, even if a card was given away or the album grew since.
    const seals = settled
      ? SEALS.filter((_, seal) => settled.seals.has(`${album.id}/${seal}`)).length
      : sealsReached(have, total);
    return { id: album.id, family: album.family, name: album.name, have, total, seals, cover: coverOf(album.cards, owned) };
  });
  // Read once the seals are paid.
  const [wanted, profile] = await Promise.all([
    wantedBoard(s.admin, s.user.id, owned),
    s.admin.from("profiles").select("essence").eq("id", s.user.id).single(),
  ]);
  return { albums, fresh: settled?.fresh ?? [], essence: profile.data?.essence ?? 0, wanted };
}

async function wantedBoard(admin: SupabaseClient, userId: string, owned: Set<string>): Promise<AlbumsState["wanted"]> {
  const friends = await friendIds(admin, userId);
  const [{ data, error }, { data: names }] = await Promise.all([
    admin
      .from("wanted")
      .select("user_id, card_id, pinned_at")
      .in("user_id", [userId, ...friends])
      .is("found_at", null)
      .order("pinned_at"),
    admin.from("profiles").select("id, username").in("id", [...friends]),
  ]);
  if (error) return null;
  const secret = data.map((row) => row.card_id as string).filter((id) => isSecret(cardById().get(id)?.rarity ?? "common"));
  const { data: discovered } = secret.length ? await admin.from("discoveries").select("card_id").in("card_id", secret) : { data: [] };
  const found = new Set(discovered?.map((row) => row.card_id));
  const board: NonNullable<AlbumsState["wanted"]> = { mine: [], friends: [] };
  for (const row of data) {
    const card = cardById().get(row.card_id);
    if (!card) continue; // left the catalogue since
    const shown = isSecret(card.rarity) && !found.has(card.id) ? hide(card) : { card: toListCard(card) };
    if (!shown) continue;
    if (row.user_id === userId) board.mine.push({ ...shown, pinnedAt: row.pinned_at });
    else {
      const username = names?.find((n) => n.id === row.user_id)?.username ?? "Un ami";
      board.friends.push({ ...shown, friend: { id: row.user_id, username }, have: owned.has(card.id) });
    }
  }
  return board;
}

// What may be told of a secret card nobody has found. Null when it is in no album any more.
function hide(card: Card): { hidden: HiddenCard } | null {
  for (const { id, name, cards } of albumById().values()) {
    const slot = cards.findIndex((c) => c.id === card.id);
    if (slot >= 0) return { hidden: { rarity: card.rarity, album: { id, name }, slot } };
  }
  return null;
}

// One place of an album: a card, or a secret one nobody has found, of which only the rarity is
// told. `slot` is then what the browser names it by, `wanted` whether the player has a notice up.
export type AlbumSlot = { card: FaceCard; owned: boolean; look?: Look } | { card?: undefined; rarity: Rarity; slot: number; wanted: boolean };

export async function albumCards(albumId: string): Promise<AlbumSlot[] | null> {
  const s = await session();
  const album = typeof albumId === "string" ? albumById().get(albumId) : undefined;
  if (s.failure || !album) return null;
  type Row = { card_id: string; copies: number; chroma: number | null };
  // The ids travel in the address of the request: a hundred at a time keeps it short.
  const ids = album.cards.map((c) => c.id);
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
  const secret = album.cards.filter((c) => isSecret(c.rarity)).map((c) => c.id);
  const [mine, found, notices] = await Promise.all([
    Promise.all(
      parts.map((part) => s.admin.from("collection").select("card_id, copies, chroma").eq("user_id", s.user.id).in("card_id", part)),
    ),
    s.admin.from("discoveries").select("card_id").in("card_id", secret),
    s.admin.from("wanted").select("card_id").eq("user_id", s.user.id).is("found_at", null),
  ]);
  if (found.error || mine.some((m) => m.error)) return null;
  const rows = new Map(mine.flatMap((m) => m.data as Row[]).map((row) => [row.card_id, row]));
  const known = new Set(found.data.map((row) => row.card_id));
  const sought = new Set(notices.data?.map((row) => row.card_id));
  return album.cards.map((card, slot) => {
    const row = rows.get(card.id);
    if (!row && isSecret(card.rarity) && !known.has(card.id)) return { rarity: card.rarity, slot, wanted: sought.has(card.id) };
    const look = row && {
      rank: isRanked(card) ? row.copies : undefined,
      colors: isRanked(card) ? undefined : card.chromas?.find((c) => c.id === row.chroma)?.colors,
    };
    return { card: toListCard(card), owned: Boolean(row), look };
  });
}

// --- Wanted notices --------------------------------------------------------------

export type WantedResult = { ok: true } | Failure<"too-many" | "owned" | "undiscovered">;

// Puts a card up as wanted, or takes the notice down. A secret card nobody has found goes
// through `setWantedSlot`: this one must not confirm an id that was guessed.
export async function setWanted(cardId: string, wanted: boolean): Promise<WantedResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const card = typeof cardId === "string" ? cardById().get(cardId) : undefined;
  if (!card) return { ok: false, reason: "undiscovered" };
  if (wanted === true && isSecret(card.rarity)) {
    const { data: found } = await s.admin.from("discoveries").select("card_id").eq("card_id", card.id).limit(1);
    if (!found?.length) return { ok: false, reason: "undiscovered" };
  }
  return pinWanted(s.admin, s.user.id, card.id, wanted === true);
}

// The same for a card the player only knows by its place in an album. The answer says nothing
// of which card it is.
export async function setWantedSlot(albumId: string, slot: number, wanted: boolean): Promise<WantedResult> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const card = typeof albumId === "string" && Number.isSafeInteger(slot) ? albumById().get(albumId)?.cards[slot] : undefined;
  if (!card) return { ok: false, reason: "unavailable" };
  return pinWanted(s.admin, s.user.id, card.id, wanted === true);
}

async function pinWanted(admin: SupabaseClient, userId: string, cardId: string, wanted: boolean): Promise<WantedResult> {
  if (!wanted) {
    const { error } = await admin.from("wanted").delete().eq("user_id", userId).eq("card_id", cardId);
    return error ? { ok: false, reason: "unavailable" } : { ok: true };
  }
  const { error } = await admin.rpc("pin_wanted", { p_user: userId, p_card: cardId, p_max: MAX_WANTED });
  if (!error) return { ok: true };
  if (error.message.includes("too_many")) return { ok: false, reason: "too-many" };
  if (error.message.includes("already_owned")) return { ok: false, reason: "owned" };
  console.error("pin_wanted failed:", error.code);
  return { ok: false, reason: "unavailable" };
}

// Gives a friend the duplicate just drawn that they want. What it had given is taken back; the
// player keeps their own card.
export async function giveDuplicate(cardId: string, friendId: string): Promise<{ ok: true } | Failure<"gone">> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  if (typeof cardId !== "string" || typeof friendId !== "string" || !UUID.test(friendId)) return { ok: false, reason: "gone" };
  const { error } = await s.admin.rpc("give_duplicate", { p_from: s.user.id, p_to: friendId, p_card: cardId });
  if (error) {
    if (/no_offer|not_friends|not_wanted|already_owned|spent/.test(error.message)) return { ok: false, reason: "gone" };
    console.error("give_duplicate failed:", error.code);
    return { ok: false, reason: "unavailable" };
  }
  after(async () => closeWanted(s.admin, friendId, await usernameOf(s.admin, s.user.id)));
  return { ok: true };
}

// Keeps what a wanted duplicate gave. When it was a chroma, it is drawn now and returned.
export async function keepDuplicate(cardId: string): Promise<{ chromas?: WornChromas }> {
  const s = await session();
  const card = typeof cardId === "string" ? cardById().get(cardId) : undefined;
  if (s.failure || !card) return {};
  await s.admin.from("duplicate_offers").delete().eq("user_id", s.user.id).eq("card_id", cardId);
  const { data } = await s.admin
    .from("collection")
    .select("card_id, chromas, chroma, chroma_picks")
    .eq("user_id", s.user.id)
    .eq("card_id", cardId);
  const rows = (data ?? []) as ChromaRow[];
  if (!card.chromas?.length || !rows[0]?.chroma_picks) return {};
  await spendPicks(s.admin, s.user.id, rows);
  return { chromas: { options: card.chromas, unlocked: rows[0].chromas, chroma: rows[0].chroma ?? undefined } };
}

// --- Boss of the week ------------------------------------------------------------

export type Trophy = { boss: BossKey; name: string; art: string; focus: string; gold: boolean; at: string; times: number };
export type BossState = {
  // The boss of this week. Null when nobody woke it before the end of the week.
  boss: {
    key: BossKey;
    week: string;
    art: string;
    hp: number;
    max: number;
    beatenAt: string | null;
    lastHit: string | null;
    fled: boolean;
    goldUntil: string;
    end: string;
  } | null;
  next: { name: string; at: string };
  hunters: { name: string; damage: number; me: boolean }[];
  // The boosters this player opened since they last watched: their cards are thrown at the boss
  // when the page opens. `damage` is what they really took off, `last` what to acknowledge.
  queue: { boosters: number; damage: number; last: number; cards: { image: string; backup?: string; damage: number }[] } | null;
  // A victory this player has not watched yet, maybe of an earlier week.
  // `lastHit` is null when the last blow was their own, `best` when nobody dealt more damage.
  victory: (Trophy & { week: string; lastHit: string | null; damage: number; best: boolean }) | null;
  trophies: Trophy[];
  boosters: number;
};

export async function bossState(): Promise<BossState | "unavailable" | null> {
  const s = await session();
  if (s.failure) return s.failure === "signed-out" ? null : "unavailable";
  const now = new Date();
  const calendar = bossWeek(now);
  try {
    const row = await bossOfWeek(s.admin, now);
    const [ranking, mine, beaten, won, profile] = await Promise.all([
      row ? hunters(s.admin, row.week) : [],
      s.admin
        .from("boss_hits")
        .select("id, cards, damage")
        .eq("user_id", s.user.id)
        .eq("week", calendar.week)
        .eq("seen", false)
        .order("id"),
      s.admin.from("bosses").select("week, boss, beaten_at, last_hit").not("beaten_at", "is", null).order("week"),
      s.admin.from("trophies").select("week, gold, seen").eq("user_id", s.user.id).order("week"),
      s.admin.from("profiles").select("booster_anchor").eq("id", s.user.id).single(),
    ]);
    // Without migration 0015 there is no table to read.
    if (mine.error || beaten.error || won.error || profile.error) return "unavailable";

    // One trophy per boss: the golden one if there is one, with how many times it fell.
    const trophies = new Map<BossKey, Trophy>();
    let unseen: { week: string; trophy: Trophy; lastHit: string | null } | undefined;
    for (const { week, gold, seen } of won.data as { week: string; gold: boolean; seen: boolean }[]) {
      const fight = beaten.data.find((b) => b.week === week);
      const boss = bossByKey(fight?.boss);
      if (!fight || !boss) continue;
      const trophy: Trophy = { boss: boss.key, name: boss.name, art: bossArt(boss), focus: boss.focus, gold, at: fight.beaten_at, times: 1 };
      const before = trophies.get(boss.key);
      const best = before && (before.gold || !gold) ? before : trophy;
      trophies.set(boss.key, { ...best, times: (before?.times ?? 0) + 1 });
      if (!seen) unseen = { week, trophy, lastHit: fight.last_hit };
    }

    let victory: BossState["victory"] = null;
    if (unseen) {
      const { week, trophy, lastHit } = unseen;
      const then = week === row?.week ? ranking : await hunters(s.admin, week);
      victory = {
        ...trophy,
        week,
        lastHit: lastHit === s.user.id ? null : (then.find((h) => h.id === lastHit)?.name ?? "Un joueur"),
        damage: then.find((h) => h.id === s.user.id)?.damage ?? 0,
        best: then[0]?.id === s.user.id,
      };
    }

    const hits = mine.data as { id: number; cards: string[]; damage: number }[];
    const boss = row && bossByKey(row.boss);
    return {
      boss: boss
        ? {
            key: boss.key,
            week: row.week,
            art: bossArt(boss),
            hp: row.hp,
            max: row.max_hp,
            beatenAt: row.beaten_at,
            lastHit: ranking.find((h) => h.id === row.last_hit)?.name ?? null,
            fled: row.hp > 0 && now >= calendar.end,
            goldUntil: calendar.goldUntil.toISOString(),
            end: calendar.end.toISOString(),
          }
        : null,
      next: { name: bossWeek(calendar.next).boss.name, at: calendar.next.toISOString() },
      hunters: ranking.map(({ id, name, damage }) => ({ name, damage, me: id === s.user.id })),
      queue:
        boss && hits.length
          ? {
              boosters: hits.length,
              damage: hits.reduce((sum, hit) => sum + hit.damage, 0),
              last: hits[hits.length - 1].id,
              cards: hits.flatMap((hit) =>
                hit.cards.map((id) => {
                  const card = cardById().get(id);
                  const own = card ? thumb(card.image, 480) : "";
                  const riot = card && ddLoading(card);
                  return { image: riot ?? own, backup: riot && own, damage: blowOf(boss, id) };
                }),
              ),
            }
          : null,
      victory,
      trophies: BOSSES.flatMap((b) => trophies.get(b.key) ?? []),
      boosters: boosterStock(new Date(profile.data.booster_anchor), now).available,
    };
  } catch (error) {
    console.error("bossState failed:", error instanceof Error ? error.message : error);
    return "unavailable";
  }
}

// The player has watched their cards strike, up to this blow.
export async function sawHits(last: number): Promise<void> {
  const s = await session();
  if (s.failure || !Number.isSafeInteger(last)) return;
  await s.admin.from("boss_hits").update({ seen: true }).eq("user_id", s.user.id).eq("seen", false).lte("id", last);
}

// The player has watched the victories up to this week ("2026-12-28").
export async function sawVictory(week: string): Promise<void> {
  const s = await session();
  if (s.failure || typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return;
  await s.admin.from("trophies").update({ seen: true }).eq("user_id", s.user.id).eq("seen", false).lte("week", week);
}

// --- Account -------------------------------------------------------------------

// Erases the player for good. Deleting the sign-in account removes the profile, and with it
// the collection and the friendships (cascading foreign keys).
export async function deleteAccount(): Promise<{ ok: true } | { ok: false; reason: "signed-out" | "unavailable" }> {
  const s = await session();
  if (s.failure) return { ok: false, reason: s.failure };
  const { error } = await s.admin.auth.admin.deleteUser(s.user.id);
  if (error) console.error("deleteAccount failed:", error.code);
  return error ? { ok: false, reason: "unavailable" } : { ok: true };
}

// The server's clock. The booster stock is counted from it, not from the player's device:
// a device a few seconds late showed one booster fewer right after opening one.
export async function serverTime() {
  return Date.now();
}
