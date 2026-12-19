"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { User } from "@/shared/contracts/auth";
import { can } from "@/lib/auth/permissions";
import {
  formatRupiahCompact,
  formatRupiahFull,
  type CustomerRecord,
  type InvoiceRecord,
  type OrderStatus,
  type PendapatanTab,
  type QueueTask,
  type SalesOrderItem,
} from "./data";
import {
  mapReceiptsToInstallmentHistory,
  pendapatanApi,
  type InstallmentHistoryItem,
  type RevenueProductOption,
  type RevenueWarehouseOption,
} from "./pendapatan-api";
import styles from "./pendapatan.module.css";

function DrawerShell({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="drawer"
          style={{ overscrollBehavior: "contain" }}
        >
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          <Dialog.Close
            className="icon-button drawer-close"
            aria-label="Tutup panel"
          >
            <X size={20} />
          </Dialog.Close>
          <div className="drawer-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function OrderStatusPill({ status }: { status: OrderStatus }) {
  const cls =
    status === "Menunggu verifikasi"
      ? styles.pillInfo
      : status === "Perlu cek stok"
        ? styles.pillWarning
        : status === "Siap dikirim"
          ? styles.pillSuccess
          : styles.pillNeutral;
  return <span className={`${styles.pill} ${cls}`}>{status}</span>;
}

export function InvoiceStatusPill({
  status,
}: {
  status: InvoiceRecord["status"];
}) {
  const cls =
    status === "Perlu pencocokan"
      ? styles.pillWarning
      : status === "Menunggu pembayaran"
        ? styles.pillInfo
        : status === "Lewat jatuh tempo"
          ? styles.pillDanger
          : styles.pillSuccess;
  return <span className={`${styles.pill} ${cls}`}>{status}</span>;
}

export function TaskStatusPill({ status }: { status: QueueTask["status"] }) {
  const cls =
    status === "Sedang berjalan"
      ? styles.pillInfo
      : status === "Perlu ditinjau"
        ? styles.pillWarning
        : styles.pillNeutral;
  return <span className={`${styles.pill} ${cls}`}>{status}</span>;
}

export function CreateOrderDrawer({
  open,
  onOpenChange,
  user,
  customers,
  products,
  warehouses,
  onCreateOrder,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: User;
  customers: CustomerRecord[];
  products: RevenueProductOption[];
  warehouses: RevenueWarehouseOption[];
  onCreateOrder: (input: {
    customerId: string;
    productId: number;
    quantity: number;
    unitPrice: number;
    warehouseId: string;
    warehouseName: string;
    paymentMethod: "KREDIT" | "TUNAI";
  }) => Promise<void>;
}) {
  const canCreate = can(user, "sales_orders:write");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [productId, setProductId] = useState<number>(products[0]?.id ?? 1);
  const [quantityInput, setQuantityInput] = useState("10");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [paymentMethod, setPaymentMethod] = useState<"KREDIT" | "TUNAI">(
    "KREDIT",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCustomerId =
    customerId && customers.some((c) => c.id === customerId)
      ? customerId
      : (customers[0]?.id ?? "");

  const selectedProduct =
    products.find((p) => p.id === productId) ?? products[0] ?? null;
  const effectiveProductId = selectedProduct?.id ?? 0;
  const lockedUnit = selectedProduct?.unit ?? "karton";
  const lockedUnitPrice = selectedProduct?.unitPrice ?? 0;

  const selectedWarehouse =
    warehouses.find((w) => w.id === warehouseId) ?? warehouses[0] ?? null;

  const parsedQty = Number(quantityInput.replaceAll(/[^0-9]/g, ""));
  const validQty =
    Number.isSafeInteger(parsedQty) && parsedQty > 0 ? parsedQty : 0;
  const calculatedOrderValue = validQty * lockedUnitPrice;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate || submitting) return;
    if (!selectedCustomerId) {
      setError("Pilih pelanggan terlebih dahulu.");
      return;
    }
    if (!selectedProduct || effectiveProductId <= 0 || lockedUnitPrice <= 0) {
      setError("Pilih produk katalog terlebih dahulu.");
      return;
    }
    if (validQty <= 0) {
      setError("Masukkan kuantitas pesanan yang valid.");
      return;
    }
    if (!selectedWarehouse) {
      setError("Pilih gudang asal terlebih dahulu.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onCreateOrder({
        customerId: selectedCustomerId,
        productId: effectiveProductId,
        quantity: validQty,
        unitPrice: lockedUnitPrice,
        warehouseId: selectedWarehouse.id,
        warehouseName: selectedWarehouse.name,
        paymentMethod,
      });
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal membuat Sales Order.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DrawerShell
      open={open}
      onOpenChange={onOpenChange}
      title="Buat Sales Order"
      description="Formulir entri pesanan penjualan baru pada siklus Pendapatan."
    >
      <div className={styles.drawerStack}>
        {!canCreate && (
          <div className={styles.drawerNotice} role="status">
            Peran Anda saat ini bersifat hanya-baca untuk transaksi bisnis.
            Pembuatan Sales Order hanya diotorisasi untuk peran{" "}
            <strong>Sales Admin</strong>.
          </div>
        )}
        <form onSubmit={handleSubmit} className={styles.drawerForm}>
          <label>
            Pelanggan
            <select
              value={selectedCustomerId}
              onChange={(e) => setCustomerId(e.target.value)}
              disabled={!canCreate || submitting || customers.length === 0}
            >
              {customers.length === 0 ? (
                <option value="">Memuat daftar pelanggan...</option>
              ) : (
                customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))
              )}
            </select>
          </label>
          <label>
            Produk
            <select
              value={effectiveProductId}
              onChange={(e) => setProductId(Number(e.target.value))}
              disabled={!canCreate || submitting || products.length === 0}
            >
              {products.length === 0 ? (
                <option value={0}>Memuat daftar produk...</option>
              ) : (
                products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))
              )}
            </select>
          </label>
          <div className={styles.metaGrid}>
            <label>
              Satuan (Terkunci)
              <input type="text" value={lockedUnit} readOnly tabIndex={-1} />
            </label>
            <label>
              Harga Satuan (Terkunci)
              <input
                type="text"
                value={
                  selectedProduct
                    ? `${formatRupiahFull(lockedUnitPrice)} / ${lockedUnit}`
                    : "-"
                }
                readOnly
                tabIndex={-1}
              />
            </label>
          </div>
          <label>
            Kuantitas ({lockedUnit})
            <input
              type="number"
              min={1}
              value={quantityInput}
              onChange={(e) => setQuantityInput(e.target.value)}
              disabled={!canCreate || submitting}
              required
            />
          </label>
          <label>
            Nilai Pesanan Otomatis (Qty × Harga Satuan)
            <input
              type="text"
              value={formatRupiahFull(calculatedOrderValue)}
              readOnly
              tabIndex={-1}
            />
          </label>
          <label>
            Gudang Asal
            <select
              value={selectedWarehouse?.id ?? ""}
              onChange={(e) => setWarehouseId(e.target.value)}
              disabled={!canCreate || submitting || warehouses.length === 0}
            >
              {warehouses.length === 0 ? (
                <option value="">Memuat daftar gudang...</option>
              ) : (
                warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.code})
                  </option>
                ))
              )}
            </select>
          </label>
          <label>
            Metode Pembayaran
            <select
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(e.target.value as "KREDIT" | "TUNAI")
              }
              disabled={!canCreate || submitting}
            >
              <option value="KREDIT">Kredit (Piutang Usaha)</option>
              <option value="TUNAI">Tunai (Pembayaran Langsung)</option>
            </select>
          </label>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className={styles.drawerActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Tutup
            </button>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={
                !canCreate ||
                submitting ||
                !selectedProduct ||
                !selectedWarehouse ||
                !selectedCustomerId
              }
            >
              {submitting ? "Menyimpan..." : "Simpan Sales Order"}
            </button>
          </div>
        </form>
      </div>
    </DrawerShell>
  );
}

