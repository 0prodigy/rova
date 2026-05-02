// Component registry for the UI Surface renderer.
//
// Slice 2d commit 1 ships 6 of 12: Section, Heading, Markdown, KPI, Card,
// Status. Commit 2 (`components-rest-6`) adds Table, Chart, Form, Action,
// Image, Empty. The Surface renderer (commit 3) consumes
// `renderComponent`, which dispatches by `component.type`.
//
// Layout components (Section, Card) take a `renderChild` callback so the
// renderer's recursion stays in one place.
import * as React from "react";
import { Card } from "./Card";
import { Heading } from "./Heading";
import { KPI } from "./KPI";
import { Markdown } from "./Markdown";
import { Section } from "./Section";
import { Status } from "./Status";
import type { OnActionHandler, SurfaceComponent } from "./types";

export { Card, Heading, KPI, Markdown, Section, Status };
export type { OnActionHandler, SurfaceComponent } from "./types";
export type * from "./types";

/**
 * Render a single component by type.
 *
 * `renderChild` resolves a child id to a rendered React node — used by
 * Section.children and Card.body. `onAction` handles ActionRefs from
 * Form.submit, Action.onClick, and Empty.action (none of which exist
 * yet in commit 1; reserved for commit 2).
 *
 * Unknown component types render an inline error card so the surface
 * never blanks out on a stray spec — the renderer's promise is
 * "never blank-screen on a single bad node."
 */
export function renderComponent(
  id: string,
  component: SurfaceComponent,
  renderChild: (id: string) => React.ReactNode,
  // onAction reserved for commit 2 components (Form, Action, Empty.action).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onAction: OnActionHandler,
): React.ReactNode {
  switch (component.type) {
    case "Section":
      return <Section {...component.props} renderChild={renderChild} />;
    case "Heading":
      return <Heading {...component.props} />;
    case "Markdown":
      return <Markdown {...component.props} />;
    case "KPI":
      return <KPI {...component.props} />;
    case "Card":
      return <Card {...component.props} renderChild={renderChild} />;
    case "Status":
      return <Status {...component.props} />;
    default: {
      // Commit 2 fills in Table/Chart/Form/Action/Image/Empty. Until
      // then, an unknown type surfaces as an inline error rather than
      // blanking the page.
      const c = component as { type: string };
      return (
        <div
          className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          role="alert"
        >
          Unknown component type {String(c.type)} (id={id}). Renderer is
          missing a handler — likely a stale spec or pre-commit-2 surface.
        </div>
      );
    }
  }
}
