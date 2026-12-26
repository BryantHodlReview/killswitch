import Link from "next/link";
import { AudioToggle } from "@/components/AudioToggle";
import { GITHUB_REPO_URL, X_ACCOUNT_URL } from "@/lib/links";

export function SiteHeader({
  ctaHref = "/signup",
  ctaLabel = "Start 30-day trial",
  showLogin = true,
}: {
  ctaHref?: string;
  ctaLabel?: string;
  showLogin?: boolean;
}) {
  return (
    <header className="site-header">
      <div className="wrap">
        <div className="brand-lockup">
          <Link href="/" className="brand">
            <span className="mark" aria-hidden="true">
              <img src="/apple-touch-icon.png" alt="" width={28} height={28} />
            </span>
            Killswitch
          </Link>
          <span className="qes-active">QES ACTIVE</span>
        </div>
        <nav className="nav">
          <Link href="/scan">Scan</Link>
          <Link href="/simulate">Simulate</Link>
          <Link href="/token">Token</Link>
          <Link href="/status">Status</Link>
          <Link href="/sdk">SDK</Link>
          <Link href="/docs">Docs</Link>
          <Link href="/requirements">Requirements</Link>
          <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
            GitHub
          </a>
          {showLogin ? <Link href="/login">Log in</Link> : <Link href="/app">Dashboard</Link>}
          <AudioToggle />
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
        <span className="footer-note">
          Killswitch accepts Zcash (ZEC) and Solana, monitors OpenAI-powered and autonomous AI agents, and is
          onboarding early builders and partners as we grow.
        </span>
        <a href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
          Open Source on GitHub
        </a>
        <a href={X_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">
          @killswitch5bot on X
        </a>
        <Link href="/scan">Token scanner</Link>
        <Link href="/simulate">Attack simulator</Link>
        <Link href="/token">$KSW verification</Link>
        <Link href="/status">Live status</Link>
        <Link href="/sdk">Bot SDK</Link>
        <Link href="/requirements">Requirements & Restrictions</Link>
        <span>30-Day Free Trial · Pro · Max</span>
      </div>
    </footer>
  );
}
