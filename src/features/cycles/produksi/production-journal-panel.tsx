"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "@/shared/contracts/auth";
import { can } from "@/lib/auth/permissions";
import {
  computeBatchTotalCost,
  computeBatchUnitHpp,
  formatRupiahFull,
  mapProductionBatchFromApi,
  type ProductionBatchRecord,
} from "./data";
import styles from "./produksi.module.css";

export type ProductionReportDocumentKey =
  | "raw-material-usage"
  | "direct-labor-overhead"
  | "finished-goods"
  | "production-cost";

const SOURCES = [
  ["PRODUKSI_PEMAKAIAN_BAHAN", "Pemakaian bahan baku", "BDP-Bahan / Persediaan bahan baku"],
  ["PRODUKSI_TKL", "Tenaga kerja langsung", "BDP-TKL / Utang gaji"],
  ["PRODUKSI_BOP", "Overhead produksi", "BDP-BOP / Utang atau alokasi BOP"],
  ["PRODUKSI_PENYELESAIAN", "Penyelesaian produk jadi", "Persediaan barang jadi / BDP"],
  ["PRODUKSI_KERUGIAN_ABNORMAL", "Kerugian abnormal", "Kerugian abnormal / BDP"],
] as const;

type Source = (typeof SOURCES)[number][0];
type JournalRow = {
  jurnal_id: number;
  no_jurnal: string | null;
  tanggal_jurnal: string | null;
  deskripsi: string | null;
  jenis_sumber: string | null;
  status: string | null;
  total_debit: number | string;
  siklus?: string;
};
type Account = { akun_id: number; akun_kode: string; akun_nama: string };
type MappingDraft = Record<Source, { debit: string; credit: string }>;

const DOCUMENTS: Record<
  ProductionReportDocumentKey,
  { title: string; description: string; sources?: readonly Source[] }
> = {
  "raw-material-usage": {
    title: "Jurnal Pemakaian Bahan Baku",
    description:
      "Jurnal bahan baku yang dibebankan ke Barang Dalam Proses saat HPP disahkan.",
    sources: ["PRODUKSI_PEMAKAIAN_BAHAN"],
  },
  "direct-labor-overhead": {
    title: "Jurnal Upah Langsung & Overhead",
    description:
      "Jurnal akumulasi tenaga kerja langsung dan overhead produksi saat HPP disahkan.",
    sources: ["PRODUKSI_TKL", "PRODUKSI_BOP"],
  },
  "finished-goods": {
    title: "Jurnal Produk Selesai",
    description:
      "Jurnal pemindahan biaya batch selesai ke persediaan barang jadi setelah rilis QC.",
    sources: ["PRODUKSI_PENYELESAIAN"],
  },
  "production-cost": {
    title: "Laporan Biaya Produksi",
    description:
      "Ringkasan biaya bahan baku, upah langsung, overhead, dan HPP per batch.",
  },
};

const EMPTY_DRAFT: MappingDraft = {
  PRODUKSI_PEMAKAIAN_BAHAN: { debit: "", credit: "" },
  PRODUKSI_TKL: { debit: "", credit: "" },
  PRODUKSI_BOP: { debit: "", credit: "" },
  PRODUKSI_PENYELESAIAN: { debit: "", credit: "" },
  PRODUKSI_KERUGIAN_ABNORMAL: { debit: "", credit: "" },
};

