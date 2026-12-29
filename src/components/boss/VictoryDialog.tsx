import Link from "next/link";
import { useEffect, useRef } from "react";
import type { BossState } from "@/app/actions";
import { TrophyCard } from "./TrophyCard";

const count = new Intl.NumberFormat("fr-FR");
const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "Europe/Paris" });

// Shown once per victory: the trophy lands in front of the scene.
export function VictoryDialog({ victory, onClose }: { victory: NonNullable<BossState["victory"]>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const share = `${count.format(victory.damage)} dégâts`;
  return (
    <dialog ref={dialog} className="victory" aria-labelledby="victory-title" onClose={onClose}>
      <span className="victory__rays" aria-hidden="true" />
      <div className="victory__content">
        <h2 id="victory-title">{victory.name} est tombé</h2>
        <div className="victory__trophy">
          <TrophyCard trophy={victory} />
        </div>
        <div className="victory__text">
          <p>
            <strong data-gold={victory.gold}>{victory.gold ? "Trophée doré" : "Trophée d'acier"}</strong>
            Le groupe l&apos;a battu {weekday.format(new Date(victory.at))}.{" "}
            {victory.lastHit === null ? "Tu as porté le dernier coup" : `${victory.lastHit} a porté le dernier coup`}
            {victory.best ? `, et personne n'a frappé plus fort que toi : ${share}.` : `, et tu lui as infligé ${share}.`}
          </p>
          <div className="victory__choices">
            <Link href="/boss?vue=trophees" className="forge__open" onClick={() => dialog.current?.close()}>
              Voir mes trophées
            </Link>
            <button type="button" className="forge__secondary" onClick={() => dialog.current?.close()}>
              Fermer
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
