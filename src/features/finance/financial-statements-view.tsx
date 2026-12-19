"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Printer, RefreshCw } from "lucide-react";
import styles from "../cycles/penggajian/penggajian.module.css";
import { BankReconciliationPanel } from "./bank-reconciliation-panel";

type AccountAmount = {
  akun_id: number | null;
  akun_kode: string | null;
  akun_nama: string;
  jumlah: number;
};

type TrialBalanceRow = {
  akun_id: number;
  akun_kode: string | null;
  akun_nama: string;
  saldo_normal: string | null;
  total_debit: number;
  total_kredit: number;
  saldo_akhir: number;
};

type CashFlowItem = {
  key: string;
  label: string;
  kas_masuk: number;
  kas_keluar: number;
  neto: number;
  jumlah_jurnal: number;
};

export type FinancialStatements = {
  dateFrom: string | null;
  dateTo: string | null;
  draftJournalCount: number;
  trialBalance: {
    rows: TrialBalanceRow[];
    grand_debit: number;
    grand_kredit: number;
    balanced: boolean;
  };
  incomeStatement: {
    revenue: AccountAmount[];
    cogs: AccountAmount[];
    operatingExpenses: AccountAmount[];
    totalRevenue: number;
    totalCogs: number;
    grossProfit: number;
    totalOperatingExpenses: number;
    netIncome: number;
  };
  balanceSheet: {
    assets: AccountAmount[];
    liabilities: AccountAmount[];
    equity: AccountAmount[];
    totalAssets: number;
    totalLiabilities: number;
    totalEquity: number;
    totalLiabilitiesAndEquity: number;
    balanced: boolean;
  };
  cashFlow: {
    openingCash: number;
    sections: Array<{
      aktivitas: "OPERASI" | "INVESTASI" | "PENDANAAN";
      items: CashFlowItem[];
      neto: number;
    }>;
    netCashChange: number;
    closingCash: number;
    cashAccountBalance: number;
    reconciled: boolean;
  };
};

type PeriodMode = "all" | "month" | "custom";
type StatementTab = "trial" | "income" | "balance" | "cash" | "bank";

const TABS: Array<{ key: StatementTab; label: string }> = [
  { key: "trial", label: "Neraca Saldo" },
  { key: "income", label: "Laba Rugi" },
  { key: "balance", label: "Neraca" },
  { key: "cash", label: "Arus Kas" },
  { key: "bank", label: "Rekonsiliasi Bank" },
];

const AKTIVITAS_LABEL = {
  OPERASI: "Arus Kas dari Aktivitas Operasi",
  INVESTASI: "Arus Kas dari Aktivitas Investasi",
  PENDANAAN: "Arus Kas dari Aktivitas Pendanaan",
} as const;

function formatCurrency(value: number) {
  const formatted = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Math.abs(value));
  return value < 0 ? `(${formatted})` : formatted;
}

/** Tanggal hari ini di Asia/Jakarta sebagai YYYY-MM-DD, tanpa pergeseran UTC. */
function todayJakarta() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
}

function monthRange(today: string) {
  const [year, month] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(lastDay).padStart(2, "0")}` };
}

function formatDateLabel(iso: string | null) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${Number(d)} ${months[Number(m) - 1]} ${y}`;
}

function BalancedBadge({ balanced, okLabel = "Seimbang" }: { balanced: boolean; okLabel?: string }) {
  return (
    <span className={`${styles.pill} ${balanced ? styles.pillSuccess : styles.pillDanger}`}>
      {balanced ? okLabel : "Tidak seimbang"}
    </span>
  );
}

