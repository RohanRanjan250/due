import { CoursesView } from "@/components/courses";
import { PageHead } from "@/components/glass/page-head";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { getCourses, getMe } from "@/lib/me";
import { todayIST } from "@/lib/time";

export const metadata = { title: "Courses · Due" };

export default async function Courses() {
  const [{ isAdmin }, { terms, courses }] = await Promise.all([getMe(), getCourses()]);
  return (
    <PullToRefresh>
      <div className="mx-auto max-w-2xl">
        <PageHead title="Courses" subtitle="Switch on the ones you take. You'll see and be reminded of their deadlines." />
        <CoursesView terms={terms} courses={courses} isAdmin={isAdmin} today={todayIST()} />
      </div>
    </PullToRefresh>
  );
}
