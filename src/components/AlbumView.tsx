"use client";

import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { albumCards, type AlbumSlot, type AlbumSummary, buyCard, cardDetail, setWanted, setWantedSlot } from "@/app/actions";
import { SEALS, sealNeed, sealPay } from "@/lib/albums";
import { RARITY_LABEL } from "@/lib/card";
import { essences, essenceWord, isSecret, PRICE } from "@/lib/forge";
import { AlbumSeal, Gauge } from "./AlbumSeal";
import { CardDialog } from "./CardDialog";
import { CardFace, cardClass, cardLabel, lookProps } from "./CardFace";
import { Gem } from "./Gem";
import { WantedButton } from "./WantedButton";

type Shown = Extract<AlbumSlot, { owned: boolean }>;
type Hidden = Exclude<AlbumSlot, Shown>;

const count = new Intl.NumberFormat("fr-FR");

// A card nobody has found, opened: why it is hidden, and the notice that can be put up for it.
function HiddenDialog({ slot, onClose, children }: { slot: Hidden; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="gift-box unknown" aria-labelledby="unknown-title" onClose={onClose}>
      <h2 id="unknown-title">Carte inconnue</h2>
      <p className="unknown__rarity" data-rarity={slot.rarity}>
        <Gem rarity={slot.rarity} />
        {RARITY_LABEL[slot.rarity]}
      </p>
      <p>
        Personne du groupe ne l&apos;a encore trouvée : son nom et son image restent secrets. Avec un avis de recherche, celui
        qui la trouve saura que tu la veux et pourra te l&apos;offrir.
      </p>
      {children}
      <form method="dialog">
        <button className="forge__secondary">Fermer</button>
      </form>
    </dialog>
  );
}

