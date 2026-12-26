import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";
import { StatusWall } from "@/components/StatusWall";

export const metadata: Metadata = {
  title: "Killswitch Live Status",
  description: "Live Killswitch security and uptime telemetry from the running server.",
};

export default function StatusPage() {
  return (
    <>
      <SiteHeader />
      <main className="wrap">
        <StatusWall />
      </main>
      <SiteFooter />
    </>
  );
}
