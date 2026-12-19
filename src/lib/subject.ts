import { courseName } from "@/lib/courses";
import type { Post } from "@/lib/types";

const COLORS = ["#7c5cff", "#3b82f6", "#06b6d4", "#14b8a6", "#ec4899", "#f59e0b", "#22c55e", "#f43f5e"];

export type Tag = { label: string; color: string };

/** A post's tag: its course, always in the same colour. Null if it has none; nothing is guessed from the title. */
export function courseTag(post: Post): Tag | null {
  const label = courseName(post);
  if (!label) return null;
  const hash = [...label].reduce((n, ch) => (n * 31 + ch.codePointAt(0)!) >>> 0, 7);
  return { label, color: COLORS[hash % COLORS.length] };
}
