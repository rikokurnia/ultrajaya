import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { TaxOverviewPanel } from "@/features/tax/tax-overview-panel";

export default async function TaxPage() {
  const user = await requireUser("/tax");

  // Laporan pajak hanya dapat dibuka oleh Finance (staf & Manager Finance).
  if (!(user.finance === true || user.role === "FINANCE_STAFF")) {
    redirect("/dashboard");
  }

  return (
    <main style={{ padding: "24px", maxWidth: "1200px", margin: "0 auto" }}>
      <TaxOverviewPanel />
    </main>
  );
}
