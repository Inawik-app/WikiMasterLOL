import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildAlbums, FAMILIES, sealNeed, sealPay, sealsReached } from "./albums.ts";

const read = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), "utf8"));
const albums = buildAlbums(read("cards.json"), read("skin-lines.json"));

test("a seal is reached at a quarter, half, three quarters and all of the album", () => {
  assert.deepEqual([0, 1, 2, 4, 5, 6, 7].map((have) => sealsReached(have, 7)), [0, 0, 1, 2, 2, 3, 4]);
  assert.equal(sealNeed(3, 7), 7);
  assert.equal(sealsReached(0, 0), 0);
});

test("a bigger album pays more, and each seal more than the one before", () => {
  for (const total of [5, 19, 218]) {
    const pays = [0, 1, 2, 3].map((seal) => sealPay(seal, total));
    assert.deepEqual(pays, [...pays].sort((a, b) => a - b));
    assert.ok(pays[0] > 0);
  }
  assert.ok(sealPay(3, 218) > sealPay(3, 19));
});

test("the catalogue fills every family, without a card twice in one album", () => {
  for (const family of FAMILIES) assert.ok(albums.some((a) => a.family === family), family);
  assert.equal(new Set(albums.map((a) => a.id)).size, albums.length);
  for (const album of albums) assert.equal(new Set(album.cards.map((c) => c.id)).size, album.cards.length, album.id);
  const placed = new Set(albums.flatMap((a) => a.cards.map((c) => c.id)));
  assert.deepEqual(read("cards.json").filter((c: { id: string }) => !placed.has(c.id)), [], "cards in no album");
  assert.ok(albums.find((a) => a.id === "theme:legends")!.cards.every((c) => c.type === "account"));
  const annie = albums.find((a) => a.id === "champion:1")!;
  for (const id of ["champion:1", "ability:1:Q", "skin:60001301"]) assert.ok(annie.cards.some((c) => c.id === id), id);
});
