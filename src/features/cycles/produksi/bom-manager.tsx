"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "./produksi.module.css";

export type BahanMaster = {
  bahan_id: number;
  kode_bahan: string;
  nama_bahan: string;
  satuan: string;
  stok_saat_ini?: number | null;
};

type ProductMaster = {
  product_id: number;
  sku: string;
  product_name: string;
};

type BomRow = {
  id_bom: string;
  versi: string;
  status_bom: string;
  products?: { product_name?: string; sku?: string } | null;
  detail_bom?: {
    id_detail_bom: number;
    jumlah_kebutuhan: number | string;
    satuan: string;
    bahan?: { kode_bahan?: string; nama_bahan?: string } | null;
  }[];
};

/** Satuan yang dapat dipilih untuk rincian bahan BOM dan FPBB. */
export const MATERIAL_UNITS = ["L", "kg", "pcs", "liter", "karton", "batang"] as const;

type DetailDraft = { id_bahan: string; jumlah_kebutuhan: string; satuan: string };

const EMPTY_DETAIL: DetailDraft = { id_bahan: "", jumlah_kebutuhan: "", satuan: "kg" };

async function readJson(response: Response) {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function useBahanMaster() {
  const [bahan, setBahan] = useState<BahanMaster[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/backend/produksi/bahan", {
          credentials: "same-origin",
          cache: "no-store",
        });
        const result = await readJson(response);
        if (!response.ok) {
          throw new Error(String(result.message ?? "Gagal memuat master bahan."));
        }
        if (!cancelled && Array.isArray(result.data)) {
          setBahan(result.data as BahanMaster[]);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Gagal memuat master bahan.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return { bahan, error };
}

/**
 * Daftar dan pembuatan BOM (Bill of Material) baru oleh PPIC.
 */
export function BomManager({
  canManage,
  bahan,
  onCreated,
}: {
  canManage: boolean;
  bahan: BahanMaster[];
  onCreated: () => void;
}) {
  const [boms, setBoms] = useState<BomRow[]>([]);
  const [products, setProducts] = useState<ProductMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [form, setForm] = useState({
    id_products: "",
    versi: "v1",
    details: [{ ...EMPTY_DETAIL }],
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [bomResponse, productResponse] = await Promise.all([
        fetch("/api/backend/produksi/bom", { credentials: "same-origin", cache: "no-store" }),
        fetch("/api/backend/produksi/products", { credentials: "same-origin", cache: "no-store" }),
      ]);
      const bomResult = await readJson(bomResponse);
      const productResult = await readJson(productResponse);
      if (!bomResponse.ok) throw new Error(String(bomResult.message ?? "Gagal memuat BOM."));
      setBoms(Array.isArray(bomResult.data) ? (bomResult.data as BomRow[]) : []);
      setProducts(Array.isArray(productResult.data) ? (productResult.data as ProductMaster[]) : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat BOM.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async data fetch updates view state
    void load();
  }, [load]);

  function suggestVersion(productId: string) {
    const product = products.find((item) => String(item.product_id) === productId);
    if (!product) return "v1";
    const code = product.sku.replace(/^PRD-/i, "").toUpperCase();
    const versions = boms
      .filter((bom) => bom.id_bom.startsWith(`BOM-${code}-v`))
      .map((bom) => Number(bom.id_bom.split("-v").pop()))
      .filter((value) => Number.isFinite(value));
    return `v${versions.length > 0 ? Math.max(...versions) + 1 : 1}`;
  }

  function updateDetail(index: number, patch: Partial<DetailDraft>) {
    setForm((current) => ({
      ...current,
      details: current.details.map((detail, i) => (i === index ? { ...detail, ...patch } : detail)),
    }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError("");
    const details = form.details.map((detail) => ({
      id_bahan: Number(detail.id_bahan),
      jumlah_kebutuhan: Number(detail.jumlah_kebutuhan),
      satuan: detail.satuan,
    }));
    if (!form.id_products) {
      setSubmitError("Pilih produk untuk BOM ini.");
      return;
    }
    if (
      details.some(
        (detail) =>
          !Number.isInteger(detail.id_bahan) ||
          detail.id_bahan <= 0 ||
          !Number.isFinite(detail.jumlah_kebutuhan) ||
          detail.jumlah_kebutuhan <= 0,
      )
    ) {
      setSubmitError("Pilih bahan dan isi kebutuhan lebih dari 0 untuk setiap baris.");
      return;
    }
    if (new Set(details.map((detail) => detail.id_bahan)).size !== details.length) {
      setSubmitError("Bahan yang sama tidak boleh dipilih dua kali.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/backend/produksi/bom", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id_products: Number(form.id_products),
          versi: form.versi.trim(),
          details,
        }),
      });
      const result = await readJson(response);
      if (!response.ok) throw new Error(String(result.message ?? "Gagal membuat BOM."));
      const created = result.data as { id_bom?: string } | undefined;
      window.alert(`BOM ${created?.id_bom ?? ""} berhasil dibuat dan siap dipakai di Rencana Produksi.`);
      setForm({ id_products: "", versi: "v1", details: [{ ...EMPTY_DETAIL }] });
      setFormOpen(false);
      await load();
      onCreated();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Gagal membuat BOM.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className={styles.card} style={{ marginTop: 16 }}>
      <div className={styles.cardHeader}>
        <div className={styles.cardTitleGroup}>
          <h2 className={styles.cardTitle}>Bill of Material (BOM)</h2>
          <span className={styles.unitBadge}>{boms.length} BOM</span>
        </div>
        {canManage && (
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => {
              setSubmitError("");
              setFormOpen((open) => !open);
            }}
          >
            {formOpen ? "Tutup Form" : "Tambah BOM Baru"}
          </button>
        )}
      </div>

      {formOpen && canManage && (
        <form className={styles.orderBahanSection} onSubmit={submit}>
          <div className={styles.orderBahanFormCard}>
            <div className={styles.orderBahanFormGrid}>
              <label className={styles.orderBahanField}>
                Produk
                <select
                  required
                  value={form.id_products}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      id_products: event.target.value,
                      versi: suggestVersion(event.target.value),
                    }))
                  }
                >
                  <option value="">Pilih produk</option>
                  {products.map((product) => (
                    <option key={product.product_id} value={product.product_id}>
                      {product.sku} · {product.product_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.orderBahanField}>
                Versi BOM
                <input
                  required
                  value={form.versi}
                  onChange={(event) => setForm((current) => ({ ...current, versi: event.target.value }))}
                  placeholder="Contoh: v2"
                />
              </label>
            </div>
            <div className={styles.orderBahanDetailHeader}>
              <strong>Rincian Bahan per 1 unit produk</strong>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() =>
                  setForm((current) => ({ ...current, details: [...current.details, { ...EMPTY_DETAIL }] }))
                }
              >
                Tambah Bahan
              </button>
            </div>
            <div className={styles.orderBahanDetailList}>
              {form.details.map((detail, index) => (
                <div className={styles.orderBahanDetailRow} key={`bom-detail-${index}`}>
                  <label className={styles.orderBahanField}>
                    Bahan (kode MRP)
                    <select
                      required
                      value={detail.id_bahan}
                      onChange={(event) => {
                        const material = bahan.find((item) => String(item.bahan_id) === event.target.value);
                        updateDetail(index, {
                          id_bahan: event.target.value,
                          satuan: material?.satuan ?? detail.satuan,
                        });
                      }}
                    >
                      <option value="">Pilih bahan</option>
                      {bahan.map((material) => (
                        <option key={material.bahan_id} value={material.bahan_id}>
                          {material.kode_bahan} · {material.nama_bahan}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.orderBahanField}>
                    Kebutuhan
                    <input
                      type="number"
                      min="0.0001"
                      step="any"
                      required
                      value={detail.jumlah_kebutuhan}
                      onChange={(event) => updateDetail(index, { jumlah_kebutuhan: event.target.value })}
                      placeholder="0"
                    />
                  </label>
                  <label className={styles.orderBahanField}>
                    Satuan
                    <select value={detail.satuan} onChange={(event) => updateDetail(index, { satuan: event.target.value })}>
                      {MATERIAL_UNITS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    disabled={form.details.length === 1}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        details: current.details.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    Hapus
                  </button>
                </div>
              ))}
            </div>
            {submitError && (
              <p className={styles.orderBahanError} role="alert">
                {submitError}
              </p>
            )}
            <div className={styles.drawerActions}>
              <button type="button" className={styles.secondaryButton} onClick={() => setFormOpen(false)}>
                Batal
              </button>
              <button type="submit" className={styles.primaryButton} disabled={submitting}>
                {submitting ? "Menyimpan..." : "Simpan BOM"}
              </button>
            </div>
          </div>
        </form>
      )}

      {error && (
        <p className={styles.orderBahanError} role="alert">
          {error}
        </p>
      )}
      <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Daftar Bill of Material">
        <table>
          <thead>
            <tr>
              <th scope="col">Kode BOM</th>
              <th scope="col">Produk</th>
              <th scope="col">Versi</th>
              <th scope="col">Rincian Bahan per Unit</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className={styles.emptyRow}>
                  Memuat BOM...
                </td>
              </tr>
            ) : boms.length === 0 ? (
              <tr>
                <td colSpan={5} className={styles.emptyRow}>
                  Belum ada BOM.
                </td>
              </tr>
            ) : (
              boms.map((bom) => (
                <tr key={bom.id_bom}>
                  <td className={styles.tabular}>
                    <strong>{bom.id_bom}</strong>
                  </td>
                  <td>{bom.products?.product_name ?? "-"}</td>
                  <td>{bom.versi}</td>
                  <td>
                    {(bom.detail_bom ?? []).map((detail) => (
                      <span key={detail.id_detail_bom} className={styles.cellSub}>
                        {detail.bahan?.kode_bahan ?? "-"} · {detail.bahan?.nama_bahan ?? "-"}:{" "}
                        {Number(detail.jumlah_kebutuhan).toLocaleString("id-ID")} {detail.satuan}
                      </span>
                    ))}
                  </td>
                  <td>{bom.status_bom}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
