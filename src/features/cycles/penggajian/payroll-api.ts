import {
  PAYROLL_PERIOD_OPTIONS,
  type AttendanceRecord,
  type EmployeeRecord,
  formatRupiahFull,
  type JournalPreviewLine,
  type PayPeriodRecord,
  type PayPeriodStage,
  type PayTimelineStep,
  type PayrollPeriodKey,
  type SubStageStatus,
} from "./data";

/** Akun bawaan jurnal penggajian (tabel `akun` di Supabase). */
export const PAYROLL_ACCOUNTS = {
  kasBank: { id: 1, code: "1101", name: "Kas/Bank" },
  bebanGaji: { id: 8, code: "5103", name: "Beban Gaji & Tunjangan" },
  biayaTkl: { id: 6, code: "5101", name: "Biaya Tenaga Kerja Langsung" },
  utangGaji: { id: 10, code: "2102", name: "Utang Gaji" },
  utangPph21: { id: 11, code: "2103", name: "Utang PPh Pasal 21" },
  utangBpjs: { id: 12, code: "2104", name: "Utang Iuran BPJS" },
} as const;

/**
 * Gaji operator produksi adalah tenaga kerja langsung (5101) dan masuk ke biaya
 * produksi; karyawan lain dibebankan ke Beban Gaji & Tunjangan (5103).
 */
export function bebanGajiAccountFor(jabatan: string | null | undefined) {
  return /^\s*operator\b/i.test(jabatan ?? "")
    ? PAYROLL_ACCOUNTS.biayaTkl
    : PAYROLL_ACCOUNTS.bebanGaji;
}

export type BackendPayrollStatus = "Draft_HRD" | "Approved_Finance" | "Paid_Bank";

export interface BackendPayrollRow {
  id_penggajian: number;
  id_karyawan: number;
  bulan_periode: number;
  tahun_periode: number;
  gaji_pokok: number | string;
  total_tunjangan: number | string | null;
  upah_lembur: number | string | null;
  total_potongan: number | string | null;
  gaji_kotor: number | string | null;
  gaji_bersih: number | string | null;
  status: BackendPayrollStatus;
  tgl_bayar: string | null;
  karyawan?: { nama_karyawan?: string | null; jabatan?: string | null } | null;
  potongan?: Array<{ jenis: string; jumlah: number | string }> | null;
  jurnal_penggajian?: Array<{
    id_jurnal: number;
    status_posting: string | null;
    tgl_jurnal?: string | null;
  }> | null;
}

interface BackendKaryawan {
  id_karyawan: number;
  nama_karyawan: string;
  tanggal_keluar: string | null;
}

const num = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

function isPph21(jenis: string) {
  const norm = jenis.trim().toLowerCase().replace(/\s+/g, " ");
  return norm === "pph pasal 21" || norm === "pph 21" || norm === "pph21";
}

function periodParts(key: PayrollPeriodKey) {
  const [y, m] = key.split("-").map(Number);
  return { tahun: y, bulan: m };
}

function rowsForPeriod(rows: BackendPayrollRow[], key: PayrollPeriodKey) {
  const { tahun, bulan } = periodParts(key);
  return rows.filter(
    (r) => Number(r.tahun_periode) === tahun && Number(r.bulan_periode) === bulan,
  );
}

function deriveStage(rows: BackendPayrollRow[]): PayPeriodStage {
  if (rows.length === 0) return "Perlu Perhitungan";
  if (rows.some((r) => r.status === "Draft_HRD")) return "Menunggu Persetujuan";
  // Jurnal akrual sudah diposting manajer saat menyetujui, jadi tahap berikutnya pencairan.
  if (rows.some((r) => r.status === "Approved_Finance")) return "Menunggu Pencairan";
  return "Selesai";
}

const STAGE_ORDER: PayPeriodStage[] = [
  "Perlu Perhitungan",
  "Menunggu Tinjauan",
  "Menunggu Persetujuan",
  "Menunggu Pencairan",
  "Selesai",
];

function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

