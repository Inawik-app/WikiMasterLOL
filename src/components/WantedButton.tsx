"use client";

import { useState } from "react";
import { setWanted } from "@/app/actions";
import { MAX_WANTED } from "@/lib/albums";

const REFUSED: Record<string, string> = {
  "too-many": `Tu as déjà ${MAX_WANTED} avis affichés. Retires-en un depuis la page Albums.`,
  owned: "Tu as déjà cette carte.",
  undiscovered: "Personne dans le groupe n'a encore cette carte : aucun ami ne pourrait te la donner.",
  "signed-out": "Ta session a expiré. Reconnecte-toi pour continuer.",
};

// Puts a missing card up as wanted, or takes the notice down. `onChange` once the server agreed.
export function WantedButton({ cardId, wanted, onChange }: { cardId: string; wanted: boolean; onChange: (wanted: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setRefused(null);
    const result = await setWanted(cardId, !wanted).catch(() => ({ ok: false, reason: "unavailable" }) as const);
    if (result.ok) onChange(!wanted);
    else setRefused(REFUSED[result.reason] ?? "L'avis n'a pas été enregistré. Réessaie dans un instant.");
    setBusy(false);
  };

  return (
    <>
      <button type="button" className="forge__secondary" disabled={busy} onClick={toggle}>
        {wanted ? "Retirer l'avis de recherche" : "Afficher un avis de recherche"}
      </button>
      {refused && <p role="alert">{refused}</p>}
    </>
  );
}
