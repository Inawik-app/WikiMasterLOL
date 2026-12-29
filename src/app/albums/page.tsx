import type { Metadata } from "next";
import { Suspense } from "react";
import { Albums } from "@/components/Albums";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Albums" };

export default function AlbumsPage() {
  return (
    <main className="forge">
      <SiteHeader current="albums" />
      {/* What is on screen (a family, an album) is in the address, only known in the browser. */}
      <Suspense>
        <Albums />
      </Suspense>
    </main>
  );
}
