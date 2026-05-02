// Card — boxed group of components. Like Section but with a visual border.
import * as React from "react";
import type { CardProps } from "./types";

type Props = CardProps & {
  renderChild: (id: string) => React.ReactNode;
};

export function Card({ title, body, renderChild }: Props) {
  return (
    <div className="rounded-[2px] border border-border bg-card p-4">
      {title ? (
        <div className="mb-3 text-sm font-semibold text-foreground">{title}</div>
      ) : null}
      <div className="space-y-3">
        {body.map((id) => (
          <React.Fragment key={id}>{renderChild(id)}</React.Fragment>
        ))}
      </div>
    </div>
  );
}
