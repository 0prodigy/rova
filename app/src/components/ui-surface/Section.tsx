// Section — only layout primitive in the v1 catalog.
// Renders an optional title and recursively renders children by id ref.
import * as React from "react";
import type { SectionProps } from "./types";

type Props = SectionProps & {
  renderChild: (id: string) => React.ReactNode;
};

export function Section({ title, children, renderChild }: Props) {
  return (
    <section className="mb-6 space-y-3">
      {title ? (
        <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      ) : null}
      <div className="space-y-3">
        {children.map((id) => (
          <React.Fragment key={id}>{renderChild(id)}</React.Fragment>
        ))}
      </div>
    </section>
  );
}
