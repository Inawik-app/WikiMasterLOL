"use client";

import { useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { albumsState, type AlbumsState, type AlbumSummary, type FreshSeal } from "@/app/actions";
import { FAMILIES, type Family, FAMILY_LABEL, SEALS, sealNeed, sealPay } from "@/lib/albums";
import { essences, essenceWord } from "@/lib/forge";
import { createClient } from "@/lib/supabase/client";
import { fold } from "@/lib/text";
import { AlbumSeal, Gauge } from "./AlbumSeal";
import { AlbumView } from "./AlbumView";
import { Art, ddLoading, thumb } from "./CardFace";
import { Gem, GemDefs } from "./Gem";
import { WantedBoard } from "./WantedBoard";

const count = new Intl.NumberFormat("fr-FR");
const PAGE = 48;

type Tab = "home" | Family | "wanted";
type Sort = "next" | "full" | "name";

// How many cards before the next seal; Infinity when all four are won.
const leftOf = (a: AlbumSummary) => (a.seals < SEALS.length ? Math.max(1, sealNeed(a.seals, a.total) - a.have) : Infinity);
const payOf = (a: AlbumSummary) => sealPay(a.seals, a.total);

// The albums where a few cards bring a seal, best paid per card first. Two per family are taken
// before any third, so that the rows do not fill up with one kind.
const REACH = 5;
const SHOWN = 10;
function withinReach(albums: AlbumSummary[]) {
  const near = albums.filter((a) => a.have > 0 && leftOf(a) <= REACH).sort((a, b) => payOf(b) / leftOf(b) - payOf(a) / leftOf(a));
  const first = near.filter((a) => near.filter((b) => b.family === a.family).indexOf(a) < 2);
  const picked = new Set([...first, ...near].slice(0, SHOWN));
  return near.filter((a) => picked.has(a));
}

const SORTS: Record<Sort, (a: AlbumSummary, b: AlbumSummary) => number> = {
  // Infinity minus Infinity is not a number: finished albums compare as equal, at the end.
  next: (a, b) => (leftOf(a) === leftOf(b) ? b.have / b.total - a.have / a.total : leftOf(a) - leftOf(b)),
  full: (a, b) => b.have / b.total - a.have / a.total,
  name: (a, b) => a.name.localeCompare(b.name, "fr", { numeric: true }),
};

function Cover({ album }: { album: AlbumSummary }) {
  const cover = album.cover;
  // Nothing but secret cards, as in the album of the group's own players.
  if (!cover)
    return (
      <span className="cover cover--secret">
        <Gem rarity="transcendent" />
      </span>
    );
  const own = thumb(cover.image, 600);
  return (
    <span className="cover" data-icon={cover.icon}>
      <Art src={ddLoading(cover) ?? own} fallback={cover.dd ? own : undefined} loading="lazy" />
    </span>
  );
}

function news(fresh: FreshSeal[]) {
  const paid = essences(fresh.reduce((sum, seal) => sum + seal.amount, 0));
  return fresh.length === 1
    ? `Sceau ${SEALS[fresh[0].seal].name} remporté pour l'album ${fresh[0].album} : +${paid}.`
    : `${fresh.length} sceaux d'album remportés : +${paid}.`;
}

export function Albums() {
  const params = useSearchParams();
  const [supabase] = useState(createClient);
  // undefined: not known yet. null: signed out.
  const [state, setState] = useState<AlbumsState | "unavailable" | null | undefined>(undefined);
  const [fresh, setFresh] = useState<FreshSeal[]>([]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("next");
  const [limit, setLimit] = useState(PAGE);

  const refresh = useCallback(async () => {
    const next = await albumsState().catch(() => "unavailable" as const);
    setState(next);
    if (next && next !== "unavailable" && next.fresh.length) setFresh(next.fresh);
  }, []);
  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) refresh();
      else setState(null);
    });
    return () => data.subscription.unsubscribe();
  }, [supabase, refresh]);

  const ready = state && state !== "unavailable" ? state : null;
  const board = ready?.wanted ?? null;
  const album = ready?.albums.find((a) => a.id === params.get("album"));
  const asked = params.get("vue");
  const tab: Tab = FAMILIES.find((f) => f === asked) ?? (asked === "avis" && board ? "wanted" : "home");

  // On a phone the tabs scroll sideways: the active one is brought into view.
  const tabRow = useRef<HTMLDivElement>(null);
  const shownTabs = Boolean(ready) && !album;
  useEffect(() => {
    const row = tabRow.current;
    const active = row?.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
    if (row && active && active.right > row.getBoundingClientRect().right) row.scrollLeft += active.right - row.clientWidth + 16;
  }, [tab, shownTabs]);

  const wall = useMemo(() => {
    const q = fold(query.trim());
    return (ready?.albums ?? []).filter((a) => a.family === tab && (!q || fold(a.name).includes(q))).sort(SORTS[sort]);
  }, [ready, tab, query, sort]);

  // The address says what is open, so that the back button of the browser works.
  const go = (search: string) => {
    window.history.pushState(null, "", `/albums${search}`);
    window.scrollTo({ top: 0 });
  };
  const show = (next: Tab) => {
    setQuery("");
    setLimit(PAGE);
    go(next === "home" ? "" : `?vue=${next === "wanted" ? "avis" : next}`);
  };
  const openAlbum = (a: AlbumSummary) => go(`?album=${encodeURIComponent(a.id)}`);

  const masthead = (lede: string) => (
    <header className="masthead">
      <h1>Albums</h1>
      <p className="masthead__lede">{lede}</p>
    </header>
  );
  const frame = (content: ReactNode) => (
    <>
      {masthead("Complète un album pour gagner ses quatre sceaux, et l'essence qui va avec.")}
      {content}
    </>
  );

  if (!supabase) return frame(<p className="empty">Les comptes ne sont pas encore configurés sur cette installation.</p>);
  if (state === undefined) return frame(null);
  if (state === null) return frame(<p className="empty">Connecte-toi avec Discord, en haut de la page, pour ouvrir tes albums.</p>);
  if (!ready) return frame(<p className="empty">Les albums sont introuvables. Réessaie dans un instant.</p>);

  const freshNote = fresh.length > 0 && (
    <p className="albums__news" role="status">
      {news(fresh)}
    </p>
  );

  if (album) {
    return (
      <>
        <GemDefs />
        {freshNote}
        <AlbumView
          key={album.id}
          album={album}
          cover={<Cover album={album} />}
          back={
            <button type="button" className="forge__secondary" onClick={() => show(album.family)}>
              ← {FAMILY_LABEL[album.family]}
            </button>
          }
          wanted={board && new Set(board.mine.flatMap(({ card }) => card?.id ?? []))}
          essence={ready.essence}
          onChange={refresh}
        />
      </>
    );
  }

  const near = withinReach(ready.albums);
  // Two friends may want the same card: it counts once.
  const giveable = [...new Map(board?.friends.flatMap((w) => (w.have && w.card ? [[w.card.id, { ...w, card: w.card }] as const] : []))).values()];
  const tabs: [Tab, string][] = [
    ["home", "À portée de main"],
    ...(board ? [["wanted", "Avis de recherche"] as [Tab, string]] : []),
    ...FAMILIES.map((f): [Tab, string] => [f, FAMILY_LABEL[f]]),
  ];

  return frame(
    <>
      <GemDefs />
      <p className="purse">
        <strong>{count.format(ready.essence)}</strong> {essenceWord(ready.essence)}
      </p>
      {freshNote}
      <div className="bench albums__bench">
        <div ref={tabRow} className="tabs" role="group" aria-label="Familles d'albums">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className="tabs__tab"
              aria-pressed={tab === key}
              onClick={() => show(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "home" && (
        <>
          {giveable.length > 0 && (
            <button type="button" className="albums__call" onClick={() => show("wanted")}>
              <strong>
                {giveable.length > 1
                  ? `Tes amis cherchent ${giveable.length} cartes que tu as`
                  : `${giveable[0].friend.username} cherche ${giveable[0].card.name}, et tu l'as`}
              </strong>
              <span>Voir {giveable.length > 1 ? "les avis" : "l'avis"}</span>
            </button>
          )}
          {near.length > 0 ? (
            <ul className="reach">
              {near.map((a) => (
                <li key={a.id}>
                  <button type="button" className="reach__album" onClick={() => openAlbum(a)}>
                    <Cover album={a} />
                    <span className="reach__text">
                      <span className="reach__left">
                        <strong>{leftOf(a)}</strong>
                        <AlbumSeal seal={a.seals} won={false} />
                      </span>
                      <span>
                        {leftOf(a) > 1 ? "cartes" : "carte"} avant le sceau {SEALS[a.seals].name}
                      </span>
                      <span className="reach__name">{a.name}</span>
                      <Gauge value={a.have} total={a.total} label={`${a.have} cartes sur ${a.total}`} marks />
                      <span className="reach__pay">+{essences(payOf(a))}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Ouvre quelques boosters : tes premiers sceaux apparaîtront ici.</p>
          )}
          <section className="albums__part" aria-labelledby="families-title">
            <h2 id="families-title">Tes sceaux par famille</h2>
            <ul className="families">
              {FAMILIES.map((family) => {
                const list = ready.albums.filter((a) => a.family === family);
                const won = list.reduce((sum, a) => sum + a.seals, 0);
                const all = list.length * SEALS.length;
                return (
                  <li key={family}>
                    <button type="button" onClick={() => show(family)}>
                      <span>{FAMILY_LABEL[family]}</span>
                      <span className="families__count">
                        <strong>{count.format(won)}</strong> sur {count.format(all)}
                      </span>
                      <Gauge value={won} total={all} label={`${won} sceaux sur ${all}`} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}

      {tab === "wanted" && board && <WantedBoard board={board} onChange={refresh} />}

      {tab !== "home" && tab !== "wanted" && (
        <>
          <div className="tally">
            <label className="search">
              <span className="sr-only">Chercher un album</span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="m15.5 15.5 5 5" />
              </svg>
              <input
                type="search"
                value={query}
                placeholder="Chercher un album"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setLimit(PAGE);
                }}
              />
            </label>
            <label className="sort">
              Trier par
              <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
                <option value="next">Prochain sceau</option>
                <option value="full">Le plus rempli</option>
                <option value="name">Ordre alphabétique</option>
              </select>
            </label>
          </div>
          {wall.length ? (
            <ul className="wall">
              {wall.slice(0, limit).map((a) => (
                <li key={a.id}>
                  <button type="button" className="wall__album" onClick={() => openAlbum(a)}>
                    <Cover album={a} />
                    <span className="wall__name">{a.name}</span>
                    <Gauge value={a.have} total={a.total} label={`${a.have} cartes sur ${a.total}`} marks />
                    <span className="wall__foot">
                      <span>
                        <strong>{a.have}</strong> sur {a.total}
                      </span>
                      <span className="wall__seals">
                        {SEALS.map((seal, i) => (
                          <AlbumSeal key={seal.name} seal={i} won={i < a.seals} />
                        ))}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">Aucun album ne porte ce nom.</p>
          )}
          {wall.length > limit && (
            <button type="button" className="forge__secondary albums__more" onClick={() => setLimit(limit + PAGE)}>
              Afficher la suite
            </button>
          )}
        </>
      )}
    </>,
  );
}
