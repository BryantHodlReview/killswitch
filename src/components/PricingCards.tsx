import Link from "next/link";
import { PLAN_CATALOG, type PlanId } from "@/lib/plan-catalog";

const ORDER: PlanId[] = ["free", "pro", "max"];

export function PricingCards({
  current,
  onChoose,
  reveal = false,
}: {
  current?: PlanId;
  onChoose?: (plan: PlanId) => void;
  reveal?: boolean;
}) {
  return (
    <div className="grid-3 pricing-grid">
      {ORDER.map((id, index) => {
        const plan = PLAN_CATALOG[id];
        const active = current === id;
        return (
          <article
            key={id}
            className={`card pricing-card${active ? " pricing-card-active" : ""}${reveal ? " reveal-card" : ""}`}
            data-reveal={reveal ? "" : undefined}
            style={reveal ? { ["--reveal-delay" as string]: `${index * 90}ms` } : undefined}
          >
            <div className="kicker">{plan.name}</div>
            <h3 style={{ fontSize: 28, margin: "8px 0" }}>{plan.price}</h3>
            <p className="muted small">{id === "free" ? "1 bot + 1 wallet · then Pro or Max" : "30 days per Solana or Zcash payment"}</p>
            <ul className="list">
              {plan.features.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            {onChoose ? (
              <button
                className={id === "free" ? "btn" : "btn btn-primary"}
                type="button"
                onClick={() => onChoose(id)}
                style={{ marginTop: 14 }}
              >
                {active ? "Current plan" : id === "free" ? "Trial limits" : `Upgrade to ${plan.name}`}
              </button>
            ) : (
              <Link href={id === "free" ? "/signup" : "/app"} className={id === "free" ? "btn" : "btn btn-primary"} style={{ marginTop: 14 }}>
                {id === "free" ? "Start 30-day trial" : `Get ${plan.name}`}
              </Link>
            )}
          </article>
        );
      })}
    </div>
  );
}
