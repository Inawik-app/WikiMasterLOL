import type { Metadata } from "next";
import { Suspense } from "react";
import { BossPage } from "@/components/boss/BossPage";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = { title: "Boss" };

export default function Boss() {
  return (
    <main className="forge forge--boss">
      <SiteHeader current="boss" />
      {/* The trophy room is in the address, only known in the browser. */}
      <Suspense>
        <BossPage />
      </Suspense>
    </main>
  );
}
