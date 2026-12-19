import { Segmented } from "@/components/motion/segmented";

/** Upcoming / Past, and whose: my courses or the whole batch (?view=batch). */
export function FeedTabs({ active, everything }: { active: "upcoming" | "past"; everything: boolean }) {
  const q = everything ? "?view=batch" : "";
  const path = active === "past" ? "/past" : "/";
  return (
    <div className="flex flex-wrap gap-2 md:justify-end">
      <Segmented
        value={everything ? "batch" : "mine"}
        itemClassName="px-4 whitespace-nowrap"
        options={[
          { value: "mine", label: "For me", href: path },
          { value: "batch", label: "Whole batch", href: `${path}?view=batch` },
        ]}
      />
      <Segmented
        value={active}
        itemClassName="px-4"
        options={[
          { value: "upcoming", label: "Upcoming", href: `/${q}` },
          { value: "past", label: "Past", href: `/past${q}` },
        ]}
      />
    </div>
  );
}
