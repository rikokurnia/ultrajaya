"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { Button, DataTable, Field, Input, Select, StatusBadge } from "@/components/ui";
import { ConfirmDialog, DetailDrawer } from "@/components/ui/overlays";
import foundationStyles from "@/components/foundation.module.css";
import { canDuty } from "@/lib/auth/permissions";
import type { User } from "@/shared/contracts/auth";
import { formatDate } from "@/shared/format";

import {
  createJurnalProduksi,
  getJurnalProduksiById,
  JurnalProduksiApiError,
  listJurnalProduksi,
  postJurnalProduksi,
  updateJurnalProduksi,
  type JurnalProduksiCreateInput,
  type JurnalProduksiDetail,
  type JurnalProduksiRecord,
} from "./jurnal-produksi-api";

type JurnalRow = {
  jurnal: JurnalProduksiRecord;
  details: JurnalProduksiDetail[];
  totalDebit: bigint;
  totalKredit: bigint;
};

function toCents(value: number | string | null): bigint {
  if (value === null) {
    throw new Error("Nominal debit/kredit tidak tersedia pada detail jurnal.");
  }

  const raw = String(value).trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw);
  if (!match) {
    throw new Error("Nominal jurnal memiliki format yang tidak valid.");
  }

  return (
    BigInt(match[1]) * BigInt(100) +
    BigInt((match[2] ?? "").padEnd(2, "0"))
  );
}

function formatCents(value: bigint): string {
  const hundred = BigInt(100);
  const rupiah = new Intl.NumberFormat("id-ID").format(value / hundred);
  const cents = String(value % hundred).padStart(2, "0");

  return `Rp${rupiah},${cents}`;
}

function sourceLabel(source: string | null, sourceId: number | null): string {
  const labels: Record<string, string> = {
    PRODUKSI_PEMAKAIAN_BAHAN: "Pemakaian bahan",
    PRODUKSI_TKL: "Tenaga kerja langsung",
    PRODUKSI_BOP: "Biaya overhead produksi",
    PRODUKSI_PENYELESAIAN: "Penyelesaian produksi",
    PRODUKSI_KERUGIAN_ABNORMAL: "Kerugian abnormal",
  };
  const description = source
    ? labels[source] ?? source
    : "Sumber tidak tersedia";

  return sourceId === null
    ? description
    : `${description} · ID ${sourceId}`;
}

function statusTone(status: JurnalProduksiRecord["status"]) {
  if (status === "Diposting") return "success" as const;
  if (status === "Draft") return "warning" as const;
  return "neutral" as const;
}

function errorText(error: unknown): string {
  if (error instanceof JurnalProduksiApiError) {
    return `HTTP ${error.status}: ${error.message}`;
  }

  return error instanceof Error
    ? error.message
    : "Terjadi kesalahan saat memuat jurnal produksi.";
}

