"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Plus, RefreshCw, Trash2, Upload } from "lucide-react";
import styles from "../cycles/penggajian/penggajian.module.css";

type Arah = "MASUK" | "KELUAR";
type StatusCocok = "COCOK" | "BELUM_COCOK" | "PERLU_PENYESUAIAN";
type StatusSesi = "DRAFT" | "SESUAI" | "DISESUAIKAN";

type SessionSummary = {
  id_rekonsiliasi: number;
  periode_awal: string;
  periode_akhir: string;
  saldo_rekening_koran: number;
  saldo_buku_besar: number;
  selisih: number;
  status: StatusSesi;
  catatan: string | null;
  jumlah_item: number;
  jumlah_cocok: number;
  jumlah_belum_cocok: number;
  jumlah_perlu_penyesuaian: number;
  created_at: string;
};

type SessionItem = {
  id_item: number;
  tanggal: string;
  deskripsi: string;
  referensi_bank: string | null;
  nominal: number;
  arah: Arah;
  status_cocok: StatusCocok;
  jurnal_detail_id: number | null;
};

type LedgerMutation = {
  jurnal_detail_id: number;
  no_jurnal: string | null;
  tanggal_jurnal: string;
  deskripsi: string | null;
  jenis_sumber: string | null;
  debit: number;
  kredit: number;
  matched_item_id: number | null;
  matched_rekonsiliasi_id: number | null;
};

type SessionDetail = SessionSummary & { items: SessionItem[]; ledgerMutations: LedgerMutation[] };

type DraftLine = { tanggal: string; deskripsi: string; referensi: string; arah: Arah; nominal: string };

const STATUS_LABEL: Record<StatusCocok, string> = {
  COCOK: "Cocok",
  BELUM_COCOK: "Belum cocok",
  PERLU_PENYESUAIAN: "Perlu penyesuaian",
};

function formatCurrency(value: number) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(value);
}

/** Nominal input (mis. "1.250.000" atau "1250000,50") menjadi string desimal "1250000.50". */
function normalizeNominal(raw: string) {
  const text = raw.trim().replace(/\s|rp/gi, "");
  if (!text) return "";
  if (/^\d+(\.\d{1,2})?$/.test(text)) return text;
  return text.replace(/\./g, "").replace(",", ".");
}

/** Baris CSV: tanggal,deskripsi,arah,nominal,referensi (koma atau titik koma). */
function parseCsv(text: string): { lines: DraftLine[]; errors: string[] } {
  const lines: DraftLine[] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .forEach((row, index) => {
      const sep = row.includes(";") ? ";" : ",";
      const cols = row.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
      if (index === 0 && /tanggal/i.test(cols[0] ?? "")) return; // header
      const [tanggal = "", deskripsi = "", arahRaw = "", nominal = "", referensi = ""] = cols;
      const arah = arahRaw.toUpperCase();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !deskripsi || (arah !== "MASUK" && arah !== "KELUAR") || !normalizeNominal(nominal)) {
        errors.push(`Baris ${index + 1} tidak valid: "${row}"`);
        return;
      }
      lines.push({ tanggal, deskripsi, referensi, arah, nominal: normalizeNominal(nominal) });
    });
  return { lines, errors };
}

async function readData<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => ({}))) as { success?: boolean; data?: T; message?: string };
  if (!response.ok || !json.success || json.data === undefined) {
    throw new Error(json.message || "Permintaan tidak berhasil.");
  }
  return json.data;
}

function statusPill(status: StatusSesi | StatusCocok) {
  if (status === "COCOK" || status === "SESUAI" || status === "DISESUAIKAN") return styles.pillSuccess;
  if (status === "PERLU_PENYESUAIAN") return styles.pillDanger;
  return styles.pillWarning;
}

const emptyLine = (): DraftLine => ({ tanggal: "", deskripsi: "", referensi: "", arah: "MASUK", nominal: "" });

