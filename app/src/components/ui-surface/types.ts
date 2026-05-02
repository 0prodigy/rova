// Phase 2 Slice 2d — UI Surface renderer types.
//
// Shapes mirror `system/component_schema.py` (the canonical validator).
// Server-side validation is authoritative; these types exist so React
// callers and the renderer get TS help. Keep them in lock-step with the
// Python schema — if the schema changes, this file changes.

export type ActionRef =
  | { kind: "agent_message"; prompt: string }
  | { kind: "tool"; name: string; args?: Record<string, unknown> };

export type SectionProps = {
  title?: string;
  children: string[]; // component ids
};

export type HeadingProps = {
  text: string;
  level: 1 | 2 | 3;
};

export type MarkdownProps = {
  text: string;
};

export type KPIProps = {
  label: string;
  value: string | number;
  delta?: string | number;
  deltaDirection?: "up" | "down" | "flat";
  sparkline?: number[];
};

export type TableColumn = {
  key: string;
  label: string;
  type?: "string" | "number" | "boolean" | "date" | "url" | "status";
};

export type TableProps = {
  columns: TableColumn[];
  rows: Record<string, unknown>[];
  pagination?: { pageSize?: number; page?: number };
};

export type ChartSeries = {
  name: string;
  data: Array<number | Record<string, unknown>>;
};

export type ChartProps = {
  kind: "line" | "bar" | "area" | "pie";
  series: ChartSeries[];
  xAxis?: Record<string, unknown>;
  yAxis?: Record<string, unknown>;
};

export type CardProps = {
  title?: string;
  body: string[]; // component ids
};

export type FormProps = {
  schema: Record<string, unknown>;
  uiSchema?: Record<string, unknown>;
  submit: ActionRef;
};

export type ActionProps = {
  label: string;
  kind: "primary" | "secondary" | "danger";
  onClick: ActionRef;
};

export type StatusProps = {
  label: string;
  kind: "success" | "warning" | "error" | "info" | "pending";
};

export type ImageProps = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
};

export type EmptyProps = {
  title: string;
  body?: string;
  action?: ActionRef;
};

export type ComponentType =
  | "Section"
  | "Heading"
  | "Markdown"
  | "KPI"
  | "Table"
  | "Chart"
  | "Card"
  | "Form"
  | "Action"
  | "Status"
  | "Image"
  | "Empty";

export type SurfaceComponent =
  | { type: "Section"; props: SectionProps }
  | { type: "Heading"; props: HeadingProps }
  | { type: "Markdown"; props: MarkdownProps }
  | { type: "KPI"; props: KPIProps }
  | { type: "Table"; props: TableProps }
  | { type: "Chart"; props: ChartProps }
  | { type: "Card"; props: CardProps }
  | { type: "Form"; props: FormProps }
  | { type: "Action"; props: ActionProps }
  | { type: "Status"; props: StatusProps }
  | { type: "Image"; props: ImageProps }
  | { type: "Empty"; props: EmptyProps };

export type SurfaceSpec = {
  id: string;
  version: number;
  components: Record<string, SurfaceComponent>;
  root: string;
  data: Record<string, unknown>;
};

// Action handler the renderer calls when a Form submits / Action clicks /
// Empty.action fires. Slice 2d wires a stub; Slice 2e routes to chat.
export type OnActionHandler = (ref: ActionRef) => void;
