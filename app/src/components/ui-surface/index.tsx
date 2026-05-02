// Component registry for the UI Surface renderer.
//
// Slice 2d commit 1 shipped 6 of 12; commit 2 adds the remaining 6.
// All 12 v1 catalog components live here:
//   layout: Section, Card
//   text:   Heading, Markdown
//   data:   KPI, Table, Chart
//   input:  Form, Action
//   state:  Status, Image, Empty
//
// The Surface renderer (commit 3) consumes `renderComponent`, which
// dispatches by `component.type`. Layout components (Section, Card)
// take a `renderChild` callback so the renderer's recursion stays in
// one place. Interactive components (Form, Action, Empty.action)
// receive `onAction` to fire ActionRefs.
import * as React from "react";
import { Action } from "./Action";
import { Card } from "./Card";
import { Chart } from "./Chart";
import { Empty } from "./Empty";
import { Form } from "./Form";
import { Heading } from "./Heading";
import { Image } from "./Image";
import { KPI } from "./KPI";
import { Markdown } from "./Markdown";
import { Section } from "./Section";
import { Status } from "./Status";
import { Table } from "./Table";
import type { OnActionHandler, SurfaceComponent } from "./types";

export {
  Action,
  Card,
  Chart,
  Empty,
  Form,
  Heading,
  Image,
  KPI,
  Markdown,
  Section,
  Status,
  Table,
};
export type { OnActionHandler, SurfaceComponent } from "./types";
export type * from "./types";

/**
 * Render a single component by type.
 *
 * `renderChild` resolves a child id to a rendered React node — used by
 * Section.children and Card.body. `onAction` handles ActionRefs from
 * Form.submit, Action.onClick, and Empty.action.
 *
 * Unknown component types render an inline error card so the surface
 * never blanks out on a stray spec — the renderer's promise is
 * "never blank-screen on a single bad node." This branch is now only
 * reachable on schema drift (server validator out of sync with this
 * registry); the catalog v1 covers all 12 supported types.
 */
export function renderComponent(
  id: string,
  component: SurfaceComponent,
  renderChild: (id: string) => React.ReactNode,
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
    case "Table":
      return <Table {...component.props} />;
    case "Chart":
      return <Chart {...component.props} />;
    case "Card":
      return <Card {...component.props} renderChild={renderChild} />;
    case "Form":
      return <Form {...component.props} onAction={onAction} />;
    case "Action":
      return <Action {...component.props} onAction={onAction} />;
    case "Status":
      return <Status {...component.props} />;
    case "Image": {
      // Schema requires `alt`; spread it explicitly so jsx-a11y stays happy.
      const { src, alt, width, height } = component.props;
      return <Image src={src} alt={alt} width={width} height={height} />;
    }
    case "Empty":
      return <Empty {...component.props} onAction={onAction} />;
    default: {
      // Unreachable in v1; reserved as a defence-in-depth on schema drift.
      const c = component as { type: string };
      return (
        <div
          className="rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-3 text-sm text-[var(--red)]"
          role="alert"
        >
          Unknown component type {String(c.type)} (id={id}). Renderer is
          missing a handler.
        </div>
      );
    }
  }
}
