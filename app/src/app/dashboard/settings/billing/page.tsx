// owned by brief 12 — billing/subscription settings
import EmptyState from "../../components/empty-state";
import { CreditCard } from "lucide-react";

export const metadata = { title: "Billing | Rova" };

export default function BillingSettingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          Billing
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          Manage your subscription, billing cycle, and payment method.
        </p>
      </div>

      <EmptyState
        icon={CreditCard}
        title="Manage your subscription"
        description="View your current plan, upgrade, or update payment details. Brief 12 will wire the full billing flow here."
        comingSoon={false}
        action={{ label: "View plans", href: "/dashboard/pricing" }}
      />
    </div>
  );
}
