import { Art } from "../CardFace";

export type TrophyLook = { name: string; art: string; focus: string; gold: boolean };

// A trophy: the boss under an arch of steel or gold. Its metal is always written next to it.
export function TrophyCard({ trophy }: { trophy: TrophyLook }) {
  return (
    <span className="trophy" data-gold={trophy.gold}>
      <span className="trophy__art">
        <Art src={trophy.art} loading="lazy" style={{ objectPosition: trophy.focus }} />
        <span className="trophy__sheen" aria-hidden="true" />
        <span className="trophy__name">{trophy.name}</span>
      </span>
    </span>
  );
}
