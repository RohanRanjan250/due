"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/action-result";
import { GENERAL } from "@/lib/courses";
import { getMe, getSession } from "@/lib/me";
import { fromISTParts } from "@/lib/time";

export type FormState = { error?: string };

function normaliseUrl(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  const withScheme = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const u = new URL(withScheme);
    return u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function savePost(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, isAdmin } = await getMe();
  const id = String(form.get("id") ?? "") || null;
  const title = String(form.get("title") ?? "").trim();
  const url = normaliseUrl(String(form.get("url") ?? ""));
  const note = String(form.get("note") ?? "").trim() || null;
  const tba = form.get("tba") === "on";

  if (!title) return { error: "Give it a title." };
  if (title.length > 120) return { error: "Title is too long (120 characters max)." };
  if (!url) return { error: "That link doesn't look right." };
  if (note && note.length > 500) return { error: "Note is too long (500 characters max)." };

  let deadline: string | null = null;
  if (!tba) {
    deadline = fromISTParts(String(form.get("date") ?? ""), String(form.get("time") ?? ""));
    if (!deadline) return { error: "Pick a deadline date and time, or mark it TBA." };
    if (!id && new Date(deadline).getTime() < Date.now()) return { error: "That deadline has already passed." };
  }

  const course = String(form.get("course") ?? "");
  if (!course) return { error: "Pick the course this is for, or General." };

  const audience = String(form.get("audience") || "all");
  const fields = { title, url, note, deadline, audience, offering_id: course === GENERAL ? null : course };
  if (id) {
    const { data, error } = await supabase.from("posts").update(fields).eq("id", id).select("id");
    if (error) return { error: error.message };
    if (!data?.length) return { error: "You can't edit this post anymore (it may have been approved)." };
  } else {
    const { error } = await supabase.from("posts").insert(fields);
    if (error) return { error: error.message };
  }

  revalidatePath("/", "layout");
  const back = String(form.get("back") || "");
  const safeBack = back.startsWith("/") && !back.startsWith("//") ? back : "/";
  redirect(id ? `${safeBack}${safeBack.includes("?") ? "&" : "?"}flash=saved` : isAdmin ? "/?flash=posted" : "/mine?flash=sent");
}

/** An update/delete that RLS filtered out (or that hit an already-handled post) changes 0 rows without an error. */
const gone = (what: string): ActionResult => ({ error: `Couldn't ${what}: it may have been changed or removed already. Pull down to refresh.` });

/** Approves the version the admin was looking at (`seen` = its updated_at): an edit made meanwhile isn't approved unread. */
export async function approvePost(id: string, seen: string): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { data: post, error: readError } = await supabase.from("posts").select("deadline, status, updated_at").eq("id", id).maybeSingle();
  if (readError) return { error: readError.message };
  if (!post || post.status !== "pending") return gone("approve it");
  if (post.updated_at !== seen) {
    revalidatePath("/admin");
    return { error: "This post was edited after you opened it. Check it again, then approve." };
  }
  if (post.deadline && new Date(post.deadline).getTime() < Date.now()) {
    return { error: "That deadline has already passed. Edit the date or reject it." };
  }
  const { data, error } = await supabase.from("posts").update({ status: "approved" }).eq("id", id).eq("status", "pending").eq("updated_at", seen).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return gone("approve it");
  revalidatePath("/", "layout");
  return {};
}

export async function rejectPost(id: string, reason: string): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { data, error } = await supabase
    .from("posts")
    .update({ status: "rejected", reject_reason: reason.trim().slice(0, 300) || null })
    .eq("id", id)
    .eq("status", "pending")
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return gone("reject it");
  revalidatePath("/", "layout");
  return {};
}

export async function deletePost(id: string): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { data, error } = await supabase.from("posts").delete().eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return gone("delete it");
  revalidatePath("/", "layout");
  return {};
}

export async function setGroup(group: string): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { error } = await supabase.rpc("set_my_group", { g: group });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return {};
}

/** Tick a deadline off (or undo). Done deadlines stop sending you reminders. */
export async function markDone(postId: string, done: boolean): Promise<ActionResult> {
  const { supabase } = await getSession();
  const { error } = done
    ? await supabase.from("post_done").upsert({ post_id: postId }, { onConflict: "user_id,post_id", ignoreDuplicates: true })
    : await supabase.from("post_done").delete().eq("post_id", postId);
  if (error) return { error: error.message };
  revalidatePath("/");
  return {};
}
