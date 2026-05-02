// Heading — page/section titles. Levels 1|2|3 map to h1/h2/h3.
import type { HeadingProps } from "./types";

const LEVEL_CLASSES: Record<1 | 2 | 3, string> = {
  1: "text-2xl font-semibold text-gray-900",
  2: "text-xl font-semibold text-gray-900",
  3: "text-base font-semibold text-gray-800",
};

export function Heading({ text, level }: HeadingProps) {
  const Tag = `h${level}` as "h1" | "h2" | "h3";
  return <Tag className={LEVEL_CLASSES[level]}>{text}</Tag>;
}