export function BankReconciliationPanel({
  canWrite,
  canFinalize,
  onLedgerChanged,
}: {
  canWrite: boolean;
  canFinalize: boolean;
  /** Dipanggil setelah jurnal penyesuaian bank diposting, agar laporan ikut segar. */
  onLedgerChanged?: () => void;
}) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchSessions = useCallback(
    () => fetch("/api/backend/finance/bank-reconciliations", { cache: "no-store" }).then(readData<SessionSummary[]>),
    [],
  );
  const fetchDetail = useCallback(
    (id: number) =>
      fetch(`/api/backend/finance/bank-reconciliations/${id}`, { cache: "no-store" }).then(readData<SessionDetail>),
    [],
  );

  useEffect(() => {
    let active = true;
    fetchSessions()
      .then((data) => {
        if (active) setSessions(data);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Gagal memuat rekonsiliasi bank.");
      });
    return () => {
      active = false;
    };
  }, [fetchSessions]);

  async function run<T>(key: string, fn: () => Promise<T>, success?: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const result = await fn();
      if (success) setNotice(success);
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Permintaan tidak berhasil.");
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function openSession(id: number) {
    setSelectedId(id);
    setDetail(null);
    setCreating(false);
    const data = await run("open", () => fetchDetail(id));
    if (data) setDetail(data);
  }

  async function backToList() {
    setSelectedId(null);
    setDetail(null);
    setCreating(false);
    const data = await run("list", fetchSessions);
    if (data) setSessions(data);
  }

  async function mutate(path: string, method: "PATCH" | "POST", body: unknown, success: string) {
    if (!detail) return undefined;
    const data = await run(
      `${path}:${JSON.stringify(body)}`,
      async () =>
        readData<SessionDetail>(
          await fetch(`/api/backend/finance/bank-reconciliations/${detail.id_rekonsiliasi}${path}`, {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body ?? {}),
          }),
        ),
      success,
    );
    if (data) setDetail(data);
    return data;
  }

  return (
    <section style={{ display: "grid", gap: 16 }} aria-label="Rekonsiliasi Bank">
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

      {creating ? (
        <CreateSessionForm
          busy={busy === "create"}
          onCancel={() => setCreating(false)}
          onSubmit={async (payload) => {
            const created = await run(
              "create",
              async () =>
                readData<SessionDetail>(
                  await fetch("/api/backend/finance/bank-reconciliations", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(payload),
                  }),
                ),
              "Sesi rekonsiliasi dibuat. Mutasi yang tanggal (±3 hari) dan nominalnya sama sudah dicocokkan otomatis.",
            );
            if (created) {
              setCreating(false);
              setSelectedId(created.id_rekonsiliasi);
              setDetail(created);
            }
          }}
        />
      ) : selectedId !== null ? (
        detail ? (
          <SessionDetailView
            detail={detail}
            canWrite={canWrite}
            canFinalize={canFinalize}
            busy={busy}
            onBack={() => void backToList()}
            onReload={() => void openSession(detail.id_rekonsiliasi)}
            onMatch={(id_item, jurnal_detail_id) =>
              void mutate("/match", "PATCH", { id_item, jurnal_detail_id }, "Pencocokan tersimpan.")
            }
            onUnmatch={(id_item, status_cocok) =>
              void mutate(
                "/match",
                "PATCH",
                { id_item, jurnal_detail_id: null, status_cocok },
                status_cocok === "PERLU_PENYESUAIAN" ? "Item ditandai perlu penyesuaian." : "Tautan dilepas.",
              )
            }
            onAdjust={async (item) => {
              const ok = window.confirm(
                `Posting jurnal penyesuaian bank ${formatCurrency(item.nominal)}?\n\n` +
                  (item.arah === "KELUAR"
                    ? "Dr 5106 Beban Administrasi Bank / Cr 1101 Kas/Bank"
                    : "Dr 1101 Kas/Bank / Cr 4201 Pendapatan Jasa Giro / Bunga Bank"),
              );
              if (!ok) return;
              const data = await mutate(
                "/adjust",
                "POST",
                { id_item: item.id_item },
                "Jurnal penyesuaian bank berhasil diposting.",
              );
              if (data) onLedgerChanged?.();
            }}
            onFinalize={async () => {
              if (!window.confirm("Finalisasi rekonsiliasi ini? Sesi tidak dapat diubah lagi setelahnya.")) return;
              await mutate("/finalize", "POST", {}, "Rekonsiliasi bank berhasil difinalisasi.");
            }}
          />
        ) : (
          <p className={styles.journalEmpty}>Memuat sesi rekonsiliasi...</p>
        )
      ) : (
        <SessionList
          sessions={sessions}
          canWrite={canWrite}
          refreshing={busy === "list"}
          onCreate={() => {
            setNotice(null);
            setCreating(true);
          }}
          onOpen={(id) => void openSession(id)}
          onReload={() => void backToList()}
        />
      )}
    </section>
  );
}