function buildTimeline(stage: PayPeriodStage, payDate: string): PayTimelineStep[] {
  const idx = STAGE_ORDER.indexOf(stage);
  const steps: Array<[string, string, string, number]> = [
    ["Perhitungan Gaji", "HR & Payroll", "Draft gaji dihitung dari data induk, absensi, lembur SPKL, dan evaluasi kinerja.", 0],
    ["Persetujuan & Posting Jurnal", "Manajer Penggajian", "Menyetujui draft gaji dan memposting jurnal akrual (Beban Gaji 5103 / Utang Gaji 2102, Utang PPh 21 2103, Utang BPJS 2104) ke buku besar.", 2],
    ["Pencairan Gaji", "Keuangan", "Transfer gaji bersih, slip gaji terbit, dan jurnal pembayaran (Utang Gaji 2102 / Kas 1101) diposting.", 3],
  ];
  return steps.map(([title, actorLabel, note, stepIdx], i) => {
    const status: PayTimelineStep["status"] =
      idx > stepIdx ? "done" : idx === stepIdx || (stepIdx === 2 && idx === 1) ? "current" : "pending";
    return {
      id: `tl-${i + 1}`,
      title,
      actorLabel,
      status,
      timestampLabel:
        status === "done"
          ? stepIdx >= 3
            ? payDate
            : "Selesai"
          : status === "current"
            ? "Menunggu tindakan"
            : "Belum dimulai",
      note,
    };
  });
}

function periodJournalDate(rows: BackendPayrollRow[]) {
  const dates = rows
    .flatMap((r) => r.jurnal_penggajian ?? [])
    .map((j) => j.tgl_jurnal)
    .filter(Boolean) as string[];
  return dates.sort()[0] ?? null;
}