// An open album: how far it is, what each seal pays, and all its cards.
export function AlbumView({
  album,
  cover,
  back,
  wanted,
  essence,
  onChange,
}: {
  album: AlbumSummary;
  cover: ReactNode;
  back: ReactNode;
  wanted: Set<string> | null; // null: notices are not available
  essence: number;
  onChange: () => Promise<void>;
}) {
  const [slots, setSlots] = useState<AlbumSlot[] | null | undefined>(undefined);
  const [missingOnly, setMissingOnly] = useState(false);
  const [opened, setOpened] = useState<Shown | null>(null);
  const [unknown, setUnknown] = useState<number | null>(null); // place of the unknown card opened
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => setSlots(await albumCards(album.id).catch(() => null)), [album.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the request, not during the effect
    load();
  }, [load]);

  const open = (slot: Shown) => {
    setOpened(slot);
    setMessage(null);
    // Lists carry light cards: the texts arrive a moment after the card opens.
    cardDetail(slot.card.id).then(
      (card) => card && setOpened((current) => (current?.card.id === card.id ? { ...current, card } : current)),
      () => {},
    );
  };
  const buy = async (slot: Shown) => {
    setBusy(true);
    setMessage(null);
    const result = await buyCard(slot.card.id).catch(() => ({ ok: false, reason: "unavailable" }) as const);
    if (result.ok) {
      setOpened({ ...slot, owned: true });
      window.dispatchEvent(new Event("collection-changed"));
      await Promise.all([load(), onChange()]);
    } else {
      setMessage(result.reason === "not-enough" ? "Tu n'as pas assez d'essence." : "L'achat n'a pas abouti. Réessaie dans un instant.");
    }
    setBusy(false);
  };

  const { have, total, seals } = album;
  const left = seals < SEALS.length ? sealNeed(seals, total) - have : 0;
  const hidden = slots?.filter((slot): slot is Hidden => !slot.card) ?? [];
  const openedUnknown = hidden.find((slot) => slot.slot === unknown);
  const shown = missingOnly ? slots?.filter((slot) => !slot.card || !slot.owned) : slots;

  return (
    <>
      <div className="album">
        {cover}
        <div className="album__head">
          <div className="album__top">
            {back}
            <p className="purse">
              <strong>{count.format(essence)}</strong> {essenceWord(essence)}
            </p>
          </div>
          <h1>{album.name}</h1>
          <p className="album__count">
            <strong>
              {have} {have > 1 ? "cartes" : "carte"} sur {total}
            </strong>
            {left > 0 && `, encore ${left} pour le sceau ${SEALS[seals].name}`}
            {seals === SEALS.length && ", album complet"}
          </p>
          <Gauge value={have} total={total} label={`${have} sur ${total}`} marks />
          <ol className="album__seals">
            {SEALS.map((seal, i) => (
              <li key={seal.name} data-won={i < seals}>
                <AlbumSeal seal={i} won={i < seals} />
                <strong>{seal.name}</strong>
                <span>{sealNeed(i, total)} cartes</span>
                <span>+{essences(sealPay(i, total))}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <div className="tally">
        <h2>Les cartes</h2>
        <button type="button" className="switch" aria-pressed={missingOnly} onClick={() => setMissingOnly(!missingOnly)}>
          <span className="switch__track" aria-hidden="true" />
          Celles qui me manquent
        </button>
      </div>
      {hidden.length > 0 && (
        <p className="album__secret">
          <strong>
            {hidden.length > 1 ? `${hidden.length} cartes de cet album restent cachées` : "Une carte de cet album reste cachée"}
          </strong>
          À partir de légendaire, une carte garde son secret tant que personne du groupe ne l&apos;a trouvée. Dès qu&apos;un
          joueur la trouve, tout le monde la voit.{" "}
          {wanted && "Touche une carte cachée pour lancer un avis de recherche."}
        </p>
      )}
      {slots === null && <p className="empty">Cet album ne s&apos;ouvre pas. Réessaie dans un instant.</p>}
      {slots === undefined && <p className="albums__none">Ouverture de l&apos;album…</p>}
      {shown?.length === 0 && <p className="empty">Il ne te manque aucune carte ici.</p>}
      <ul className="grid-cards">
        {shown?.map((slot) =>
          slot.card ? (
            <li key={slot.card.id}>
              <button
                type="button"
                className={`${cardClass(slot.card)}${slot.owned ? "" : " card--missing"}`}
                data-rarity={slot.card.rarity}
                {...lookProps(slot.look)}
                aria-label={`${cardLabel(slot.card)}${slot.owned ? "" : ", pas encore dans ta collection"}`}
                onClick={() => open(slot)}
              >
                <CardFace card={slot.card} />
              </button>
              {wanted?.has(slot.card.id) && <span className="card__wanted">Avis</span>}
            </li>
          ) : (
            <li key={`secret-${slot.slot}`}>
              <button
                type="button"
                className="card card--locked"
                data-rarity={slot.rarity}
                aria-label={`Carte inconnue, ${RARITY_LABEL[slot.rarity]}${slot.wanted ? ", avis de recherche affiché" : ""}`}
                onClick={() => setUnknown(slot.slot)}
              >
                <span className="card__art">
                  <Gem rarity={slot.rarity} className="card__sigil" />
                </span>
                <Gem rarity={slot.rarity} className="card__gem" />
              </button>
              {slot.wanted && <span className="card__wanted">Avis</span>}
            </li>
          ),
        )}
      </ul>

      {openedUnknown && (
        <HiddenDialog slot={openedUnknown} onClose={() => setUnknown(null)}>
          {wanted && (
            <WantedButton
              pin={(next) => setWantedSlot(album.id, openedUnknown.slot, next)}
              wanted={openedUnknown.wanted}
              onChange={() => Promise.all([load(), onChange()])}
            />
          )}
        </HiddenDialog>
      )}

      <CardDialog card={opened?.card ?? null} look={opened?.look} onClose={() => setOpened(null)}>
        {opened && !opened.owned && (
          <div className="anvil__own">
            <p>Pas encore dans ta collection.</p>
            {!isSecret(opened.card.rarity) && (
              <>
                <button
                  type="button"
                  className="anvil__buy"
                  disabled={busy || essence < PRICE[opened.card.rarity]}
                  onClick={() => buy(opened)}
                >
                  {busy ? "Achat…" : `Acheter · ${essences(PRICE[opened.card.rarity])}`}
                </button>
                <p>Tu as {essences(essence)}.</p>
              </>
            )}
            {wanted && (
              <WantedButton
                key={opened.card.id}
                pin={(next) => setWanted(opened.card.id, next)}
                wanted={wanted.has(opened.card.id)}
                onChange={onChange}
              />
            )}
            {message && <p role="alert">{message}</p>}
          </div>
        )}
        {opened?.owned && (
          <div className="anvil__own">
            <p>Dans ta collection.</p>
          </div>
        )}
      </CardDialog>
    </>
  );
}
