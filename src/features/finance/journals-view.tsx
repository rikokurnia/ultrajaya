"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, X } from "lucide-react";
import type { CycleKey } from "@/shared/cycles";
import styles from "../cycles/penggajian/penggajian.module.css";

type JournalRow = {
  key: string;
  jurnal_id: number;
  siklus: string;
  no_jurnal: string | null;
  tanggal_jurnal: string | null;
  deskripsi: string | null;
  jenis_sumber: string | null;
  status: string | null;
  total_debit: number;
  total_kredit: number;
  can_edit: boolean;
  legacy_payroll: boolean;
};

type JournalDetail = {
  jurnal_id: number;
  no_jurnal: string | null;
  tanggal_jurnal: string | null;
  deskripsi: string | null;
  status: string | null;
  details: Array<{
    akun_id: number;
    debit: number;
    kredit: number;
  }>;
};

type Account = {
  akun_id: number;
  akun_kode: string | null;
  akun_nama: string;
};

type JournalLine = {
  akun_id: number | "";
  debit: string;
  kredit: string;
};

type ApiResponse<T> = {
  success: boolean;
  data?: T;
  message?: string;
};

const cycleLabels: Record<string, string> = {
  pendapatan: "Pendapatan",
  pengeluaran: "Pengeluaran",
  produksi: "Produksi",
  penggajian: "Penggajian",
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

async function readApiData<T>(response: Response): Promise<T> {
  const result = (await response.json()) as ApiResponse<T>;
  if (!response.ok || !result.success || result.data === undefined) {
    throw new Error(result.message || "Permintaan tidak berhasil.");
  }
  return result.data;
}

/** Siklus yang jurnal Draft-nya diposting lewat endpoint siklus masing-masing. */
const POST_ENDPOINTS: Partial<Record<string, (id: number) => string>> = {
  pengeluaran: (id) => `/api/backend/siklus-pengeluaran/akuntansi/jurnal/${id}/posting`,
};

export function JournalsView({
  cycle,
  sources,
  documentTitle,
  postableCycles = [],
}: {
  cycle?: CycleKey;
  sources?: readonly string[];
  documentTitle?: string;
  /** Siklus tempat pengguna boleh memposting jurnal Draft (Finance Staff siklus tsb). */
  postableCycles?: readonly string[];
}) {
  const [rows, setRows] = useState<JournalRow[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tanggal, setTanggal] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [details, setDetails] = useState<JournalLine[]>([]);
  const [postingId, setPostingId] = useState<number | null>(null);

  const loadRows = useCallback(async () => {
    const response = await fetch("/api/backend/finance/journals", {
      cache: "no-store",
    });
    const data = await readApiData<JournalRow[]>(response);
    setRows(data);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/backend/finance/journals", { cache: "no-store" })
      .then(readApiData<JournalRow[]>)
      .then((data) => {
        if (active) setRows(data);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Gagal memuat jurnal.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handlePost(row: JournalRow) {
    const endpoint = POST_ENDPOINTS[row.siklus];
    if (!endpoint) return;
    setPostingId(row.jurnal_id);
    setError(null);
    try {
      const response = await fetch(endpoint(row.jurnal_id), {
        method: "POST",
        credentials: "same-origin",
      });
      const result = (await response.json().catch(() => ({}))) as ApiResponse<unknown>;
      if (!response.ok || result.success === false) {
        throw new Error(result.message || "Gagal memposting jurnal.");
      }
      await loadRows();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal memposting jurnal.");
    } finally {
      setPostingId(null);
    }
  }

  async function handleReload() {
    setRefreshing(true);
    setError(null);
    try {
      await loadRows();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Gagal memuat jurnal.");
    } finally {
      setRefreshing(false);
    }
  }

  async function startEdit(id: number) {
    setEditError(null);
    setEditingId(id);
    try {
      const [detailResponse, accountResponse] = await Promise.all([
        fetch(`/api/backend/finance/journals/${id}`, { cache: "no-store" }),
        fetch("/api/backend/finance/journals/accounts", { cache: "no-store" }),
      ]);
      const [journal, availableAccounts] = await Promise.all([
        readApiData<JournalDetail>(detailResponse),
        readApiData<Account[]>(accountResponse),
      ]);
      setAccounts(availableAccounts);
      setTanggal(journal.tanggal_jurnal ?? "");
      setDeskripsi(journal.deskripsi ?? "");
      setDetails(
        journal.details.map((line) => ({
          akun_id: line.akun_id,
          debit: String(line.debit),
          kredit: String(line.kredit),
        })),
      );
    } catch (cause) {
      setEditError(
        cause instanceof Error ? cause.message : "Gagal memuat detail jurnal.",
      );
    }
  }

  function closeEditor() {
    setEditingId(null);
    setEditError(null);
    setDetails([]);
  }

  function updateLine(index: number, patch: Partial<JournalLine>) {
    setDetails((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...patch } : line,
      ),
    );
  }

  async function handleSave() {
    if (editingId === null) return;
    setSaving(true);
    setEditError(null);
    try {
      const response = await fetch(`/api/backend/finance/journals/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tanggal_jurnal: tanggal,
          deskripsi,
          details: details.map((line) => ({
            akun_id: Number(line.akun_id),
            debit: Number(line.debit || 0),
            kredit: Number(line.kredit || 0),
          })),
        }),
      });
      await readApiData<JournalDetail>(response);
      await loadRows();
      closeEditor();
    } catch (cause) {
      setEditError(
        cause instanceof Error ? cause.message : "Gagal memperbarui Draft jurnal.",
      );
    } finally {
      setSaving(false);
    }
  }

  const editingRow = rows.find((row) => row.jurnal_id === editingId);
  const cycleRows = cycle ? rows.filter((row) => row.siklus === cycle) : rows;
  const visibleRows = sources
    ? cycleRows.filter(
        (row) => row.jenis_sumber !== null && sources.includes(row.jenis_sumber),
      )
    : cycleRows;
  const viewTitle = documentTitle
    ? documentTitle
    : cycle
    ? `Jurnal Siklus ${cycleLabels[cycle] ?? cycle}`
    : "Laporan Jurnal Lintas Siklus";

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardHeaderStack}>
          <h2 className={styles.cardTitle}>{viewTitle}</h2>
          <p className={styles.cardSubtitle}>
            {cycle
              ? `Daftar jurnal yang tersedia untuk Siklus ${cycleLabels[cycle] ?? cycle}.`
              : "Finance dapat melihat jurnal dari seluruh siklus."}{" "}
            Draft hanya dapat diperbarui oleh pembuatnya.
          </p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void handleReload()}
          disabled={refreshing}
        >
          <RefreshCw size={15} aria-hidden />
          {refreshing ? "Memuat..." : "Muat Ulang"}
        </button>
      </div>

      {error && <p role="alert" className={styles.journalError}>{error}</p>}

      {editingId !== null && (
        <section className={styles.journalEditor} aria-label="Edit Draft jurnal">
          <div className={styles.journalEditorHeader}>
            <div>
              <h3 className={styles.cardTitle}>
                Edit Draft {editingRow?.no_jurnal ?? `#${editingId}`}
              </h3>
              <p className={styles.cardSubtitle}>
                Perubahan hanya berlaku pada Draft jurnal milik Anda.
              </p>
            </div>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={closeEditor}
              disabled={saving}
              aria-label="Tutup editor"
            >
              <X size={15} aria-hidden />
              Tutup
            </button>
          </div>

          {editError && <p role="alert" className={styles.journalError}>{editError}</p>}

          <div className={styles.journalFormGrid}>
            <label className={styles.journalField}>
              <span>Tanggal jurnal</span>
              <input
                type="date"
                value={tanggal}
                onChange={(event) => setTanggal(event.target.value)}
              />
            </label>
            <label className={styles.journalField}>
              <span>Deskripsi</span>
              <input
                type="text"
                maxLength={500}
                value={deskripsi}
                onChange={(event) => setDeskripsi(event.target.value)}
              />
            </label>
          </div>

          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Akun</th>
                  <th scope="col">Debit</th>
                  <th scope="col">Kredit</th>
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {details.map((line, index) => (
                  <tr key={`${editingId}-${index}`}>
                    <td>
                      <div className={styles.selectControl}>
                        <select
                          aria-label={`Akun baris ${index + 1}`}
                          value={line.akun_id}
                          onChange={(event) =>
                            updateLine(index, {
                              akun_id: event.target.value
                                ? Number(event.target.value)
                                : "",
                            })
                          }
                        >
                          <option value="">Pilih akun</option>
                          {accounts.map((account) => (
                            <option key={account.akun_id} value={account.akun_id}>
                              {account.akun_kode ? `${account.akun_kode} - ` : ""}
                              {account.akun_nama}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td>
                      <input
                        className={styles.journalAmountInput}
                        aria-label={`Debit baris ${index + 1}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.debit}
                        onChange={(event) =>
                          updateLine(index, { debit: event.target.value, kredit: "0" })
                        }
                      />
                    </td>
                    <td>
                      <input
                        className={styles.journalAmountInput}
                        aria-label={`Kredit baris ${index + 1}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.kredit}
                        onChange={(event) =>
                          updateLine(index, { kredit: event.target.value, debit: "0" })
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() =>
                          setDetails((current) =>
                            current.filter((_, lineIndex) => lineIndex !== index),
                          )
                        }
                        disabled={details.length <= 2 || saving}
                        aria-label={`Hapus baris ${index + 1}`}
                      >
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className={styles.journalEditorActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() =>
                setDetails((current) => [
                  ...current,
                  { akun_id: "", debit: "0", kredit: "0" },
                ])
              }
              disabled={saving}
            >
              Tambah baris
            </button>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => void handleSave()}
              disabled={saving || !tanggal || !deskripsi.trim()}
            >
              <Save size={15} aria-hidden />
              {saving ? "Menyimpan..." : "Simpan Draft"}
            </button>
          </div>
        </section>
      )}

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th scope="col">Siklus</th>
              <th scope="col">No. Jurnal / Tanggal</th>
              <th scope="col">Jenis</th>
              <th scope="col">Deskripsi</th>
              <th scope="col">Debit</th>
              <th scope="col">Kredit</th>
              <th scope="col">Status</th>
              <th scope="col">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.key}>
                <td>{cycleLabels[row.siklus] ?? row.siklus}</td>
                <td>
                  <strong>{row.no_jurnal ?? `#${row.jurnal_id}`}</strong>
                  <div className={styles.cellNote}>
                    {row.tanggal_jurnal ?? "Tanggal tidak tersedia"}
                  </div>
                </td>
                <td>{row.jenis_sumber ?? "—"}</td>
                <td>{row.deskripsi ?? "—"}</td>
                <td className={styles.tabular}>{formatCurrency(row.total_debit)}</td>
                <td className={styles.tabular}>{formatCurrency(row.total_kredit)}</td>
                <td>
                  <span
                    className={`${styles.pill} ${
                      row.status === "Draft" ? styles.pillWarning : styles.pillSuccess
                    }`}
                  >
                    {row.status ?? "Tidak diketahui"}
                  </span>
                </td>
                <td>
                  {row.status === "Draft" &&
                  postableCycles.includes(row.siklus) &&
                  POST_ENDPOINTS[row.siklus] ? (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={postingId !== null}
                        onClick={() => void handlePost(row)}
                      >
                        {postingId === row.jurnal_id ? "Memposting..." : "Posting"}
                      </button>
                      {row.can_edit && !row.legacy_payroll && (
                        <button
                          type="button"
                          className={styles.secondaryButton}
                          onClick={() => void startEdit(row.jurnal_id)}
                        >
                          Edit Draft
                        </button>
                      )}
                    </div>
                  ) : row.can_edit && !row.legacy_payroll ? (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => void startEdit(row.jurnal_id)}
                    >
                      Edit Draft
                    </button>
                  ) : (
                    <span className={styles.mutedDash}>
                      {row.status === "Draft" ? "Hanya milik pembuat" : "Terkunci"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading ? (
          <p className={styles.journalEmpty}>Memuat jurnal...</p>
        ) : visibleRows.length === 0 ? (
          <p className={styles.journalEmpty}>Belum ada jurnal untuk ditampilkan.</p>
        ) : null}
      </div>
    </section>
  );
}
