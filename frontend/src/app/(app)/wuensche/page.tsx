import type { Metadata } from "next";
import WuenscheClient from "@/components/wuensche/WuenscheClient";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Wünsche | Rezeptmeister",
  description: "Wünsche und Probleme zur App melden.",
};

export default function WuenschePage() {
  return (
    <div className="min-h-screen bg-[var(--bg-base)]">
      <PageHeader
        subtitle="Weiterentwicklung"
        title="Wünsche"
        description="Was fehlt Ihnen, was klemmt?"
        sticky={false}
      />
      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <WuenscheClient />
      </div>
    </div>
  );
}
