"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { bossState, type BossState, sawHits, sawVictory } from "@/app/actions";
import { type Boss, bossByKey, DAMAGE, partsGone, untilNextPart } from "@/lib/boss";
import { createClient } from "@/lib/supabase/client";
import { setBossPending } from "./pending";
import { SCENES } from "./scenes";
import { createStage, type Volley } from "./stage";
import { TrophyCard } from "./TrophyCard";
import { TrophyRoom } from "./TrophyRoom";
import { VictoryDialog } from "./VictoryDialog";

const count = new Intl.NumberFormat("fr-FR");
const paris = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "Europe/Paris" });
const damage = (n: number) => `${count.format(n)} ${n > 1 ? "dégâts" : "dégât"}`;
const weekday = paris({ weekday: "long" });
const hour = paris({ hour: "numeric" });
const HOUR = 60 * 60 * 1000;

export function BossPage() {
  const params = useSearchParams();
  const [supabase] = useState(createClient);
  // undefined: not known yet. null: signed out.
  const [state, setState] = useState<BossState | "unavailable" | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    // Read once per visit: the session event also fires when the token is renewed, and reading
    // again would throw the cards a second time.
    let player: string | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        player = undefined;
        setState(null);
      } else if (player !== session.user.id) {
        player = session.user.id;
        bossState().then(setState, () => setState("unavailable"));
      }
    });
    return () => {
      data.subscription.unsubscribe();
      // Next keeps a page alive after leaving it: without this, coming back after a booster
      // would show the fight as it was, without the new cards.
      setState(undefined);
    };
  }, [supabase]);

  // What has been watched is forgotten here too: coming back from the trophy room must not play it
  // a second time.
  const forget = useCallback((what: "queue" | "victory") => {
    setState((s) => (s && s !== "unavailable" ? { ...s, [what]: null } : s));
  }, []);

  const message = (text: string) => (
    <header className="masthead boss__masthead">
      <h1>Le boss</h1>
      <p className="empty">{text}</p>
    </header>
  );
  if (!supabase) return message("Les comptes ne sont pas encore configurés sur cette installation.");
  if (state === undefined) return <div className="boss__waiting" />;
  if (state === null) return message("Connecte-toi avec Discord, en haut de la page, pour rejoindre la chasse.");
  if (state === "unavailable") return message("Le boss est introuvable. Réessaie dans un instant.");
  if (params.get("vue") === "trophees") return <TrophyRoom trophies={state.trophies} />;
  const boss = state.boss && bossByKey(state.boss.key);
  if (!state.boss || !boss) {
    return message(`Aucun boss en vue. ${state.next.name} arrive ${weekday.format(new Date(state.next.at))}.`);
  }
  return <Fight key={state.boss.week} state={state} fight={state.boss} boss={boss} forget={forget} />;
}

// --- The health seen at the last visit, kept in the browser: the difference with today, minus
// one's own blows, is what friends did in between.
const HP_KEY = "boss-hp";
function lastSeen(week: string) {
  try {
    const [savedWeek, hp] = (localStorage.getItem(HP_KEY) ?? "").split(" ");
    return savedWeek === week ? Number(hp) || null : null;
  } catch {
    return null;
  }
}
function remember(week: string, hp: number) {
  try {
    localStorage.setItem(HP_KEY, `${week} ${hp}`);
  } catch {
    // Storage is blocked: friends' blows are not replayed.
  }
}

type FightProps = {
  state: BossState;
  fight: NonNullable<BossState["boss"]>;
  boss: Boss;
  forget: (what: "queue" | "victory") => void;
};

