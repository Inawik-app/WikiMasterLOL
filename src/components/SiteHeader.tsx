"use client";

import Link from "next/link";
import { useBossPending } from "./boss/pending";
import { UserMenu } from "./UserMenu";

const PAGES = [
  ["boosters", "/", "Boosters"],
  ["boss", "/boss", "Boss"],
  ["collection", "/collection", "Collection"],
  ["albums", "/albums", "Albums"],
  ["catalogue", "/catalogue", "Catalogue"],
  ["amis", "/amis", "Amis"],
] as const;

// The bar shared by every page: name of the game, the places to go, the account.
export function SiteHeader({ current }: { current?: (typeof PAGES)[number][0] }) {
  const bossPending = useBossPending();
  return (
    <div className="masthead__bar">
      <p className="masthead__mark">WikiMaster LoL</p>
      <nav className="sitenav" aria-label="Navigation principale">
        {PAGES.map(([page, href, label]) => (
          <Link
            key={page}
            href={href}
            aria-current={current === page ? "page" : undefined}
            // The bar follows the scroll: the link of the page already open takes back to its top.
            // No navigation in that case: it would cancel the scroll.
            onClick={(event) => {
              if (current !== page) return;
              event.preventDefault();
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          >
            {label}
            {page === "boss" && bossPending && (
              <span className="sitenav__dot">
                <span className="sr-only">, tes derniers boosters ont touché le boss</span>
              </span>
            )}
          </Link>
        ))}
      </nav>
      <UserMenu />
    </div>
  );
}
