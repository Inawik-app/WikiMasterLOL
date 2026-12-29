import type { SupabaseClient } from "@supabase/supabase-js";
import { BOOSTER_SIZE, isGodPack } from "./booster";
import { bossByKey, bossWeek } from "./boss";
import { type Card, RARITIES, RARITY_LABEL, type Rarity } from "./card";
import { cardById } from "./catalogue";
import { COLOR, type Embed, remoteImage } from "./discord";
import { essences, isSecret } from "./forge";
import { playerRank } from "./level";
import { chanceOfAsGood, oddsText, weeklyBonus } from "./luck";
import { readAll } from "./supabase/server";

// Server only. What happened in the group over the last seven days, as Discord embeds: one
// short block per player, luckiest first, and a frame of its own for each god pack.

const RANK_EMOJI = ["⚙️", "🥉", "🥈", "🥇", "💠", "🟢", "💎", "🔮", "🔥", "👑"];
// One icon per rarity, close to its colour on the site. The footer of the recap explains them.
const RARITY_EMOJI: Record<Rarity, string> = {
  common: "⚪",
  uncommon: "🟢",
  rare: "🔵",
  epic: "🟣",
  legendary: "🟠",
  mythic: "🌸",
  ultimate: "🌟",
  transcendent: "🌌",
};
const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
// Fewer boosters than this says nothing about luck.
const MIN_BOOSTERS = 5;
// shortcut: Discord allows 25 fields and 6,000 characters per message. Past 15 active players
// the last ones are left out; send a second message if the group ever gets there.
const MAX_PLAYERS = 15;
const count = new Intl.NumberFormat("fr-FR");
const plural = (n: number, one: string, many: string) => `${count.format(n)} ${n > 1 ? many : one}`;
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
const rarest = (a: Rarity, b: Rarity) => RARITIES.indexOf(b) - RARITIES.indexOf(a);

// A table added by a later migration may not exist yet: the recap then goes without it.
const orNull = <Row>(rows: Promise<Row[]>) => rows.catch(() => null);

// The Monday of the week, as "2026-12-28": what the bonus of a week is recorded under.
function mondayOf(now: Date) {
  return new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}

