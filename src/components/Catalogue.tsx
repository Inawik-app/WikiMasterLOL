"use client";

import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buyCard, buyChroma, cardDetail, collectionState, type CollectionState, type Owned, pickChroma, setFavorite } from "@/app/actions";
import { type CardType, RARITIES, RARITY_LABEL, type Rarity, type Source, SOURCE_LABEL, SOURCES, TYPE_LABEL, TYPE_SOURCE } from "@/lib/card";
import { essences, isSecret, PRICE, SECRET_RARITIES } from "@/lib/forge";
import { RANKS } from "@/lib/upgrades";
import { createClient } from "@/lib/supabase/client";
import { CardDialog } from "./CardDialog";
import { ChromaPicker } from "./ChromaPicker";
import { CardFace, cardClass, cardLabel, type FaceCard, type Look, lookProps } from "./CardFace";
import { Gem, GemDefs } from "./Gem";

const PAGE = 60;
const TYPES = Object.keys(TYPE_LABEL) as CardType[];
// Lowercase and strip accents, so "ecu" finds "Écu".
const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const count = new Intl.NumberFormat("fr-FR");

// One cell of the grid: a card the player may see, or a secret one nobody has found yet.
type Item =
  | ({ kind: "card"; key: string; rarity: Rarity; card: FaceCard; owned: boolean; found: boolean; by?: string } & Partial<Owned>)
  | { kind: "secret"; key: string; rarity: Rarity };
type CardItem = Extract<Item, { kind: "card" }>;

// The frame an owned card wears: its rank, or the colours of the chroma chosen.
const lookOf = (item: CardItem): Look => ({
  rank: item.rank,
  colors: item.options?.find((option) => option.id === item.chroma)?.colors,
});

