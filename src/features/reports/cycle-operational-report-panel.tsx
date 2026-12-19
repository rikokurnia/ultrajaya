"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import styles from "@/features/cycles/penggajian/penggajian.module.css";

export type OperationalCycle = "pendapatan" | "pengeluaran" | "penggajian";
export type OperationalDocument = "piutang" | "kas" | "utang" | "payroll-summary";

type Kpi = Record<string, number>;
type CycleReport =
  | {
      cycle: "pendapatan";
      piutang: { kpi: Kpi; items: PiutangRow[] };
      kas: { kpi: Kpi; items: PenerimaanRow[] };
    }
  | {
      cycle: "pengeluaran";
      utang: { kpi: Kpi; items: UtangRow[] };
      kas: { kpi: Kpi; items: PembayaranRow[] };
    }
  | {
      cycle: "penggajian";
      rekap: { kpi: Kpi; perPeriode: PeriodeRow[]; items: PayrollRow[] };
    };

type PiutangRow = {
  invoice_id: number;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  customer_name: string | null;
  grand_total: number;
  paid_amount: number;
  remaining_balance: number;
  invoice_status: string | null;
};
type PenerimaanRow = {
  receipt_id: number;
  receipt_number: string | null;
  receipt_date: string | null;
  customer_name: string | null;
  payment_method: string | null;
  total_amount: number;
  receipt_status: string | null;
};
type UtangRow = {
  utang_id: number;
  nomor_faktur: string | null;
  nama_pemasok: string | null;
  tgl_utang: string | null;
  tgl_jatuh_tempo: string | null;
  jumlah_utang: number;
  jumlah_sisa: number;
  status_utang: string | null;
};
type PembayaranRow = {
  pembayaran_id: number;
  no_pembayaran: string | null;
  tanggal_pembayaran: string | null;
  metode_pembayaran: string | null;
  referensi_pembayaran: string | null;
  jumlah_pembayaran: number;
  status_pembayaran: string;
};
type PeriodeRow = {
  tahun_periode: number;
  bulan_periode: number;
  jumlah_karyawan: number;
  total_gaji_kotor: number;
  total_potongan: number;
  total_gaji_bersih: number;
  status_dominan_label: string;
};
type PayrollRow = {
  id_penggajian: number;
  periode: string;
  nama_karyawan: string | null;
  jabatan: string | null;
  gaji_kotor: number;
  total_potongan: number;
  gaji_bersih: number;
  status: string;
  status_label: string;
  no_slip: string | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const PAYMENT_METHOD: Record<string, string> = {
  BANK_TRANSFER: "Transfer bank",
  CASH: "Tunai",
  TUNAI: "Tunai",
  GIRO: "Giro",
  CHEQUE: "Cek",
};

function rupiah(value: number) {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value);
}

