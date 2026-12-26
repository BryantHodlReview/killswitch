"use client";

import { CopyButton } from "./CopyButton";
import { badgeHtml, badgeMarkdown } from "@/lib/public-badge-shared";

export function TrustBadgeCard({ botId = "demo", compact = false }: { botId?: string; compact?: boolean }) {
  const src = `/api/public/badge/${botId}.svg`;
  return (
    <section className={`section card trust-badge-card${compact ? " trust-badge-compact" : ""}`} aria-label="Embeddable Trust Badge">
      <div className="kicker">Embeddable Trust Badge</div>
      {compact ? <h3>Protected by Killswitch</h3> : <h2>Protected by Killswitch</h2>}
      <p className="muted small">
        Drop a live SVG status badge into a README or dashboard. The badge is public and read-only. It never shows keys,
        webhook URLs, email addresses, or private notes.
      </p>
      <img className="trust-badge-preview" src={src} alt="Protected by Killswitch live status badge" width={360} height={40} />
      <div className="form-actions">
        <CopyButton value={badgeMarkdown(botId)} label="Copy Markdown" />
        <CopyButton value={badgeHtml(botId)} label="Copy HTML" />
      </div>
    </section>
  );
}
