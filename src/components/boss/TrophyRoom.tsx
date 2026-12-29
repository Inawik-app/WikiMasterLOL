import Link from "next/link";
import type { PointerEvent } from "react";
import type { Trophy } from "@/app/actions";
import { BOSSES } from "@/lib/boss";
import { TrophyCard } from "./TrophyCard";

const date = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });

// A trophy leans towards the pointer.
function lean(event: PointerEvent<HTMLElement>) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--ry", `${((event.clientX - box.left) / box.width - 0.5) * 34}deg`);
  event.currentTarget.style.setProperty("--rx", `${((event.clientY - box.top) / box.height - 0.5) * -26}deg`);
}
function straighten(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty("--ry");
  event.currentTarget.style.removeProperty("--rx");
}

export function TrophyRoom({ trophies }: { trophies: Trophy[] }) {
  const golden = trophies.filter((t) => t.gold).length;
  return (
    <div className="room">
      <Link href="/boss" className="forge__secondary room__back">
        ← Le boss
      </Link>
      <header className="masthead">
        <h1>Salle des trophées</h1>
        <p className="masthead__lede">
          {trophies.length ? (
            <>
              <strong>
                {trophies.length} {trophies.length > 1 ? "trophées" : "trophée"} sur {BOSSES.length}
              </strong>
              {golden > 0 && `, dont ${golden} ${golden > 1 ? "dorés" : "doré"}`}
            </>
          ) : (
            "Touche un boss avant qu'il ne tombe : son trophée viendra ici."
          )}
        </p>
      </header>
      <ul className="room__shelf">
        {BOSSES.map((boss) => {
          const trophy = trophies.find((t) => t.boss === boss.key);
          return (
            <li key={boss.key}>
              {trophy ? (
                <span className="room__stand" onPointerMove={lean} onPointerLeave={straighten}>
                  <TrophyCard trophy={trophy} />
                </span>
              ) : (
                <span className="room__stand">
                  <span className="trophy trophy--missing" />
                </span>
              )}
              <span className="room__ledge" aria-hidden="true" />
              <p>
                {trophy ? (
                  <>
                    <strong data-gold={trophy.gold}>{trophy.gold ? "Trophée doré" : "Trophée d'acier"}</strong>
                    Battu {trophy.times > 1 ? `${trophy.times} fois` : date.format(new Date(trophy.at))}
                  </>
                ) : (
                  <>
                    <strong>{boss.name}</strong>
                    Pas encore battu
                  </>
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
