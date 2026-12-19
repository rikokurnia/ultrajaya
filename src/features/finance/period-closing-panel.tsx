"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, RefreshCw } from "lucide-react";
import styles from "../cycles/penggajian/penggajian.module.css";

type PeriodRow = {
  periode: string;
  tahun: number;
  bulan: number;
  id_periode: number | null;
  status: "TERBUKA" | "DITUTUP";
  draftCount: number;
  postedCount: number;
  closed_at: string | null;
  closing_jurnal_id: number | null;
  closing_no_jurnal: string | null;
  catatan: string | null;
};

type JournalDetail = {
  no_jurnal: string | null;
  tanggal_jurnal: string | null;
  details: Array<{
    jurnal_detail_id: number;
    akun_kode: string | null;
    akun_nama: string;
    debit: number;
    kredit: number;
  }>;
};

const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

function formatCurrency(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

async function readData<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    message?: string;
  };
  if (!response.ok || !json.success || json.data === undefined) {
    throw new Error(json.message || "Permintaan tidak berhasil.");
  }
  return json.data;
}

export function PeriodClosingPanel({
  canClose,
  onClosed,
}: {
  /** Manager Finance (MANAGER_APPROVER + Finance). */
  canClose: boolean;
  onClosed?: () => void;
}) {
  const [rows, setRows] = useState<PeriodRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);
  const [openJournal, setOpenJournal] = useState<number | null>(null);
  const [journal, setJournal] = useState<JournalDetail | null>(null);

  const fetchRows = useCallback(
    () => fetch("/api/backend/finance/periods", { cache: "no-store" }).then(readData<PeriodRow[]>),
    [],
  );

  useEffect(() => {
    let active = true;
    fetchRows()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Gagal memuat periode.");
      });
    return () => {
      active = false;
    };
  }, [fetchRows]);

  async function reload() {
    setRefreshing(true);
    setError(null);
    try {
      setRows(await fetchRows());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal memuat periode.");
    } finally {
      setRefreshing(false);
    }
  }

  async function closePeriod(row: PeriodRow) {
    const label = `${MONTHS[row.bulan - 1]} ${row.tahun}`;
    const confirmed = window.confirm(
      `Tutup buku periode ${label}?\n\nSaldo pendapatan dan beban bulan ini akan dipindahkan ke Laba Ditahan, ` +
        "dan seluruh jurnal pada bulan ini terkunci. Tindakan ini tidak dapat dibatalkan dari aplikasi.",
    );
    if (!confirmed) return;
    setClosing(row.periode);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/backend/finance/periods/close", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tahun: row.tahun, bulan: row.bulan }),
      });
      await readData(response);
      setNotice(`Periode ${label} berhasil ditutup.`);
      setRows(await fetchRows());
      onClosed?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal menutup periode.");
    } finally {
      setClosing(null);
    }
  }

  async function toggleJournal(id: number) {
    if (openJournal === id) {
      setOpenJournal(null);
      return;
    }
    setOpenJournal(id);
    setJournal(null);
    try {
      setJournal(
        await fetch(`/api/backend/finance/journals/${id}`, { cache: "no-store" }).then(
          readData<JournalDetail>,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal memuat jurnal penutup.");
      setOpenJournal(null);
    }
  }

  return (
    <section className={styles.card} style={{ marginTop: 20 }} aria-label="Tutup Buku Periode">
      <div className={styles.cardHeader}>
        <div className={styles.cardHeaderStack}>
          <h2 className={styles.cardTitle}>Tutup Buku Periode</h2>
          <p className={styles.cardSubtitle}>
            Periode yang ditutup terkunci untuk semua siklus. Tutup buku hanya dapat dilakukan Manager
            Finance setelah tidak ada jurnal Draft.
          </p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void reload()}
          disabled={refreshing}
        >
          <RefreshCw size={14} /> Muat Ulang
        </button>
      </div>

      {error && (
        <div className={styles.drawerNotice} role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className={styles.drawerNotice} role="status">
          {notice}
        </div>
      )}

      {rows === null && !error ? (
        <p className={styles.journalEmpty}>Memuat periode akuntansi...</p>
      ) : rows && rows.length === 0 ? (
        <p className={styles.journalEmpty}>Belum ada jurnal pada periode mana pun.</p>
      ) : rows ? (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th scope="col">Periode</th>
                <th scope="col">Status</th>
                <th scope="col">Jurnal Diposting</th>
                <th scope="col">Jurnal Draft</th>
                <th scope="col">Jurnal Penutup</th>
                <th scope="col">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.periode}>
                  <td>
                    <strong>
                      {MONTHS[row.bulan - 1]} {row.tahun}
                    </strong>
                    {row.catatan && <div className={styles.cellNote}>{row.catatan}</div>}
                  </td>
                  <td>
                    <span
                      className={`${styles.pill} ${
                        row.status === "DITUTUP" ? styles.pillSuccess : styles.pillWarning
                      }`}
                    >
                      {row.status === "DITUTUP" ? "Ditutup" : "Terbuka"}
                    </span>
                  </td>
                  <td className={styles.tabular}>{row.postedCount}</td>
                  <td>
                    {row.draftCount > 0 ? (
                      <span className={`${styles.pill} ${styles.pillDanger}`}>{row.draftCount} Draft</span>
                    ) : (
                      <span className={styles.mutedDash}>0</span>
                    )}
                  </td>
                  <td>
                    {row.closing_jurnal_id ? (
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        aria-expanded={openJournal === row.closing_jurnal_id}
                        onClick={() => void toggleJournal(row.closing_jurnal_id!)}
                      >
                        {row.closing_no_jurnal ?? `#${row.closing_jurnal_id}`}
                      </button>
                    ) : row.status === "DITUTUP" ? (
                      <span className={styles.mutedDash}>Tanpa saldo nominal</span>
                    ) : (
                      <span className={styles.mutedDash}>—</span>
                    )}
                  </td>
                  <td>
                    {row.status === "DITUTUP" ? (
                      <span className={styles.mutedDash}>
                        <Lock size={12} /> Terkunci
                      </span>
                    ) : canClose ? (
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={row.draftCount > 0 || closing !== null}
                        title={row.draftCount > 0 ? "Posting semua jurnal Draft terlebih dahulu" : undefined}
                        onClick={() => void closePeriod(row)}
                      >
                        {closing === row.periode ? "Menutup..." : "Tutup Buku"}
                      </button>
                    ) : (
                      <span className={styles.mutedDash}>Manager Finance</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {openJournal !== null && (
        <div className={styles.tableWrap} style={{ marginTop: 16 }}>
          {journal ? (
            <table>
              <thead>
                <tr>
                  <th scope="col" colSpan={2}>
                    Jurnal Penutup {journal.no_jurnal} ({journal.tanggal_jurnal})
                  </th>
                  <th scope="col" style={{ textAlign: "right" }}>Debit</th>
                  <th scope="col" style={{ textAlign: "right" }}>Kredit</th>
                </tr>
              </thead>
              <tbody>
                {journal.details.map((line) => (
                  <tr key={line.jurnal_detail_id}>
                    <td style={{ width: 90 }}>{line.akun_kode ?? "—"}</td>
                    <td>{line.akun_nama}</td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>
                      {line.debit ? formatCurrency(line.debit) : "—"}
                    </td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>
                      {line.kredit ? formatCurrency(line.kredit) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className={styles.journalEmpty}>Memuat jurnal penutup...</p>
          )}
        </div>
      )}
    </section>
  );
}
