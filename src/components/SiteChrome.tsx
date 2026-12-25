import Link from "next/link";

export function SiteHeader({
  ctaHref = "/signup",
  ctaLabel = "Monitor 1 bot free",
  showLogin = true,
}: {
  ctaHref?: string;
  ctaLabel?: string;
  showLogin?: boolean;
}) {
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand">
          <span className="mark" aria-hidden="true" />
          Killswitch
        </Link>
        <nav className="nav">
          <Link href="/docs">Docs</Link>
          {showLogin ? <Link href="/login">Log in</Link> : <Link href="/app">Dashboard</Link>}
          <Link href={ctaHref} className="btn btn-primary">
            {ctaLabel}
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <span>Killswitch watches. It never holds keys and never trades.</span>
        <span>Free tier: 1 bot</span>
      </div>
    </footer>
  );
}
