import { DashboardApp } from "@/components/DashboardApp";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

export default function AppPage() {
  return (
    <>
      <SiteHeader ctaHref="/" ctaLabel="Home" showLogin={false} />
      <main className="wrap">
        <DashboardApp />
      </main>
      <SiteFooter />
    </>
  );
}
