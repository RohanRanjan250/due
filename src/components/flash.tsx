"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useIslandFlash } from "@/components/island";
import { success } from "@/lib/haptics";

const MESSAGES: Record<string, string> = {
  sent: "Sent for approval",
  posted: "Posted. Notifications are on their way.",
  saved: "Changes saved",
};

/** After a redirect with ?flash=…, the Dynamic Island expands with the message (toast as a fallback), then the URL is cleaned. */
export function Flash() {
  const params = useSearchParams();
  const path = usePathname();
  const flash = params.get("flash");
  const island = useIslandFlash();

  useEffect(() => {
    if (!flash || !MESSAGES[flash]) return;
    if (island) island(MESSAGES[flash]);
    else toast.success(MESSAGES[flash]);
    success();
    if (flash === "posted" || flash === "sent") {
      try {
        sessionStorage.removeItem("due:new-post-draft"); // the new-post form's draft is now posted
      } catch {}
    }
    // Drop ?flash from the address bar without a router navigation. router.replace() here raced the
    // redirect that brought us to this page and left the router stuck: tab-bar taps then did nothing.
    const url = new URL(window.location.href);
    url.searchParams.delete("flash");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [flash, path, island]);

  return null;
}
