import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { type Boss, bossHealth, bossWeek, cardDamage, plainDamage, weakCards } from "./boss";
import { albumById, cardById } from "./catalogue";
import { announceBoss, announceBossBeaten } from "./discord";
import { readAll } from "./supabase/server";

// Server only. The boss of the week in the database: waking it up, and striking it.

export type BossRow = { week: string; boss: string; max_hp: number; hp: number; beaten_at: string | null; last_hit: string | null };

const HISTORY_MS = 28 * 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const weak = new Map<string, Set<string>>();
function weakTo(boss: Boss) {
  if (!weak.has(boss.key)) weak.set(boss.key, weakCards(boss, albumById().values()));
  return weak.get(boss.key)!;
}
// A card that left the catalogue since it was drawn counts as a common one.
export const blowOf = (boss: Boss, cardId: string) => cardDamage(cardById().get(cardId)?.rarity ?? "common", weakTo(boss).has(cardId));
const damageOf = (boss: Boss, cardIds: string[]) => cardIds.reduce((sum, id) => sum + blowOf(boss, id), 0);
export const bossArt = (boss: Boss) => cardById().get(boss.card)?.image ?? "";

// What the cards drawn by the whole group over the last four weeks would have dealt to this
// boss, per week, without the luck of the rarest ones. A group that started less than four weeks ago is measured on what there is.
async function weeklyDamage(admin: SupabaseClient, boss: Boss, now: Date) {
  const rows = await readAll<{ card_id: string; drawn_at: string }>((from, to) =>
    admin
      .from("draws")
      .select("card_id, drawn_at")
      .gte("drawn_at", new Date(now.getTime() - HISTORY_MS).toISOString())
      .order("drawn_at")
      .order("user_id")
      .order("card_id")
      .range(from, to),
  );
  if (!rows.length) return 0;
  const weeks = Math.max(1, (now.getTime() - Date.parse(rows[0].drawn_at)) / WEEK_MS);
  const plain = (id: string) => plainDamage(cardById().get(id)?.rarity ?? "common", weakTo(boss).has(id));
  return rows.reduce((sum, row) => sum + plain(row.card_id), 0) / weeks;
}

// The boss of this week, as it stands. The first request of the week wakes it up and tells the
// group. Null on Sunday evening if nobody came all week, and when migration 0015 is missing.
export async function bossOfWeek(admin: SupabaseClient, now = new Date()): Promise<BossRow | null> {
  const { week, boss, start, end } = bossWeek(now);
  const read = () => admin.from("bosses").select("week, boss, max_hp, hp, beaten_at, last_hit").eq("week", week).maybeSingle();
  const { data, error } = await read();
  if (error || data || now >= end) return data;

  const left = (end.getTime() - now.getTime()) / (end.getTime() - start.getTime());
  const health = bossHealth(await weeklyDamage(admin, boss, now), left);
  // The primary key lets only one of two simultaneous requests through: that one announces it.
  const { error: late } = await admin.from("bosses").insert({ week, boss: boss.key, max_hp: health, hp: health });
  if (!late) after(() => announceBoss(boss, health, bossArt(boss)));
  return (await read()).data;
}

export type BossBlow = { name: string; damage: number; beaten: boolean };

// The cards of a booster strike the boss. Null when there is nothing to strike (already beaten,
// Sunday evening, migration 0015 missing): the boss must never break a booster.
export async function strikeBoss(admin: SupabaseClient, userId: string, cardIds: string[]): Promise<BossBlow | null> {
  try {
    const now = new Date();
    const { week, boss, goldUntil, end } = bossWeek(now);
    if (now >= end) return null;
    const damage = damageOf(boss, cardIds);
    const hit = () =>
      admin.rpc("hit_boss", {
        p_week: week,
        p_user: userId,
        p_cards: cardIds,
        p_damage: damage,
        p_gold_until: goldUntil.toISOString(),
      });
    let { data: left, error } = await hit();
    if (!error && left === null && (await bossOfWeek(admin, now))) ({ data: left, error } = await hit());
    if (error) throw new Error(error.message);
    if (left === null || left < 0) return null;
    if (left === 0) after(() => tellVictory(admin, boss, week, now < goldUntil));
    return { name: boss.name, damage, beaten: left === 0 };
  } catch (error) {
    console.error("strikeBoss failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

// Damage dealt to the boss of a week by each player, strongest first.
export async function hunters(admin: SupabaseClient, week: string) {
  const [hits, { data: profiles }] = await Promise.all([
    readAll<{ user_id: string; damage: number }>((from, to) =>
      admin.from("boss_hits").select("user_id, damage").eq("week", week).order("id").range(from, to),
    ),
    admin.from("profiles").select("id, username"),
  ]);
  const total = new Map<string, number>();
  for (const hit of hits) total.set(hit.user_id, (total.get(hit.user_id) ?? 0) + hit.damage);
  return [...total]
    .map(([id, damage]) => ({ id, name: (profiles?.find((p) => p.id === id)?.username as string | undefined) ?? "Un joueur", damage }))
    .sort((a, b) => b.damage - a.damage);
}

async function tellVictory(admin: SupabaseClient, boss: Boss, week: string, gold: boolean) {
  const [ranking, { data: row }] = await Promise.all([
    hunters(admin, week),
    admin.from("bosses").select("last_hit").eq("week", week).maybeSingle(),
  ]);
  await announceBossBeaten(boss, ranking.find((h) => h.id === row?.last_hit)?.name ?? "Un joueur", ranking, gold, bossArt(boss));
}
