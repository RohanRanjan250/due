"use client";

import { useEffect } from "react";
import { isStale } from "@/lib/stale";

declare global {
  interface Window {
    __installPrompt?: Event & { prompt: () => Promise<void> };
  }
}

export function RegisterSW() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    // Android Chrome: keep the install prompt so an "Install app" button can show it later.
    const onPrompt = (e: Event) => {
      e.preventDefault();
      window.__installPrompt = e as Window["__installPrompt"];
      window.dispatchEvent(new Event("due:installable"));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    // An app left open across a deploy runs old code: its buttons call server actions that no
    // longer exist and silently do nothing. Reload when that happens, or when we come back
    // to the app and a newer version is live.
    const mine = process.env.NEXT_PUBLIC_BUILD;
    let reloading = false;
    const reload = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    const checkVersion = async () => {
      if (document.visibilityState !== "visible" || !mine || mine === "dev") return;
      // Not mid-post: people switch apps to copy the link, and a reload here would throw away the form.
      if (/^\/(new|posts\/[^/]+\/edit)$/.test(window.location.pathname)) return;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        const { build } = await res.json();
        if (build && build !== mine) reload();
      } catch {}
    };
    const onError = (e: ErrorEvent) => isStale(e.message) && reload();
    const onRejection = (e: PromiseRejectionEvent) => isStale(e.reason) && reload();
    document.addEventListener("visibilitychange", checkVersion);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      document.removeEventListener("visibilitychange", checkVersion);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
