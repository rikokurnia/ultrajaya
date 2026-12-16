import { requireUser } from "@/lib/auth/session";
import { JurnalProduksiReport } from "@/features/reports/journals/jurnal-produksi-report";

export default async function Page() {
  const user = await requireUser("/reports/journals");

  return <JurnalProduksiReport user={user} />;
}
