"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { tap } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { fieldClass } from "./input";

// Dates are "YYYY-MM-DD" strings (Indian time), times are "HH:MM" (24h), matching the form fields.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
function parse(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m: m - 1, d };
}
function shift(date: string, days: number) {
  const { y, m, d } = parse(date);
  const t = new Date(Date.UTC(y, m, d + days));
  return ymd(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
}
function pretty(date: string) {
  const { y, m, d } = parse(date);
  return new Date(Date.UTC(y, m, d)).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
function to12(time: string) {
  const [h, m] = time.split(":").map(Number);
  return { h: h % 12 || 12, m, pm: h >= 12 };
}
function to24(h: number, m: number, pm: boolean) {
  return `${pad((h % 12) + (pm ? 12 : 0))}:${pad(m)}`;
}
export function prettyTime(time: string) {
  const { h, m, pm } = to12(time);
  return `${h}:${pad(m)} ${pm ? "PM" : "AM"}`;
}

/** Popover that closes on outside tap or Escape. The panel is portalled, so both refs count as "inside". */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return { open, setOpen, ref, panelRef };
}

const look = "rounded-2xl border border-white/10 bg-[#0e0e10]/95 p-3 shadow-[0_24px_60px_-12px_rgb(0_0_0/0.9)] backdrop-blur-xl";

/**
 * Rendered into <body> so page transitions (which use transforms) can't trap it.
 * Phones: a sheet floating just above the tab bar. Desktop: pinned under the field, following scroll.
 */
export function Floating({ open, anchor, panelRef, align, width, label, children }: { open: boolean; anchor: React.RefObject<HTMLDivElement | null>; panelRef: React.RefObject<HTMLDivElement | null>; align: "left" | "right"; width: number; label: string; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ top: number; left?: number; right?: number } | null>(null);
  const [desktop, setDesktop] = useState(false);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const d = window.matchMedia("(min-width: 768px)").matches;
      setDesktop(d);
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      // Below the field if it fits, otherwise above it; never off-screen.
      const h = panelRef.current?.offsetHeight ?? 400;
      const below = r.bottom + 8;
      const top = below + h <= window.innerHeight - 8 ? below : Math.max(8, r.top - 8 - h);
      setPos(align === "left" ? { top, left: r.left } : { top, right: window.innerWidth - r.right });
    };
    place();
    const again = requestAnimationFrame(place); // re-place once the panel has a real height
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(again);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, anchor, align, panelRef]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          initial={{ opacity: 0, y: desktop ? -6 : 12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: desktop ? -6 : 12, scale: 0.97 }}
          transition={{ duration: 0.16 }}
          style={desktop && pos ? { position: "fixed", width, ...pos } : undefined}
          className={cn(look, "z-[70]", desktop ? "" : "fixed inset-x-3 bottom-[calc(92px+env(safe-area-inset-bottom))]")}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={dir === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}

