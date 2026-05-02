// Status — pill indicating run state, ATS bracket, severity, etc.
import type { StatusProps } from "./types";

const KIND_CLASS: Record<StatusProps["kind"], string> = {
  success: "bg-green-100 text-green-800 border-green-200",
  warning: "bg-yellow-100 text-yellow-800 border-yellow-200",
  error: "bg-red-100 text-red-800 border-red-200",
  info: "bg-blue-100 text-blue-800 border-blue-200",
  pending: "bg-gray-100 text-gray-700 border-gray-200",
};

export function Status({ label, kind }: StatusProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${KIND_CLASS[kind]}`}
    >
      {label}
    </span>
  );
}
