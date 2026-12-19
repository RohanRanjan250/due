/** Audiences everyone in the batch gets: plain posts and BITS assignments. */
export const WHOLE_BATCH = ["all", "bits"];

/** Who a post reaches, for messages: "Everyone", "Group A", "People taking DBMS", "Group A people taking DBMS". */
export function reach(audience: string, course: string | null): string {
  const group = WHOLE_BATCH.includes(audience) ? null : `Group ${audience}`;
  if (!course) return group ?? "Everyone";
  return `${group ? `${group} people` : "People"} taking ${course}`;
}

/** Badge text: "Group A", "BITS", or null for posts meant for everyone. */
export function audienceLabel(audience: string | undefined): string | null {
  if (!audience || audience === "all") return null;
  return audience === "bits" ? "BITS" : `Group ${audience}`;
}
