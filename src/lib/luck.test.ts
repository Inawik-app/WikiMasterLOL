import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rarity } from "./card.ts";
import { chanceOfAsGood, chancePerBooster, oddsText, weeklyBonus } from "./luck.ts";

// `n` boosters of the dullest kind, with the first cards replaced by `extra`.
const week = (n: number, ...extra: Rarity[]) => {
  const cards = Array.from({ length: n }, (): Rarity[] => ["common", "common", "common", "common", "rare"]).flat();
  return [...extra, ...cards.slice(extra.length)];
};

test("luck of a week is one number that counts every rarity", () => {
  // One booster: the dullest possible one is always matched or beaten.
  assert.equal(chanceOfAsGood(week(1)), 1);
  // Four commons and a rare are the only way to weigh so little: one uncommon more excludes them.
  const dullest = (1 - 1 / 5000) * 0.55 ** 4 * 0.78;
  assert.ok(Math.abs(chanceOfAsGood(week(1, "uncommon")) - (1 - dullest)) < 1e-9);
  // Every step up in rarity makes the week less likely, below legendary too.
  const chances = (["uncommon", "rare", "epic", "legendary", "mythic", "ultimate", "transcendent"] as const).map((r) =>
    chanceOfAsGood(week(20, r)),
  );
  for (let i = 1; i < chances.length; i++) assert.ok(chances[i] <= chances[i - 1], `${chances}`);
  assert.ok(chances.at(-1)! < 0.05, `${chances}`);
  // A god pack: about one booster in five thousand.
  const godPack = chanceOfAsGood(["epic", "legendary", "mythic", "ultimate", "transcendent"]);
  assert.ok(godPack > 0.9 / 5000 && godPack < 1.5 / 5000, `${godPack}`);
  // The busiest week possible stays quick and between 0 and 1.
  const busy = chanceOfAsGood(week(176, "transcendent", "ultimate", "mythic"));
  assert.ok(busy > 0 && busy <= 1);
});

test("the weekly bonus goes from 200 for the luckiest to 1,000 for the unluckiest", () => {
  assert.equal(weeklyBonus(1), 1000);
  assert.equal(weeklyBonus(0.5), 600);
  assert.equal(weeklyBonus(1e-9), 200);
  assert.equal(weeklyBonus(null), 200);
});

test("chance of a rarity, or of one card, in a booster", () => {
  // A mythic: about one booster in 95.
  const mythic = chancePerBooster("mythic");
  assert.ok(mythic > 0.0103 && mythic < 0.0106, `got ${mythic}`);
  // One mythic card out of 256: about 256 times less likely.
  assert.ok(Math.abs(chancePerBooster("mythic", 256) * 256 - mythic) / mythic < 0.01);
  // Commons only come in the first four cards.
  assert.ok(Math.abs(chancePerBooster("common") - (1 - 0.45 ** 4)) < 1e-3);
});

test("odds read as a sentence", () => {
  assert.equal(oddsText(1 / 12), "1 chance sur 12");
  assert.equal(oddsText(0.75), "75 % de chances");
  assert.equal(oddsText(1), "quasi certain");
});
