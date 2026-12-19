"use server";

import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/action-result";
import { getSession } from "@/lib/me";

export async function sendFeedback(text: string): Promise<ActionResult> {
  const body = text.trim();
  if (!body) return { error: "Write something first." };
  if (body.length > 1000) return { error: "That's too long (1000 characters max)." };
  const { supabase } = await getSession();
  const { error } = await supabase.from("feedback").insert({ body });
  return error ? { error: error.message } : {};
}

/** Admins: tick feedback off, or bring it back. */
export async function setFeedbackDone(id: string, done: boolean): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { data, error } = await supabase
    .from("feedback")
    .update({ resolved_at: done ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Couldn't update it. Pull down to refresh." };
  revalidatePath("/", "layout");
  return {};
}