export function CustomersDrawer({
  open,
  onOpenChange,
  customers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customers: CustomerRecord[];
}) {
  return (
    <DrawerShell
      open={open}
      onOpenChange={onOpenChange}
      title="Kelola Pelanggan"
      description="Daftar pelanggan aktif, limit kredit, eksposur berjalan, dan termin pembayaran."
    >
      <div className={styles.drawerStack}>
        {customers.map((customer) => (
          <div className={styles.customerCard} key={customer.id}>
            <div className={styles.customerCardTop}>
              <div>
                <strong style={{ color: "#081e50" }}>{customer.name}</strong>
                <div style={{ fontSize: 12, color: "#52658a" }}>
                  {customer.code} · {customer.city} · Termin{" "}
                  {customer.paymentTermsDays} hari
                </div>
              </div>
              <span
                className={`${styles.pill} ${
                  customer.status === "Aktif"
                    ? styles.pillSuccess
                    : styles.pillInfo
                }`}
              >
                {customer.status}
              </span>
            </div>
            <div className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <span>Limit Kredit</span>
                <strong>{formatRupiahFull(customer.creditLimit)}</strong>
              </div>
              <div className={styles.metaItem}>
                <span>Eksposur Aktif</span>
                <strong>{formatRupiahFull(customer.activeExposure)}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>
    </DrawerShell>
  );
}

export function OrderDetailDrawer({
  order,
  onOpenChange,
  user,
  onAdvanceOrder,
}: {
  order: SalesOrderItem | null;
  onOpenChange: (open: boolean) => void;
  user: User;
  onAdvanceOrder: (orderId: string, nextStatus: OrderStatus) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!order) return null;

  const canApproveCredit =
    can(user, "sales_orders:approve") && order?.createdByUserId !== user.id;
  const canCheckStock = can(user, "stock:verify");
  const canIssueDo = can(user, "dispatches:write");
  const canIssueInvoice = can(user, "customer_invoices:write");

  const nextAction: {
    label: string;
    nextStatus: OrderStatus;
    allowed: boolean;
    requiredRole: string;
  } | null =
    order.status === "Menunggu verifikasi"
      ? {
          label: "Setujui Kredit",
          nextStatus: "Perlu cek stok",
          allowed: canApproveCredit,
          requiredRole: "Credit Manager / Finance Manager",
        }
      : order.status === "Perlu cek stok"
        ? {
            label:
              order.followUp === "CONFIRM"
                ? "Konfirmasi SO & Ketersediaan Stok"
                : "Konfirmasi Ketersediaan Stok",
            nextStatus: "Siap dikirim",
            allowed: canCheckStock,
            requiredRole: "Gudang / Logistik",
          }
        : order.status === "Siap dikirim"
          ? {
              label: "Terbitkan Delivery Order (DO)",
              nextStatus: "Dikirim",
              allowed: canIssueDo,
              requiredRole: "Gudang / Logistik",
            }
          : order.followUp === "SIGN_DO"
            ? {
                label: "Konfirmasi Barang Diterima Pelanggan",
                nextStatus: "Dikirim",
                allowed: canIssueDo,
                requiredRole: "Gudang / Logistik",
              }
            : order.followUp === "ISSUE_INVOICE"
              ? {
                  label: "Terbitkan Faktur Penjualan",
                  nextStatus: "Dikirim",
                  allowed: canIssueInvoice,
                  requiredRole: "Finance (Piutang)",
                }
              : null;

  return (
    <DrawerShell
      open={!!order}
      onOpenChange={onOpenChange}
      title={`${order.number} — ${order.customerName}`}
      description={`Rincian Sales Order tanggal ${order.dateLabel}`}
    >
      <div className={styles.drawerStack}>
        <div className={styles.drawerSection}>
          <div className={styles.customerCardTop}>
            <h3>Ringkasan Pesanan</h3>
            <OrderStatusPill status={order.status} />
          </div>
          <div className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <span>Nomor SO</span>
              <strong>{order.number}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Nilai Pesanan</span>
              <strong>{formatRupiahFull(order.amount)}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Tanggal</span>
              <strong>{order.dateLabel}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Gudang</span>
              <strong>{order.warehouse}</strong>
            </div>
          </div>
        </div>

        <div className={styles.drawerSection}>
          <h3>Detail Produk</h3>
          <p style={{ margin: 0, fontSize: 14, color: "#081e50" }}>
            {order.itemsSummary}
          </p>
        </div>

        <div className={styles.drawerSection}>
          <h3>Status Kredit &amp; Stok</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#36476a" }}>
            <strong>Kredit:</strong> {order.creditNote}
          </p>
          <p style={{ margin: 0, fontSize: 13, color: "#36476a" }}>
            <strong>Stok:</strong> {order.stockNote}
          </p>
        </div>

        {nextAction && !nextAction.allowed && (
          <div className={styles.drawerNotice} role="status">
            Tindakan <strong>{nextAction.label}</strong> diotorisasi untuk peran{" "}
            <strong>{nextAction.requiredRole}</strong>. Akun Anda saat ini hanya
            dapat meninjau rincian dokumen.
          </div>
        )}

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <div className={styles.drawerActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setError(null);
              onOpenChange(false);
            }}
            disabled={submitting}
          >
            Tutup
          </button>
          {nextAction && (
            <button
              type="button"
              className={styles.primaryButton}
              disabled={!nextAction.allowed || submitting}
              onClick={async () => {
                setError(null);
                setSubmitting(true);
                try {
                  await onAdvanceOrder(order.id, nextAction.nextStatus);
                  onOpenChange(false);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : "Gagal memproses Sales Order.",
                  );
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {submitting ? "Memproses..." : nextAction.label}
            </button>
          )}
        </div>
      </div>
    </DrawerShell>
  );
}

export function InvoiceDetailDrawer({
  invoice,
  onOpenChange,
  user,
  onRecordPayment,
  onVerifyMatching,
}: {
  invoice: InvoiceRecord | null;
  onOpenChange: (open: boolean) => void;
  user: User;
  onRecordPayment: (invoiceId: string, paidAmount: number) => Promise<void>;
  onVerifyMatching: (invoiceId: string) => Promise<void>;
}) {
  const [paymentInput, setPaymentInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyState, setHistoryState] = useState<{
    invoiceId: number | null;
    items: InstallmentHistoryItem[];
    error: string | null;
  }>({
    invoiceId: null,
    items: [],
    error: null,
  });

  const numericInvoiceId =
    invoice &&
    Number.isSafeInteger(Number(invoice.id)) &&
    Number(invoice.id) > 0
      ? Number(invoice.id)
      : null;

  useEffect(() => {
    if (numericInvoiceId === null) return;
    let active = true;
    pendapatanApi
      .cashReceiptsByInvoice(numericInvoiceId)
      .then((res) => {
        if (!active) return;
        setHistoryState({
          invoiceId: numericInvoiceId,
          items: mapReceiptsToInstallmentHistory(res.items, numericInvoiceId),
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        setHistoryState({
          invoiceId: numericInvoiceId,
          items: [],
          error:
            err instanceof Error
              ? err.message
              : "Gagal memuat riwayat cicilan.",
        });
      });
    return () => {
      active = false;
    };
  }, [numericInvoiceId, invoice?.remainingAmount]);

  if (!invoice) return null;

  const canRecordPayment = can(user, "receipts_incoming:write");
  const canMatch = can(user, "customer_invoices:write");
  const loadingHistory =
    numericInvoiceId !== null && historyState.invoiceId !== numericInvoiceId;
  const installments =
    numericInvoiceId !== null && historyState.invoiceId === numericInvoiceId
      ? historyState.items
      : [];
  const nextInstallmentNum = installments.length + 1;

  async function handlePaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice || !canRecordPayment || submitting) return;
    const raw = paymentInput.trim()
      ? Number(paymentInput.replaceAll(/[^0-9]/g, ""))
      : invoice.remainingAmount;
    if (!Number.isFinite(raw) || raw <= 0 || raw > invoice.remainingAmount) {
      setError(
        `Masukkan nominal antara Rp1 hingga ${formatRupiahFull(invoice.remainingAmount)}.`,
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onRecordPayment(invoice.id, raw);
      setPaymentInput("");
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal mencatat pembayaran.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DrawerShell
      open={!!invoice}
      onOpenChange={onOpenChange}
      title={`${invoice.number} — ${invoice.customerName}`}
      description={`Rincian tagihan dan pencocokan dokumen penjualan`}
    >
      <div className={styles.drawerStack}>
        <div className={styles.drawerSection}>
          <div className={styles.customerCardTop}>
            <h3>Informasi Invoice</h3>
            <InvoiceStatusPill status={invoice.status} />
          </div>
          <div className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <span>Referensi SO / DO</span>
              <strong>
                {invoice.soNumber} · {invoice.doNumber}
              </strong>
            </div>
            <div className={styles.metaItem}>
              <span>Jatuh Tempo</span>
              <strong>{invoice.dueDateLabel}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Nilai Tagihan</span>
              <strong>{formatRupiahCompact(invoice.totalAmount)}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Sisa Tagihan</span>
              <strong>{formatRupiahCompact(invoice.remainingAmount)}</strong>
            </div>
          </div>
        </div>

        <div className={styles.drawerSection}>
          <h3>Status Pencocokan &amp; Penagihan</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#36476a" }}>
            {invoice.matchingNote}
          </p>
        </div>

        <div className={styles.drawerSection}>
          <div className={styles.customerCardTop}>
            <h3>Riwayat Pembayaran (Maks. 3x Cicilan)</h3>
            <span className={`${styles.pill} ${styles.pillInfo}`}>
              {installments.length}/3 Cicilan
            </span>
          </div>
          {loadingHistory ? (
            <p style={{ margin: 0, fontSize: 13, color: "#52658a" }}>
              Memuat riwayat pembayaran...
            </p>
          ) : historyState.error &&
            historyState.invoiceId === numericInvoiceId ? (
            <p className="field-error" role="alert">
              {historyState.error}
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Cicilan ke-</th>
                    <th scope="col">Tanggal Pembayaran</th>
                    <th scope="col">Nominal</th>
                  </tr>
                </thead>
                <tbody>
                  {installments.length === 0 ? (
                    <tr>
                      <td colSpan={3} className={styles.emptyRow}>
                        Belum ada pembayaran cicilan tercatat untuk invoice ini.
                      </td>
                    </tr>
                  ) : (
                    installments.map((item) => (
                      <tr key={item.id}>
                        <td className={styles.tabular}>
                          {item.installmentLabel}
                        </td>
                        <td>{item.dateLabel}</td>
                        <td className={styles.tabular}>
                          {formatRupiahFull(item.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {invoice.status === "Perlu pencocokan" && (
          <>
            {!canMatch && (
              <div className={styles.drawerNotice} role="status">
                Pencocokan SO, DO, dan invoice diotorisasi untuk peran{" "}
                <strong>Piutang Dagang (AR)</strong>.
              </div>
            )}
            <div className={styles.drawerActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Tutup
              </button>
              <button
                type="button"
                className={styles.primaryButton}
                disabled={!canMatch || submitting}
                onClick={async () => {
                  setError(null);
                  setSubmitting(true);
                  try {
                    await onVerifyMatching(invoice.id);
                    onOpenChange(false);
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? err.message
                        : "Gagal memverifikasi 3-way matching.",
                    );
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                {submitting ? "Memproses..." : "Selesaikan Pencocokan Dokumen"}
              </button>
            </div>
          </>
        )}

        {(invoice.status === "Menunggu pembayaran" ||
          invoice.status === "Lewat jatuh tempo") && (
          <form onSubmit={handlePaymentSubmit} className={styles.drawerForm}>
            {!canRecordPayment && (
              <div className={styles.drawerNotice} role="status">
                Pencatatan penerimaan pembayaran diotorisasi untuk peran{" "}
                <strong>Piutang Dagang (AR)</strong> dan divalidasi oleh{" "}
                <strong>Treasury</strong>.
              </div>
            )}
            {nextInstallmentNum === 3 && invoice.remainingAmount > 0 && (
              <div className={styles.drawerNotice} role="status">
                Ini adalah <strong>cicilan ke-3 (3/3)</strong>. Pembayaran wajib
                melunasi seluruh sisa piutang sebesar{" "}
                <strong>{formatRupiahFull(invoice.remainingAmount)}</strong>.
              </div>
            )}
            <label>
              Nominal Pembayaran Diterima — Cicilan{" "}
              {Math.min(nextInstallmentNum, 3)}/3 (Rp)
              <input
                type="number"
                min={1}
                max={invoice.remainingAmount}
                placeholder={String(invoice.remainingAmount)}
                value={paymentInput}
                onChange={(e) => setPaymentInput(e.target.value)}
                disabled={!canRecordPayment}
              />
            </label>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className={styles.drawerActions}>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                Tutup
              </button>
              <button
                type="submit"
                className={styles.primaryButton}
                disabled={!canRecordPayment || submitting}
              >
                {submitting ? "Menyimpan..." : "Catat Pembayaran"}
              </button>
            </div>
          </form>
        )}

        {invoice.status === "Lunas" && (
          <div className={styles.drawerActions}>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => onOpenChange(false)}
            >
              Tutup
            </button>
          </div>
        )}
      </div>
    </DrawerShell>
  );
}

export function TaskDetailDrawer({
  task,
  onOpenChange,
  onNavigateTarget,
}: {
  task: QueueTask | null;
  onOpenChange: (open: boolean) => void;
  onNavigateTarget: (tab: PendapatanTab, reference: string) => void;
}) {
  if (!task) return null;

  return (
    <DrawerShell
      open={!!task}
      onOpenChange={onOpenChange}
      title={task.task}
      description={`Referensi ${task.reference} · Penanggung jawab: ${task.ownerRole}`}
    >
      <div className={styles.drawerStack}>
        <div className={styles.drawerSection}>
          <div className={styles.customerCardTop}>
            <h3>Detail Tugas</h3>
            <TaskStatusPill status={task.status} />
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#081e50" }}>
            {task.description}
          </p>
          <div className={styles.metaGrid}>
            <div className={styles.metaItem}>
              <span>Referensi Dokumen</span>
              <strong>{task.reference}</strong>
            </div>
            <div className={styles.metaItem}>
              <span>Peran Terkait</span>
              <strong>{task.ownerRole}</strong>
            </div>
          </div>
        </div>
        <div className={styles.drawerActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => onOpenChange(false)}
          >
            Tutup
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => {
              onNavigateTarget(task.targetTab, task.reference);
              onOpenChange(false);
            }}
          >
            Buka Tab {task.targetTab === "pesanan" ? "Pesanan" : "Piutang"}
          </button>
        </div>
      </div>
    </DrawerShell>
  );
}
