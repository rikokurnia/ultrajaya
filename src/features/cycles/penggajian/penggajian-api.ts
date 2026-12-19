/**
 * HTTP client & data mapper untuk Siklus Penggajian (`penggajian`).
 * Seluruh request melewati FE proxy `/api/backend/*` dan diproses oleh backend-sia.
 */

import {
  INITIAL_PAY_PERIODS,
  type AttendanceRecord,
  type EmployeeRecord,
  type KpiEvaluationRecord,
  type PayPeriodRecord,
  type PayPeriodStage,
  type PayrollPeriodKey,
} from "./data";

export class PenggajianApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "PenggajianApiError";
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`/api/backend/${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        message?: string;
        error?: string;
        data?: T;
      }
    | null;

  if (!response.ok || payload?.success === false) {
    throw new PenggajianApiError(
      payload?.message ||
        payload?.error ||
        `Permintaan gagal (${response.status})`,
      response.status,
    );
  }

  return (payload?.data ?? payload) as T;
}

export interface BackendKaryawan {
  id_karyawan: number;
  id_user?: number | null;
  nama_karyawan: string;
  npwp?: string | null;
  jabatan?: string | null;
  tanggal_masuk?: string | null;
  status_ptkp?: string | null;
  gaji_pokok?: number | null;
  tunjangan_jabatan?: number | null;
  tarif_transport_harian?: number | null;
  no_rekening?: string | null;
  no_bpjs?: string | null;
}

export interface BackendAbsensi {
  id_absensi: number;
  id_karyawan: number;
  tanggal: string;
  shift_kerja?: string | null;
  jam_masuk?: string | null;
  jam_keluar?: string | null;
  status_kehadiran: string;
  menit_terlambat?: number | null;
  status_verifikasi?: string | null;
  karyawan?: { nama_karyawan?: string; jabatan?: string } | null;
}

export interface BackendEvaluasi {
  id_evaluasi: number;
  id_karyawan: number;
  periode_evaluasi: string;
  skor_akhir?: number | null;
  grade?: string | null;
  status?: string | null;
  catatan_evaluator?: string | null;
  karyawan?: { nama_karyawan?: string; jabatan?: string } | null;
}

export interface BackendPayroll {
  id_penggajian: number;
  id_karyawan: number;
  bulan_periode: number;
  tahun_periode: number;
  gaji_pokok?: number | null;
  upah_lembur?: number | null;
  total_tunjangan?: number | null;
  total_potongan?: number | null;
  pph21?: number | null;
  gaji_bersih?: number | null;
  status?: string | null;
  created_by?: number | string | null;
  karyawan?: { nama_karyawan?: string; jabatan?: string } | null;
}

export interface BackendJurnal {
  id_jurnal: number;
  id_penggajian?: number | null;
  status_posting?: string | null;
  tanggal_jurnal?: string | null;
  total_debit?: number | null;
  total_kredit?: number | null;
  keterangan?: string | null;
}

export const penggajianApi = {
  karyawan: () => request<BackendKaryawan[]>("master/karyawan"),
  createKaryawan: (body: {
    nama_karyawan: string;
    jabatan: string;
    tanggal_masuk: string;
    status_ptkp: string;
    gaji_pokok: number;
    tunjangan_jabatan: number;
    no_rekening?: string;
    npwp?: string;
    no_bpjs?: string;
  }) =>
    request<BackendKaryawan>("master/karyawan", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateKaryawan: (
    id: number,
    body: Partial<{
      no_rekening: string;
      npwp: string;
      no_bpjs: string;
    }>,
  ) =>
    request<BackendKaryawan>(`master/karyawan/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  absensi: () => request<BackendAbsensi[]>("penggajian/absensi"),
  verifyAbsensi: (
    id: number,
    body: { status_verifikasi: "Terverifikasi" | "Ditolak"; alasan?: string },
  ) =>
    request<BackendAbsensi>(`penggajian/absensi/${id}/verify`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  evaluasi: () => request<BackendEvaluasi[]>("penggajian/evaluasi"),
  payroll: () => request<BackendPayroll[]>("penggajian/payroll"),
  generatePayrollDraft: (body: {
    id_karyawan: number;
    bulan_periode: number;
    tahun_periode: number;
  }) =>
    request<BackendPayroll>("penggajian/payroll/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  approvePayroll: (id: number) =>
    request<BackendPayroll>(`penggajian/payroll/${id}/approve`, {
      method: "PATCH",
    }),
  payPayroll: (
    id: number,
    body: {
      tgl_bayar?: string;
      akun_beban_gaji_id: number;
      akun_kas_bank_id: number;
    },
  ) =>
    request<BackendPayroll>(`penggajian/payroll/${id}/pay`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  jurnal: () => request<BackendJurnal[]>("penggajian/jurnal"),
  postJurnal: (id: number) =>
    request<BackendJurnal>(`penggajian/jurnal/${id}/post`, {
      method: "PATCH",
    }),
};

function formatIndoDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function mapKaryawanToEmployee(k: BackendKaryawan): EmployeeRecord {
  const isComplete = Boolean(k.no_rekening && k.npwp && k.no_bpjs);
  return {
    id: String(k.id_karyawan),
    code: `EMP-${String(k.id_karyawan).padStart(4, "0")}`,
    name: k.nama_karyawan,
    department: k.jabatan || "Operasional",
    roleTitle: k.jabatan || "Karyawan",
    employmentType: "Tetap",
    joinDateLabel: formatIndoDate(k.tanggal_masuk),
    onboardingStatus: isComplete ? "Selesai Onboarding" : "Verifikasi Dokumen",
    readinessStatus: isComplete ? "Siap Diproses" : "Data Belum Lengkap",
    missingDataNote: isComplete
      ? "Data induk, rekening bank, NPWP, dan BPJS lengkap."
      : "Sebagian data rekening bank, NPWP, atau BPJS masih perlu dilengkapi.",
    baseSalary: Number(k.gaji_pokok ?? 0),
    fixedAllowance: Number(k.tunjangan_jabatan ?? 0),
    overtimeRatePerHour: 45_000,
    kpiIncentiveEligible: true,
    bankName: "BCA",
    bankAccountNumber: k.no_rekening || "",
    bankAccountHolder: k.nama_karyawan,
    npwpNumber: k.npwp || "",
    ptkpStatus: k.status_ptkp || "TK/0",
    bpjsKesehatanNumber: k.no_bpjs || "",
    bpjsKetenagakerjaanNumber: k.no_bpjs || "",
  };
}

function toPeriodKey(dateStr: string | null | undefined): PayrollPeriodKey {
  if (dateStr && /^\d{4}-\d{2}/.test(dateStr)) {
    const ym = dateStr.slice(0, 7);
    if (ym === "2026-12" || ym === "2026-11" || ym === "2026-10" || ym === "2026-09") {
      return ym;
    }
  }
  return "2026-11";
}

export function mapAbsensiToAttendance(
  a: BackendAbsensi,
  employees: EmployeeRecord[],
): AttendanceRecord {
  const emp = employees.find((e) => e.id === String(a.id_karyawan));
  const statusVerif = a.status_verifikasi;
  const correctionStatus: AttendanceRecord["correctionStatus"] =
    statusVerif === "Terverifikasi"
      ? "Terverifikasi"
      : statusVerif === "Ditolak"
        ? "Perlu Koreksi"
        : "Menunggu Verifikasi";

  return {
    id: String(a.id_absensi),
    code: `ATT-${String(a.id_absensi).padStart(4, "0")}`,
    employeeId: String(a.id_karyawan),
    employeeCode: emp?.code || `EMP-${String(a.id_karyawan).padStart(4, "0")}`,
    employeeName:
      a.karyawan?.nama_karyawan || emp?.name || `Karyawan #${a.id_karyawan}`,
    department: a.karyawan?.jabatan || emp?.department || "Operasional",
    periodKey: toPeriodKey(a.tanggal),
    shiftLabel: a.shift_kerja || "Shift 1 (08:00–17:00)",
    daysPresent: a.status_kehadiran === "Hadir" ? 22 : 20,
    leaveDays: a.status_kehadiran === "Cuti" ? 1 : 0,
    hoursWorked: 176,
    overtimeHours: 0,
    spklReference: "-",
    correctionStatus,
    anomalyNote:
      (a.menit_terlambat ?? 0) > 0
        ? `Terlambat ${a.menit_terlambat} menit pada ${formatIndoDate(a.tanggal)}.`
        : `Kehadiran ${a.status_kehadiran} pada ${formatIndoDate(a.tanggal)}.`,
  };
}

export function mapEvaluasiToKpi(
  ev: BackendEvaluasi,
  employees: EmployeeRecord[],
): KpiEvaluationRecord {
  const emp = employees.find((e) => e.id === String(ev.id_karyawan));
  const score = Number(ev.skor_akhir ?? 0);
  const status = ev.status?.toUpperCase();
  const reviewStatus: KpiEvaluationRecord["reviewStatus"] =
    status === "APPROVED" || status === "DISAHKAN"
      ? "Disahkan"
      : "Perlu Ditinjau";

  return {
    id: String(ev.id_evaluasi),
    code: `KPI-${String(ev.id_evaluasi).padStart(4, "0")}`,
    employeeId: String(ev.id_karyawan),
    employeeCode: emp?.code || `EMP-${String(ev.id_karyawan).padStart(4, "0")}`,
    employeeName:
      ev.karyawan?.nama_karyawan || emp?.name || `Karyawan #${ev.id_karyawan}`,
    department: ev.karyawan?.jabatan || emp?.department || "Operasional",
    roleTitle: emp?.roleTitle || ev.karyawan?.jabatan || "Karyawan",
    periodKey: toPeriodKey(ev.periode_evaluasi),
    keyIndicator: "Pencapaian KPI Periode",
    achievementSummary: `Skor akhir ${score}`,
    score,
    gradeLabel: ev.grade || (score >= 90 ? "Sangat Baik (A)" : "Baik (B)"),
    incentiveEligible: score >= 80,
    incentiveRatePct: score >= 90 ? 15 : score >= 80 ? 10 : 0,
    reviewStatus,
    evaluatorNote: ev.catatan_evaluator || "Evaluasi kinerja periode berjalan.",
  };
}

function mapPayrollStatusesToStage(
  rows: BackendPayroll[],
  jurnals: BackendJurnal[],
): PayPeriodStage {
  if (rows.length === 0) return "Perlu Perhitungan";
  const allPaid = rows.every((r) => r.status === "Dibayar");
  if (allPaid) {
    const anyUnposted = jurnals.some((j) => j.status_posting !== "Posted");
    return anyUnposted ? "Menunggu Posting Jurnal" : "Selesai";
  }
  const allApproved = rows.every(
    (r) => r.status === "Disetujui" || r.status === "Dibayar",
  );
  if (allApproved) return "Menunggu Pencairan";
  return "Menunggu Persetujuan";
}

export function buildPayPeriodsFromBackend(
  payrolls: BackendPayroll[],
  jurnals: BackendJurnal[],
): PayPeriodRecord[] {
  const grouped = new Map<string, BackendPayroll[]>();
  for (const row of payrolls) {
    const key = `${row.tahun_periode}-${String(row.bulan_periode).padStart(2, "0")}`;
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  return INITIAL_PAY_PERIODS.map((template) => {
    const rows = grouped.get(template.periodKey);
    if (!rows || rows.length === 0) {
      return template;
    }

    const baseAndAllowanceTotal = rows.reduce(
      (s, r) => s + Number(r.gaji_pokok ?? 0) + Number(r.total_tunjangan ?? 0),
      0,
    );
    const overtimeTotal = rows.reduce(
      (s, r) => s + Number(r.upah_lembur ?? 0),
      0,
    );
    const grossPay = baseAndAllowanceTotal + overtimeTotal;
    const pph21Deduction = rows.reduce((s, r) => s + Number(r.pph21 ?? 0), 0);
    const totalDeductions = rows.reduce(
      (s, r) => s + Number(r.total_potongan ?? 0) + Number(r.pph21 ?? 0),
      0,
    );
    const netPay = rows.reduce(
      (s, r) => s + Number(r.gaji_bersih ?? 0),
      0,
    );

    const stage = mapPayrollStatusesToStage(rows, jurnals);
    const isApproved =
      stage === "Menunggu Pencairan" ||
      stage === "Menunggu Posting Jurnal" ||
      stage === "Selesai";
    const isDisbursed =
      stage === "Menunggu Posting Jurnal" || stage === "Selesai";
    const isPosted = stage === "Selesai";

    return {
      ...template,
      employeeCount: rows.length,
      readyEmployeeCount: rows.length,
      baseAndAllowanceTotal,
      overtimeTotal,
      grossPay,
      pph21Deduction,
      totalDeductions,
      netPay,
      stage,
      approvalStatus: isApproved ? "Disetujui" : "Menunggu",
      disbursementStatus: isDisbursed ? "Telah Dicairkan" : "Menunggu",
      journalPostingStatus: isPosted ? "Terposting" : "Menunggu",
    };
  });
}
