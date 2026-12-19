import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Flash } from "@/components/flash";
import { IslandProvider } from "@/components/island";
import { Backdrop } from "@/components/glass/backdrop";
import { Nav } from "@/components/nav";
import { Toaster } from "@/components/toaster";
import { getMe, getSession } from "@/lib/me";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { supabase } = await getSession();
  // In parallel. Only admins can see others' pending posts, so the count only matters for them.
  const [{ isAdmin, profile }, { count }, { count: feedback }] = await Promise.all([
    getMe(),
    supabase.from("posts").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("feedback").select("id", { count: "exact", head: true }).is("resolved_at", null), // admins only (RLS)
  ]);
  // Batches split into groups: ask on first sign-in.
  if (profile.groups.length && !profile.group_name) redirect("/welcome");

  return (
    <IslandProvider>
      <Backdrop />
      <main className="mx-auto max-w-6xl px-4 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-8 md:pb-36">{children}</main>
      <Nav isAdmin={isAdmin} pending={isAdmin ? (count ?? 0) : 0} feedback={feedback ?? 0} />
      <Toaster />
      <Suspense>
        <Flash />
      </Suspense>
    </IslandProvider>
  );
}
