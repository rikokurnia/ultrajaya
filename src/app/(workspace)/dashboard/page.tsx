
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { canViewCycle } from "@/lib/auth/permissions";
import { CYCLES } from "@/shared/cycles";
import { DashboardPage } from "@/features/dashboard/overview/page";

export default async function Page() {
  const user = await requireUser("/dashboard");

  // Admin sistem tidak memakai dashboard siklus: langsung ke Pengaturan.
  if (user.role === "SYSTEM_ADMIN") {
    redirect("/settings");
  }

  // Manager Finance (manager dengan duty pajak) langsung ke menu Pajak.
  if (user.role === "MANAGER_APPROVER" && user.finance === true) {
    redirect("/tax");
  }

  // Halaman awal = siklus dari assignment terbaru pengguna (backend mengirim
  // assignment terbaru lebih dulu), sehingga akses tambahan yang lebih lama
  // tidak menggeser halaman kerja utama. Jika tidak ada, pakai urutan menu.
  const homeCycle = user.assignments
    .map((assignment) => CYCLES.find((cycle) => cycle.key === assignment.cycle))
    .find((cycle) => cycle && canViewCycle(user, cycle.key));
  const firstCycle =
    homeCycle ?? CYCLES.find((cycle) => canViewCycle(user, cycle.key));

  if (firstCycle) {
    redirect(firstCycle.path);
  }

  // Jika tidak punya akses cycle:read pada siklus mana pun.
  return <DashboardPage />;
}