function tanggal(iso: string | null) {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

function statusPill(status: string | null) {
  const s = (status ?? "").toUpperCase();
  if (["PAID", "LUNAS", "VALIDATED", "PAID_BANK", "DIBAYAR"].includes(s)) return styles.pillSuccess;
  if (["OVERDUE", "CANCELLED"].includes(s)) return styles.pillDanger;
  return styles.pillWarning;
}

function KpiGrid({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div
      style={{
        display: "grid",
        gap: 12,
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
      }}
    >
      {items.map((item) => (
        <div key={item.label} className={styles.statusCard}>
          <span className={styles.statusCardLabel}>{item.label}</span>
          <strong>{item.value}</strong>
        </div>
      ))}
    </div>
  );
}

function DataTable({
  caption,
  headers,
  rightAligned = [],
  rows,
  empty,
}: {
  caption?: string;
  headers: string[];
  rightAligned?: number[];
  rows: ReactNode[][];
  empty: string;
}) {
  return (
    <div className={styles.tableWrap} style={{ overflowX: "auto" }}>
      <table style={{ minWidth: 720 }}>
        {caption && <caption style={{ textAlign: "left", padding: "10px 14px", fontWeight: 700 }}>{caption}</caption>}
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={h} scope="col" style={rightAligned.includes(i) ? { textAlign: "right" } : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className={styles.mutedDash}>
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((cell, i) => (
                  <td
                    key={i}
                    className={rightAligned.includes(i) ? styles.tabular : undefined}
                    style={rightAligned.includes(i) ? { textAlign: "right", whiteSpace: "nowrap" } : undefined}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

const Pill = ({ status, label }: { status: string | null; label?: string }) => (
  <span className={`${styles.pill} ${statusPill(status)}`}>{label ?? status ?? "—"}</span>
);

function Body({ report, document }: { report: CycleReport; document: OperationalDocument }) {
  if (report.cycle === "pendapatan" && document === "piutang") {
    const { kpi, items } = report.piutang;
    return (
      <>
        <KpiGrid
          items={[
            { label: "Total Faktur", value: rupiah(kpi.totalInvoiced) },
            { label: "Sudah Dibayar", value: rupiah(kpi.totalPaid) },
            { label: "Sisa Piutang", value: rupiah(kpi.totalOutstanding) },
            { label: "Faktur Belum Lunas", value: String(kpi.openInvoiceCount) },
          ]}
        />
        <DataTable
          headers={["No. Faktur", "Tanggal", "Jatuh Tempo", "Pelanggan", "Total", "Dibayar", "Sisa", "Status"]}
          rightAligned={[4, 5, 6]}
          empty="Belum ada faktur penjualan aktif."
          rows={items.map((r) => [
            <strong key="n">{r.invoice_number ?? `#${r.invoice_id}`}</strong>,
            tanggal(r.invoice_date),
            tanggal(r.due_date),
            r.customer_name ?? "—",
            rupiah(r.grand_total),
            rupiah(r.paid_amount),
            rupiah(r.remaining_balance),
            <Pill key="s" status={r.invoice_status} />,
          ])}
        />
      </>
    );
  }
  if (report.cycle === "pendapatan") {
    const { kpi, items } = report.kas;
    return (
      <>
        <KpiGrid
          items={[
            { label: "Total Penerimaan Kas", value: rupiah(kpi.totalReceipts) },
            { label: "Jumlah Penerimaan", value: String(kpi.receiptCount) },
          ]}
        />
        <DataTable
          headers={["No. Penerimaan", "Tanggal", "Pelanggan", "Metode", "Jumlah", "Status"]}
          rightAligned={[4]}
          empty="Belum ada penerimaan kas."
          rows={items.map((r) => [
            <strong key="n">{r.receipt_number ?? `#${r.receipt_id}`}</strong>,
            tanggal(r.receipt_date),
            r.customer_name ?? "—",
            PAYMENT_METHOD[r.payment_method ?? ""] ?? r.payment_method ?? "—",
            rupiah(r.total_amount),
            <Pill key="s" status={r.receipt_status} />,
          ])}
        />
      </>
    );
  }
  if (report.cycle === "pengeluaran" && document === "utang") {
    const { kpi, items } = report.utang;
    return (
      <>
        <KpiGrid
          items={[
            { label: "Total Utang", value: rupiah(kpi.totalPayables) },
            { label: "Sudah Dibayar", value: rupiah(kpi.totalPaid) },
            { label: "Sisa Utang", value: rupiah(kpi.totalRemaining) },
            { label: "Utang Belum Lunas", value: String(kpi.unpaidCount) },
          ]}
        />
        <DataTable
          headers={["No. Faktur", "Pemasok", "Tgl. Utang", "Jatuh Tempo", "Jumlah", "Sisa", "Status"]}
          rightAligned={[4, 5]}
          empty="Belum ada utang pemasok."
          rows={items.map((r) => [
            <strong key="n">{r.nomor_faktur ?? `#${r.utang_id}`}</strong>,
            r.nama_pemasok ?? "—",
            tanggal(r.tgl_utang),
            tanggal(r.tgl_jatuh_tempo),
            rupiah(r.jumlah_utang),
            rupiah(r.jumlah_sisa),
            <Pill key="s" status={r.status_utang} />,
          ])}
        />
      </>
    );
  }
  if (report.cycle === "pengeluaran") {
    const { kpi, items } = report.kas;
    return (
      <>
        <KpiGrid
          items={[
            { label: "Total Pembayaran Pemasok", value: rupiah(kpi.totalDisbursed) },
            { label: "Jumlah Pembayaran", value: String(kpi.paymentCount) },
          ]}
        />
        <DataTable
          headers={["No. Pembayaran", "Tanggal", "Rekening / Metode", "Referensi", "Jumlah", "Status"]}
          rightAligned={[4]}
          empty="Belum ada pembayaran pemasok."
          rows={items.map((r) => [
            <strong key="n">{r.no_pembayaran ?? `#${r.pembayaran_id}`}</strong>,
            tanggal(r.tanggal_pembayaran),
            r.metode_pembayaran ?? "—",
            r.referensi_pembayaran ?? "—",
            rupiah(r.jumlah_pembayaran),
            <Pill key="s" status={r.status_pembayaran} />,
          ])}
        />
      </>
    );
  }
  const { kpi, perPeriode, items } = report.rekap;
  return (
    <>
      <KpiGrid
        items={[
          { label: "Total Gaji Kotor", value: rupiah(kpi.totalGross) },
          { label: "Total Potongan", value: rupiah(kpi.totalDeductions) },
          { label: "Total Gaji Bersih", value: rupiah(kpi.totalNet) },
          { label: "Sudah Dibayar / Belum", value: `${kpi.paidCount} / ${kpi.pendingCount}` },
        ]}
      />
      <DataTable
        caption="Rekap per Periode"
        headers={["Periode", "Karyawan", "Gaji Kotor", "Potongan", "Gaji Bersih", "Status"]}
        rightAligned={[1, 2, 3, 4]}
        empty="Belum ada periode penggajian."
        rows={perPeriode.map((p) => [
          <strong key="p">
            {MONTHS[p.bulan_periode - 1]} {p.tahun_periode}
          </strong>,
          String(p.jumlah_karyawan),
          rupiah(p.total_gaji_kotor),
          rupiah(p.total_potongan),
          rupiah(p.total_gaji_bersih),
          <Pill key="s" status={p.status_dominan_label} />,
        ])}
      />
      <DataTable
        caption="Rincian Penggajian"
        headers={["Periode", "Karyawan", "Jabatan", "Gaji Kotor", "Potongan", "Gaji Bersih", "No. Slip", "Status"]}
        rightAligned={[3, 4, 5]}
        empty="Belum ada data penggajian."
        rows={items.map((r) => {
          const [y, m] = r.periode.split("-");
          return [
            `${MONTHS[Number(m) - 1]} ${y}`,
            <strong key="k">{r.nama_karyawan ?? `#${r.id_penggajian}`}</strong>,
            r.jabatan ?? "—",
            rupiah(r.gaji_kotor),
            rupiah(r.total_potongan),
            rupiah(r.gaji_bersih),
            r.no_slip ?? "—",
            <Pill key="s" status={r.status === "Paid_Bank" ? "DIBAYAR" : r.status} label={r.status_label} />,
          ];
        })}
      />
    </>
  );
}

export function CycleOperationalReportPanel({
  cycle,
  document,
  title,
  description,
  cycleTitle,
  moduleHref,
  canOpenJournal,
  onOpenJournal,
}: {
  cycle: OperationalCycle;
  document: OperationalDocument;
  title: string;
  description: string;
  cycleTitle: string;
  moduleHref: string;
  canOpenJournal: boolean;
  onOpenJournal: () => void;
}) {
  const [result, setResult] = useState<{ cycle: string; report: CycleReport | null; error: string | null }>({
    cycle: "",
    report: null,
    error: null,
  });
  const [reloading, setReloading] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/backend/finance/cycle-reports?cycle=${cycle}`, { cache: "no-store" });
    const json = (await response.json().catch(() => ({}))) as { success?: boolean; data?: CycleReport; message?: string };
    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Gagal memuat laporan siklus.");
    }
    return json.data;
  }, [cycle]);

  useEffect(() => {
    let active = true;
    load()
      .then((report) => {
        if (active) setResult({ cycle, report, error: null });
      })
      .catch((cause: unknown) => {
        if (active) {
          setResult({ cycle, report: null, error: cause instanceof Error ? cause.message : "Gagal memuat laporan siklus." });
        }
      });
    return () => {
      active = false;
    };
  }, [load, cycle]);

  async function reload() {
    setReloading(true);
    try {
      setResult({ cycle, report: await load(), error: null });
    } catch (cause) {
      setResult((prev) => ({ ...prev, error: cause instanceof Error ? cause.message : "Gagal memuat laporan siklus." }));
    } finally {
      setReloading(false);
    }
  }

  const loading = result.cycle !== cycle || reloading;
  const report = result.cycle === cycle ? result.report : null;

  return (
    <section className={styles.card} aria-label={title}>
      <div className={styles.cardHeader} style={{ flexWrap: "wrap", gap: 12 }}>
        <div className={styles.cardHeaderStack}>
          <h2 className={styles.cardTitle}>{title}</h2>
          <p className={styles.cardSubtitle}>{description}</p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className={styles.secondaryButton} onClick={() => void reload()} disabled={loading}>
            <RefreshCw size={14} /> Muat Ulang
          </button>
          {canOpenJournal && (
            <button type="button" className={styles.secondaryButton} onClick={onOpenJournal}>
              Lihat jurnal terkait
            </button>
          )}
          <Link href={moduleHref} className={styles.primaryButton}>
            Buka modul Siklus {cycleTitle}
          </Link>
        </div>
      </div>

      {result.error && result.cycle === cycle ? (
        <div className={styles.drawerNotice} role="alert">
          {result.error}
        </div>
      ) : !report ? (
        <p className={styles.journalEmpty}>Memuat laporan {title.toLowerCase()}...</p>
      ) : (
        <div style={{ display: "grid", gap: 16, opacity: reloading ? 0.6 : 1 }}>
          <Body report={report} document={document} />
        </div>
      )}
    </section>
  );
}