export function ProductionJournalPanel({
  user,
  documentKey,
}: {
  user: User;
  documentKey: ProductionReportDocumentKey;
}) {
  const [journals, setJournals] = useState<JournalRow[]>([]);
  const [batches, setBatches] = useState<ProductionBatchRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [draft, setDraft] = useState<MappingDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [postingId, setPostingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const isCostReport = documentKey === "production-cost";
  const document = DOCUMENTS[documentKey];

  const loadJournals = useCallback(async () => {
    const response = await fetch(
      "/api/backend/siklus-produksi/akuntansi/jurnal?limit=100",
      { credentials: "same-origin", cache: "no-store" },
    );
    const result = (await response.json()) as {
      success?: boolean;
      message?: string;
      data?: unknown;
    };
    if (!response.ok || result.success === false) {
      throw new Error(result.message || "Gagal memuat jurnal produksi.");
    }

    const data = result.data as { items?: unknown[] } | undefined;
    const items = Array.isArray(data?.items) ? data.items : [];
    setJournals(
      items
        .filter(
          (item): item is Record<string, unknown> =>
            !!item && typeof item === "object" && !Array.isArray(item),
        )
        .map((item) => ({
          jurnal_id: Number(item.jurnal_id),
          no_jurnal:
            typeof item.no_jurnal === "string" ? item.no_jurnal : null,
          tanggal_jurnal:
            typeof item.tanggal_jurnal === "string"
              ? item.tanggal_jurnal
              : null,
          deskripsi: typeof item.deskripsi === "string" ? item.deskripsi : null,
          jenis_sumber:
            typeof item.jenis_sumber === "string" ? item.jenis_sumber : null,
          status: typeof item.status === "string" ? item.status : null,
          total_debit:
            typeof item.total_debit === "number" ||
            typeof item.total_debit === "string"
              ? item.total_debit
              : 0,
          siklus: typeof item.siklus === "string" ? item.siklus : undefined,
        }))
        .filter((journal) => Number.isSafeInteger(journal.jurnal_id)),
    );
  }, []);

  const loadBatches = useCallback(async () => {
    const response = await fetch("/api/backend/produksi/batches", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const result = (await response.json()) as {
      message?: string;
      data?: unknown;
    };
    if (!response.ok) {
      throw new Error(result.message || "Gagal memuat data biaya produksi.");
    }
    if (!Array.isArray(result.data)) {
      throw new Error("Format data batch produksi tidak valid.");
    }

    setBatches(
      result.data
        .map((item: unknown) => mapProductionBatchFromApi(item))
        .filter(
          (batch: ProductionBatchRecord | null): batch is ProductionBatchRecord =>
            batch !== null,
        ),
    );
  }, []);

  const loadMappings = useCallback(async () => {
    if (user.role !== "SYSTEM_ADMIN") return;
    const response = await fetch(
      "/api/backend/siklus-produksi/akuntansi/jurnal/mapping",
      { credentials: "same-origin", cache: "no-store" },
    );
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Gagal memuat pemetaan COA.");
    const data = result.data;
    setAccounts(Array.isArray(data?.accounts) ? data.accounts : []);
    const next = { ...EMPTY_DRAFT };
    for (const row of Array.isArray(data?.mappings) ? data.mappings : []) {
      if (row.jenis_sumber in next) {
        next[row.jenis_sumber as Source] = {
          debit: row.akun_debit_id == null ? "" : String(row.akun_debit_id),
          credit: row.akun_kredit_id == null ? "" : String(row.akun_kredit_id),
        };
      }
    }
    setDraft(next);
  }, [user.role]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (isCostReport) {
        await loadBatches();
      } else {
        await Promise.all([loadJournals(), loadMappings()]);
      }
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Gagal memuat data jurnal produksi.",
      );
    } finally {
      setLoading(false);
    }
  }, [isCostReport, loadBatches, loadJournals, loadMappings]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload asynchronously fetches report data
    void reload();
  }, [reload]);

  async function postJournal(id: number) {
    setPostingId(id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        `/api/backend/siklus-produksi/akuntansi/jurnal/${id}/post`,
        { method: "POST", credentials: "same-origin" },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Gagal memposting jurnal.");
      setNotice("Jurnal produksi berhasil diposting.");
      await loadJournals();
    } catch (postError) {
      setError(
        postError instanceof Error
          ? postError.message
          : "Gagal memposting jurnal.",
      );
    } finally {
      setPostingId(null);
    }
  }

  async function saveMappings() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(
        "/api/backend/siklus-produksi/akuntansi/jurnal/mapping",
        {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mappings: SOURCES.map(([jenis_sumber]) => ({
              jenis_sumber,
              akun_debit_id: draft[jenis_sumber].debit
                ? Number(draft[jenis_sumber].debit)
                : null,
              akun_kredit_id: draft[jenis_sumber].credit
                ? Number(draft[jenis_sumber].credit)
                : null,
            })),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || "Gagal menyimpan pemetaan COA.");
      setNotice("Pemetaan COA jurnal produksi berhasil disimpan.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Gagal menyimpan pemetaan COA.",
      );
    } finally {
      setSaving(false);
    }
  }

  const visibleJournals = journals.filter((journal) =>
    document.sources?.includes(journal.jenis_sumber as Source),
  );
  const costTotals = batches.reduce(
    (totals, batch) => ({
      material: totals.material + batch.materialCost,
      labor: totals.labor + batch.laborCost,
      overhead: totals.overhead + batch.overheadCost,
      units: totals.units + batch.actualQty,
    }),
    { material: 0, labor: 0, overhead: 0, units: 0 },
  );
  const totalProductionCost =
    costTotals.material + costTotals.labor + costTotals.overhead;

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitleGroup}>
          <h2 className={styles.cardTitle}>{document.title}</h2>
          <p>{document.description}</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => void reload()}
          disabled={loading}
        >
          Muat Ulang
        </button>
      </div>

      {error && <p role="alert" className={styles.drawerNotice}>{error}</p>}
      {notice && <p role="status" className={styles.drawerNotice}>{notice}</p>}

      {loading ? (
        <p>{isCostReport ? "Memuat laporan biaya produksi..." : "Memuat jurnal produksi..."}</p>
      ) : isCostReport ? (
        <section aria-label="Rincian laporan biaya produksi">
          <div className={styles.kpiGrid}>
            {[
              { label: "Bahan baku", amount: costTotals.material },
              { label: "Upah langsung", amount: costTotals.labor },
              { label: "Overhead", amount: costTotals.overhead },
              { label: "Total biaya produksi", amount: totalProductionCost },
            ].map(({ label, amount }) => (
              <article className={styles.kpiCard} key={label}>
                <span className={styles.kpiLabel}>{label}</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahFull(amount)}
                </strong>
                <span className={styles.kpiSub}>
                  Akumulasi {batches.length} batch
                </span>
              </article>
            ))}
          </div>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Batch / Produk</th>
                  <th>Output</th>
                  <th>Bahan baku</th>
                  <th>Upah langsung</th>
                  <th>Overhead</th>
                  <th>Total biaya</th>
                  <th>Biaya per unit</th>
                  <th>Status HPP</th>
                </tr>
              </thead>
              <tbody>
                {batches.length === 0 ? (
                  <tr>
                    <td colSpan={8} className={styles.emptyRow}>
                      Belum ada laporan biaya produksi.
                    </td>
                  </tr>
                ) : (
                  batches.map((batch) => (
                    <tr key={batch.id}>
                      <td>
                        <strong>{batch.batchNumber}</strong>
                        <span className={styles.cellSub}>{batch.productName}</span>
                      </td>
                      <td className={styles.tabular}>
                        {batch.actualQty.toLocaleString("id-ID")} {batch.unit}
                      </td>
                      <td className={styles.tabular}>{formatRupiahFull(batch.materialCost)}</td>
                      <td className={styles.tabular}>{formatRupiahFull(batch.laborCost)}</td>
                      <td className={styles.tabular}>{formatRupiahFull(batch.overheadCost)}</td>
                      <td className={styles.tabular}>{formatRupiahFull(computeBatchTotalCost(batch))}</td>
                      <td className={styles.tabular}>
                        {formatRupiahFull(computeBatchUnitHpp(batch))}/{batch.unit}
                      </td>
                      <td>{batch.hppAuditStatus}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {batches.length > 0 && (
                <tfoot>
                  <tr>
                    <th scope="row">Total</th>
                    <td className={styles.tabular}>{costTotals.units.toLocaleString("id-ID")}</td>
                    <td className={styles.tabular}>{formatRupiahFull(costTotals.material)}</td>
                    <td className={styles.tabular}>{formatRupiahFull(costTotals.labor)}</td>
                    <td className={styles.tabular}>{formatRupiahFull(costTotals.overhead)}</td>
                    <td className={styles.tabular}>{formatRupiahFull(totalProductionCost)}</td>
                    <td colSpan={2}>-</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>No. Jurnal</th>
                  <th>Tanggal</th>
                  <th>Jenis & Deskripsi</th>
                  <th>Nominal</th>
                  <th>Status</th>
                  {can(user, "journals:post") && <th>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {visibleJournals.length === 0 ? (
                  <tr>
                    <td colSpan={can(user, "journals:post") ? 6 : 5} className={styles.emptyRow}>
                      Belum ada jurnal pada kategori ini.
                    </td>
                  </tr>
                ) : (
                  visibleJournals.map((journal) => (
                    <tr key={journal.jurnal_id}>
                      <td className={styles.tabular}>
                        {journal.no_jurnal ?? `#${journal.jurnal_id}`}
                      </td>
                      <td>{journal.tanggal_jurnal ?? "-"}</td>
                      <td>
                        {SOURCES.find(([source]) => source === journal.jenis_sumber)?.[1] ??
                          journal.jenis_sumber ??
                          "Jurnal Produksi"}
                        <span className={styles.cellSub}>{journal.deskripsi ?? "-"}</span>
                      </td>
                      <td className={styles.tabular}>
                        {formatRupiahFull(Number(journal.total_debit) || 0)}
                      </td>
                      <td>{journal.status ?? "-"}</td>
                      {can(user, "journals:post") && (
                        <td>
                          {journal.status === "Draft" && (
                            <button
                              type="button"
                              className={styles.textLink}
                              disabled={postingId === journal.jurnal_id}
                              onClick={() => void postJournal(journal.jurnal_id)}
                            >
                              {postingId === journal.jurnal_id ? "Memposting..." : "Posting"}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {user.role === "SYSTEM_ADMIN" && (
            <div style={{ marginTop: 24 }}>
              <div className={styles.cardTitleGroup}>
                <h3 className={styles.cardTitle}>Pemetaan akun COA otomatis</h3>
                <p>
                  Pasangkan akun debit dan kredit sesuai bagan akun perusahaan.
                  Kosongkan keduanya untuk menonaktifkan sumber jurnal tersebut.
                </p>
              </div>
              <div className={styles.tableWrap}>
                <table>
                  <thead><tr><th>Sumber</th><th>Akun Debit</th><th>Akun Kredit</th></tr></thead>
                  <tbody>
                    {SOURCES.map(([source, label, accountHint]) => (
                      <tr key={source}>
                        <td>
                          {label}
                          <span className={styles.cellSub}>{accountHint}</span>
                        </td>
                        {(["debit", "credit"] as const).map((side) => (
                          <td key={side}>
                            <label className="sr-only" htmlFor={`${source}-${side}`}>
                              {label} akun {side}
                            </label>
                            <select
                              id={`${source}-${side}`}
                              value={draft[source][side]}
                              onChange={(event) => setDraft((current) => ({
                                ...current,
                                [source]: { ...current[source], [side]: event.target.value },
                              }))}
                            >
                              <option value="">Pilih akun</option>
                              {accounts.map((account) => (
                                <option key={account.akun_id} value={account.akun_id}>
                                  {account.akun_kode} — {account.akun_nama}
                                </option>
                              ))}
                            </select>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className={styles.primaryButton}
                disabled={saving}
                onClick={() => void saveMappings()}
              >
                {saving ? "Menyimpan..." : "Simpan Pemetaan"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
