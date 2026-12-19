import type {
  AttendanceRecord,
  EmployeeRecord,
  PayPeriodRecord,
  PayPeriodStage,
  PayrollTaskQueueItem,
  PayrollTrendPoint,
  SummaryFollowUpItem,
} from "./data";

const MILLION = 1_000_000;

/** Tren gaji dari periode yang benar-benar dimuat dari server, urut waktu. */
export function buildLiveTrendSeries(periods: PayPeriodRecord[]): PayrollTrendPoint[] {
  return [...periods]
    .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
    .map((p) => ({
      periodKey: p.periodKey,
      label: p.name,
      grossMillions: Math.round((p.grossPay / MILLION) * 10) / 10,
      netMillions: Math.round((p.netPay / MILLION) * 10) / 10,
      employeeCount: p.employeeCount,
    }));
}

const STAGE_TASK: Partial<Record<PayPeriodStage, { task: string; owner: string }>> = {
  "Perlu Perhitungan": { task: "Hitung draf gaji", owner: "HR & Payroll" },
  "Menunggu Tinjauan": { task: "Tinjau draf gaji", owner: "HR & Payroll" },
  "Menunggu Persetujuan": { task: "Setujui periode gaji", owner: "Manajer Penggajian" },
  "Menunggu Pencairan": { task: "Cairkan gaji", owner: "Keuangan" },
  "Menunggu Posting Jurnal": { task: "Posting jurnal penggajian", owner: "Keuangan" },
};

interface LiveSummaryInput {
  periods: PayPeriodRecord[];
  employees: EmployeeRecord[];
  attendance: AttendanceRecord[];
  pendingCalculationByPeriod: Map<string, number>;
}

/** Daftar tindak lanjut dan antrean tugas dari data server (tanpa contoh bawaan). */
export function buildLiveFollowUps({
  periods,
  employees,
  attendance,
  pendingCalculationByPeriod,
}: LiveSummaryInput): { followUps: SummaryFollowUpItem[]; tasks: PayrollTaskQueueItem[] } {
  const followUps: SummaryFollowUpItem[] = [];
  const tasks: PayrollTaskQueueItem[] = [];

  const unverified = attendance.filter((a) => a.correctionStatus !== "Terverifikasi");
  if (unverified.length > 0) {
    const first = unverified[0];
    followUps.push({
      id: "live-absensi",
      label: "Verifikasi absensi",
      detail: `${unverified.length} catatan menunggu, mis. ${first.code} · ${first.employeeName}`,
      actionLabel: "Tinjau Absensi",
      tone: "warning",
      targetTab: "absensi-kinerja",
      targetSubView: "absensi",
      targetPeriodKey: first.periodKey,
      targetRecordId: first.id,
    });
  }

  for (const period of periods) {
    const pending = pendingCalculationByPeriod.get(period.periodKey) ?? 0;
    if (pending > 0) {
      followUps.push({
        id: `live-pending-${period.periodKey}`,
        label: "Hitung gaji karyawan baru",
        detail: `${period.code} · ${pending} karyawan absensinya terverifikasi tetapi belum dihitung`,
        actionLabel: "Buka Periode",
        tone: "danger",
        targetTab: "penggajian",
        targetPeriodKey: period.periodKey,
        targetRecordId: period.id,
      });
    }
    const stageTask = STAGE_TASK[period.stage];
    if (stageTask) {
      tasks.push({
        id: `live-task-${period.periodKey}`,
        task: `${stageTask.task} ${period.name}`,
        reference: period.code,
        stageLabel: period.stage,
        status: period.stage === "Menunggu Persetujuan" ? "Menunggu persetujuan" : "Perlu ditinjau",
        actionLabel: "Buka Periode",
        targetTab: "penggajian",
        targetPeriodKey: period.periodKey,
        targetRecordId: period.id,
        description: `${period.code} berstatus ${period.stage}.`,
        ownerRole: stageTask.owner,
      });
    }
  }

  const incomplete = employees.filter((e) => e.readinessStatus === "Data Belum Lengkap");
  if (incomplete.length > 0) {
    followUps.push({
      id: "live-data-karyawan",
      label: "Lengkapi data rekening, BPJS & NPWP",
      detail: `${incomplete.length} karyawan, mis. ${incomplete
        .slice(0, 2)
        .map((e) => `${e.code} · ${e.name}`)
        .join(" & ")}`,
      actionLabel: "Lengkapi Data",
      tone: "info",
      targetTab: "karyawan",
      targetRecordId: incomplete[0].id,
    });
    tasks.push({
      id: "live-task-data-karyawan",
      task: "Lengkapi rekening & BPJS karyawan",
      reference: incomplete[0].code,
      stageLabel: "Kesiapan Data Karyawan",
      status: "Sedang berjalan",
      actionLabel: "Lengkapi Data",
      targetTab: "karyawan",
      targetRecordId: incomplete[0].id,
      description: `${incomplete.length} karyawan belum lengkap datanya.`,
      ownerRole: "HRD / Administrasi Personalia",
    });
  }

  return { followUps, tasks };
}