/** Glass calendar. Writes a hidden `name` input in YYYY-MM-DD. */
export function DateField({ name, value, onChange, min, today }: { name: string; value: string; onChange: (v: string) => void; min: string; today: string }) {
  const { open, setOpen, ref, panelRef } = usePopover();
  const start = parse(value || (today >= min ? today : min));
  const [view, setView] = useState({ y: start.y, m: start.m });

  useEffect(() => {
    if (open) {
      const s = parse(value || (today >= min ? today : min));
      setView({ y: s.y, m: s.m });
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = new Date(Date.UTC(view.y, view.m, 1)).getUTCDay(); // 0 = Sunday
  const lead = (first + 6) % 7; // weeks start on Monday
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const canPrev = `${view.y}-${pad(view.m + 1)}` > min.slice(0, 7);
  const move = (n: number) => setView((v) => ({ y: v.y + Math.floor((v.m + n) / 12), m: (((v.m + n) % 12) + 12) % 12 }));
  const pick = (d: string) => {
    tap(6);
    onChange(d);
    setOpen(false);
  };

  const quick = [
    { label: "Today", date: today },
    { label: "Tomorrow", date: shift(today, 1) },
    { label: "In a week", date: shift(today, 7) },
  ].filter((q) => q.date >= min);

  return (
    <div ref={ref} className="relative">
      <input type="hidden" name={name} value={value} />
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} className={cn(fieldClass, "flex items-center justify-between gap-3 text-left")}>
        <span className={value ? "text-white" : "text-neutral-600"}>{value ? pretty(value) : "Pick a date"}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-neutral-500">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      </button>
      <Floating open={open} anchor={ref} panelRef={panelRef} align="left" width={320} label="Choose a date">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-sm font-semibold text-neutral-100">
                {MONTHS[view.m]} <span className="text-neutral-500">{view.y}</span>
              </span>
              <span className="flex gap-1">
                <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => move(-1)} className="grid size-8 place-items-center rounded-full text-neutral-300 hover:bg-white/10 disabled:opacity-25 disabled:hover:bg-transparent">
                  <Chevron dir="left" />
                </button>
                <button type="button" aria-label="Next month" onClick={() => move(1)} className="grid size-8 place-items-center rounded-full text-neutral-300 hover:bg-white/10">
                  <Chevron dir="right" />
                </button>
              </span>
            </div>
            <div className="grid grid-cols-7 text-center text-[11px] font-medium tracking-wide text-neutral-500">
              {DAYS.map((d) => (
                <span key={d} className="py-1.5">
                  {d}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-y-1">
              {cells.map((d, i) => {
                if (d === null) return <span key={`x${i}`} />;
                const date = ymd(view.y, view.m, d);
                const off = date < min;
                const sel = date === value;
                const now = date === today;
                return (
                  <button
                    key={date}
                    type="button"
                    disabled={off}
                    onClick={() => pick(date)}
                    className={cn(
                      "mx-auto grid size-9 place-items-center rounded-full text-sm tabular-nums transition-colors",
                      sel ? "bg-white font-semibold text-black" : off ? "text-neutral-700" : "text-neutral-200 hover:bg-white/10",
                      now && !sel && "ring-1 ring-tint/70 text-tint",
                    )}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
            {quick.length > 0 && (
              <div className="mt-3 flex gap-1.5 border-t border-white/[0.07] pt-3">
                {quick.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => pick(q.date)}
                    className={cn("flex-1 rounded-full border px-2 py-1.5 text-xs font-medium transition-colors", value === q.date ? "border-white bg-white text-black" : "border-white/10 text-neutral-300 hover:bg-white/[0.06]")}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            )}
      </Floating>
    </div>
  );
}

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 59];
const PRESETS = ["09:00", "12:00", "17:00", "23:59"];

function Column<T extends number | string>({ items, value, label, onPick, open }: { items: T[]; value: T; label: (v: T) => string; onPick: (v: T) => void; open: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Scroll only this list. scrollIntoView() also scrolled the page on phones, so the screen jumped.
    const list = ref.current;
    const sel = list?.querySelector<HTMLElement>("[data-sel]");
    if (open && list && sel) list.scrollTop = sel.offsetTop - list.offsetTop - list.clientHeight / 2 + sel.offsetHeight / 2;
  }, [open]);
  return (
    <div ref={ref} className="flex max-h-48 flex-col gap-0.5 overflow-y-auto overscroll-contain px-0.5 [scrollbar-width:none]">
      {items.map((v) => (
        <button
          key={String(v)}
          type="button"
          data-sel={v === value ? "" : undefined}
          onClick={() => (tap(4), onPick(v))}
          className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm tabular-nums transition-colors", v === value ? "bg-white font-semibold text-black" : "text-neutral-300 hover:bg-white/10")}
        >
          {label(v)}
        </button>
      ))}
    </div>
  );
}

/** Glass time picker: common deadline times plus hour / minute / AM-PM columns. Writes HH:MM. */
export function TimeField({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  const { open, setOpen, ref, panelRef } = usePopover();
  const { h, m, pm } = to12(value);
  // Minutes not on the list (e.g. 23:07 from an old post) still show as selected.
  const minutes = MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort((a, b) => a - b);

  return (
    <div ref={ref} className="relative">
      <input type="hidden" name={name} value={value} />
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} className={cn(fieldClass, "flex items-center gap-3 whitespace-nowrap text-left")}>
        <span className="tabular-nums">{prettyTime(value)}</span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-neutral-500">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </button>
      <Floating open={open} anchor={ref} panelRef={panelRef} align="right" width={256} label="Choose a time">
            <div className="mb-3 grid grid-cols-2 gap-1.5">
              {PRESETS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => (tap(6), onChange(t), setOpen(false))}
                  className={cn("rounded-full border px-2 py-1.5 text-xs font-medium tabular-nums transition-colors", value === t ? "border-white bg-white text-black" : "border-white/10 text-neutral-300 hover:bg-white/[0.06]")}
                >
                  {prettyTime(t)}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[1fr_1fr_auto] gap-1 border-t border-white/[0.07] pt-3">
              <Column open={open} items={HOURS} value={h} label={(v) => String(v)} onPick={(v) => onChange(to24(v, m, pm))} />
              <Column open={open} items={minutes} value={m} label={(v) => pad(v)} onPick={(v) => onChange(to24(h, v, pm))} />
              <div className="flex flex-col gap-0.5">
                {(["AM", "PM"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => (tap(4), onChange(to24(h, m, p === "PM")))}
                    className={cn("rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", (p === "PM") === pm ? "bg-white text-black" : "text-neutral-300 hover:bg-white/10")}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="mt-3 w-full rounded-full bg-white/[0.06] py-2 text-sm font-medium text-neutral-200 hover:bg-white/10">
              Done
            </button>
      </Floating>
    </div>
  );
}
