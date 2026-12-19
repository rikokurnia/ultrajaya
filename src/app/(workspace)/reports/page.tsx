import { requireUser } from "@/lib/auth/session";
import { ReportsPage } from "@/features/reports/overview/page";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ cycle?: string; view?: string; doc?: string }>;
}) {
  const user = await requireUser("/reports");
  const { cycle, view, doc } = await searchParams;
  return (
    <ReportsPage
      user={user}
      initialCycle={cycle}
      initialView={view}
      initialDocument={doc}
    />
  );
}