function SessionList({
  sessions,
  canWrite,
  refreshing,
  onCreate,
  onOpen,
  onReload,
}: {
  sessions: SessionSummary[] | null;
  canWrite: boolean;
  refreshing: boolean;
  onCreate: () => void;
  onOpen: (id: number) => void;
  onReload: () => void;
}) {
  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div>
          <strong>Rekonsiliasi Bank (1101 Kas/Bank)</strong>
          <div className={styles.cellNote}>
            Cocokkan mutasi rekening koran dengan buku besar. Finance Staff membuat sesi, Manager Finance
            memfinalisasi.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={styles.secondaryButton} onClick={onReload} disabled={refreshing}>
            <RefreshCw size={14} /> Muat Ulang
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={onCreate}
            disabled={!canWrite}
            title={canWrite ? undefined : "Hanya Finance Staff yang dapat membuat sesi"}
          >
            <Plus size={14} /> Buat Sesi Rekonsiliasi
          </button>
        </div>
      </div>
      {sessions === null ? (
        <p className={styles.journalEmpty}>Memuat sesi rekonsiliasi...</p>
      ) : sessions.length === 0 ? (
        <p className={styles.journalEmpty}>Belum ada sesi rekonsiliasi bank.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th scope="col">Periode</th>
                <th scope="col" style={{ textAlign: "right" }}>Saldo Rekening Koran</th>
                <th scope="col" style={{ textAlign: "right" }}>Saldo Buku Besar</th>
                <th scope="col" style={{ textAlign: "right" }}>Selisih</th>
                <th scope="col">Item</th>
                <th scope="col">Status</th>
                <th scope="col">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id_rekonsiliasi}>
                  <td>
                    <strong>
                      {s.periode_awal} s.d. {s.periode_akhir}
                    </strong>
                    {s.catatan && <div className={styles.cellNote}>{s.catatan}</div>}
                  </td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(s.saldo_rekening_koran)}</td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(s.saldo_buku_besar)}</td>
                  <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(s.selisih)}</td>
                  <td>
                    {s.jumlah_cocok}/{s.jumlah_item} cocok
                  </td>
                  <td>
                    <span className={`${styles.pill} ${statusPill(s.status)}`}>{s.status}</span>
                  </td>
                  <td>
                    <button type="button" className={styles.secondaryButton} onClick={() => onOpen(s.id_rekonsiliasi)}>
                      Buka
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function CreateSessionForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (payload: unknown) => Promise<void>;
}) {
  const [periodeAwal, setPeriodeAwal] = useState("");
  const [periodeAkhir, setPeriodeAkhir] = useState("");
  const [saldo, setSaldo] = useState("");
  const [catatan, setCatatan] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([emptyLine()]);
  const [csv, setCsv] = useState("");
  const [csvErrors, setCsvErrors] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const update = (index: number, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  function importCsv() {
    const result = parseCsv(csv);
    setCsvErrors(result.errors);
    if (result.lines.length > 0) {
      setLines((prev) => [...prev.filter((l) => l.tanggal || l.deskripsi || l.nominal), ...result.lines]);
      setCsv("");
    }
  }

  async function submit() {
    setFormError(null);
    const filled = lines.filter((l) => l.tanggal || l.deskripsi || l.nominal);
    if (!periodeAwal || !periodeAkhir) return setFormError("Periode awal dan akhir wajib diisi.");
    if (periodeAwal > periodeAkhir) return setFormError("Periode awal tidak boleh setelah periode akhir.");
    const saldoValue = saldo.trim().startsWith("-") ? `-${normalizeNominal(saldo.trim().slice(1))}` : normalizeNominal(saldo);
    if (!saldoValue || saldoValue === "-") return setFormError("Saldo akhir rekening koran wajib diisi.");
    for (const [i, l] of filled.entries()) {
      if (!l.tanggal || !l.deskripsi || !normalizeNominal(l.nominal)) {
        return setFormError(`Baris mutasi ${i + 1} belum lengkap.`);
      }
      if (l.tanggal < periodeAwal || l.tanggal > periodeAkhir) {
        return setFormError(`Tanggal mutasi baris ${i + 1} di luar periode.`);
      }
    }
    await onSubmit({
      periode_awal: periodeAwal,
      periode_akhir: periodeAkhir,
      saldo_rekening_koran: saldoValue,
      catatan: catatan.trim() || null,
      items: filled.map((l) => ({
        tanggal: l.tanggal,
        deskripsi: l.deskripsi.trim(),
        referensi_bank: l.referensi.trim() || null,
        arah: l.arah,
        nominal: normalizeNominal(l.nominal),
      })),
    });
  }

  const fieldStyle = { display: "grid", gap: 4, fontSize: 13 } as const;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>Buat Sesi Rekonsiliasi Bank</strong>
        <button type="button" className={styles.secondaryButton} onClick={onCancel}>
          <ArrowLeft size={14} /> Kembali
        </button>
      </div>
      {formError && (
        <div className={styles.drawerNotice} role="alert">
          {formError}
        </div>
      )}
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
        <label style={fieldStyle}>
          Periode Awal
          <input type="date" value={periodeAwal} onChange={(e) => setPeriodeAwal(e.target.value)} />
        </label>
        <label style={fieldStyle}>
          Periode Akhir
          <input type="date" value={periodeAkhir} min={periodeAwal || undefined} onChange={(e) => setPeriodeAkhir(e.target.value)} />
        </label>
        <label style={fieldStyle}>
          Saldo Akhir Rekening Koran (Rp)
          <input inputMode="decimal" placeholder="contoh: 1189725173" value={saldo} onChange={(e) => setSaldo(e.target.value)} />
        </label>
        <label style={fieldStyle}>
          Catatan
          <input value={catatan} maxLength={500} onChange={(e) => setCatatan(e.target.value)} />
        </label>
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th scope="col">Tanggal</th>
              <th scope="col">Deskripsi</th>
              <th scope="col">Referensi</th>
              <th scope="col">Arah</th>
              <th scope="col">Nominal (Rp)</th>
              <th scope="col" aria-label="Hapus" />
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td>
                  <input
                    type="date"
                    aria-label={`Tanggal baris ${index + 1}`}
                    value={line.tanggal}
                    min={periodeAwal || undefined}
                    max={periodeAkhir || undefined}
                    onChange={(e) => update(index, { tanggal: e.target.value })}
                  />
                </td>
                <td>
                  <input aria-label={`Deskripsi baris ${index + 1}`} value={line.deskripsi} onChange={(e) => update(index, { deskripsi: e.target.value })} />
                </td>
                <td>
                  <input aria-label={`Referensi baris ${index + 1}`} value={line.referensi} onChange={(e) => update(index, { referensi: e.target.value })} />
                </td>
                <td>
                  <select aria-label={`Arah baris ${index + 1}`} value={line.arah} onChange={(e) => update(index, { arah: e.target.value as Arah })}>
                    <option value="MASUK">MASUK</option>
                    <option value="KELUAR">KELUAR</option>
                  </select>
                </td>
                <td>
                  <input inputMode="decimal" aria-label={`Nominal baris ${index + 1}`} value={line.nominal} onChange={(e) => update(index, { nominal: e.target.value })} />
                </td>
                <td>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    aria-label={`Hapus baris ${index + 1}`}
                    onClick={() => setLines((prev) => (prev.length === 1 ? [emptyLine()] : prev.filter((_, i) => i !== index)))}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <button type="button" className={styles.secondaryButton} onClick={() => setLines((prev) => [...prev, emptyLine()])}>
          <Plus size={14} /> Tambah Baris
        </button>
      </div>

      <label style={fieldStyle}>
        Impor / tempel CSV (format: tanggal,deskripsi,arah,nominal,referensi)
        <textarea
          rows={4}
          value={csv}
          placeholder={"2026-12-05,Transfer pelanggan,MASUK,95904000,TRF001\n2026-12-31,Biaya admin bank,KELUAR,15000,"}
          onChange={(e) => setCsv(e.target.value)}
        />
      </label>
      {csvErrors.length > 0 && (
        <div className={styles.drawerNotice} role="alert">
          {csvErrors.map((e) => (
            <div key={e}>{e}</div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className={styles.secondaryButton} onClick={importCsv} disabled={!csv.trim()}>
          <Upload size={14} /> Impor CSV ke Tabel
        </button>
        <button type="button" className={styles.primaryButton} onClick={() => void submit()} disabled={busy}>
          {busy ? "Menyimpan..." : "Simpan & Cocokkan Otomatis"}
        </button>
      </div>
    </div>
  );
}

function SessionDetailView({
  detail,
  canWrite,
  canFinalize,
  busy,
  onBack,
  onReload,
  onMatch,
  onUnmatch,
  onAdjust,
  onFinalize,
}: {
  detail: SessionDetail;
  canWrite: boolean;
  canFinalize: boolean;
  busy: string | null;
  onBack: () => void;
  onReload: () => void;
  onMatch: (idItem: number, jurnalDetailId: number) => void;
  onUnmatch: (idItem: number, status: "BELUM_COCOK" | "PERLU_PENYESUAIAN") => void;
  onAdjust: (item: SessionItem) => void;
  onFinalize: () => void;
}) {
  const [choice, setChoice] = useState<Record<number, string>>({});
  const isDraft = detail.status === "DRAFT";
  const editable = isDraft && canWrite;
  const allMatched = detail.items.every((i) => i.status_cocok === "COCOK");
  const balanced = Math.round(detail.selisih * 100) === 0;
  const ledgerById = new Map(detail.ledgerMutations.map((m) => [m.jurnal_detail_id, m]));
  const disabled = busy !== null;

  const selisihStyle = balanced
    ? { color: "var(--color-success, #15803d)" }
    : { color: "var(--color-danger, #b91c1c)" };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <div>
          <strong>
            Rekonsiliasi {detail.periode_awal} s.d. {detail.periode_akhir}
          </strong>{" "}
          <span className={`${styles.pill} ${statusPill(detail.status)}`}>{detail.status}</span>
          {detail.catatan && <div className={styles.cellNote}>{detail.catatan}</div>}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={styles.secondaryButton} onClick={onBack}>
            <ArrowLeft size={14} /> Daftar Sesi
          </button>
          <button type="button" className={styles.secondaryButton} onClick={onReload} disabled={disabled}>
            <RefreshCw size={14} /> Muat Ulang
          </button>
          {isDraft && (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={onFinalize}
              disabled={!canFinalize || !allMatched || !balanced || disabled}
              title={
                !canFinalize
                  ? "Hanya Manager Finance yang dapat memfinalisasi"
                  : !balanced
                    ? "Selisih harus Rp0"
                    : !allMatched
                      ? "Semua mutasi harus berstatus Cocok"
                      : undefined
              }
            >
              Finalisasi Rekonsiliasi
            </button>
          )}
        </div>
      </div>

      <div className={styles.statusTrioGrid}>
        <div className={styles.statusCard}>
          <span className={styles.statusCardLabel}>Saldo Rekening Koran</span>
          <strong>{formatCurrency(detail.saldo_rekening_koran)}</strong>
        </div>
        <div className={styles.statusCard}>
          <span className={styles.statusCardLabel}>Saldo Buku Besar (1101)</span>
          <strong>{formatCurrency(detail.saldo_buku_besar)}</strong>
        </div>
        <div className={styles.statusCard}>
          <span className={styles.statusCardLabel}>Selisih</span>
          <strong style={selisihStyle}>
            {balanced ? "Rp0 — Sesuai" : formatCurrency(detail.selisih)}
          </strong>
        </div>
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th scope="col" colSpan={6}>
                Mutasi Rekening Koran ({detail.jumlah_cocok}/{detail.jumlah_item} cocok)
              </th>
            </tr>
            <tr>
              <th scope="col">Tanggal</th>
              <th scope="col">Deskripsi</th>
              <th scope="col">Arah</th>
              <th scope="col" style={{ textAlign: "right" }}>Nominal</th>
              <th scope="col">Status</th>
              <th scope="col">Pencocokan</th>
            </tr>
          </thead>
          <tbody>
            {detail.items.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles.mutedDash}>
                  Sesi ini tidak memiliki mutasi rekening koran.
                </td>
              </tr>
            ) : (
              detail.items.map((item) => {
                const linked = item.jurnal_detail_id ? ledgerById.get(item.jurnal_detail_id) : undefined;
                const options = detail.ledgerMutations.filter(
                  (m) =>
                    m.matched_item_id === null &&
                    Math.round((item.arah === "MASUK" ? m.debit : m.kredit) * 100) === Math.round(item.nominal * 100),
                );
                return (
                  <tr key={item.id_item}>
                    <td>{item.tanggal}</td>
                    <td>
                      {item.deskripsi}
                      {item.referensi_bank && <div className={styles.cellNote}>Ref: {item.referensi_bank}</div>}
                    </td>
                    <td>{item.arah}</td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{formatCurrency(item.nominal)}</td>
                    <td>
                      <span className={`${styles.pill} ${statusPill(item.status_cocok)}`}>{STATUS_LABEL[item.status_cocok]}</span>
                    </td>
                    <td>
                      {item.status_cocok === "COCOK" ? (
                        <div style={{ display: "grid", gap: 4 }}>
                          <span className={styles.cellNote}>
                            {linked
                              ? `${linked.no_jurnal ?? "#"} · ${linked.tanggal_jurnal}${linked.jenis_sumber === "PENYESUAIAN_BANK" ? " · penyesuaian" : ""}`
                              : `Baris jurnal #${item.jurnal_detail_id}`}
                          </span>
                          {editable && linked?.jenis_sumber !== "PENYESUAIAN_BANK" && (
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              disabled={disabled}
                              onClick={() => onUnmatch(item.id_item, "BELUM_COCOK")}
                            >
                              Lepas
                            </button>
                          )}
                        </div>
                      ) : editable ? (
                        <div style={{ display: "grid", gap: 6 }}>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <select
                              aria-label={`Pilih baris buku besar untuk ${item.deskripsi}`}
                              value={choice[item.id_item] ?? ""}
                              onChange={(e) => setChoice((prev) => ({ ...prev, [item.id_item]: e.target.value }))}
                            >
                              <option value="">
                                {options.length ? "Pilih baris buku besar 1101" : "Tidak ada baris dengan nominal sama"}
                              </option>
                              {options.map((m) => (
                                <option key={m.jurnal_detail_id} value={m.jurnal_detail_id}>
                                  {m.tanggal_jurnal} · {m.no_jurnal ?? `#${m.jurnal_detail_id}`} · {formatCurrency(m.debit || m.kredit)}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className={styles.secondaryButton}
                              disabled={disabled || !choice[item.id_item]}
                              onClick={() => onMatch(item.id_item, Number(choice[item.id_item]))}
                            >
                              Cocokkan
                            </button>
                          </div>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            {item.status_cocok === "BELUM_COCOK" ? (
                              <button
                                type="button"
                                className={styles.secondaryButton}
                                disabled={disabled}
                                onClick={() => onUnmatch(item.id_item, "PERLU_PENYESUAIAN")}
                              >
                                Tandai Perlu Penyesuaian
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.secondaryButton}
                                disabled={disabled}
                                onClick={() => onUnmatch(item.id_item, "BELUM_COCOK")}
                              >
                                Batalkan Tanda
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.primaryButton}
                              disabled={disabled}
                              onClick={() => onAdjust(item)}
                              title={item.arah === "KELUAR" ? "Dr 5106 / Cr 1101" : "Dr 1101 / Cr 4201"}
                            >
                              Catat Penyesuaian Bank
                            </button>
                          </div>
                        </div>
                      ) : (
                        <span className={styles.mutedDash}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th scope="col" colSpan={6}>
                Mutasi Buku Besar 1101 Kas/Bank pada Periode
              </th>
            </tr>
            <tr>
              <th scope="col">Tanggal</th>
              <th scope="col">No. Jurnal</th>
              <th scope="col">Deskripsi</th>
              <th scope="col" style={{ textAlign: "right" }}>Debit</th>
              <th scope="col" style={{ textAlign: "right" }}>Kredit</th>
              <th scope="col">Pencocokan</th>
            </tr>
          </thead>
          <tbody>
            {detail.ledgerMutations.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles.mutedDash}>
                  Tidak ada mutasi 1101 yang diposting pada periode ini.
                </td>
              </tr>
            ) : (
              detail.ledgerMutations.map((m) => {
                const inSession = m.matched_rekonsiliasi_id === detail.id_rekonsiliasi;
                return (
                  <tr key={m.jurnal_detail_id}>
                    <td>{m.tanggal_jurnal}</td>
                    <td>{m.no_jurnal ?? `#${m.jurnal_detail_id}`}</td>
                    <td>
                      {m.deskripsi ?? "—"}
                      {m.jenis_sumber && <div className={styles.cellNote}>{m.jenis_sumber}</div>}
                    </td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{m.debit ? formatCurrency(m.debit) : "—"}</td>
                    <td className={styles.tabular} style={{ textAlign: "right" }}>{m.kredit ? formatCurrency(m.kredit) : "—"}</td>
                    <td>
                      <span
                        className={`${styles.pill} ${m.matched_item_id === null ? styles.pillWarning : styles.pillSuccess}`}
                      >
                        {m.matched_item_id === null
                          ? "Belum tercocok"
                          : inSession
                            ? "Tercocok"
                            : `Tercocok di sesi #${m.matched_rekonsiliasi_id}`}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
