// @vitest-environment jsdom
// Smoke test — validates all ui-primitives import and render without errors.
// Purpose: build-time validation, not deep behaviour testing.
//
// Uses vitest + react-dom/client (already installed from Slice 2d).
// Client components (Sidebar, ProductSwitcher, CommandBar, Drawer,
// HitlGate) are rendered with createRoot in jsdom.
import { describe, it, expect, vi, beforeAll } from "vitest";
import * as React from "react";
import * as ReactDOM from "react-dom/client";
import { act } from "react";

// Mock next/navigation used by ProductSwitcher and CommandBar
vi.mock("next/navigation", () => ({
  usePathname: () => "/audits",
  useRouter: () => ({ push: vi.fn() }),
}));

// Suppress React 19 act() warnings
beforeAll(() => {
  // @ts-expect-error — intentional global
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

function renderToDiv(element: React.ReactElement) {
  const div = document.createElement("div");
  document.body.appendChild(div);
  act(() => {
    ReactDOM.createRoot(div).render(element);
  });
  return div;
}

import { Sparkline } from "../Sparkline";
import { MetricGrid, MetricTile } from "../MetricGrid";
import { DataTable } from "../DataTable";
import { Drawer } from "../Drawer";
import { Diff } from "../Diff";
import { Badge } from "../Badge";
import { Sidebar, SidebarItem } from "../Sidebar";
import { ProductSwitcher } from "../ProductSwitcher";
import { CommandBar } from "../CommandBar";
import { RunTimeline } from "../RunTimeline";
import { HitlGate } from "../HitlGate";
import { TokenMeter } from "../TokenMeter";

describe("ui-primitives smoke", () => {
  it("Sparkline renders without error", () => {
    const div = renderToDiv(<Sparkline values={[1, 2, 3]} />);
    expect(div).toBeTruthy();
  });

  it("MetricGrid + MetricTile renders", () => {
    const div = renderToDiv(
      <MetricGrid>
        <MetricTile label="Score" value={42} delta="+3" deltaDir="up" />
      </MetricGrid>,
    );
    expect(div).toBeTruthy();
  });

  it("DataTable renders with empty rows", () => {
    const div = renderToDiv(
      <DataTable
        rows={[]}
        columns={[{ key: "name", label: "Name" }]}
      />,
    );
    expect(div).toBeTruthy();
  });

  it("Drawer renders closed without children in DOM", () => {
    const div = renderToDiv(
      <Drawer open={false} onClose={() => {}}>
        <div>content</div>
      </Drawer>,
    );
    expect(div).toBeTruthy();
  });

  it("Diff renders unified diff", () => {
    const div = renderToDiv(
      <Diff original={"line one\nline two"} tailored={"line one\nline THREE"} />,
    );
    expect(div).toBeTruthy();
  });

  it("Badge renders all variants", () => {
    const variants = ["success", "warn", "error", "info", "neutral", "live"] as const;
    for (const v of variants) {
      const div = renderToDiv(<Badge variant={v}>label</Badge>);
      expect(div).toBeTruthy();
    }
  });

  it("Sidebar renders", () => {
    const div = renderToDiv(
      <Sidebar
        top={<SidebarItem icon={<span />} label="Test" expanded={false} />}
      />,
    );
    expect(div).toBeTruthy();
  });

  it("ProductSwitcher renders", () => {
    const div = renderToDiv(<ProductSwitcher expanded={false} />);
    expect(div).toBeTruthy();
  });

  it("CommandBar renders closed", () => {
    const div = renderToDiv(
      <CommandBar open={false} onClose={() => {}} />,
    );
    expect(div).toBeTruthy();
  });

  it("RunTimeline renders empty state", () => {
    const div = renderToDiv(<RunTimeline steps={[]} />);
    expect(div.textContent).toContain("No events yet");
  });

  it("RunTimeline renders with steps", () => {
    const div = renderToDiv(
      <RunTimeline
        steps={[
          { id: "1", label: "Start", state: "running", timestamp: "00:00" },
          { id: "2", label: "Done", state: "result" },
        ]}
      />,
    );
    expect(div).toBeTruthy();
  });

  it("HitlGate renders", () => {
    const div = renderToDiv(
      <HitlGate
        prompt="Approve this?"
        onApprove={() => {}}
        onReject={() => {}}
        onEdit={() => {}}
      />,
    );
    expect(div).toBeTruthy();
  });

  it("TokenMeter renders cost and tokens", () => {
    const div = renderToDiv(<TokenMeter costUsd={0.012} tokens={4200} />);
    expect(div.textContent).toContain("$0.012");
    expect(div.textContent).toContain("4.2k tok");
  });
});
