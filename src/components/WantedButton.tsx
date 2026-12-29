"use client";

import { useState } from "react";
import type { WantedResult } from "@/app/actions";
import { MAX_WANTED } from "@/lib/albums";

const REFUSED: Record<string, string> = {
  "too-many": `Tu as déjà ${MAX_WANTED} avis affichés. Retires-en un depuis la page Albums.`,
  owned: "Tu as déjà cette carte.",
  undiscovered: "Personne n'a encore trouvé cette carte : lance l'avis depuis son album.",
  "signed-out": "Ta session a expiré. Reconnecte-toi pour continuer.",
};

// Puts a missing card up as wanted, or takes the notice down: `pin` asks the server, `onChange`
// follows once it agreed.
export function WantedButton({
  pin,
  wanted,
  onChange,
}: {
  pin: (wanted: boolean) => Promise<WantedResult>;
  wanted: boolean;
  onChange: (wanted: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const toggle = async () => {
    setBusy(true);
    setRefused(null);
    const result = await pin(!wanted).catch(() => ({ ok: false, reason: "unavailable" }) as const);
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
