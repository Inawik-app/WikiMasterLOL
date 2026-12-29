import type { Boss } from "./boss";
import { type Card, RARITY_LABEL, type Rarity } from "./card";
import { GOD_PACK_CHANCE } from "./booster";
import { essences } from "./forge";
import { oddsText } from "./luck";

// Server only. Announcements go to the group's Discord server through a webhook: one URL, set
// in DISCORD_WEBHOOK_URL, and no bot to host. Without it, nothing is sent.
// ponytail: a webhook can only post. Slash commands would need a Discord application with an
// interactions endpoint (a route on this site), not a bot process.

export const COLOR: Record<Rarity, number> = {
  common: 0x8d979c,
  uncommon: 0x58b97e,
  rare: 0x4b8df5,
  epic: 0xa274f5,
  legendary: 0xf2613c,
  mythic: 0xf04fa9,
  ultimate: 0xf5c44e,
  transcendent: 0xc8f6ff,
};

export type Embed = {
  title: string;
  description?: string;
  color?: number;
  thumbnail?: { url: string };
  image?: { url: string };
  fields?: { name: string; value: string }[];
  footer?: { text: string };
};

// Emblems are local files of the site: Discord could not fetch them.
export const remoteImage = (card?: Pick<Card, "image">) =>
  card?.image.startsWith("https://") ? { url: card.image } : undefined;

// Never throws and never waits long: an announcement must not break or slow down the game.
async function post(...embeds: Embed[]) {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // No mention can ping anyone: the names come from Discord profiles.
      body: JSON.stringify({ embeds, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Discord is down or slow: the card is in the collection anyway.
  }
}

// A player is the first of the group to find a secret card.
// `odds` is set when the card came out of a booster: the chances the player had.
export function announceDiscovery(
  player: string,
  card: Pick<Card, "name" | "rarity" | "image">,
  odds?: { rarity: string; card: string },
) {
  return post({
    title: `${card.name} · ${RARITY_LABEL[card.rarity]}`,
    description:
      `**${player}** vient de découvrir une carte que personne n'avait encore trouvée.` +
      (odds
        ? `

Une carte ${RARITY_LABEL[card.rarity].toLowerCase()} dans un booster : ${odds.rarity}.
Cette carte-là précisément : ${odds.card}.`
        : ""),
    color: COLOR[card.rarity],
    thumbnail: remoteImage(card),
  });
}

export function announceGift(from: string, to: string, cards: number, essence: number) {
  const parts = [
    cards > 0 && `${cards} ${cards > 1 ? "cartes" : "carte"}`,
    essence > 0 && essences(essence),
  ].filter(Boolean);
  return post({ title: "Un cadeau à la forge", description: `**${from}** offre ${parts.join(" et ")} à **${to}**.` });
}

// A card a player had put up as wanted is now theirs. `giver` when a friend gave it.
export function announceWantedFound(player: string, card: Pick<Card, "name" | "rarity" | "image">, giver?: string) {
  return post({
    title: `Avis de recherche · ${card.name} retrouvée`,
    description: giver
      ? `**${giver}** donne à **${player}** la carte que tout le monde cherchait.`
      : `**${player}** a fini par mettre la main dessus.`,
    color: COLOR[card.rarity],
    thumbnail: remoteImage(card),
  });
}

// A player collects a reward of the forge seal (days 14, 21 and 28 of each cycle).
export function announceSeal(player: string, day: number, card: Pick<Card, "name" | "rarity" | "image"> | null) {
  return post({
    title: `Sceau de forge · jour ${day}`,
    description: card
      ? `**${player}** a tenu ${day} jours et repart avec **${card.name}** (${RARITY_LABEL[card.rarity]}).`
      : `**${player}** a tenu ${day} jours. Il avait déjà toutes les cartes de ce palier : le sceau l'a payé en essence.`,
    color: card ? COLOR[card.rarity] : undefined,
    thumbnail: remoteImage(card ?? undefined),
  });
}

// A ranked skin reaches Diamant or higher.
export function announceCardRank(player: string, card: Pick<Card, "name" | "image">, rank: string) {
  return post({
    title: `${card.name} · rang ${rank}`,
    description: `**${player}** a monté cette carte au rang **${rank}**.`,
    color: 0x7fb0ff,
    thumbnail: remoteImage(card),
  });
}

// A player opened a god pack. `cards` goes from the least rare to the rarest, shown in large.
export function announceGodPack(player: string, cards: Pick<Card, "name" | "rarity" | "image">[]) {
  return post({
    title: "🌌 GOD PACK 🌌",
    description: [
      `**${player}** vient d'ouvrir un god pack : une carte de chaque rareté, d'épique à transcendant !`,
      "",
      ...cards.map((card) => `**${card.name}** · ${RARITY_LABEL[card.rarity]}`),
      "",
      `${oddsText(GOD_PACK_CHANCE)} à chaque booster.`,
    ].join("\n"),
    color: COLOR.transcendent,
    image: remoteImage(cards.at(-1)),
  });
}

const count = new Intl.NumberFormat("fr-FR");

// The boss of the week has just woken up.
export function announceBoss(boss: Boss, health: number, art: string) {
  return post({
    title: `Boss de la semaine · ${boss.name}`,
    description: [
      `**${count.format(health)} points de vie.** Chaque booster ouvert le frappe, jusqu'à dimanche soir.`,
      `Faible face à **${boss.weakness.name}** : ces cartes font trois fois plus de dégâts. Plus une carte est rare, plus elle frappe fort.`,
      "S'il tombe avant samedi, le trophée est doré.",
    ].join("\n"),
    color: 0xf08a3c,
    image: { url: art },
  });
}

// The group has beaten it. `ranking` goes from the strongest player to the weakest.
export function announceBossBeaten(boss: Boss, player: string, ranking: { name: string; damage: number }[], gold: boolean, art: string) {
  return post({
    title: `${boss.name} est tombé !`,
    description: [
      `**${player}** a porté le dernier coup. Un trophée ${gold ? "doré" : "d'acier"} attend chaque joueur qui l'a touché.`,
      "",
      ...ranking.slice(0, 15).map((h, i) => `${i + 1}. **${h.name}** · ${count.format(h.damage)} dégâts`),
    ].join("\n"),
    color: gold ? 0xf5c44e : 0x9db4b5,
    image: { url: art },
  });
}

export function postRecap(recap: Embed[]) {
  return post(...recap);
}
