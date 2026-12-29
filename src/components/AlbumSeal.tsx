import { SEALS } from "@/lib/albums";

const HEXAGON = "12,1 21.5,6.5 21.5,17.5 12,23 2.5,17.5 2.5,6.5";

// One album seal: a hexagonal stamp in its metal once won, an empty mark before that.
export function AlbumSeal({ seal, won }: { seal: number; won: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="album-seal"
      data-seal={seal}
      data-won={won}
      role="img"
      aria-label={`Sceau ${SEALS[seal].name} ${won ? "obtenu" : "à gagner"}`}
    >
      <polygon points={HEXAGON} />
      {won && <path d="M7.5 12.3l3 3 6-6.3" />}
    </svg>
  );
}

// The gauge of an album or a family. `marks`: the shares where the seals sit, notched on the bar.
export function Gauge({ value, total, label, marks = false }: { value: number; total: number; label: string; marks?: boolean }) {
  return (
    <span className="gauge" role="img" aria-label={label}>
      <span style={{ width: `${total ? (value / total) * 100 : 0}%` }} />
      {marks && SEALS.slice(0, 3).map((seal) => <i key={seal.name} style={{ left: `${seal.share * 100}%` }} />)}
    </span>
  );
}
