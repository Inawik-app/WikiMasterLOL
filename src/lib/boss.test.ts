import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAlbums } from "./albums.ts";
import { BOSSES, bossHealth, cardDamage, DAMAGE, plainDamage, bossWeek, partsGone, untilNextPart, weakCards } from "./boss.ts";
import { BOOSTER_SIZE, LAST_CARD_ODDS, ODDS } from "./booster.ts";
import { type Card, RARITIES } from "./card.ts";

const cards: Card[] = JSON.parse(readFileSync(new URL("../data/cards.json", import.meta.url), "utf8"));
const albums = buildAlbums(cards, []);

test("every boss has its illustration and its weakness in the catalogue", () => {
  for (const boss of BOSSES) {
    assert.ok(cards.find((c) => c.id === boss.card)?.image.startsWith("https://"), boss.name);
    for (const name of boss.weakness.champions) {
      assert.ok(albums.some((a) => a.family === "champion" && a.name === name), name);
    }
    assert.ok(weakCards(boss, albums).size > 300, boss.name);
  }
});

test("a boss stands from Monday to the recap of Sunday, Paris time, winter and summer", () => {
  const winter = bossWeek(new Date("2026-12-30T12:00:00Z"));
  assert.equal(winter.week, "2026-12-28");
  assert.equal(winter.boss, BOSSES[0]);
  assert.equal(winter.start.toISOString(), "2026-12-27T23:00:00.000Z");
  assert.equal(winter.goldUntil.toISOString(), "2027-01-01T23:00:00.000Z");
  assert.equal(winter.end.toISOString(), "2027-01-03T17:00:00.000Z");
  assert.equal(winter.next.toISOString(), "2027-01-03T23:00:00.000Z");
  // Half past midnight on a Monday in Paris is still Sunday in UTC.
  const summer = bossWeek(new Date("2027-07-04T22:30:00Z"));
  assert.equal(summer.week, "2027-07-05");
  assert.equal(summer.start.toISOString(), "2027-07-04T22:00:00.000Z");
});

test("the four bosses take turns", () => {
  const names = Array.from({ length: 5 }, (_, i) => bossWeek(new Date(Date.UTC(2026, 11, 30 + i * 7))).boss.name);
  assert.deepEqual(names, [...BOSSES, BOSSES[0]].map((b) => b.name));
  assert.ok(bossWeek(new Date("2026-12-23T12:00:00Z")).boss, "a date before the first week still has one");
});

test("a rarer card strikes harder, and an average booster deals about 55", () => {
  RARITIES.slice(1).forEach((rarity, i) => assert.ok(DAMAGE[rarity] > DAMAGE[RARITIES[i]], rarity));
  assert.equal(cardDamage("epic", true), 3 * cardDamage("epic", false));
  const average = RARITIES.reduce((sum, r) => sum + (DAMAGE[r] * ((BOOSTER_SIZE - 1) * ODDS[r] + LAST_CARD_ODDS[r])) / 100, 0);
  assert.ok(average > 50 && average < 60, String(average));
});

test("health leaves out the luck of the rarest cards", () => {
  assert.equal(plainDamage("common", false), DAMAGE.common);
  assert.equal(plainDamage("transcendent", false), DAMAGE.epic);
  assert.equal(plainDamage("mythic", true), 3 * DAMAGE.epic);
});

test("health follows the activity of the group", () => {
  assert.equal(bossHealth(30_000, 1), 23_400);
  assert.equal(bossHealth(30_000, 0.1), 11_700);
  assert.equal(bossHealth(0, 1), 500);
});

test("parts fall one by one, the last with the last blow", () => {
  for (const [max, parts] of [[21_600, 15], [500, 48], [21_700, 48]]) {
    let hp = max;
    for (let gone = 1; gone <= parts; gone++) {
      const need = untilNextPart(hp, max, parts);
      assert.ok(need > 0);
      assert.equal(partsGone(hp - need + 1, max, parts), gone - 1);
      hp -= need;
      assert.equal(partsGone(hp, max, parts), gone);
    }
    assert.equal(hp, 0);
  }
});
