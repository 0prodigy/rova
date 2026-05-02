"use client";
// PageShell — client wrapper that mounts CommandBar (cmd-K) at the page level.
// The RSC page.tsx renders this as the outermost shell so cmd-K works anywhere
// within /g/<id>. Children are the static RSC-rendered regions.
import * as React from "react";
import { CommandBar, useCommandBar } from "@/components/ui-primitives/CommandBar";

type Props = {
  children: React.ReactNode;
};

export function PageShell({ children }: Props) {
  const { open, setOpen } = useCommandBar();
  return (
    <>
      {children}
      <CommandBar open={open} onClose={() => setOpen(false)} />
    </>
  );
}
