"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";
import { sendTestPush } from "@/app/(app)/push-actions";
import { Switch } from "@/components/animate-ui/components/radix/switch";
import { GhostButton, WhiteButton } from "@/components/glass/buttons";
import { GlassCard } from "@/components/glass/glass-card";
import { BellIcon, ShareIcon, XIcon } from "@/components/ios/icons";
import { Spinner } from "@/components/ios/spinner";
import { createClient } from "@/lib/supabase/client";

type Status = "loading" | "ios-install" | "unsupported" | "denied" | "off" | "on";

const DISMISS_KEY = "due:push-banner-dismissed";

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}
function isSamsung() {
  return /SamsungBrowser/i.test(navigator.userAgent);
}

/** What to do when the browser won't show the permission prompt or has blocked it. */
export function blockedHelp() {
  if (isSamsung())
    return "Samsung Internet blocked it. Open the ≡ menu → Settings → Sites and downloads → Notifications, allow sites to ask and allow due-sst.vercel.app. Also check Android Settings → Apps → Samsung Internet → Notifications is on. Secret mode can't get notifications.";
  return "Blocked for Due. Allow notifications for this site in your browser settings (and for the browser in Android Settings → Apps), then try again.";
}

/** The service worker registration, registering it if needed. Never waits forever. */
async function getRegistration(): Promise<ServiceWorkerRegistration> {
  const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js"));
  if (reg.active) return reg;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, no) => setTimeout(() => no(new Error("The app's background worker didn't start. Reload the page and try again.")), 10_000)),
  ]);
}

/** Rejects with `msg` if `p` takes longer than `ms`, so a stuck browser step can't leave the button spinning. */
function within<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
}

/** Notification.requestPermission, including the old callback form some browsers still use. */
function askPermission(): Promise<NotificationPermission> {
  return new Promise((resolve) => {
    const p = Notification.requestPermission(resolve);
    if (p && typeof p.then === "function") p.then(resolve, () => resolve(Notification.permission));
  });
}

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON();
  const { error } = await createClient().rpc("save_push_subscription", {
    p_endpoint: sub.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
  });
  if (error) throw new Error(error.message);
}

function usePush() {
  const [status, setStatus] = useState<Status>("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setStatus(isIOS() && !isStandalone() ? "ios-install" : "unsupported");
      if (Notification.permission === "denied") return setStatus("denied");
      const reg = await within(getRegistration(), 12_000, "The app's background worker didn't start. Reload the page and try again.");
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        setStatus("on");
        saveSubscription(sub).catch(() => {}); // re-link in case someone else used this device
      } else {
        setStatus("off");
      }
    })().catch(() => setStatus("off")); // let them tap Turn on and see the real error
  }, []);

  const enable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const perm =
        Notification.permission === "granted"
          ? "granted"
          : await within(
              askPermission(),
              20_000,
              (isSamsung() ? "No permission popup appeared. Tap the blocked-notification icon in the address bar if there is one, or: " : "No permission popup appeared. ") + blockedHelp(),
            );
      if (perm !== "granted") {
        // "default" here means the browser never showed the prompt (Samsung Internet does this when sites can't ask).
        setStatus(perm === "denied" ? "denied" : "off");
        if (perm !== "denied") setError(blockedHelp());
        return;
      }
      const reg = await within(getRegistration(), 12_000, "The app's background worker didn't start. Reload the page and try again.");
      let sub = await within(reg.pushManager.getSubscription(), 8_000, "The browser didn't answer (step: check subscription). Reload and try again.");
      if (!sub) {
        const opts = { userVisibleOnly: true, applicationServerKey: keyBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!) };
        try {
          sub = await within(reg.pushManager.subscribe(opts), 20_000, "SUBSCRIBE_TIMEOUT");
        } catch (e) {
          if ((e as Error).message === "SUBSCRIBE_TIMEOUT")
            throw new Error("The phone's push service didn't respond (step: subscribe). Check Google Play services is up to date, you're online and not in Secret mode, then try again.");
          // A stale subscription from an old key can make subscribe fail; clear it and retry once.
          await (await reg.pushManager.getSubscription())?.unsubscribe();
          sub = await within(reg.pushManager.subscribe(opts), 20_000, "The phone's push service didn't respond (step: subscribe, retry).");
        }
      }
      await within(saveSubscription(sub), 15_000, "Couldn't reach Due's server to save this device (step: save). Check your connection and try again.");
      setStatus("on");
    } catch (e) {
      const err = e as Error;
      setError(
        err.name === "NotAllowedError"
          ? blockedHelp()
          : err.name === "AbortError"
            ? "The phone's push service refused the request. Check you're online and not in Secret/Incognito mode, then try again."
            : err.message || "Couldn't turn on notifications.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const reg = await within(getRegistration(), 12_000, "The app's background worker didn't start. Reload the page and try again.");
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await createClient().from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      setStatus("off");
    } catch (e) {
      setError((e as Error).message || "Couldn't turn off notifications. Try again.");
    } finally {
      setBusy(false);
    }
  }, []);

  return { status, busy, error, enable, disable };
}

function IOSSteps() {
  const step = (n: number, body: React.ReactNode) => (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-xs font-semibold text-neutral-300">{n}</span>
      <span className="pt-0.5 text-neutral-300">{body}</span>
    </li>
  );
  return (
    <ol className="mt-4 flex flex-col gap-2.5 text-sm">
      {step(
        1,
        <>
          In Safari, tap <ShareIcon size={15} className="-mt-1 inline text-tint" /> <b className="text-white">Share</b>
        </>,
      )}
      {step(
        2,
        <>
          Choose <b className="text-white">Add to Home Screen</b>
        </>,
      )}
      {step(3, <>Open Due from your Home Screen and turn on notifications</>)}
    </ol>
  );
}