function AmountTable({
  title,
  rows,
  totalLabel,
  total,
}: {
  title: string;
  rows: AccountAmount[];
  totalLabel: string;
  total: number;
}) {
  return (
    <div className={styles.tableWrap}>
      <table>
        <thead>
          <tr>
            <th scope="col" colSpan={2}>
              {title}
            </th>
            <th scope="col" style={{ textAlign: "right" }}>
              Jumlah
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={3} className={styles.mutedDash}>
                Tidak ada saldo.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={`${row.akun_id ?? "calc"}-${row.akun_nama}`}>
                <td style={{ width: 90 }}>{row.akun_kode ?? "—"}</td>
                <td>{row.akun_nama}</td>
                <td className={styles.tabular} style={{ textAlign: "right" }}>
                  {formatCurrency(row.jumlah)}
                </td>
              </tr>
            ))
          )}
          <tr>
            <td colSpan={2}>
              <strong>{totalLabel}</strong>
            </td>
            <td className={styles.tabular} style={{ textAlign: "right" }}>
              <strong>{formatCurrency(total)}</strong>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function SummaryRow({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  const content = (
    <>
      <span>{label}</span>
      <span className={styles.tabular}>{formatCurrency(value)}</span>
    </>
  );
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "10px 14px",
        borderTop: "1px solid var(--color-border, #e5e7eb)",
        fontWeight: strong ? 700 : 500,
      }}
    >
      {content}
    </div>
  );
}

