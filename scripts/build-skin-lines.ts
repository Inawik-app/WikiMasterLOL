// Writes src/data/skin-lines.json: which skins belong to which universe (PROJET, Lune de sang…),
// for the albums. Runs after build-cards.ts, and only reads the catalogue it wrote: on its own
// it changes no card and no rarity.
import { readFileSync, writeFileSync } from "node:fs";
import type { Card } from "../src/lib/card.ts";

const CDRAGON = "https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/fr_fr/v1";
// Shop labels rather than universes: "Mythique", "Édition Collector".
const NOT_A_UNIVERSE = new Set([167, 83]);

async function getJson<T>(file: string): Promise<T> {
  const response = await fetch(`${CDRAGON}/${file}`);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return (await response.json()) as T;
}

const [skins, lines] = await Promise.all([
  getJson<Record<string, { skinLines?: { id: number }[] | null }>>("skins.json"),
  getJson<{ id: number; name: string }[]>("skinlines.json"),
]);
const cards = JSON.parse(readFileSync("src/data/cards.json", "utf8")) as Card[];

const found = lines
  .filter((line) => line.name && !NOT_A_UNIVERSE.has(line.id))
  .map(({ id, name }) => ({
    id,
    name,
    cards: cards
      .filter((c) => c.type === "skin" && skins[c.id.slice("skin:".length)]?.skinLines?.some((l) => l.id === id))
      .map((c) => c.id),
  }))
  .filter((line) => line.cards.length > 0)
  .sort((a, b) => a.name.localeCompare(b.name, "fr"));

writeFileSync("src/data/skin-lines.json", `[\n${found.map((line) => JSON.stringify(line)).join(",\n")}\n]\n`);
console.log(`${found.length} skin universes`);