function Fight({ state, fight, boss, forget }: FightProps) {
  const { max, week } = fight;
  const [{ queue, victory }] = useState(state); // as they were on arrival
  // What happened since the last visit, worked out once: the cards strike on their own.
  const [volley] = useState((): Volley => {
    const own = queue?.damage ?? 0;
    const friends = Math.max(0, (lastSeen(week) ?? 0) - fight.hp - own);
    return { from: fight.hp + own + friends, to: fight.hp, friends, cards: queue?.cards ?? [] };
  });
  const [now] = useState(() => Date.now());
  const [hp, setHp] = useState(volley.from);
  const [settled, setSettled] = useState(volley.from === volley.to);
  const [lit, setLit] = useState(false); // the scene is drawn: it can fade in
  // The victory of an earlier week opens at once, and the volley waits for it to be closed.
  const earlier = victory !== null && victory.week !== week;
  const [showing, setShowing] = useState(earlier);
  const [held, setHeld] = useState(earlier);

  const canvas = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current || !front.current) return;
    let left = false;
    const stage = createStage({
      canvas: canvas.current,
      front: front.current,
      scene: SCENES[boss.key],
      art: fight.art,
      hp: volley.from,
      max,
      parts: boss.parts,
      onReady: () => setLit(true),
    });
    const run = async () => {
      if (volley.from > volley.to) await stage.play(volley, setHp);
      if (left) return;
      setSettled(true);
      // Watched to the end: it will not be shown again.
      setBossPending(false);
      remember(week, volley.to);
      forget("queue");
      if (queue) sawHits(queue.last).catch(() => {});
      if (victory && !earlier) {
        await stage.finale();
        if (!left) setShowing(true);
      }
    };
    if (!held) run();
    return () => {
      left = true;
      stage.stop();
    };
  }, [held, boss, fight.art, volley, max, week, queue, victory, earlier, forget]);

  // Marked as seen when it opens, not when it closes: one may leave the page from it.
  useEffect(() => {
    if (!showing || !victory) return;
    forget("victory");
    sawVictory(victory.week).catch(() => {});
  }, [showing, victory, forget]);
  const closeVictory = () => {
    setShowing(false);
    setHeld(false);
  };

  const beaten = fight.beatenAt !== null;
  const over = beaten || fight.fled;
  const until = Date.parse(fight.end) - now;
  const golden = now < Date.parse(fight.goldUntil);
  const strongest = state.hunters[0]?.damage ?? 1;
  const nextBoss = `${state.next.name} arrive ${weekday.format(new Date(state.next.at))}`;

  // The line under the health bar.
  const news = () => {
    if (!settled) return null;
    if (beaten) return `Battu ${weekday.format(new Date(fight.beatenAt!))}. ${fight.lastHit ?? "Un joueur"} a porté le dernier coup. ${nextBoss}.`;
    const said: string[] = [];
    if (queue) {
      const broken = partsGone(volley.to, max, boss.parts) - partsGone(volley.to + queue.damage, max, boss.parts);
      said.push(
        `${queue.boosters > 1 ? `Tes ${queue.boosters} derniers boosters ont` : "Ton dernier booster a"} infligé ${damage(queue.damage)}` +
          (broken > 0 ? `, ${broken} ${boss.broken[broken > 1 ? 1 : 0]}.` : "."),
      );
    } else if (volley.friends) said.push(`Tes amis ont infligé ${damage(volley.friends)} depuis ta dernière visite.`);
    said.push(
      fight.fled
        ? `Il s'est enfui avec ${count.format(fight.hp)} ${fight.hp > 1 ? "points" : "point"} de vie, mais il reviendra. ${nextBoss}.`
        : `Encore ${damage(untilNextPart(fight.hp, max, boss.parts))} pour ${boss.next}.`,
    );
    return said.join(" ");
  };

  return (
    <>
      <section className="boss" aria-labelledby="boss-title">
        <canvas ref={canvas} className="boss__scene" data-lit={lit} role="img" aria-label={boss.scene} />
        <span className="boss__shade" aria-hidden="true" />
        <canvas ref={front} className="boss__front" aria-hidden="true" />
        <div className="boss__text">
          <div className="boss__head">
            <h1 id="boss-title">{boss.name}</h1>
            <p className="boss__open">
              <Link href="/" className="forge__open">
                Ouvrir un booster
              </Link>
              <span>
                {state.boosters
                  ? `${state.boosters} ${state.boosters > 1 ? "boosters prêts" : "booster prêt"}`
                  : "Aucun booster prêt"}
              </span>
            </p>
          </div>
          <div className="boss__life">
            <p>
              Points de vie
              <span>
                <strong>{count.format(hp)}</strong> sur {count.format(max)}
              </span>
            </p>
            <span
              className="boss__bar"
              data-marks={boss.parts <= 20}
              style={{ "--hp": hp / max, "--parts": boss.parts } as CSSProperties}
              aria-hidden="true"
            >
              <span className="boss__lost" />
              <span className="boss__left" />
            </span>
          </div>
          <p className="boss__news" aria-live="polite">
            {news()}
          </p>
        </div>
      </section>

      <div className="boss__below">
        {!over && (
          <ul className="boss__facts">
            <Fact icon={TARGET} tone="ember" title={`Faible face à ${boss.weakness.name}`}>
              dégâts triplés pour les cartes de la région et de ses champions
            </Fact>
            <Fact icon={BLADE} tone="ivory" title="Plus une carte est rare, plus elle frappe fort">
              de {DAMAGE.common} dégâts pour une commune à {count.format(DAMAGE.transcendent)} pour une transcendante
            </Fact>
            <Fact icon={CLOCK} tone="hextech" title={remaining(until)}>
              il s&apos;enfuit dimanche à {hour.format(new Date(fight.end))}
            </Fact>
            <Fact icon={CUP} tone="brass" title={golden ? "Trophée doré" : "Trophée d'acier"}>
              {golden ? "s'il tombe avant samedi" : "le doré était à gagner avant samedi"}
            </Fact>
          </ul>
        )}
        <div className="boss__group">
          <section aria-labelledby="hunters-title">
            <h2 id="hunters-title">Les chasseurs</h2>
            {state.hunters.length ? (
              <ol className="hunters">
                {state.hunters.map((h) => (
                  <li key={h.name} data-me={h.me}>
                    <span>
                      <strong>{h.name}</strong>
                      <span>{damage(h.damage)}</span>
                    </span>
                    <span className="hunters__bar" style={{ "--share": h.damage / strongest } as CSSProperties} aria-hidden="true" />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="boss__quiet">Personne ne l&apos;a encore touché. Le premier booster ouvert portera le premier coup.</p>
            )}
          </section>
          <Link href="/boss?vue=trophees" className="boss__prize">
            <TrophyCard trophy={{ ...boss, art: fight.art, gold: beaten ? Date.parse(fight.beatenAt!) < Date.parse(fight.goldUntil) : golden }} />
            <span>
              <strong>{over ? "La salle des trophées" : "Le trophée à gagner"}</strong>
              {over
                ? "Tous les boss que tu as aidé à battre."
                : "Pour chaque joueur qui a touché le boss au moins une fois. Introuvable en booster."}
              <span className="boss__see">Voir mes trophées</span>
            </span>
          </Link>
        </div>
      </div>

      {showing && victory && <VictoryDialog victory={victory} onClose={closeVictory} />}
    </>
  );
}

// "Encore 3 jours", then "Encore 5 heures" on the last day.
function remaining(ms: number) {
  const hours = Math.floor(ms / HOUR);
  if (hours < 1) return "Moins d'une heure";
  if (hours < 24) return `Encore ${hours} ${hours > 1 ? "heures" : "heure"}`;
  const days = Math.floor(hours / 24);
  return `Encore ${days} ${days > 1 ? "jours" : "jour"}`;
}

const TARGET = (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" />
  </>
);
const BLADE = <path d="M20 3.5 9.5 14M20 3.5h-4.5L6.5 12.5l5 5 9-9zM4.5 14.5l5 5M7 17l-3.5 3.5" />;
const CLOCK = (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v5l3.5 2" />
  </>
);
const CUP = <path d="M7 4h10v5a5 5 0 0 1-10 0zM7 5.5H4c0 3 1.2 4.7 3.3 5M17 5.5h3c0 3-1.2 4.7-3.3 5M12 14v4M8.5 20h7M10 18h4" />;

function Fact({ icon, tone, title, children }: { icon: ReactNode; tone: string; title: string; children: ReactNode }) {
  return (
    <li data-tone={tone}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {icon}
      </svg>
      <span>
        <strong>{title}</strong>
        {children}
      </span>
    </li>
  );
}