// `preview` only reads: no bonus is paid and nothing is purged.
export async function weeklyRecap(admin: SupabaseClient, preview = false, now = new Date()): Promise<Embed[]> {
  const since = new Date(now.getTime() - WEEK).toISOString();
  const [{ data: profiles }, rows, discoveries, draws, gifts, gains] = await Promise.all([
    admin.from("profiles").select("id, username"),
    // ponytail: reads every collection row of every player. Fine for a group of friends, once
    // a week; count in SQL if the game grows.
    readAll<{ user_id: string; card_id: string; first_obtained_at: string }>((from, to) =>
      admin.from("collection").select("user_id, card_id, first_obtained_at").order("user_id").order("card_id").range(from, to),
    ),
    readAll<{ card_id: string }>((from, to) =>
      admin.from("discoveries").select("card_id").gte("first_obtained_at", since).order("card_id").range(from, to),
    ),
    readAll<{ user_id: string; card_id: string; rarity: Rarity; drawn_at: string }>((from, to) =>
      admin
        .from("draws")
        .select("user_id, card_id, rarity, drawn_at")
        .gte("drawn_at", since)
        .order("drawn_at")
        .order("user_id")
        .order("card_id")
        .range(from, to),
    ),
    readAll<{ from_id: string; cards: number; essence: number }>((from, to) =>
      admin.from("gifts").select("from_id, cards, essence").gte("given_at", since).order("given_at").range(from, to),
    ),
    orNull(
      readAll<{ user_id: string; amount: number }>((from, to) =>
        admin
          .from("essence_gains")
          .select("user_id, amount")
          .gte("gained_at", since)
          .order("gained_at")
          .order("user_id")
          .range(from, to),
      ),
    ),
  ]);

  // Old rows are of no use any more.
  if (!preview) {
    const old = new Date(now.getTime() - 8 * WEEK).toISOString();
    await Promise.all([
      admin.from("draws").delete().lt("drawn_at", old),
      admin.from("essence_gains").delete().lt("gained_at", old),
      admin.from("boss_hits").delete().lt("hit_at", old),
    ]);
  }

  const cards = cardById();
  const players = (profiles ?? []).map((profile) => {
    const mine = rows.filter((row) => row.user_id === profile.id);
    const drawn = draws.filter((draw) => draw.user_id === profile.id).map((draw) => draw.rarity);
    const given = gifts.filter((gift) => gift.from_id === profile.id);
    // Cards that joined the collection this week, whatever their source (booster, forge, seal,
    // gift), rarest first.
    const gained = mine
      .filter((row) => row.first_obtained_at >= since)
      .flatMap((row) => cards.get(row.card_id) ?? [])
      .sort((a, b) => rarest(a.rarity, b.rarity));
    const boosters = Math.round(drawn.length / BOOSTER_SIZE);
    return {
      id: profile.id as string,
      name: profile.username as string,
      total: mine.length,
      gained: gained.length,
      best: gained[0] as Card | undefined,
      drawn,
      boosters,
      chance: boosters >= MIN_BOOSTERS ? chanceOfAsGood(drawn) : null,
      essence: gains?.filter((gain) => gain.user_id === profile.id).reduce((sum, gain) => sum + gain.amount, 0),
      givenCards: given.reduce((sum, gift) => sum + gift.cards, 0),
      givenEssence: given.reduce((sum, gift) => sum + gift.essence, 0),
    };
  });

  // The bonus evens luck out: the less lucky the week, the more essence.
  let bonuses = new Map(players.map((p) => [p.id, weeklyBonus(p.chance)]));
  if (!preview) {
    const { data, error } = await admin.rpc("grant_weekly_bonus", {
      p_week: mondayOf(now),
      p_users: [...bonuses.keys()],
      p_amounts: [...bonuses.values()],
    });
    if (error) console.error("grant_weekly_bonus failed:", error.code);
    // Only what was really paid is announced.
    bonuses = new Map(((data ?? []) as { player: string; bonus: number }[]).map((row) => [row.player, row.bonus]));
  }

  // Luckiest first; then those who opened too few boosters to tell.
  const active = players
    .filter((p) => p.boosters > 0)
    .sort((a, b) => (a.chance ?? 2) - (b.chance ?? 2) || b.boosters - a.boosters);
  const ranked = active.filter((p) => p.chance !== null);
  const resting = players.filter((p) => p.boosters === 0);

  const icon = (p: (typeof players)[number]) =>
    p.chance === null ? "💤" : p === ranked[0] ? "🍀" : p === ranked.at(-1) ? "💀" : "🎲";
  const block = (p: (typeof players)[number]) => {
    const { rank, label } = playerRank(p.total);
    const bonus = bonuses.get(p.id);
    return {
      name: `${icon(p)} ${p.name} · ${p.chance === null ? "trop peu de boosters" : oddsText(p.chance)}`,
      value: [
        RARITIES.map((rarity) => [rarity, p.drawn.filter((r) => r === rarity).length] as const)
          .filter(([, n]) => n > 0)
          .map(([rarity, n]) => `${RARITY_EMOJI[rarity]} ${count.format(n)}`)
          .join("  "),
        p.best && `🏆 **${p.best.name}** (${RARITY_LABEL[p.best.rarity].toLowerCase()})`,
        [
          p.essence !== undefined && `✨ ${essences(p.essence)} ${p.essence > 1 ? "gagnées" : "gagnée"}`,
          bonus && `⚖️ +${count.format(bonus)} de compensation`,
        ]
          .filter(Boolean)
          .join(" · "),
        `${RANK_EMOJI[rank - 1]} ${label} · ${plural(p.total, "carte", "cartes")}${p.gained ? ` (+${count.format(p.gained)})` : ""}`,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  };

  // Generosity: cards first, essence to break ties.
  const generous = players
    .filter((p) => p.givenCards || p.givenEssence)
    .sort((a, b) => b.givenCards - a.givenCards || b.givenEssence - a.givenEssence)[0];
  const found = discoveries.filter((d) => {
    const card = cards.get(d.card_id);
    return card && isSecret(card.rarity);
  }).length;
  const opened = active.reduce((sum, p) => sum + p.boosters, 0);
  const star = active.flatMap((p) => p.best ?? []).sort((a, b) => rarest(a.rarity, b.rarity))[0];

  // How the fight against the boss of the week ended. Nothing without migration 0015.
  const { data: fight } = await admin.from("bosses").select("boss, hp, beaten_at, last_hit").eq("week", bossWeek(now).week).maybeSingle();
  const boss = fight && bossByKey(fight.boss);
  const bossLine =
    boss &&
    (fight.beaten_at
      ? `⚔️ **${boss.name}** battu ${dayFormat.format(new Date(fight.beaten_at))}, dernier coup de **${players.find((p) => p.id === fight.last_hit)?.name ?? "un joueur"}**`
      : `💨 **${boss.name}** s'est enfui avec ${count.format(fight.hp)} points de vie. Il reviendra.`);

  const fields = active.slice(0, MAX_PLAYERS).map(block);
  if (resting.length) {
    const amounts = [...new Set(resting.flatMap((p) => bonuses.get(p.id) ?? []))];
    const names = resting.map((p) => p.name).join(", ");
    fields.push({
      name: "💤 Au repos",
      value:
        (names.length > 900 ? `${names.slice(0, 900)}…` : names) +
        (amounts.length === 1 ? `\n⚖️ +${count.format(amounts[0])} de compensation${resting.length > 1 ? " chacun" : ""}` : ""),
    });
  }

  const main: Embed = {
    title: "La semaine à la forge",
    description: [
      opened
        ? `**${plural(opened, "booster ouvert", "boosters ouverts")}** · **${plural(found, "carte secrète découverte", "cartes secrètes découvertes")}**`
        : "Aucun booster ouvert cette semaine.",
      bossLine,
      generous &&
        `🎁 Le plus généreux : **${generous.name}** (${[
          generous.givenCards > 0 && plural(generous.givenCards, "carte", "cartes"),
          generous.givenEssence > 0 && essences(generous.givenEssence),
        ]
          .filter(Boolean)
          .join(" et ")})`,
      ranked.length > 0 &&
        "-# À côté de chaque nom : la chance de faire aussi bien ou mieux avec autant de boosters, toutes raretés comptées.",
    ]
      .filter(Boolean)
      .join("\n"),
    color: star ? COLOR[star.rarity] : 0xc8a45c,
    thumbnail: remoteImage(star),
    fields,
    footer: { text: RARITIES.map((rarity) => `${RARITY_EMOJI[rarity]} ${RARITY_LABEL[rarity]}`).join("  ") },
  };

  // The five cards of a booster are written together, with the same time.
  const boosters = Map.groupBy(draws, (draw) => `${draw.user_id} ${draw.drawn_at}`);
  const godPacks = [...boosters.values()]
    .filter((booster) => isGodPack(booster.map((draw) => draw.rarity)))
    .slice(0, 5)
    .map((booster): Embed => {
      const pack = booster.sort((a, b) => rarest(a.rarity, b.rarity));
      return {
        title: "🌌 God pack de la semaine",
        description: [
          `**${players.find((p) => p.id === pack[0].user_id)?.name ?? "Un joueur"}**, ${dayFormat.format(new Date(pack[0].drawn_at))}`,
          ...pack.map((draw) => `${RARITY_EMOJI[draw.rarity]} ${cards.get(draw.card_id)?.name ?? "Carte retirée"}`),
        ].join("\n"),
        color: COLOR.transcendent,
        thumbnail: remoteImage(cards.get(pack[0].card_id)),
      };
    });

  return [main, ...godPacks];
}
