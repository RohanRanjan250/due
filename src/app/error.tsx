"use client";

/** Shown when a page can't load (e.g. the database didn't answer). */
export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <h1 className="text-chrome text-4xl font-bold tracking-tight">Couldn&apos;t load Due</h1>
      <p className="mt-3 text-neutral-400">Something went wrong on our side. Your deadlines are safe. Try again in a moment.</p>
      <div className="mt-8 flex gap-2">
        {/* A full reload: reset() alone would show the same failed server result again. */}
        <button type="button" onClick={() => (reset(), window.location.reload())} className="min-h-11 rounded-full bg-white px-6 text-[15px] font-semibold text-black">
          Try again
        </button>
        <form action="/auth/signout" method="post">
          <button className="min-h-11 rounded-full border border-white/10 bg-white/[0.04] px-5 text-[15px] font-medium text-neutral-200">Sign out</button>
        </form>
      </div>
    </main>
  );
}
