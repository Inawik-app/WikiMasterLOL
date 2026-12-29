"use client";

import { type ReactNode, useState } from "react";
import { type AlbumsState, type FriendWanted, giveToFriend, setWanted } from "@/app/actions";
import { MAX_WANTED } from "@/lib/albums";
import { CardFace, cardClass, cardLabel, type FaceCard } from "./CardFace";

function Notice({ card, note, children }: { card: FaceCard; note: string; children: ReactNode }) {
  return (
    <li className="notice">
      <p className="notice__title">Avis de recherche</p>
      <div className={cardClass(card)} data-rarity={card.rarity} role="img" aria-label={cardLabel(card)}>
        <CardFace card={card} />
      </div>
      <p className="notice__note">{note}</p>
      {children}
    </li>
  );
}

const since = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long" });

// The wall of wanted notices: the player's own, then those of their friends.
export function WantedBoard({ board, onChange }: { board: NonNullable<AlbumsState["wanted"]>; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const free = MAX_WANTED - board.mine.length;

  const run = async (action: () => Promise<{ ok: boolean }>, done: string | null, failed: string) => {
    setBusy(true);
    setMessage(null);
    const result = await action().catch(() => ({ ok: false }));
    setMessage(result.ok ? done : failed);
    await onChange();
    setBusy(false);
  };
  // This gives the player's own copy, unlike a wanted duplicate on the bench: it is asked first.
  const give = ({ card, friend }: FriendWanted) => {
    if (!window.confirm(`Donner ${card.name} à ${friend.username} ? La carte quitte ta collection, avec son rang et ses chromas.`)) return;
    run(
      () => giveToFriend(friend.id, [card.id], 0),
      `C'est donné : ${card.name} pour ${friend.username}.`,
      "Le don n'a pas abouti. Réessaie dans un instant.",
    );
  };

  return (
    <>
      {message && (
        <p className="albums__news" role="status">
          {message}
        </p>
      )}
      <section className="albums__part" aria-labelledby="mine-title">
        <h2 id="mine-title">Les tiens</h2>
        <ul className="notices">
          {board.mine.map(({ card, pinnedAt }) => (
            <Notice key={card.id} card={card} note={`Affiché depuis le ${since.format(new Date(pinnedAt))}`}>
              <button
                type="button"
                className="forge__secondary"
                disabled={busy}
                onClick={() => run(() => setWanted(card.id, false), null, "L'avis n'a pas été retiré. Réessaie dans un instant.")}
              >
                Retirer l&apos;avis
              </button>
            </Notice>
          ))}
          {free > 0 && (
            <li className="notice notice--free">
              <p>
                {free > 1 ? `Encore ${free} avis possibles.` : "Encore un avis possible."} Ouvre une carte qui te manque, dans
                un album ou au catalogue, pour l&apos;afficher ici.
              </p>
            </li>
          )}
        </ul>
      </section>
      <section className="albums__part" aria-labelledby="friends-wanted-title">
        <h2 id="friends-wanted-title">Ceux de tes amis</h2>
        {board.friends.length ? (
          <ul className="notices">
            {board.friends.map((wanted) => (
              <Notice key={`${wanted.friend.id}/${wanted.card.id}`} card={wanted.card} note={`Recherchée par ${wanted.friend.username}`}>
                {wanted.have ? (
                  <button type="button" className="anvil__buy" disabled={busy} onClick={() => give(wanted)}>
                    Donner la mienne
                  </button>
                ) : (
                  <p className="notice__none">Tu ne l&apos;as pas encore</p>
                )}
              </Notice>
            ))}
          </ul>
        ) : (
          <p className="albums__none">Aucun ami ne cherche de carte en ce moment.</p>
        )}
      </section>
    </>
  );
}
