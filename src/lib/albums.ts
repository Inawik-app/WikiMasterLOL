// The albums: groups of cards worth completing together, and what filling them pays.
import type { Card, CardType } from "./card.ts";

export const FAMILIES = ["champion", "line", "region", "tft", "team", "theme"] as const;
export type Family = (typeof FAMILIES)[number];
export const FAMILY_LABEL: Record<Family, string> = {
  champion: "Champions",
  line: "Univers de skins",
  region: "Régions",
  tft: "TFT",
  team: "Équipes",
  theme: "Thèmes",
};

// Four seals per album. `rate` is the essence paid per card of the album: a big album takes
// longer to fill, so it pays more, and a team of six cards does not pay like a whole region.
// Simulated: over a player's first months, seals bring about two thirds of what duplicates do.
export const SEALS = [
  { name: "Bronze", share: 0.25, rate: 1 },
  { name: "Argent", share: 0.5, rate: 3 },
  { name: "Or", share: 0.75, rate: 6 },
  { name: "Maître", share: 1, rate: 20 },
] as const;

export const sealNeed = (seal: number, total: number) => Math.ceil(total * SEALS[seal].share);
export const sealPay = (seal: number, total: number) => Math.round((total * SEALS[seal].rate) / 10) * 10;
// How many seals (0 to 4) `have` cards out of `total` are worth.
export const sealsReached = (have: number, total: number) =>
  total ? SEALS.filter((_, seal) => have >= sealNeed(seal, total)).length : 0;

export type Album = { id: string; family: Family; name: string; cards: Card[] };
export type SkinLine = { id: number; name: string; cards: string[] };

// Under this many cards there is nothing to collect.
const MIN_CARDS = 5;

const REGION_NAME: Record<string, string> = {
  BandleCity: "Bandle",
  PiltoverZaun: "Piltover et Zaun",
  ShadowIsles: "Îles obscures",
};

// Where a card goes when no other album takes it, by type, so that every card has an album.
const THEMES: Partial<Record<CardType, [key: string, name: string]>> = {
  account: ["legends", "Légendes de la Faille"], // the players of the group
  ...sameTheme(["map", "mode", "lane", "monster", "summoner"], "rift", "Champs de bataille"),
  item: ["items", "Objets"],
  rune: ["runes", "Runes"],
  ...sameTheme(["region", "story", "comic", "video"], "runeterra", "Récits de Runeterra"),
  song: ["songs", "Musiques"],
  ...sameTheme(["person", "creator", "server"], "community", "Riot et la communauté"),
  competition: ["competitions", "Compétitions"],
  team: ["teams", "Équipes du monde"],
  player: ["players", "Joueurs du monde"],
  tft: ["tft-items", "Objets de TFT"],
};
function sameTheme(types: CardType[], key: string, name: string) {
  return Object.fromEntries(types.map((type) => [type, [key, name]])) as Partial<Record<CardType, [string, string]>>;
}

// The champion a card belongs to, by its number.
function championOf(card: Card, byName: Map<string, number>): number | undefined {
  const [, id] = card.id.split(":");
  if (card.type === "champion" || card.type === "ability") return Number(id);
  // The "Classic" skins number their champion from 60 000 up: 60001 is 1, Annie.
  if (card.type === "skin") return Math.floor(Number(id) / 1000) % 60_000;
  // A story or a video goes with a champion when it is about that one only.
  if (card.type === "story" || card.type === "video") return byName.get(card.subtitle ?? "");
  return undefined;
}

export function buildAlbums(cards: Card[], lines: SkinLine[]): Album[] {
  const byName = new Map(cards.filter((c) => c.type === "champion").map((c) => [c.name, Number(c.id.split(":")[1])]));
  const nameOf = new Map([...byName].map(([name, id]) => [id, name]));
  const byId = new Map(cards.map((c) => [c.id, c]));

  const albums = new Map<string, Album>();
  const add = (family: Family, key: string | number, name: string, card: Card) => {
    const id = `${family}:${key}`;
    if (!albums.has(id)) albums.set(id, { id, family, name, cards: [] });
    albums.get(id)!.cards.push(card);
  };

  for (const card of cards) {
    const champion = championOf(card, byName);
    if (champion !== undefined && nameOf.has(champion)) add("champion", champion, nameOf.get(champion)!, card);
    if (card.region) add("region", card.region, REGION_NAME[card.region] ?? card.region, card);
    if (card.type === "tft") {
      const set = card.subtitle?.split(" · ").find((part) => /^Set \d/.test(part));
      if (set) add("tft", set.slice(4), set, card);
    }
    const team = card.type === "team" ? card.name : card.type === "player" ? factOf(card, "Équipe") : undefined;
    if (team) add("team", team, team, card);
  }
  for (const line of lines) {
    for (const id of line.cards) {
      const card = byId.get(id);
      if (card) add("line", line.id, line.name, card);
    }
  }
  for (const album of [...albums.values()]) if (album.cards.length < MIN_CARDS) albums.delete(album.id);
  const placed = new Set([...albums.values()].flatMap((album) => album.cards.map((card) => card.id)));
  for (const card of cards) {
    const theme = placed.has(card.id) ? undefined : THEMES[card.type];
    if (theme) add("theme", theme[0], theme[1], card);
  }
  return [...albums.values()];
}

const factOf = (card: Card, label: string) => card.facts?.find(([name]) => name === label)?.[1];

// How many wanted notices a player can have up at once.
export const MAX_WANTED = 3;
