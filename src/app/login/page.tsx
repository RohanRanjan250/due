import { Backdrop } from "@/components/glass/backdrop";
import { TextGenerateEffect } from "@/components/ui/text-generate-effect";
import { GoogleButton } from "./google-button";

export const metadata = { title: "Sign in · Due" };

/** Supabase reports a refused sign-up (wrong account or batch) as a bare database error. */
function readable(error: string) {
  if (/database error (saving|creating) new user|not open to/i.test(error))
    return "Due is only for SST 24BCS. Sign in with your college account (name.24bcs…@sst.scaler.com), not a personal Gmail.";
  return error;
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="relative mx-auto flex min-h-dvh max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
      <Backdrop />
      {/* eslint-disable-next-line @next/next/no-img-element -- static app icon */}
      <img src="/icons/due-192.png" alt="" width={84} height={84} className="mb-6 size-[84px] rounded-[22px] shadow-[0_20px_60px_-15px_rgb(96_165_250/0.45)] ring-1 ring-white/10" />
      <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs tracking-wide text-neutral-400 backdrop-blur">
        <span className="size-1.5 rounded-full bg-tint shadow-[0_0_10px_2px_var(--tint)]" />
        For SST 24BCS
      </span>
      <h1 className="text-chrome text-7xl font-bold tracking-tight md:text-9xl">Due</h1>
      <TextGenerateEffect
        words="Every deadline in one place. Reminders before it's too late."
        duration={0.5}
        className="mt-4 max-w-md [&_div]:!mt-0 [&_div]:text-lg [&_div]:!leading-snug [&_div]:font-normal [&_span]:!text-neutral-400 md:[&_div]:text-xl"
      />
      <div className="mt-10 flex w-full max-w-xs flex-col items-center gap-3">
        {error && <p className="rounded-xl border border-red/25 bg-red/[0.07] px-4 py-2.5 text-sm text-red">{readable(error)}</p>}
        <GoogleButton />
        <p className="text-xs text-neutral-500">Sign in with your @sst.scaler.com account</p>
      </div>
    </main>
  );
}
