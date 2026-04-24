import { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    href?: string;
    onClick?: () => void;
  };
  comingSoon?: boolean;
}

export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  comingSoon,
}: EmptyStateProps) {
  return (
    <div
      className="flex flex-col items-center justify-center py-16 px-6 text-center rounded-[var(--radius-l)]"
      style={{ border: "1px dashed var(--border-2)", background: "var(--bg-2)" }}
    >
      {Icon && (
        <div
          className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
          style={{ background: "var(--bg-3)", color: "var(--text-3)" }}
        >
          <Icon size={22} />
        </div>
      )}

      {comingSoon && (
        <span
          className="inline-flex items-center px-[8px] py-[3px] rounded-full text-[10px] font-semibold uppercase tracking-[0.14em] mb-3"
          style={{
            color: "var(--teal)",
            background: "var(--teal-glow)",
            border: "1px solid rgba(52,224,187,0.25)",
          }}
        >
          Coming soon
        </span>
      )}

      <h3
        className="text-[15px] font-semibold mb-2"
        style={{ color: "var(--text-0)" }}
      >
        {title}
      </h3>

      {description && (
        <p
          className="text-[13px] leading-relaxed max-w-xs"
          style={{ color: "var(--text-3)" }}
        >
          {description}
        </p>
      )}

      {action && (
        <div className="mt-6">
          {action.href ? (
            <a
              href={action.href}
              className="inline-flex items-center justify-center px-[14px] py-[8px] rounded-lg text-[13px] font-medium transition-all duration-150"
              style={{
                background: "var(--teal)",
                color: "#062018",
                boxShadow: "0 0 0 1px rgba(0,0,0,0.3), 0 8px 20px -8px rgba(52,224,187,0.5)",
              }}
            >
              {action.label}
            </a>
          ) : (
            <button
              onClick={action.onClick}
              className="inline-flex items-center justify-center px-[14px] py-[8px] rounded-lg text-[13px] font-medium transition-all duration-150"
              style={{
                background: "var(--teal)",
                color: "#062018",
                boxShadow: "0 0 0 1px rgba(0,0,0,0.3), 0 8px 20px -8px rgba(52,224,187,0.5)",
              }}
            >
              {action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
