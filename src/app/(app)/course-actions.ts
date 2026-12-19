"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { getSession } from "@/lib/me";

// The rules (own batch, admins only, merging) live in the database: supabase/migrations/20261220000002_courses.sql.

async function call(fn: string, args: Record<string, unknown>): Promise<ActionResult & { id?: string }> {
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { id: (data as string | null) ?? undefined };
}

export type CourseFields = { name: string; termId: number };

export const addCourse = async (c: CourseFields) => call("add_course", { p_name: c.name, p_term: c.termId });
export const updateCourse = async (id: string, c: CourseFields) => call("update_course", { p_offering: id, p_name: c.name, p_term: c.termId });
export const removeCourse = async (id: string) => call("remove_course", { p_offering: id });
export const setTermDates = async (id: number, starts: string, ends: string) => call("set_term_dates", { p_term: id, p_starts: starts, p_ends: ends });

/** Say whether I take a course. */
export async function setTaking(id: string, taking: boolean): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { error } = taking
    ? await supabase.from("enrollments").upsert({ offering_id: id }, { onConflict: "user_id,offering_id", ignoreDuplicates: true })
    : await supabase.from("enrollments").delete().eq("offering_id", id); // only my own (RLS)
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return {};
}
