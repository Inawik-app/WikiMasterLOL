import { BOOSTER_SIZE, ESSENCE, GOD_PACK, GOD_PACK_CHANCE, LAST_CARD_ODDS, ODDS } from "./booster.ts";
import { RARITIES, type Rarity } from "./card.ts";

// How lucky a player was with their boosters, measured against the odds of the game.

// What a card weighs in the luck of a week: its essence value, so that every rarity counts and
// a transcendent outweighs a pile of rares. Divided by five to keep the numbers small.
const WEIGHT = Object.fromEntries(RARITIES.map((rarity) => [rarity, ESSENCE[rarity] / 5])) as Record<Rarity, number>;
const weigh = (rarities: readonly Rarity[]) => rarities.reduce((sum, rarity) => sum + WEIGHT[rarity], 0);

// Chance of doing at least as well as these cards with the same number of boosters, all
// rarities in one number: small for a lucky week, close to 1 for an unlucky one.
// Exact: it follows the chance of every total weight, booster after booster, for the totals
// below the one reached. What is left over is the chance of reaching it.
export function chanceOfAsGood(drawn: readonly Rarity[]) {
  const total = weigh(drawn);
  const add = (from: Float64Array, odds: Record<Rarity, number>) => {
    const to = new Float64Array(total);
    for (const rarity of RARITIES) {
      const weight = WEIGHT[rarity];
      const p = odds[rarity] / 100;
      if (p) for (let i = 0; i + weight < total; i++) to[i + weight] += from[i] * p;
    }
    return to;
  };
  const godPack = weigh(GOD_PACK);
  let below = new Float64Array(total);
  if (total) below[0] = 1;
  for (let booster = 0; booster < Math.round(drawn.length / BOOSTER_SIZE); booster++) {
    let next = below;
    for (let slot = 0; slot < BOOSTER_SIZE - 1; slot++) next = add(next, ODDS);
    next = add(next, LAST_CARD_ODDS);
    for (let i = 0; i < total; i++) {
      next[i] = (1 - GOD_PACK_CHANCE) * next[i] + (i >= godPack ? GOD_PACK_CHANCE * below[i - godPack] : 0);
    }
    below = next;
  }
  // The floor only hides rounding errors.
  return Math.min(1, Math.max(1e-9, 1 - below.reduce((sum, p) => sum + p, 0)));
}

// Essence given to everyone at the end of the week: from 200 for the luckiest to 1,000 for the
// unluckiest. The minimum when too few boosters were opened to tell (null).
export const weeklyBonus = (chance: number | null) => 200 + Math.round((800 * (chance ?? 0)) / 10) * 10;

// "1 chance sur 12", "3 chances sur 4" for the likely ones.
export function oddsText(p: number) {
  if (p >= 0.995) return "quasi certain";
  if (p > 0.4) return `${Math.round(p * 100)} % de chances`;
  return `1 chance sur ${new Intl.NumberFormat("fr-FR").format(Math.max(2, Math.round(1 / p)))}`;
}

// Chance that one booster holds at least one card of this rarity, or this very card when the
// rarity has `cards` of them. Four ordinary cards, the last one from its own table, and the god
// pack, which holds one card of each rarity from epic up.
export function chancePerBooster(rarity: Rarity, cards = 1) {
  const miss = (odds: number) => 1 - odds / 100 / cards;
  const normal = 1 - miss(ODDS[rarity]) ** (BOOSTER_SIZE - 1) * miss(LAST_CARD_ODDS[rarity]);
  const inGodPack = GOD_PACK.includes(rarity) ? 1 / cards : 0;
  return (1 - GOD_PACK_CHANCE) * normal + GOD_PACK_CHANCE * inGodPack;
}