function useInstallPrompt() {
  const [can, setCan] = useState(false);
  useEffect(() => {
    const check = () => setCan(!!window.__installPrompt && !isStandalone());
    check();
    window.addEventListener("due:installable", check);
    return () => window.removeEventListener("due:installable", check);
  }, []);
  const install = async () => {
    await window.__installPrompt?.prompt();
    window.__installPrompt = undefined;
    setCan(false);
  };
  return { can, install };
}

/** Settings card for notifications. */
export function NotificationSettings() {
  const { status, busy, error, enable, disable } = usePush();
  const [testing, setTesting] = useState(false);
  const { can, install } = useInstallPrompt();

  const note =
    error ??
    (status === "denied"
      ? blockedHelp()
      : status === "unsupported"
        ? "This browser can't receive notifications. Use Chrome or Samsung Internet on Android (not Secret/Incognito mode), or Safari on iPhone."
        : status === "ios-install"
          ? "On iPhone, notifications only work after adding Due to your Home Screen."
          : "New deadlines, plus reminders every 3 hours on the last day. Quiet from 1 to 7 AM.");

  return (
    <GlassCard>
      <div className="p-5 md:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-tint">
              <BellIcon size={20} />
            </span>
            <div>
              <p className="font-semibold text-neutral-100">Notifications</p>
              <p className="text-sm text-neutral-500">{status === "on" ? "On for this device" : status === "loading" ? "Checking…" : "Off"}</p>
            </div>
          </div>
          {(status === "on" || status === "off") && (
            <Switch checked={status === "on"} disabled={busy} onCheckedChange={(v) => (v ? enable() : disable())} aria-label="Notifications" />
          )}
        </div>
        <p className={`mt-4 text-sm ${error ? "text-red" : "text-neutral-400"}`}>{note}</p>
        {status === "ios-install" && <IOSSteps />}
        {status === "denied" && (
          <div className="mt-4">
            <GhostButton disabled={busy} onClick={enable}>
              {busy ? <Spinner size={16} /> : "I've allowed it, try again"}
            </GhostButton>
          </div>
        )}
        {(status === "on" || can) && (
          <div className="mt-5 flex flex-wrap gap-2">
            {status === "on" && (
              <GhostButton
                disabled={testing}
                onClick={async () => {
                  setTesting(true);
                  const n = await sendTestPush().catch(() => 0);
                  setTesting(false);
                  if (n > 0) toast.success("Sent. It should arrive in a few seconds.");
                  else toast.error("No devices found. Turn notifications off and on again.");
                }}
              >
                {testing ? <Spinner size={16} /> : "Send a test"}
              </GhostButton>
            )}
            {can && <GhostButton onClick={install}>Install Due as an app</GhostButton>}
          </div>
        )}
      </div>
    </GlassCard>
  );
}

/** Card at the top of the feed until notifications are on. Dismissible. */
export function NotificationBanner() {
  const { status, busy, error, enable } = usePush();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  const show = !dismissed && (status === "ios-install" || status === "off");
  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setDismissed(true);
  };

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }} className="mb-6">
          <GlassCard>
            <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-tint">
                <BellIcon size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-neutral-100">{status === "ios-install" ? "Add Due to your Home Screen" : "Never miss a deadline"}</p>
                <p className="text-sm text-neutral-400">
                  {status === "ios-install" ? "iPhone only sends reminders to apps on the Home Screen." : "Get reminders on the last day, quiet from 1 to 7 AM."}
                </p>
                {status === "ios-install" && <IOSSteps />}
              </div>
              <div className="flex items-center gap-2">
                {status === "off" && (
                  <WhiteButton onClick={enable} loading={busy}>
                    Turn on
                  </WhiteButton>
                )}
                <button onClick={dismiss} aria-label="Dismiss" className="flex size-11 items-center justify-center rounded-full text-neutral-500 hover:bg-white/[0.06] hover:text-white">
                  <XIcon size={16} />
                </button>
              </div>
            </div>
            {error && <p className="px-5 pb-4 text-sm text-red">{error}</p>}
          </GlassCard>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Sign out, first removing this device's push subscription so it stops getting notifications. */
export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <form
      action="/auth/signout"
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        setBusy(true);
        try {
          if ("serviceWorker" in navigator && "PushManager" in window) {
            const reg = await within(navigator.serviceWorker.getRegistration("/"), 4_000, "timeout");
            const sub = await within(reg ? reg.pushManager.getSubscription() : Promise.resolve(null), 4_000, "timeout");
            if (sub) {
              await within(Promise.resolve(createClient().from("push_subscriptions").delete().eq("endpoint", sub.endpoint)), 6_000, "timeout");
              await sub.unsubscribe();
            }
          }
        } catch {
          // Best effort: never block signing out.
        }
        form.submit();
      }}
    >
      <button
        disabled={busy}
        className="flex w-full items-center justify-center rounded-full border border-red/20 bg-red/[0.05] py-3 text-[15px] font-medium text-red transition-colors hover:bg-red/10"
      >
        {busy ? <Spinner size={16} /> : "Sign out"}
      </button>
    </form>
  );
}
