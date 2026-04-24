"use client";

import type { Currency } from "@/lib/pricing";

interface CurrencyPillProps {
  currency: Currency;
  onChange: (c: Currency) => void;
  saving?: boolean;
}

export function CurrencyPill({ currency, onChange, saving = false }: CurrencyPillProps) {
  const isINR = currency === "INR";

  return (
    <div
      className="inline-flex items-center rounded-full border border-border bg-muted p-0.5 text-xs font-semibold select-none"
      data-testid="currency-pill"
    >
      <button
        onClick={() => onChange("INR")}
        disabled={saving}
        className={`px-3 py-1 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
          isINR
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
        aria-pressed={isINR}
      >
        ₹ INR
      </button>
      <button
        onClick={() => onChange("USD")}
        disabled={saving}
        className={`px-3 py-1 rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
          !isINR
            ? "bg-primary text-primary-foreground shadow-sm"
            : "text-muted-foreground hover:text-foreground"
        }`}
        aria-pressed={!isINR}
      >
        $ USD
      </button>
    </div>
  );
}