export function FinancialStatementsView({
  extra,
  canWriteReconciliation = false,
  canFinalizeReconciliation = false,
}: {
  extra?: ReactNode;
  /** Finance Staff: membuat sesi, mencocokkan, dan mencatat penyesuaian bank. */
  canWriteReconciliation?: boolean;
  /** Manager Finance: memfinalisasi rekonsiliasi. */
  canFinalizeReconciliation?: boolean;
}) {
  const [periodMode, setPeriodMode] = useState<PeriodMode>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [tab, setTab] = useState<StatementTab>("trial");
  const [result, setResult] = useState<{
    key: string;
    data: FinancialStatements | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const [reloading, setReloading] = useState(false);

  const range = (() => {
    if (periodMode === "month") return monthRange(todayJakarta());
    if (periodMode === "custom") return { from: customFrom, to: customTo };
    return { from: "", to: "" };
  })();
  const requestKey = `${range.from}|${range.to}`;

  const load = useCallback(async (from: string, to: string) => {
    const params = new URLSearchParams();
    if (from) params.set("dateFrom", from);
    if (to) params.set("dateTo", to);
    const response = await fetch(`/api/backend/finance/statements?${params.toString()}`, {
      cache: "no-store",
    });
    const json = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      data?: FinancialStatements;
      message?: string;
    };
    if (!response.ok || !json.success || !json.data) {
      throw new Error(json.message || "Gagal memuat laporan keuangan.");
    }
    return json.data;
  }, []);

  const invalidCustom =
    periodMode === "custom" && Boolean(customFrom && customTo && customFrom > customTo);

  useEffect(() => {
    if (invalidCustom) return;
    let active = true;
    const [from, to] = requestKey.split("|");
    load(from, to)
      .then((next) => {
        if (active) setResult({ key: requestKey, data: next, error: null });
      })
      .catch((cause: unknown) => {
        if (active) {
          setResult((prev) => ({
            key: requestKey,
            data: prev.data,
            error: cause instanceof Error ? cause.message : "Gagal memuat laporan keuangan.",
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [load, requestKey, invalidCustom]);

  const data = result.data;
  const error = result.key === requestKey ? result.error : null;
  const loading = reloading || (!invalidCustom && result.key !== requestKey);

  async function handleReload() {
    setReloading(true);
    try {
      setResult({ key: requestKey, data: await load(range.from, range.to), error: null });
    } catch (cause) {
      setResult({
        key: requestKey,
        data,
        error: cause instanceof Error ? cause.message : "Gagal memuat laporan keuangan.",
      });
    } finally {
      setReloading(false);
    }
  }

  const periodLabel = (() => {
    const from = formatDateLabel(data?.dateFrom ?? null);
    const to = formatDateLabel(data?.dateTo ?? null);
    if (from && to) return `${from} – ${to}`;
    if (to) return `s.d. ${to}`;
    if (from) return `Sejak ${from}`;
    return "Semua periode";
  })();

  return (
    <section className={`${styles.card} fs-print-area`} aria-label="Laporan Keuangan">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          .fs-print-area, .fs-print-area * { visibility: visible !important; }
          .fs-print-area { position: absolute; inset: 0 auto auto 0; width: 100%; box-shadow: none; border: 0; }
          .fs-no-print { display: none !important; }
          .fs-print-only { display: block !important; }
          .fs-print-area table { page-break-inside: auto; }
          .fs-print-area tr { page-break-inside: avoid; }
        }
        .fs-print-only { display: none; }
      `}</style>

      <div className={styles.cardHeader}>
        <div className={styles.cardHeaderStack}>
          <h2 className={styles.cardTitle}>Laporan Keuangan PT Ultrajaya</h2>
          <p className={styles.cardSubtitle}>
            Disusun otomatis dari jurnal yang sudah diposting. Periode: {periodLabel}
          </p>
        </div>
        <div className="fs-no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => void handleReload()}
            disabled={loading}
          >
            <RefreshCw size={14} /> Muat Ulang
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => window.print()}
            disabled={!data}
          >
            <Printer size={14} /> Cetak / Export PDF
          </button>
        </div>
      </div>

      <div
        className="fs-no-print"
        style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end", margin: "12px 0" }}
      >
        <div className={styles.subViewSwitch} role="group" aria-label="Pilih periode">
          {(
            [
              ["all", "Semua Periode"],
              ["month", "Bulan Ini"],
              ["custom", "Custom"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={styles.subViewButton}
              aria-pressed={periodMode === key}
              onClick={() => setPeriodMode(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {periodMode === "custom" && (
          <>
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Dari tanggal
              <input
                type="date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Sampai tanggal
              <input
                type="date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </label>
          </>
        )}
      </div>

      {invalidCustom && (
        <div className={styles.drawerNotice} role="alert">
          Tanggal awal tidak boleh setelah tanggal akhir.
        </div>
      )}

      {data && data.draftJournalCount > 0 && (
        <div className={`${styles.drawerNotice} fs-no-print`} role="status">
          Ada {data.draftJournalCount} jurnal Draft pada periode ini yang belum diposting, sehingga belum
          masuk ke laporan.
        </div>
      )}

      <div className={`${styles.subViewSwitch} fs-no-print`} role="tablist" aria-label="Jenis laporan keuangan" style={{ margin: "12px 0" }}>
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            aria-pressed={tab === t.key}
            className={styles.subViewButton}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className={styles.drawerNotice} role="alert">
          {error}
        </div>
      ) : loading && !data ? (
        <p className={styles.journalEmpty}>Memuat laporan keuangan...</p>
      ) : data ? (
        <div role="tabpanel" style={{ display: "grid", gap: 16, opacity: loading ? 0.6 : 1 }}>
          <h3 className="fs-print-only" style={{ margin: 0 }}>
            {TABS.find((t) => t.key === tab)?.label}
          </h3>
          {tab === "trial" && <TrialBalance data={data} />}
          {tab === "income" && <IncomeStatement data={data} />}
          {tab === "balance" && <BalanceSheet data={data} />}
          {tab === "cash" && <CashFlow data={data} />}
          {tab === "bank" && (
            <BankReconciliationPanel
              canWrite={canWriteReconciliation}
              canFinalize={canFinalizeReconciliation}
              onLedgerChanged={() => void handleReload()}
            />
          )}
        </div>
      ) : null}

      {extra ? <div className="fs-no-print">{extra}</div> : null}
    </section>
  );
}

function TrialBalance({ data }: { data: FinancialStatements }) {
  const tb = data.trialBalance;
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <strong>Neraca Saldo</strong>
        <BalancedBadge balanced={tb.balanced} />
        <span className={styles.cellNote}>Saldo kumulatif sampai akhir periode.</span>
      </div>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th scope="col">Kode</th>
              <th scope="col">Nama Akun</th>
              <th scope="col">Saldo Normal</th>
              <th scope="col" style={{ textAlign: "right" }}>Total Debit</th>
              <th scope="col" style={{ textAlign: "right" }}>Total Kredit</th>
              <th scope="col" style={{ textAlign: "right" }}>Saldo Akhir</th>
            </tr>
          </thead>
          <tbody>
            {tb.rows.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles.mutedDash}>
                  Belum ada jurnal diposting.
                </td>
              </tr>
            ) : (
              tb.rows.map((row) => (
                <tr key={row.akun_id}>
                  <td>{row.akun_kode ?? "—"}</td>
                  <td>{row.akun_nama}</td>
                  <td>{row.saldo_normal ?? "—"}</td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(row.total_debit)}</td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(row.total_kredit)}</td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(row.saldo_akhir)}</td>
                </tr>
              ))
            )}
            <tr>
              <td colSpan={3}>
                <strong>Total</strong>
              </td>
              <td className={styles.tabular} style={{ textAlign: "right" }}>
                <strong>{formatCurrency(tb.grand_debit)}</strong>
              </td>
              <td className={styles.tabular} style={{ textAlign: "right" }}>
                <strong>{formatCurrency(tb.grand_kredit)}</strong>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function IncomeStatement({ data }: { data: FinancialStatements }) {
  const is = data.incomeStatement;
  return (
    <>
      <AmountTable title="Pendapatan" rows={is.revenue} totalLabel="Total Pendapatan" total={is.totalRevenue} />
      <AmountTable title="Beban Pokok Penjualan (HPP)" rows={is.cogs} totalLabel="Total HPP" total={is.totalCogs} />
      <div className={styles.card} style={{ padding: 0 }}>
        <SummaryRow label="Laba Kotor" value={is.grossProfit} strong />
      </div>
      <AmountTable
        title="Beban Operasional"
        rows={is.operatingExpenses}
        totalLabel="Total Beban Operasional"
        total={is.totalOperatingExpenses}
      />
      <div className={styles.card} style={{ padding: 0 }}>
        <SummaryRow label={is.netIncome >= 0 ? "Laba Bersih" : "Rugi Bersih"} value={is.netIncome} strong />
      </div>
    </>
  );
}

function BalanceSheet({ data }: { data: FinancialStatements }) {
  const bs = data.balanceSheet;
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <strong>Posisi Keuangan</strong>
        <BalancedBadge balanced={bs.balanced} />
        <span className={styles.cellNote}>Aset = Liabilitas + Ekuitas</span>
      </div>
      <AmountTable title="Aset" rows={bs.assets} totalLabel="Total Aset" total={bs.totalAssets} />
      <AmountTable title="Liabilitas" rows={bs.liabilities} totalLabel="Total Liabilitas" total={bs.totalLiabilities} />
      <AmountTable title="Ekuitas" rows={bs.equity} totalLabel="Total Ekuitas" total={bs.totalEquity} />
      <div className={styles.card} style={{ padding: 0 }}>
        <SummaryRow label="Total Liabilitas + Ekuitas" value={bs.totalLiabilitiesAndEquity} strong />
      </div>
    </>
  );
}

function CashFlow({ data }: { data: FinancialStatements }) {
  const cf = data.cashFlow;
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <strong>Arus Kas (metode langsung, akun 1101 Kas/Bank)</strong>
        <BalancedBadge balanced={cf.reconciled} okLabel="Sesuai Neraca" />
      </div>
      <div className={styles.card} style={{ padding: 0 }}>
        <SummaryRow label="Saldo kas awal periode" value={cf.openingCash} strong />
      </div>
      {cf.sections.map((section) => (
        <div key={section.aktivitas} className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th scope="col">{AKTIVITAS_LABEL[section.aktivitas]}</th>
                <th scope="col" style={{ textAlign: "right" }}>Kas Masuk</th>
                <th scope="col" style={{ textAlign: "right" }}>Kas Keluar</th>
                <th scope="col" style={{ textAlign: "right" }}>Neto</th>
              </tr>
            </thead>
            <tbody>
              {section.items.length === 0 ? (
                <tr>
                  <td colSpan={4} className={styles.mutedDash}>
                    Tidak ada mutasi kas.
                  </td>
                </tr>
              ) : (
                section.items.map((item) => (
                  <tr key={item.key}>
                    <td>
                      {item.label}
                      <div className={styles.cellNote}>{item.jumlah_jurnal} jurnal</div>
                    </td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(item.kas_masuk)}</td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(-item.kas_keluar)}</td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(item.neto)}</td>
                  </tr>
                ))
              )}
              <tr>
                <td colSpan={3}>
                  <strong>Kas bersih</strong>
                </td>
                <td className={styles.tabular} style={{ textAlign: "right" }}>
                  <strong>{formatCurrency(section.neto)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ))}
      <div className={styles.card} style={{ padding: 0 }}>
        <SummaryRow label="Kenaikan/(penurunan) kas bersih" value={cf.netCashChange} />
        <SummaryRow label="Saldo kas akhir periode" value={cf.closingCash} strong />
        <SummaryRow label="Saldo 1101 Kas/Bank di Neraca" value={cf.cashAccountBalance} />
      </div>
    </>
  );
}