export function buildPayPeriods(rows: BackendPayrollRow[]): PayPeriodRecord[] {
  return PAYROLL_PERIOD_OPTIONS.map(({ key, label }) => {
    const periodRows = rowsForPeriod(rows, key);
    const stage = deriveStage(periodRows);

    let base = 0;
    let overtime = 0;
    let gross = 0;
    let grossDirectLabor = 0;
    let pph21 = 0;
    let otherDeductions = 0;
    let net = 0;
    for (const r of periodRows) {
      base += num(r.gaji_pokok) + num(r.total_tunjangan);
      overtime += num(r.upah_lembur);
      gross += num(r.gaji_kotor);
      if (bebanGajiAccountFor(r.karyawan?.jabatan) === PAYROLL_ACCOUNTS.biayaTkl) {
        grossDirectLabor += num(r.gaji_kotor);
      }
      net += num(r.gaji_bersih);
      for (const p of r.potongan ?? []) {
        if (isPph21(p.jenis)) pph21 += num(p.jumlah);
        else otherDeductions += num(p.jumlah);
      }
    }
    const totalDeductions = pph21 + otherDeductions;

    const paidDates = periodRows.map((r) => r.tgl_bayar).filter(Boolean) as string[];
    const payDateLabel = paidDates.length ? formatDate(paidDates.sort().at(-1)) : "Belum dicairkan";

    // Jurnal akrual (saat disetujui manajer) + jurnal pembayaran (saat dicairkan finance).
    const A = PAYROLL_ACCOUNTS;
    const journalLines: JournalPreviewLine[] = [
      { accountCode: A.biayaTkl.code, accountName: A.biayaTkl.name, debit: grossDirectLabor, credit: 0 },
      { accountCode: A.bebanGaji.code, accountName: A.bebanGaji.name, debit: gross - grossDirectLabor, credit: 0 },
      { accountCode: A.utangGaji.code, accountName: A.utangGaji.name, debit: 0, credit: net },
      { accountCode: A.utangPph21.code, accountName: A.utangPph21.name, debit: 0, credit: pph21 },
      { accountCode: A.utangBpjs.code, accountName: A.utangBpjs.name, debit: 0, credit: otherDeductions },
      { accountCode: A.utangGaji.code, accountName: `${A.utangGaji.name} (pencairan)`, debit: net, credit: 0 },
      { accountCode: A.kasBank.code, accountName: A.kasBank.name, debit: 0, credit: net },
    ].filter((l) => l.debit > 0 || l.credit > 0);

    const approvalStatus: SubStageStatus =
      stage === "Perlu Perhitungan" ? "Belum Dimulai" : stage === "Menunggu Persetujuan" ? "Menunggu" : "Disetujui";
    const disbursementStatus: SubStageStatus =
      stage === "Menunggu Pencairan"
        ? "Menunggu"
        : stage === "Selesai"
          ? "Telah Dicairkan"
          : "Belum Dimulai";
    const journalPosted = stage === "Menunggu Pencairan" || stage === "Selesai";
    const journalPostingStatus: SubStageStatus = journalPosted
      ? "Terposting"
      : stage === "Menunggu Persetujuan"
        ? "Menunggu"
        : "Belum Dimulai";

    const draftCount = periodRows.filter((r) => r.status === "Draft_HRD").length;
    const summaryNote =
      stage === "Perlu Perhitungan"
        ? `Belum ada draft gaji untuk ${label}. HR & Payroll perlu menghitung gaji (absensi terverifikasi dan evaluasi kinerja periode ini wajib tersedia).`
        : stage === "Menunggu Persetujuan"
          ? `${draftCount} draft gaji (gaji bersih ${formatRupiahFull(net)}) menunggu persetujuan dan posting jurnal oleh manajer penggajian.`
          : stage === "Menunggu Pencairan"
            ? `Disetujui manajer dan jurnal akrual sudah diposting; gaji bersih ${formatRupiahFull(net)} ${periodRows.length} karyawan menunggu pencairan oleh Keuangan.`
            : `Gaji ${label} telah dicairkan, slip gaji terbit, dan jurnal akrual serta pembayaran sudah diposting ke buku besar.`;

    const [y, m] = key.split("-");
    return {
      id: `prd-${key}`,
      code: `PRG-${y}-${m}`,
      periodKey: key,
      name: label,
      cutoffLabel: label,
      payDateLabel,
      employeeCount: periodRows.length,
      readyEmployeeCount: periodRows.length,
      baseAndAllowanceTotal: base,
      kpiIncentiveTotal: 0,
      overtimeTotal: overtime,
      grossPay: gross,
      pph21Deduction: pph21,
      bpjsDeduction: otherDeductions,
      attendanceDeduction: 0,
      totalDeductions,
      netPay: net,
      stage,
      approvalStatus,
      disbursementStatus,
      journalPostingStatus,
      journalNumber: journalPosted ? `JRN-PAY-${y}${m}` : null,
      journalPostedDate: journalPosted ? formatDate(periodJournalDate(periodRows)) : null,
      journalLines,
      summaryNote,
      timeline: buildTimeline(stage, payDateLabel),
    } satisfies PayPeriodRecord;
  });
}

async function readJson(res: Response) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

function errorOf(json: { error?: string; message?: string }, fallback: string) {
  return json.error || json.message || fallback;
}

export async function fetchPayrollRows(): Promise<BackendPayrollRow[]> {
  const res = await fetch("/api/backend/penggajian/payroll", { cache: "no-store" });
  const json = await readJson(res);
  if (!res.ok) throw new Error(errorOf(json, "Gagal memuat data penggajian"));
  return Array.isArray(json.data) ? json.data : [];
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await readJson(res);
  if (!res.ok) throw new Error(errorOf(json, `Permintaan gagal (${res.status})`));
  return json;
}

export interface AdvanceResult {
  ok: number;
  failed: Array<{ label: string; error: string }>;
}

/**
 * Karyawan yang absensinya pada periode sudah terverifikasi tetapi belum
 * punya baris gaji. Tahap periode ditentukan dari baris gaji yang ada, jadi
 * tanpa daftar ini karyawan yang absensinya diverifikasi setelah draft
 * pertama dibuat tidak pernah ikut dihitung.
 */
