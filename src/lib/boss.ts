// The boss of the week: who it is, what hurts it, and when it comes and goes.
import type { Album } from "./albums.ts";
import type { Rarity } from "./card.ts";

export type BossKey = "nagakabouros" | "yeti" | "vilemaw" | "atakhan";
export type Boss = {
  key: BossKey;
  name: string;
  // The card whose illustration sets the scene: its address follows the catalogue.
  card: string;
  // What the illustration shows, for screen readers.
  scene: string;
  // Cards of this region strike three times harder: the ones that carry its name (Legends of
  // Runeterra) and everything about its champions, as listed by Riot's Universe site.
  weakness: { name: string; region: string; champions: string[] };
  // What the players destroy blow after blow, and how to say it: one, several, the next one.
  parts: number;
  broken: [string, string];
  next: string;
  // Where to look in the illustration when it is cropped to a portrait (CSS object-position).
  focus: string;
};

// In order of appearance, one a week, over and over.
export const BOSSES: Boss[] = [
  {
    key: "nagakabouros",
    name: "Nagakabouros",
    card: "lor:06BW011",
    scene: "Nagakabouros, une masse de tentacules verts, se dresse dans la tempête",
    weakness: {
      name: "Noxus",
      region: "Noxus",
      champions: ["Ambessa", "Briar", "Cassiopeia", "Darius", "Draven", "Katarina", "Kled", "LeBlanc", "Mel", "Mordekaiser", "Rell", "Riven", "Samira", "Sion", "Swain", "Talon", "Vladimir"],
    },
    parts: 15,
    broken: ["tentacule tranché", "tentacules tranchés"],
    next: "le prochain tentacule",
    focus: "50% 50%",
  },
  {
    key: "yeti",
    name: "Yéti ancien",
    card: "lor:01FR031",
    scene: "Un yéti géant pris dans la glace, et de l'or derrière lui",
    weakness: {
      name: "Shurima",
      region: "Shurima",
      champions: ["Akshan", "Amumu", "Azir", "K'Santé", "Naafiri", "Nasus", "Rammus", "Renekton", "Sivir", "Taliyah", "Xerath"],
    },
    parts: 48,
    broken: ["plaque de glace brisée", "plaques de glace brisées"],
    next: "la prochaine plaque",
    focus: "72% 50%",
  },
  {
    key: "vilemaw",
    name: "Vilemaw",
    card: "lor:01SI027T1",
    scene: "Vilemaw surgit de la forêt, au milieu de ses toiles",
    weakness: {
      name: "Ionia",
      region: "Ionia",
      champions: ["Ahri", "Akali", "Hwei", "Irelia", "Ivern", "Jhin", "Karma", "Kayn", "Kennen", "Lee Sin", "Lillia", "Maître Yi", "Rakan", "Sett", "Shen", "Syndra", "Varus", "Wukong", "Xayah", "Yasuo", "Yone", "Yunara", "Zed"],
    },
    parts: 15,
    broken: ["toile déchirée", "toiles déchirées"],
    next: "la prochaine toile",
    focus: "46% 50%",
  },
  {
    key: "atakhan",
    name: "Atakhan",
    card: "lor:04NX007",
    scene: "Atakhan domine le rituel, entouré de vasques de feu",
    weakness: {
      name: "Demacia",
      region: "Demacia",
      champions: ["Fiora", "Galio", "Garen", "Jarvan IV", "Kayle", "Locke", "Lux", "Morgana", "Poppy", "Quinn", "Shyvana", "Sona", "Sylas", "Vayne", "Xin Zhao"],
    },
    parts: 15,
    broken: ["feu éteint", "feux éteints"],
    next: "le prochain feu",
    focus: "50% 50%",
  },
];
export const bossByKey = (key: string) => BOSSES.find((boss) => boss.key === key);

// --- Damage --------------------------------------------------------------------

// The rarer the card, the harder it strikes. An average booster deals about 55, close to the 50
// of the first version, when every card dealt 10: the boss then standing kept its health.
export const DAMAGE: Record<Rarity, number> = {
  common: 5,
  uncommon: 10,
  rare: 15,
  epic: 25,
  legendary: 60,
  mythic: 150,
  ultimate: 350,
  transcendent: 1000,
};
export const cardDamage = (rarity: Rarity, weak: boolean) => DAMAGE[rarity] * (weak ? 3 : 1);
// What a card counts for when the health of a boss is worked out: from legendary up, no more
// than an epic. A lucky draw is then a bonus against the boss, never something it expects.
export const plainDamage = (rarity: Rarity, weak: boolean) => Math.min(DAMAGE[rarity], DAMAGE.epic) * (weak ? 3 : 1);
// From here a blow is shown as a strong one: epic and up, or a rare card it is weak to.
export const STRONG_BLOW = 25;

// The ids of the cards that strike three times harder.
export function weakCards(boss: Boss, albums: Iterable<Album>): Set<string> {
  const { region, champions } = boss.weakness;
  const ids = new Set<string>();
  for (const album of albums) {
    const hurts = album.id === `region:${region}` || (album.family === "champion" && champions.includes(album.name));
    if (hurts) for (const card of album.cards) ids.add(card.id);
  }
  return ids;
}

// Health is a share of what the group deals in an ordinary week, luck left out (`plainDamage`). Measured on two months of real
// draws (about 540 boosters a week): at 78 %, the boss falls every week the group plays as
// usual, and before Saturday about one week in three. Below half of the usual activity it flees.
const HEALTH_SHARE = 0.78;
const MIN_HEALTH = 500;
// `left` is the share of the week still to come: a boss woken late has less to lose.
export const bossHealth = (weeklyDamage: number, left: number) =>
  Math.max(MIN_HEALTH, Math.round((weeklyDamage * HEALTH_SHARE * Math.min(1, Math.max(0.5, left))) / 100) * 100);

// How many parts are gone at this health. The last one goes with the last blow.
export const partsGone = (hp: number, max: number, parts: number) => Math.floor(((max - hp) * parts) / max);
// Damage still needed to break the next part.
export function untilNextPart(hp: number, max: number, parts: number) {
  const goal = Math.floor(max - ((partsGone(hp, max, parts) + 1) * max) / parts);
  return hp - Math.max(0, goal);
}

// --- Calendar ------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const FIRST_WEEK = "2026-12-28"; // a Monday, the week of the first boss of the list
const parisDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }); // "2026-12-28"

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
// The moment a day begins in Paris, one or two hours ahead of UTC.
function parisMidnight(day: string) {
  const summer = new Date(`${day}T00:00:00+02:00`);
  return parisDate.format(summer) === day ? summer : new Date(`${day}T00:00:00+01:00`);
}

// A boss stands from Monday at midnight, Paris time, to the weekly recap of Sunday (the cron of
// vercel.json, 17:00 UTC). `week` is that Monday; before `goldUntil`, Saturday at midnight, the
// trophy is golden.
export function bossWeek(now: Date) {
  const today = parisDate.format(now);
  const week = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const turn = Math.round((Date.parse(week) - Date.parse(FIRST_WEEK)) / (7 * DAY)) % BOSSES.length;
  return {
    week,
    boss: BOSSES[(turn + BOSSES.length) % BOSSES.length],
    start: parisMidnight(week),
    goldUntil: parisMidnight(addDays(week, 5)),
    end: new Date(`${addDays(week, 6)}T17:00:00Z`),
    next: parisMidnight(addDays(week, 7)),
  };
}
