import { Check } from "lucide-react";

interface FeatureRowProps {
  text: string;
  /** Highlight trial feature differently */
  isTrial?: boolean;
}

export function FeatureRow({ text, isTrial = false }: FeatureRowProps) {
  return (
    <li className="flex items-start gap-2.5 text-sm">
      <Check
        size={15}
        className={`shrink-0 mt-0.5 ${isTrial ? "text-warning" : "text-success"}`}
      />
      <span className={isTrial ? "text-warning font-medium" : "text-muted-foreground"}>
        {text}
      </span>
    </li>
  );
}
