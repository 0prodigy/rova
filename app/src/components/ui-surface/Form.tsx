// Form — JSON-Schema-driven HITL form using @rjsf/core v6.
//
// HITL Primitive A: the agent emits a Form component into the surface
// when it needs structured user input (missing seniority, missing
// portfolio links, etc.). On submit, we fire the configured ActionRef
// — typically `{kind: "agent_message", prompt: "context-update"}` — so
// the chat thread re-enters the agent loop with the new data attached.
"use client";
import * as React from "react";
import RjsfForm from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import type { IChangeEvent } from "@rjsf/core";
import type { RJSFSchema, UiSchema } from "@rjsf/utils";
import type { FormProps as SurfaceFormProps, OnActionHandler } from "./types";

type Props = SurfaceFormProps & {
  onAction: OnActionHandler;
};

export function Form({ schema, uiSchema, submit, onAction }: Props) {
  const handleSubmit = React.useCallback(
    (e: IChangeEvent) => {
      // Attach the form data to the agent_message prompt or the tool args
      // so downstream (slice 2e chat-thread + slice 2f skill router) can
      // consume it without a separate "form-data" channel.
      if (submit.kind === "agent_message") {
        onAction({
          kind: "agent_message",
          prompt: `${submit.prompt}\n\n${JSON.stringify(e.formData)}`,
        });
        return;
      }
      onAction({
        kind: "tool",
        name: submit.name,
        args: { ...(submit.args ?? {}), formData: e.formData },
      });
    },
    [submit, onAction],
  );

  return (
    <div className="rounded-md border border-gray-200 bg-white p-4">
      <RjsfForm
        schema={schema as RJSFSchema}
        uiSchema={uiSchema as UiSchema | undefined}
        validator={validator}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
