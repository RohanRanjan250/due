import { FeedbackForm } from "@/components/feedback";
import { GlassCard } from "@/components/glass/glass-card";
import { PageHead } from "@/components/glass/page-head";
import { NotificationSettings, SignOutButton } from "@/components/notifications";
import { GroupSetting } from "@/components/group-picker";
import { CalendarFeedSetting } from "@/components/calendar-feed";
import { MyCoursesCard } from "@/components/my-courses-card";
import { feedKey, signFeedToken } from "@/lib/feed";
import { getCourses, getMe } from "@/lib/me";
import { headers } from "next/headers";

export const metadata = { title: "Settings · Due" };

export default async function Settings() {
  const [{ profile, isAdmin }, courses] = await Promise.all([getMe(), getCourses()]);
  const h = await headers();
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
  const feedUrl = `${origin}/api/feed/${signFeedToken(profile.id, feedKey())}`;
  const name = profile.name ?? profile.email.split("@")[0];
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Settings" />
      <div className="flex flex-col gap-4">
        <GlassCard>
          <div className="flex items-center gap-4 p-5 md:p-6">
            <span className="relative flex size-14 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-gradient-to-br from-neutral-700 to-neutral-900 text-lg font-bold text-white">
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-semibold text-neutral-100">{name}</p>
              <p className="truncate text-sm text-neutral-500">{profile.email}</p>
            </div>
            <div className="hidden gap-2 sm:flex">
              <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-neutral-400">{profile.batch.toUpperCase()}</span>
              {profile.group_name && <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-neutral-400">Group {profile.group_name}</span>}
              {isAdmin && <span className="rounded-full border border-tint/30 bg-tint/10 px-2.5 py-0.5 text-xs text-tint">Admin</span>}
            </div>
          </div>
        </GlassCard>

        <MyCoursesCard {...courses} />

        {profile.groups.length > 0 && (
          <GlassCard>
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between md:p-6">
              <div>
                <p className="font-semibold text-neutral-100">Your group</p>
                <p className="text-sm text-neutral-500">You see deadlines for your group and for everyone.</p>
              </div>
              <GroupSetting groups={profile.groups} current={profile.group_name} />
            </div>
          </GlassCard>
        )}

        <NotificationSettings />

        <CalendarFeedSetting url={feedUrl} />

        <FeedbackForm />

        <SignOutButton />
      </div>
    </div>
  );
}