// `cards` holds every card below legendary. The rarer ones are secret: the page only knows
// how many exist (`secretTotals`) until the server says which ones the group has found.
// `view` "collection" keeps only the cards the player owns, or the ones `friend` owns.
export function Catalogue({
  cards,
  secretTotals,
  total,
  view = "catalogue",
  friend,
  select,
}: {
  cards: FaceCard[];
  secretTotals: Record<Rarity, number>;
  total: number; // every card of the game, secret ones included
  view?: "catalogue" | "collection";
  friend?: { id: string; username: string };
  // Picking mode: a click ticks a card instead of opening it. `blocked` cards cannot be picked.
  select?: { picked: Set<string>; blocked: Set<string>; toggle: (cardId: string) => void };
}) {
  const mine = view === "collection";
  const [source, setSource] = useState<Source | "all">("all");
  const [type, setType] = useState<CardType | "all">("all");
  const [rarity, setRarity] = useState<Rarity | null>(null);
  const [query, setQuery] = useState("");
  const [foundOnly, setFoundOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [opened, setOpened] = useState<CardItem | null>(null);
  const [favOnly, setFavOnly] = useState(false);
  // A chroma being previewed on the opened card: its colours, null for the original look.
  const [preview, setPreview] = useState<string[] | null | undefined>(undefined);
  // Collection filters for chromas: skins that have some, and skins with a chroma to choose.
  const [chromaFilter, setChromaFilter] = useState<"all" | "skins" | "pending">("all");
  const [sort, setSort] = useState<"rarity" | "recent" | "name">("rarity");
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // undefined: not known yet. null: signed out, or the collection cannot be read; the catalogue
  // then shows as a plain catalogue.
  const [state, setState] = useState<CollectionState | null | undefined>(undefined);
  const [supabase] = useState(createClient);
  const sentinel = useRef<HTMLDivElement>(null);

  // If the collection cannot be read, the page stays a plain catalogue.
  const friendId = friend?.id;
  const refresh = useCallback(async () => setState(await collectionState(friendId, mine).catch(() => null)), [friendId, mine]);
  useEffect(() => {
    if (!supabase) return;
    // Read the collection again whenever the player signs in or out.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) refresh();
      else setState(null);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase, refresh]);

  const items = useMemo(() => {
    const owned = new Map(state?.owned.map((o) => [o.id, o]));
    const discovered = new Set(state?.discovered);
    const list: Item[] = [];
    const found: Partial<Record<Rarity, number>> = {};
    for (const { card, by } of state?.revealed ?? []) {
      found[card.rarity] = (found[card.rarity] ?? 0) + 1;
      list.push({ kind: "card", key: card.id, rarity: card.rarity, card, owned: owned.has(card.id), found: true, by, ...owned.get(card.id) });
    }
    for (const r of SECRET_RARITIES) {
      for (let i = found[r] ?? 0; i < secretTotals[r]; i++) list.push({ kind: "secret", key: `${r}-${i}`, rarity: r });
    }
    // Signed out, nothing is "missing": the page is a plain catalogue.
    // A collection page has no catalogue of its own: its cards come with the state.
    for (const card of mine ? (state?.cards ?? []) : cards) {
      list.push({
        kind: "card",
        key: card.id,
        rarity: card.rarity,
        card,
        owned: state ? owned.has(card.id) : true,
        found: discovered.has(card.id),
        ...owned.get(card.id),
      });
    }
    // Rarest first; within a rarity, found cards come before the silhouettes.
    return list.sort((a, b) => RARITIES.indexOf(b.rarity) - RARITIES.indexOf(a.rarity));
  }, [cards, secretTotals, state, mine]);

  const searchIndex = useMemo(
    () => new Map(items.map((it) => [it.key, it.kind === "card" ? fold(`${it.card.name} ${it.card.subtitle ?? ""}`) : ""])),
    [items],
  );

  // Rarity counts follow the other filters, so the rack shows the pyramid of what is on screen.
  const beforeRarity = useMemo(() => {
    const q = fold(query.trim());
    return items.filter((it) => {
      // A silhouette has no source, no type and no name.
      if (it.kind === "secret") return source === "all" && type === "all" && !q && !mine && !foundOnly;
      if (source !== "all" && TYPE_SOURCE[it.card.type] !== source) return false;
      if (mine ? !it.owned || (favOnly && !it.fav) : foundOnly && !it.found) return false;
      if (mine && chromaFilter === "skins" && !it.options) return false;
      if (mine && chromaFilter === "pending" && !it.picks) return false;
      // Picking a gift: the cards the friend already has cannot be given, so they are not shown.
      if (select?.blocked.has(it.card.id)) return false;
      return (type === "all" || it.card.type === type) && (!q || searchIndex.get(it.key)!.includes(q));
    });
  }, [items, searchIndex, source, type, query, mine, foundOnly, favOnly, chromaFilter, select?.blocked]);
  // Chromas earned by duplicates and not chosen yet, all skins together.
  const pendingChromas = state?.owned.reduce((sum, o) => sum + (o.picks ?? 0), 0) ?? 0;

  const rarityCount = useMemo(() => {
    const counts = Object.fromEntries(RARITIES.map((r) => [r, 0])) as Record<Rarity, number>;
    for (const it of beforeRarity) counts[it.rarity]++;
    return counts;
  }, [beforeRarity]);

  // `items` come rarest first. The other orders only exist in a collection, where every item is a card.
  // The types of the source picked: a second row of tabs, only when there is something to choose.
  const sourceTypes = source === "all" ? [] : TYPES.filter((t) => TYPE_SOURCE[t] === source);

  const results = useMemo(() => {
    const list = rarity ? beforeRarity.filter((it) => it.rarity === rarity) : beforeRarity;
    if (sort === "rarity") return list;
    const cardsOnly = list.filter((it) => it.kind === "card");
    return sort === "name"
      ? cardsOnly.sort((a, b) => a.card.name.localeCompare(b.card.name, "fr"))
      : cardsOnly.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  }, [beforeRarity, rarity, sort]);
  const shown = results.slice(0, limit);
  // Among the cards on screen (all filters applied): those the player owns, and those nobody in
  // the group has found yet. A silhouette is a secret card nobody has found.
  const ownedHere = results.filter((it) => it.kind === "card" && it.owned).length;
  const undiscoveredHere = results.filter((it) => it.kind === "secret" || !it.found).length;

  // Load the next page when the end of the grid comes near. Re-created after each page
  // so it fires again if the sentinel is still in view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setLimit((current) => current + PAGE),
      { rootMargin: "800px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [limit, results.length]);

  const open = (item: CardItem) => {
    setOpened(item);
    setNotice(null);
    // Lists carry light cards: the texts arrive a moment after the card opens.
    cardDetail(item.card.id).then(
      (card) => card && setOpened((current) => (current?.card.id === card.id ? { ...current, card } : current)),
      () => {},
    );
  };

  const buy = async (item: CardItem) => {
    setBuying(true);
    setNotice(null);
    const result = await buyCard(item.card.id);
    if (result.ok) {
      setOpened({ ...item, owned: true });
      window.dispatchEvent(new Event("collection-changed"));
    } else {
      setNotice(
        result.reason === "not-enough"
          ? "Tu n'as pas assez d'essence."
          : result.reason === "owned"
            ? "Tu as déjà cette carte."
            : "L'achat n'a pas abouti. Réessaie dans un instant.",
      );
    }
    await refresh();
    setBuying(false);
  };


  // Shown at once; the server is told in the background, and the collection read again.
  const favorite = async (item: CardItem) => {
    const fav = !item.fav;
    const id = item.card.id;
    setState((s) => s && { ...s, owned: s.owned.map((o) => (o.id === id ? { ...o, fav } : o)) });
    setOpened((current) => (current?.card.id === id ? { ...current, fav } : current));
    const result = await setFavorite(id, fav);
    if (!result.ok) {
      setNotice("Le favori n'a pas été enregistré. Réessaie dans un instant.");
      await refresh();
    }
  };
  // The star on the corner of a card: on the player's own cards, outside picking mode.
  const canStar = Boolean(state) && !friend && !select;

  // Changes one owned card in the collection kept on the page.
  const patchOwned = (id: string, changes: Partial<Owned>) =>
    setState((s) => s && { ...s, owned: s.owned.map((o) => (o.id === id ? { ...o, ...changes } : o)) });

  // Wears a chroma, unlocking it first if a pick is left. Clicking the one worn takes it off.
  const wear = async (item: CardItem, chromaId: number) => {
    const unlocked = item.unlocked ?? [];
    const next = item.chroma === chromaId ? null : chromaId;
    const isNew = next !== null && !unlocked.includes(next);
    setNotice(null);
    const changes = {
      chroma: next ?? undefined,
      unlocked: isNew ? [...unlocked, next] : unlocked,
      picks: isNew ? (item.picks ?? 0) - 1 : item.picks,
    };
    setOpened({ ...item, ...changes });
    patchOwned(item.card.id, changes);
    const result = await pickChroma(item.card.id, next).catch(() => ({ ok: false }));
    if (!result.ok) {
      setOpened(item);
      setNotice("Le chroma n'a pas été enregistré. Réessaie dans un instant.");
      await refresh();
    }
  };

  // A locked chroma, with no pick left: it can be bought with essence, after a word of warning.
  // The picker shows the price and asks for a click on « Acheter » first: no second question.
  const purchaseChroma = async (item: CardItem, chromaId: number) => {
    setNotice(null);
    const result = await buyChroma(item.card.id, chromaId).catch(() => ({ ok: false, reason: "unavailable" }) as const);
    if (result.ok) {
      const changes = { chroma: chromaId, unlocked: [...(item.unlocked ?? []), chromaId] };
      setOpened((current) => (current?.card.id === item.card.id ? { ...current, ...changes } : current));
      patchOwned(item.card.id, changes);
    } else {
      setNotice(result.reason === "not-enough" ? "Tu n'as pas assez d'essence." : "L'achat n'a pas abouti. Réessaie dans un instant.");
    }
    await refresh();
  };

  // Where the opened card stands in the player's collection, and what they can do about it.
  const ownership = opened && state && !friend && (
    <div className="anvil__own">
      {opened.owned ? (
        <>
          <p>Dans ta collection{opened.by ? ` · découverte par ${opened.by}` : ""}</p>
          <button type="button" className="forge__secondary" aria-pressed={Boolean(opened.fav)} onClick={() => favorite(opened)}>
            {opened.fav ? "★ Retirer des favoris" : "☆ Ajouter aux favoris"}
          </button>
          {opened.rank && (
            <p>
              Rang <strong>{RANKS[opened.rank - 1]}</strong> ({opened.rank} sur {RANKS.length}).{" "}
              {opened.rank < RANKS.length ? "Chaque doublon le fait monter d'un rang." : "Le plus haut rang."}
            </p>
          )}
          {opened.options && (
            <ChromaPicker
              key={opened.card.id}
              onPreview={setPreview}
              rarity={opened.card.rarity}
              state={{ options: opened.options, unlocked: opened.unlocked, chroma: opened.chroma, picks: opened.picks }}
              essence={state.essence}
              onWear={(id) => wear(opened, id)}
              onBuy={(id) => purchaseChroma(opened, id)}
            />
          )}
        </>
      ) : isSecret(opened.card.rarity) ? (
        <p>Découverte par {opened.by}. À trouver dans un booster ou à la forge.</p>
      ) : (
        <>
          <button
            type="button"
            className="anvil__buy"
            disabled={buying || state.essence < PRICE[opened.card.rarity]}
            onClick={() => buy(opened)}
          >
            {buying ? "Achat…" : `Acheter · ${essences(PRICE[opened.card.rarity])}`}
          </button>
          <p>Tu as {essences(state.essence)}.</p>
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
    </div>
  );

  // The collection needs a player: nothing to show before the answer, a word of help after.
  if (mine && !state) {
    return state === null || !supabase ? (
      <p className="empty">Connecte-toi avec Discord, en haut de la page, pour voir ta collection.</p>
    ) : null;
  }

  return (
    <>
      <GemDefs />

      <section className="filters" aria-label="Filtres">
        <div className="rack" role="group" aria-label="Rareté">
          {RARITIES.map((r) => (
            <button
              key={r}
              type="button"
              className="rack__slot"
              data-rarity={r}
              aria-pressed={rarity === r}
              disabled={!rarityCount[r]}
              onClick={() => {
                setRarity(rarity === r ? null : r);
                setLimit(PAGE);
              }}
            >
              <Gem rarity={r} />
              <span className="rack__label">{RARITY_LABEL[r]}</span>
              <span className="rack__count">{count.format(rarityCount[r])}</span>
            </button>
          ))}
        </div>

        <div className="bench">
          <div className="tabs" role="group" aria-label="Jeu ou source">
            {(["all", ...SOURCES] as const).map((s) => (
              <button
                key={s}
                type="button"
                className="tabs__tab"
                aria-pressed={source === s}
                onClick={() => {
                  setSource(s);
                  setType("all");
                  setLimit(PAGE);
                }}
              >
                {s === "all" ? "Tout" : SOURCE_LABEL[s]}
              </button>
            ))}
          </div>

          <label className="search">
            <span className="sr-only">Chercher une carte</span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.5" />
              <path d="m15.5 15.5 5 5" />
            </svg>
            <input
              type="search"
              value={query}
              placeholder="Chercher une carte"
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(PAGE);
              }}
            />
          </label>
        </div>

        {sourceTypes.length > 1 && (
          <div className="tabs tabs--sub" role="group" aria-label="Type de carte">
            {(["all", ...sourceTypes] as const).map((t) => (
              <button
                key={t}
                type="button"
                className="tabs__tab tabs__tab--sub"
                aria-pressed={type === t}
                onClick={() => {
                  setType(t);
                  setLimit(PAGE);
                }}
              >
                {t === "all" ? `Tout ${SOURCE_LABEL[source as Source]}` : TYPE_LABEL[t]}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="tally">
        <p aria-live="polite">
          <strong>{count.format(results.length)}</strong> {results.length > 1 ? "cartes" : "carte"}
          {state &&
            (mine ? (
              <span>
                {" "}
                · {friend ? `${friend.username} en possède` : "tu en possèdes"} {count.format(state.owned.length)} sur{" "}
                {count.format(total)}
              </span>
            ) : (
              <>
                {/* In the catalogue, both counts follow the filters and the search: what is left in
                    this rarity, this type, or for this name. */}
                <span>
                  {" "}
                  · tu en possèdes {count.format(ownedHere)}
                </span>
                <span className="tally__left">
                  {" "}
                  · <strong>{count.format(undiscoveredHere)}</strong> encore jamais{" "}
                  {undiscoveredHere > 1 ? "découvertes" : "découverte"} par le groupe
                </span>
              </>
            ))}
        </p>
        {mine && (
          <div className="tally__tools">
            <label className="sort">
              Trier par
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as typeof sort);
                  setLimit(PAGE);
                }}
              >
                <option value="rarity">Rareté</option>
                <option value="recent">Dernières obtenues</option>
                <option value="name">Ordre alphabétique</option>
              </select>
            </label>
            <button
              type="button"
              className="switch"
              aria-pressed={favOnly}
              onClick={() => {
                setFavOnly(!favOnly);
                setLimit(PAGE);
              }}
            >
              <span className="switch__track" aria-hidden="true" />
              Favoris
            </button>
            {!friend && (
              <button
                type="button"
                className="switch"
                aria-pressed={chromaFilter === "skins"}
                onClick={() => {
                  setChromaFilter(chromaFilter === "skins" ? "all" : "skins");
                  setLimit(PAGE);
                }}
              >
                <span className="switch__track" aria-hidden="true" />
                Skins à chromas
              </button>
            )}
            {!friend && pendingChromas > 0 && (
              <button
                type="button"
                className="switch switch--pending"
                aria-pressed={chromaFilter === "pending"}
                onClick={() => {
                  setChromaFilter(chromaFilter === "pending" ? "all" : "pending");
                  setLimit(PAGE);
                }}
              >
                <span className="switch__track" aria-hidden="true" />
                {pendingChromas > 1 ? `${pendingChromas} chromas à choisir` : "1 chroma à choisir"}
              </button>
            )}
          </div>
        )}
        {state && !mine && (
          <button
            type="button"
            className="switch"
            aria-pressed={foundOnly}
            onClick={() => {
              setFoundOnly(!foundOnly);
              setLimit(PAGE);
            }}
          >
            <span className="switch__track" aria-hidden="true" />
            Découvertes par les joueurs
          </button>
        )}
      </div>

      {results.length ? (
        <ul className="grid-cards">
          {shown.map((item) =>
            item.kind === "secret" ? (
              <li key={item.key}>
                <div
                  className="card card--locked"
                  data-rarity={item.rarity}
                  role="img"
                  aria-label={`Carte inconnue, ${RARITY_LABEL[item.rarity]}`}
                >
                  <span className="card__art">
                    <Gem rarity={item.rarity} className="card__sigil" />
                  </span>
                  <Gem rarity={item.rarity} className="card__gem" />
                </div>
              </li>
            ) : (
              <li key={item.key}>
                <button
                  type="button"
                  className={`${cardClass(item.card)}${item.owned && !select?.blocked.has(item.card.id) ? "" : " card--missing"}${item.fav && !canStar ? " card--fav" : ""}${select?.picked.has(item.card.id) ? " card--picked" : ""}`}
                  data-rarity={item.rarity}
                  {...lookProps(lookOf(item))}
                  aria-label={`${cardLabel(item.card)}${item.owned ? "" : ", pas encore dans ta collection"}${item.fav ? ", favori" : ""}`}
                  aria-pressed={select ? select.picked.has(item.card.id) : undefined}
                  disabled={select?.blocked.has(item.card.id)}
                  onClick={() => (select ? select.toggle(item.card.id) : open(item))}
                >
                  <CardFace card={item.card} />
                </button>
                {/* A skin with chromas says so on its corner: the colours of the one worn, and a
                    glowing mark when a chroma is waiting to be chosen. */}
                {item.owned && item.options && (
                  <span
                    className="card__chroma"
                    data-pending={Boolean(item.picks) && !friend}
                    title={
                      item.picks && !friend
                        ? "Un chroma à choisir"
                        : `Chromas : ${item.unlocked?.length ?? 0} sur ${item.options.length}`
                    }
                    style={
                      {
                        "--chroma-a": lookOf(item).colors?.[0] ?? "transparent",
                        "--chroma-b": lookOf(item).colors?.[1] ?? lookOf(item).colors?.[0] ?? "transparent",
                      } as CSSProperties
                    }
                  />
                )}
                {canStar && item.owned && (
                  <button
                    type="button"
                    className="card__star"
                    aria-pressed={Boolean(item.fav)}
                    aria-label={`${item.fav ? "Retirer" : "Mettre"} ${item.card.name} ${item.fav ? "des" : "en"} favoris`}
                    onClick={() => favorite(item)}
                  >
                    {item.fav ? "★" : "☆"}
                  </button>
                )}
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="empty">
          {mine && !state?.owned.length
            ? friend
              ? `${friend.username} n'a encore aucune carte.`
              : "Ta collection est vide. Ouvre ton premier booster à la forge."
            : "Aucune carte ne sort de la forge avec ces réglages. Retire un filtre ou essaie un autre nom."}
        </p>
      )}
      {shown.length < results.length && <div ref={sentinel} className="sentinel" aria-hidden="true" />}

      <CardDialog card={opened?.card ?? null} look={opened ? (preview === undefined ? lookOf(opened) : { rank: opened.rank, colors: preview ?? undefined }) : undefined}
        onClose={() => {
          setOpened(null);
          setPreview(undefined);
        }}
      >
        {ownership}
      </CardDialog>

    </>
  );
}