function JournalDetail({
  row,
}: {
  row: JurnalRow;
}) {
  const { jurnal, details, totalDebit, totalKredit } = row;

  return (
    <DetailDrawer
      trigger={<Button variant="secondary">Detail</Button>}
      title={jurnal.no_jurnal ?? `Jurnal #${jurnal.jurnal_id}`}
      description="Rincian jurnal produksi dari backend."
    >
      <dl>
        <dt>Tanggal jurnal</dt>
        <dd>{jurnal.tanggal_jurnal ? formatDate(jurnal.tanggal_jurnal) : "—"}</dd>
        <dt>Deskripsi</dt>
        <dd>{jurnal.deskripsi || "—"}</dd>
        <dt>Sumber transaksi</dt>
        <dd>{sourceLabel(jurnal.jenis_sumber, jurnal.sumber_id)}</dd>
        <dt>Status</dt>
        <dd>
          <StatusBadge
            status={jurnal.status ?? "Tidak diketahui"}
            tone={statusTone(jurnal.status)}
          />
        </dd>
        <dt>Diposting oleh</dt>
        <dd>{jurnal.diposting_oleh ?? "—"}</dd>
        <dt>Tanggal posting</dt>
        <dd>
          {jurnal.tanggal_posting ? formatDate(jurnal.tanggal_posting) : "—"}
        </dd>
      </dl>

      <div className={foundationStyles.reportTable}>
        <table>
          <thead>
            <tr>
              <th scope="col">Akun ID</th>
              <th scope="col">Debit</th>
              <th scope="col">Kredit</th>
            </tr>
          </thead>
          <tbody>
            {details.map((detail) => (
              <tr key={detail.jurnal_detail_id}>
                <td>{detail.akun_id}</td>
                <td>{formatCents(toCents(detail.debit))}</td>
                <td>{formatCents(toCents(detail.kredit))}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Total</th>
              <td>{formatCents(totalDebit)}</td>
              <td>{formatCents(totalKredit)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </DetailDrawer>
  );
}

function JournalForm({
  row,
  onSaved,
}: {
  row?: JurnalRow;
  onSaved: () => void;
}) {
  const [tanggalJurnal, setTanggalJurnal] = useState(
    row?.jurnal.tanggal_jurnal ?? "",
  );
  const [deskripsi, setDeskripsi] = useState(row?.jurnal.deskripsi ?? "");
  const [jenisSumber, setJenisSumber] =
    useState<JurnalProduksiCreateInput["jenis_sumber"]>(
      row?.jurnal.jenis_sumber === "PRODUKSI_PEMAKAIAN_BAHAN" ||
        row?.jurnal.jenis_sumber === "PRODUKSI_TKL" ||
        row?.jurnal.jenis_sumber === "PRODUKSI_BOP" ||
        row?.jurnal.jenis_sumber === "PRODUKSI_PENYELESAIAN" ||
        row?.jurnal.jenis_sumber === "PRODUKSI_KERUGIAN_ABNORMAL"
        ? row.jurnal.jenis_sumber
        : "PRODUKSI_PEMAKAIAN_BAHAN",
    );
  const [sumberId, setSumberId] = useState(
    row?.jurnal.sumber_id ? String(row.jurnal.sumber_id) : "",
  );
  const [details, setDetails] = useState<
    Array<{ akunId: string; debit: string; kredit: string }>
  >(
    row
      ? row.details.map((detail) => ({
          akunId: String(detail.akun_id),
          debit:
            detail.debit === null ? "" : String(detail.debit),
          kredit:
            detail.kredit === null ? "" : String(detail.kredit),
        }))
      : [
          { akunId: "", debit: "", kredit: "" },
          { akunId: "", debit: "", kredit: "" },
        ],
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);

    try {
      const input: JurnalProduksiCreateInput = {
        tanggal_jurnal: tanggalJurnal,
        deskripsi,
        jenis_sumber: jenisSumber,
        sumber_id: Number(sumberId),
        details: details.map((detail) => ({
          akun_id: Number(detail.akunId),
          debit: detail.debit || "0.00",
          kredit: detail.kredit || "0.00",
        })),
      };

      if (row) {
        await updateJurnalProduksi(row.jurnal.jurnal_id, input);
      } else {
        await createJurnalProduksi(input);
      }

      onSaved();
    } catch (saveError) {
      setFormError(errorText(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <DetailDrawer
      trigger={
        <Button variant={row ? "secondary" : "primary"} disabled={saving}>
          {row ? "Ubah" : "Buat jurnal"}
        </Button>
      }
      title={row ? "Ubah Draft Jurnal Produksi" : "Buat Draft Jurnal Produksi"}
      description={
        row
          ? "Perbarui hanya jurnal produksi berstatus Draft."
          : "Buat draft jurnal produksi baru."
      }
    >
      <form onSubmit={handleSubmit}>
        {formError ? (
          <p role="alert" className="field-error">
            {formError}
          </p>
        ) : null}
        <Field id={`tanggal-jurnal-${row?.jurnal.jurnal_id ?? "baru"}`} label="Tanggal jurnal">
          <Input
            id={`tanggal-jurnal-${row?.jurnal.jurnal_id ?? "baru"}`}
            type="date"
            required
            value={tanggalJurnal}
            onChange={(event) => setTanggalJurnal(event.target.value)}
          />
        </Field>
        <Field id={`deskripsi-jurnal-${row?.jurnal.jurnal_id ?? "baru"}`} label="Deskripsi">
          <Input
            id={`deskripsi-jurnal-${row?.jurnal.jurnal_id ?? "baru"}`}
            required
            maxLength={500}
            value={deskripsi}
            onChange={(event) => setDeskripsi(event.target.value)}
          />
        </Field>
        <Field id={`jenis-sumber-${row?.jurnal.jurnal_id ?? "baru"}`} label="Jenis sumber">
          <Select
            id={`jenis-sumber-${row?.jurnal.jurnal_id ?? "baru"}`}
            value={jenisSumber}
            onChange={(event) =>
              setJenisSumber(
                event.target.value as JurnalProduksiCreateInput["jenis_sumber"],
              )
            }
          >
            <option value="PRODUKSI_PEMAKAIAN_BAHAN">Pemakaian bahan</option>
            <option value="PRODUKSI_TKL">Tenaga kerja langsung</option>
            <option value="PRODUKSI_BOP">Biaya overhead produksi</option>
            <option value="PRODUKSI_PENYELESAIAN">Penyelesaian produksi</option>
            <option value="PRODUKSI_KERUGIAN_ABNORMAL">Kerugian abnormal</option>
          </Select>
        </Field>
        <Field id={`sumber-id-${row?.jurnal.jurnal_id ?? "baru"}`} label="ID sumber transaksi">
          <Input
            id={`sumber-id-${row?.jurnal.jurnal_id ?? "baru"}`}
            type="number"
            min={1}
            step={1}
            required
            value={sumberId}
            onChange={(event) => setSumberId(event.target.value)}
          />
        </Field>

        <h3>Detail jurnal</h3>
        {details.map((detail, index) => (
          <div key={index} className={foundationStyles.reportToolbar}>
            <Field id={`akun-${row?.jurnal.jurnal_id ?? "baru"}-${index}`} label="Akun ID">
              <Input
                id={`akun-${row?.jurnal.jurnal_id ?? "baru"}-${index}`}
                type="number"
                min={1}
                step={1}
                required
                value={detail.akunId}
                onChange={(event) =>
                  setDetails((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index
                        ? { ...item, akunId: event.target.value }
                        : item,
                    ),
                  )
                }
              />
            </Field>
            <Field id={`debit-${row?.jurnal.jurnal_id ?? "baru"}-${index}`} label="Debit">
              <Input
                id={`debit-${row?.jurnal.jurnal_id ?? "baru"}-${index}`}
                type="number"
                min={0}
                step="0.01"
                value={detail.debit}
                onChange={(event) =>
                  setDetails((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index
                        ? { ...item, debit: event.target.value }
                        : item,
                    ),
                  )
                }
              />
            </Field>
            <Field id={`kredit-${row?.jurnal.jurnal_id ?? "baru"}-${index}`} label="Kredit">
              <Input
                id={`kredit-${row?.jurnal.jurnal_id ?? "baru"}-${index}`}
                type="number"
                min={0}
                step="0.01"
                value={detail.kredit}
                onChange={(event) =>
                  setDetails((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index
                        ? { ...item, kredit: event.target.value }
                        : item,
                    ),
                  )
                }
              />
            </Field>
          </div>
        ))}

        <div className={foundationStyles.reportToolbar}>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setDetails((current) => [
                ...current,
                { akunId: "", debit: "", kredit: "" },
              ])
            }
          >
            Tambah detail
          </Button>
          {details.length > 2 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                setDetails((current) => current.slice(0, -1))
              }
            >
              Hapus detail terakhir
            </Button>
          ) : null}
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Menyimpan…" : row ? "Simpan perubahan" : "Buat draft"}
          </Button>
        </div>
      </form>
    </DetailDrawer>
  );
}

export function JurnalProduksiReport({ user }: { user: User }) {
  const [status, setStatus] = useState<"" | "Draft" | "Diposting">("");
  const [tanggalMulai, setTanggalMulai] = useState("");
  const [tanggalAkhir, setTanggalAkhir] = useState("");
  const [pageCursors, setPageCursors] = useState<Array<number | undefined>>([
    undefined,
  ]);
  const [rows, setRows] = useState<JurnalRow[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const currentCursor = pageCursors[pageCursors.length - 1];
  const canPost = canDuty(user, "produksi", "journals:post");
  const canWrite = canDuty(user, "produksi", "journals:write");

  useEffect(() => {
    let active = true;

    async function loadPage() {
      setLoading(true);
      setError(null);

      try {
        const page = await listJurnalProduksi({
          status: status || undefined,
          tanggal_mulai: tanggalMulai || undefined,
          tanggal_akhir: tanggalAkhir || undefined,
          cursor: currentCursor,
        });

        const detailRecords = await Promise.all(
          page.items.map((item) => getJurnalProduksiById(item.jurnal_id)),
        );

        const pageRows = page.items.map((jurnal, index): JurnalRow => {
          const detailRecord = detailRecords[index];
          const details = detailRecord.details;

          return {
            jurnal,
            details,
            totalDebit: details.reduce(
              (sum, detail) => sum + toCents(detail.debit),
              BigInt(0),
            ),
            totalKredit: details.reduce(
              (sum, detail) => sum + toCents(detail.kredit),
              BigInt(0),
            ),
          };
        });

        if (!active) return;
        setRows(pageRows);
        setTotalRecords(page.total);
        setNextCursor(page.nextCursor);
      } catch (loadError) {
        if (!active) return;
        setRows([]);
        setError(errorText(loadError));
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadPage();
    return () => {
      active = false;
    };
  }, [currentCursor, reloadKey, status, tanggalAkhir, tanggalMulai]);

  function resetPagination() {
    setPageCursors([undefined]);
  }

  async function handlePost(jurnalId: number) {
    setActionError(null);

    try {
      await postJurnalProduksi(jurnalId);
      setReloadKey((key) => key + 1);
    } catch (postError) {
      setActionError(errorText(postError));
    }
  }

  const columns = [
    {
      key: "number",
      label: "No. Jurnal / ID",
      render: (row: JurnalRow) =>
        row.jurnal.no_jurnal ?? `#${row.jurnal.jurnal_id}`,
    },
    {
      key: "date",
      label: "Tanggal",
      render: (row: JurnalRow) =>
        row.jurnal.tanggal_jurnal
          ? formatDate(row.jurnal.tanggal_jurnal)
          : "—",
    },
    {
      key: "description",
      label: "Deskripsi",
      render: (row: JurnalRow) => row.jurnal.deskripsi || "—",
    },
    {
      key: "source",
      label: "Sumber",
      render: (row: JurnalRow) =>
        sourceLabel(row.jurnal.jenis_sumber, row.jurnal.sumber_id),
    },
    {
      key: "debit",
      label: "Total debit",
      render: (row: JurnalRow) => formatCents(row.totalDebit),
    },
    {
      key: "credit",
      label: "Total kredit",
      render: (row: JurnalRow) => formatCents(row.totalKredit),
    },
    {
      key: "status",
      label: "Status",
      render: (row: JurnalRow) => (
        <StatusBadge
          status={row.jurnal.status ?? "Tidak diketahui"}
          tone={statusTone(row.jurnal.status)}
        />
      ),
    },
    {
      key: "actions",
      label: "Aksi",
      render: (row: JurnalRow) => (
        <div>
          <JournalDetail row={row} />
          {canWrite && row.jurnal.status === "Draft" ? (
            <JournalForm
              row={row}
              onSaved={() => setReloadKey((key) => key + 1)}
            />
          ) : null}
          {canPost && row.jurnal.status === "Draft" ? (
            <ConfirmDialog
              trigger={
                <Button variant="primary">Posting</Button>
              }
              title="Posting jurnal produksi?"
              description={`Jurnal ${row.jurnal.no_jurnal ?? `#${row.jurnal.jurnal_id}`} akan dikirim untuk diposting. Proses dan validasi tetap dilakukan backend.`}
              onConfirm={() => handlePost(row.jurnal.jurnal_id)}
            />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <section>
      <header className={foundationStyles.banner}>
        <h1>Laporan Jurnal</h1>
      </header>

      <p>
        <Link href="/reports">Laporan</Link> / Laporan Jurnal / Jurnal Produksi
      </p>

      <section className={foundationStyles.reportDetail}>
        <div className={foundationStyles.reportDetailHeader}>
          <h2>Jurnal Produksi</h2>
          {canWrite ? (
            <JournalForm
              onSaved={() => setReloadKey((key) => key + 1)}
            />
          ) : null}
        </div>

        <div className={foundationStyles.reportToolbar}>
          <Field
            id="jurnal-tanggal-mulai"
            label="Tanggal mulai"
          >
            <Input
              id="jurnal-tanggal-mulai"
              type="date"
              value={tanggalMulai}
              onChange={(event) => {
                setTanggalMulai(event.target.value);
                resetPagination();
              }}
            />
          </Field>
          <Field
            id="jurnal-tanggal-akhir"
            label="Tanggal akhir"
          >
            <Input
              id="jurnal-tanggal-akhir"
              type="date"
              value={tanggalAkhir}
              onChange={(event) => {
                setTanggalAkhir(event.target.value);
                resetPagination();
              }}
            />
          </Field>
          <Field id="jurnal-status" label="Status">
            <Select
              id="jurnal-status"
              value={status}
              onChange={(event) => {
                const value = event.target.value;
                setStatus(
                  value === "Draft" || value === "Diposting" ? value : "",
                );
                resetPagination();
              }}
            >
              <option value="">Semua status</option>
              <option value="Draft">Draft</option>
              <option value="Diposting">Diposting</option>
            </Select>
          </Field>
        </div>

        {actionError ? (
          <p role="alert" className="field-error">
            Posting gagal: {actionError}
          </p>
        ) : null}

        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(row) => String(row.jurnal.jurnal_id)}
          state={loading ? "loading" : error ? "error" : "ready"}
          error={error ?? undefined}
          retry={
            <Button
              type="button"
              variant="secondary"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              Coba lagi
            </Button>
          }
          empty="Belum ada jurnal produksi yang sesuai filter."
        />

        {!loading && !error ? (
          <div className={foundationStyles.reportToolbar}>
            <p className={foundationStyles.reportFoot}>
              Menampilkan {rows.length} dari {totalRecords} jurnal produksi.
            </p>
            <Button
              type="button"
              variant="secondary"
              disabled={pageCursors.length <= 1}
              onClick={() =>
                setPageCursors((cursors) => cursors.slice(0, -1))
              }
            >
              Sebelumnya
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={nextCursor === null}
              onClick={() => {
                if (nextCursor !== null) {
                  setPageCursors((cursors) => [...cursors, nextCursor]);
                }
              }}
            >
              Berikutnya
            </Button>
          </div>
        ) : null}
      </section>
    </section>
  );
}
