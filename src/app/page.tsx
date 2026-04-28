"use client";
import dynamic from "next/dynamic";

const GhostWorkers = dynamic(() => import("@/components/GhostWorkers"), { ssr: false });

export default function Page() {
  return (
    <main className="h-screen w-screen bg-black overflow-hidden">
      <GhostWorkers />
    </main>
  );
}
