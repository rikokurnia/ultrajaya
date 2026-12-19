import type {
  FollowUpItem,
  PeriodDataset,
  PeriodOption,
  QueueTask,
  TrendPoint,
} from "./data";

/** Data minimum yang dibutuhkan ringkasan dari pesanan, faktur, dan penerimaan kas. */
export interface SummaryOrder {
  id: string;
  number: string;
  customerName: string;
  soDate: string;
  amount: number;
  status: string;
  actionLabel: string;
}

export interface SummaryInvoice {
  id: string;
  number: string;
  customerName: string;
  status: string;
  remainingAmount: number;
  actionLabel: string;
}

export interface SummaryReceipt {
  date: string;
  amount: number;
}

const PERIOD_DAYS: Record<PeriodOption, number> = { "7d": 7, "30d": 30, "90d": 90 };
const PERIOD_LABELS: Record<PeriodOption, string> = {
  "7d": "7 hari terakhir",
  "30d": "30 hari terakhir",
  "90d": "90 hari terakhir",
};
const BUCKETS: Record<PeriodOption, number> = { "7d": 7, "30d": 4, "90d": 3 };

function dayKey(value: string): string {
  return value.slice(0, 10);
}

function shiftDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function shortLabel(isoDay: string): string {
  const [, month, day] = isoDay.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${Number(day)} ${months[Number(month) - 1] ?? ""}`.trim();
}

function niceTicks(maxMillions: number): { max: number; ticks: number[] } {
  if (maxMillions <= 0) return { max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] };
  const rawStep = maxMillions / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rawStep) ?? rawStep;
  const max = step * 4;
  return { max, ticks: [0, step, step * 2, step * 3, max] };
}

/**
 * Ringkasan periode dari transaksi nyata: nilai pesanan & pembayaran dalam rentang
 * periode, piutang terbuka saat ini, dan tren per hari/pekan/bulan.
 */
export function buildLivePeriodDataset(
  period: PeriodOption,
  todayIso: string,
  orders: SummaryOrder[],
  receipts: SummaryReceipt[],
  openReceivables: number,
): PeriodDataset {
  const days = PERIOD_DAYS[period];
  const bucketCount = BUCKETS[period];
  const start = shiftDays(todayIso, -(days - 1));
  const bucketSize = Math.ceil(days / bucketCount);

  const series: TrendPoint[] = Array.from({ length: bucketCount }, (_, index) => {
    const from = shiftDays(start, index * bucketSize);
    const to = index === bucketCount - 1 ? todayIso : shiftDays(from, bucketSize - 1);
    const inRange = (d: string) => d >= from && d <= to;
    const orderTotal = orders
      .filter((o) => inRange(dayKey(o.soDate)))
      .reduce((sum, o) => sum + o.amount, 0);
    const paymentTotal = receipts
      .filter((r) => inRange(dayKey(r.date)))
      .reduce((sum, r) => sum + r.amount, 0);
    return {
      label: from === to ? shortLabel(from) : `${shortLabel(from)}–${shortLabel(to)}`,
      orderMillions: Math.round(orderTotal / 100_000) / 10,
      paymentMillions: Math.round(paymentTotal / 100_000) / 10,
    };
  });

  const inPeriod = (d: string) => d >= start && d <= todayIso;
  const orderValue = orders
    .filter((o) => inPeriod(dayKey(o.soDate)))
    .reduce((sum, o) => sum + o.amount, 0);
  const paymentReceived = receipts
    .filter((r) => inPeriod(dayKey(r.date)))
    .reduce((sum, r) => sum + r.amount, 0);
  const peak = Math.max(0, ...series.flatMap((p) => [p.orderMillions, p.paymentMillions]));
  const { max, ticks } = niceTicks(peak);

  return {
    key: period,
    label: PERIOD_LABELS[period],
    orderValue,
    paymentReceived,
    openReceivables,
    yMaxMillions: max,
    yTicksMillions: ticks,
    series,
  };
}

/** Antrean tugas hari ini dari pesanan dan faktur yang masih perlu ditindaklanjuti. */
export function buildLiveTaskQueue(
  orders: SummaryOrder[],
  invoices: SummaryInvoice[],
): QueueTask[] {
  const orderTasks: QueueTask[] = orders
    .filter((o) => o.status !== "Dikirim")
    .slice(0, 5)
    .map((o) => ({
      id: `task-so-${o.id}`,
      task:
        o.status === "Menunggu verifikasi"
          ? "Tinjau kredit pesanan"
          : o.status === "Perlu cek stok"
            ? "Cek stok pesanan"
            : "Buat surat jalan",
      reference: o.number,
      status: o.status === "Menunggu verifikasi" ? "Perlu ditinjau" : "Sedang berjalan",
      actionLabel: o.actionLabel,
      targetTab: "pesanan",
      description: `${o.number} untuk ${o.customerName} berstatus ${o.status}.`,
      ownerRole:
        o.status === "Menunggu verifikasi" ? "Finance / Manager" : "Gudang / Logistik",
    }));
  const invoiceTasks: QueueTask[] = invoices
    .filter((inv) => inv.status !== "Lunas" && inv.remainingAmount > 0)
    .slice(0, 5)
    .map((inv) => ({
      id: `task-inv-${inv.id}`,
      task: "Tagih piutang pelanggan",
      reference: inv.number,
      status: "Belum dimulai",
      actionLabel: inv.actionLabel,
      targetTab: "piutang",
      description: `${inv.number} (${inv.customerName}) masih ${inv.status}.`,
      ownerRole: "Finance / AR",
    }));
  return [...orderTasks, ...invoiceTasks];
}

export type { FollowUpItem };