export function employeesPendingCalculation(
  periodKey: PayrollPeriodKey,
  payrollRows: BackendPayrollRow[],
  absensiRows: BackendAbsensiRow[],
): Array<{ id_karyawan: number; nama: string }> {
  const sudahDihitung = new Set(
    rowsForPeriod(payrollRows, periodKey).map((r) => Number(r.id_karyawan)),
  );
  const pending = new Map<number, string>();
  for (const a of absensiRows) {
    if (!a.tanggal?.startsWith(periodKey)) continue;
    if (a.status_verifikasi !== "Terverifikasi") continue;
    const id = Number(a.id_karyawan);
    if (sudahDihitung.has(id) || pending.has(id)) continue;
    pending.set(id, a.karyawan?.nama_karyawan ?? `Karyawan #${id}`);
  }
  return [...pending].map(([id_karyawan, nama]) => ({ id_karyawan, nama }));
}

/** Hitung draft gaji untuk karyawan yang absensinya sudah terverifikasi tetapi belum dihitung. */
export async function calculatePendingPayroll(
  periodKey: PayrollPeriodKey,
  payrollRows: BackendPayrollRow[],
  absensiRows: BackendAbsensiRow[],
): Promise<AdvanceResult> {
  const { tahun, bulan } = periodParts(periodKey);
  const result: AdvanceResult = { ok: 0, failed: [] };
  for (const k of employeesPendingCalculation(periodKey, payrollRows, absensiRows)) {
    try {
      await send("/api/backend/penggajian/payroll/generate", "POST", {
        id_karyawan: k.id_karyawan,
        bulan_periode: bulan,
        tahun_periode: tahun,
      });
      result.ok += 1;
    } catch (err) {
      result.failed.push({ label: k.nama, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}

/** Jalankan tindakan tahap berikutnya untuk seluruh baris gaji pada periode. */
export async function advancePayPeriod(
  period: PayPeriodRecord,
  rows: BackendPayrollRow[],
): Promise<AdvanceResult> {
  const periodRows = rowsForPeriod(rows, period.periodKey);
  const { tahun, bulan } = periodParts(period.periodKey);
  const result: AdvanceResult = { ok: 0, failed: [] };
  const label = (r: BackendPayrollRow) =>
    r.karyawan?.nama_karyawan ?? `Penggajian #${r.id_penggajian}`;

  const run = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      result.ok += 1;
    } catch (err) {
      result.failed.push({ label: name, error: err instanceof Error ? err.message : String(err) });
    }
  };

  switch (period.stage) {
    case "Perlu Perhitungan": {
      const res = await fetch("/api/backend/master/karyawan", { cache: "no-store" });
      const json = await readJson(res);
      if (!res.ok) throw new Error(errorOf(json, "Gagal memuat data karyawan"));
      const existing = new Set(periodRows.map((r) => r.id_karyawan));
      const karyawan = ((json.data ?? []) as BackendKaryawan[]).filter(
        (k) => !existing.has(k.id_karyawan) && !k.tanggal_keluar,
      );
      for (const k of karyawan) {
        await run(k.nama_karyawan, () =>
          send("/api/backend/penggajian/payroll/generate", "POST", {
            id_karyawan: k.id_karyawan,
            bulan_periode: bulan,
            tahun_periode: tahun,
          }),
        );
      }
      break;
    }
    case "Menunggu Persetujuan":
      for (const r of periodRows.filter((x) => x.status === "Draft_HRD")) {
        // Backend menyetujui dan memposting jurnal akrual dalam satu transaksi.
        await run(label(r), () =>
          send(`/api/backend/penggajian/payroll/${r.id_penggajian}/approve`, "PATCH", {
            akun_beban_gaji_id: bebanGajiAccountFor(r.karyawan?.jabatan).id,
          }),
        );
      }
      break;
    case "Menunggu Pencairan":
      for (const r of periodRows.filter((x) => x.status === "Approved_Finance")) {
        await run(label(r), () =>
          send(`/api/backend/penggajian/payroll/${r.id_penggajian}/pay`, "PATCH", {
            akun_utang_gaji_id: PAYROLL_ACCOUNTS.utangGaji.id,
            akun_kas_bank_id: PAYROLL_ACCOUNTS.kasBank.id,
          }),
        );
      }
      break;
    default:
      break;
  }
  return result;
}

// ── Karyawan (data induk) ─────────────────────────────────

/** Departemen di tabel `departemen` (Supabase). */
export const DEPARTEMEN_OPTIONS = [
  { id: 1, name: "Keuangan" },
  { id: 2, name: "SDM & Penggajian" },
  { id: 3, name: "Produksi" },
  { id: 4, name: "Quality Control" },
  { id: 5, name: "Operasional & Gudang" },
  { id: 6, name: "Penjualan" },
  { id: 7, name: "Teknologi Informasi" },
] as const;

export interface BackendKaryawanRow {
  id_karyawan: number;
  nama_karyawan: string;
  npwp: string | null;
  jabatan: string | null;
  tanggal_masuk: string | null;
  tanggal_keluar: string | null;
  status_ptkp: string | null;
  gaji_pokok: number | string | null;
  tunjangan_jabatan: number | string | null;
  no_rekening: string | null;
  no_bpjs: string | null;
  id_departemen: number | null;
  departemen?: { nama_departemen?: string | null } | null;
}

export function employeeIdOf(idKaryawan: number) {
  return `emp-${idKaryawan}`;
}

export function karyawanIdOf(employeeId: string) {
  return Number(employeeId.replace(/^emp-/, ""));
}

export function mapEmployee(k: BackendKaryawanRow): EmployeeRecord {
  const missing: string[] = [];
  if (!k.no_rekening) missing.push("rekening bank");
  if (!k.npwp) missing.push("NPWP");
  if (!k.status_ptkp) missing.push("status PTKP");
  if (!k.no_bpjs) missing.push("nomor BPJS");
  if (!num(k.gaji_pokok)) missing.push("gaji pokok");
  const complete = missing.length === 0;
  const gajiPokok = num(k.gaji_pokok);
  return {
    id: employeeIdOf(k.id_karyawan),
    code: `EMP-${String(k.id_karyawan).padStart(4, "0")}`,
    name: k.nama_karyawan,
    department:
      k.departemen?.nama_departemen ??
      DEPARTEMEN_OPTIONS.find((d) => d.id === k.id_departemen)?.name ??
      "Belum ditetapkan",
    roleTitle: k.jabatan ?? "—",
    employmentType: "Tetap",
    joinDateLabel: formatDate(k.tanggal_masuk),
    onboardingStatus: complete ? "Selesai Onboarding" : "Verifikasi Dokumen",
    readinessStatus: complete ? "Siap Diproses" : "Data Belum Lengkap",
    missingDataNote: complete
      ? "Data induk, rekening, NPWP, PTKP, dan BPJS lengkap."
      : `Belum lengkap: ${missing.join(", ")}.`,
    baseSalary: gajiPokok,
    fixedAllowance: num(k.tunjangan_jabatan),
    overtimeRatePerHour: Math.round(gajiPokok / 173),
    kpiIncentiveEligible: false,
    bankName: "Rekening",
    bankAccountNumber: k.no_rekening ?? "",
    bankAccountHolder: k.nama_karyawan,
    npwpNumber: k.npwp ?? "",
    ptkpStatus: k.status_ptkp ?? "",
    bpjsKesehatanNumber: k.no_bpjs ?? "",
    bpjsKetenagakerjaanNumber: k.no_bpjs ?? "",
  };
}

export async function fetchEmployees(): Promise<EmployeeRecord[]> {
  const res = await fetch("/api/backend/master/karyawan", { cache: "no-store" });
  const json = await readJson(res);
  if (!res.ok) throw new Error(errorOf(json, "Gagal memuat data karyawan"));
  return ((json.data ?? []) as BackendKaryawanRow[])
    .filter((k) => !k.tanggal_keluar)
    .map(mapEmployee);
}

export async function createEmployee(input: {
  name: string;
  department: string;
  roleTitle: string;
  baseSalary: number;
  fixedAllowance: number;
  bankAccountNumber: string;
  npwpNumber: string;
  ptkpStatus: string;
  bpjsKesehatanNumber: string;
  bpjsKetenagakerjaanNumber: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  await send("/api/backend/master/karyawan", "POST", {
    nama_karyawan: input.name.trim(),
    jabatan: input.roleTitle.trim() || null,
    tanggal_masuk: today,
    status_ptkp: input.ptkpStatus || null,
    gaji_pokok: input.baseSalary,
    tunjangan_jabatan: input.fixedAllowance,
    no_rekening: input.bankAccountNumber.trim() || null,
    npwp: input.npwpNumber.trim() || null,
    no_bpjs:
      input.bpjsKetenagakerjaanNumber.trim() || input.bpjsKesehatanNumber.trim() || null,
    id_departemen: DEPARTEMEN_OPTIONS.find((d) => d.name === input.department)?.id ?? null,
  });
}

export async function updateEmployeeData(
  employeeId: string,
  updates: {
    bankAccountNumber: string;
    npwpNumber: string;
    bpjsKesehatanNumber: string;
    bpjsKetenagakerjaanNumber: string;
  },
) {
  await send(`/api/backend/master/karyawan/${karyawanIdOf(employeeId)}`, "PATCH", {
    no_rekening: updates.bankAccountNumber.trim() || null,
    npwp: updates.npwpNumber.trim() || null,
    no_bpjs:
      updates.bpjsKetenagakerjaanNumber.trim() || updates.bpjsKesehatanNumber.trim() || null,
  });
}

// ── Absensi ───────────────────────────────────────────────

export interface BackendAbsensiRow {
  id_absensi: number;
  id_karyawan: number;
  tanggal: string;
  shift_kerja: string | null;
  jam_masuk: string | null;
  jam_keluar: string | null;
  status_kehadiran: string;
  menit_terlambat: number | null;
  status_verifikasi: string | null;
  id_cuti: number | null;
  karyawan?: { nama_karyawan?: string | null; jabatan?: string | null } | null;
  lembur?: { no_spkl?: string | null; durasi_jam?: number | string | null; status_persetujuan?: string | null } | null;
}

function hoursBetween(start: string | null, end: string | null) {
  if (!start || !end) return 0;
  const toMin = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    return h * 60 + (m || 0);
  };
  const diff = toMin(end) - toMin(start);
  if (diff <= 0) return 0;
  // Shift penuh (>= 6 jam) memuat 1 jam istirahat yang tidak dihitung jam kerja.
  return (diff >= 360 ? diff - 60 : diff) / 60;
}

export function attendanceIdOf(idKaryawan: number, key: PayrollPeriodKey) {
  return `att-${key}-${idKaryawan}`;
}

export function buildAttendanceRecords(rows: BackendAbsensiRow[]): AttendanceRecord[] {
  const groups = new Map<string, { key: PayrollPeriodKey; rows: BackendAbsensiRow[] }>();
  const validKeys = new Set(PAYROLL_PERIOD_OPTIONS.map((p) => p.key));
  for (const r of rows) {
    const key = r.tanggal.slice(0, 7) as PayrollPeriodKey;
    if (!validKeys.has(key)) continue;
    const id = attendanceIdOf(r.id_karyawan, key);
    const g = groups.get(id) ?? { key, rows: [] };
    g.rows.push(r);
    groups.set(id, g);
  }
  return [...groups.entries()].map(([id, { key, rows: rs }]) => {
    const first = rs[0];
    const isLeave = (r: BackendAbsensiRow) =>
      Boolean(r.id_cuti) || /cuti|izin|sakit/i.test(r.status_kehadiran);
    const statuses = rs.map((r) => r.status_verifikasi ?? "Belum Diverifikasi");
    const correctionStatus: AttendanceRecord["correctionStatus"] = statuses.some(
      (s) => s === "Ditolak",
    )
      ? "Perlu Koreksi"
      : statuses.every((s) => s === "Terverifikasi")
        ? "Terverifikasi"
        : "Menunggu Verifikasi";
    const late = rs.reduce((sum, r) => sum + num(r.menit_terlambat), 0);
    return {
      id,
      code: `ABS-${key.replace("-", "")}-${String(first.id_karyawan).padStart(4, "0")}`,
      periodKey: key,
      employeeId: employeeIdOf(first.id_karyawan),
      employeeCode: `EMP-${String(first.id_karyawan).padStart(4, "0")}`,
      employeeName: first.karyawan?.nama_karyawan ?? `Karyawan #${first.id_karyawan}`,
      department: first.karyawan?.jabatan ?? "—",
      shiftLabel: first.shift_kerja ?? "—",
      daysPresent: rs.filter((r) => !isLeave(r) && /hadir/i.test(r.status_kehadiran)).length,
      leaveDays: rs.filter(isLeave).length,
      hoursWorked: Math.round(rs.reduce((s, r) => s + hoursBetween(r.jam_masuk, r.jam_keluar), 0)),
      overtimeHours: rs.reduce((s, r) => s + num(r.lembur?.durasi_jam), 0),
      spklReference:
        rs.map((r) => r.lembur?.no_spkl).filter(Boolean).join(", ") || "—",
      correctionStatus,
      anomalyNote: late > 0 ? `Total keterlambatan ${late} menit.` : `${rs.length} catatan absensi.`,
    } satisfies AttendanceRecord;
  });
}

export async function fetchAttendanceRows(): Promise<BackendAbsensiRow[]> {
  const res = await fetch("/api/backend/penggajian/absensi", { cache: "no-store" });
  const json = await readJson(res);
  if (!res.ok) throw new Error(errorOf(json, "Gagal memuat data absensi"));
  return Array.isArray(json.data) ? json.data : [];
}

/** Verifikasi rekap absensi karyawan pada periode; SPKL lembur periode itu ikut disetujui. */
export async function verifyAttendanceGroup(
  recordId: string,
  rows: BackendAbsensiRow[],
  _note: string,
): Promise<AdvanceResult> {
  const result: AdvanceResult = { ok: 0, failed: [] };
  const target = rows.find(
    (r) => attendanceIdOf(r.id_karyawan, r.tanggal.slice(0, 7) as PayrollPeriodKey) === recordId,
  );
  if (!target) return result;
  const { tahun, bulan } = periodParts(target.tanggal.slice(0, 7) as PayrollPeriodKey);
  try {
    await send("/api/backend/penggajian/absensi/rekap/verify", "POST", {
      id_karyawan: target.id_karyawan,
      bulan,
      tahun,
      status_verifikasi: "Terverifikasi",
    });
    result.ok += 1;
  } catch (err) {
    result.failed.push({
      label: target.karyawan?.nama_karyawan ?? `Karyawan #${target.id_karyawan}`,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return result;
}

/** Input rekap absensi & lembur bulanan dari aplikasi (contoh 176 jam kerja, 14 jam lembur). */
export async function saveAttendanceRecap(input: {
  employeeId: string;
  periodKey: PayrollPeriodKey;
  hoursWorked: number;
  overtimeHours: number;
  shiftLabel: string;
}) {
  const { tahun, bulan } = periodParts(input.periodKey);
  return send("/api/backend/penggajian/absensi/rekap", "POST", {
    id_karyawan: karyawanIdOf(input.employeeId),
    bulan,
    tahun,
    jam_kerja: input.hoursWorked,
    jam_lembur: input.overtimeHours,
    shift_kerja: input.shiftLabel || "Pagi",
  });
}

/**
 * Isi otomatis rekap absensi & lembur seluruh karyawan aktif pada periode:
 * hari kerja Senin–Jumat × 8 jam, lembur dari SPKL yang sudah tercatat.
 * Rekap yang sudah diverifikasi tidak diubah.
 */
export async function autoFillAttendanceRecap(periodKey: PayrollPeriodKey) {
  const { tahun, bulan } = periodParts(periodKey);
  const json = (await send("/api/backend/penggajian/absensi/rekap/otomatis", "POST", {
    bulan,
    tahun,
  })) as {
    data?: {
      hari_kerja?: number;
      jam_kerja_standar?: number;
      tersimpan?: unknown[];
      dilewati?: Array<{ nama?: string; alasan?: string }>;
    };
  };
  return json.data ?? {};
}
