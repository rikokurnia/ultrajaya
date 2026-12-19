/**
 * HTTP client & data mapper untuk Siklus Pendapatan (`pendapatan`).
 * Seluruh request melewati FE proxy `/api/backend/revenue/*` dan diproses oleh backend-sia.
 * Konvensi uang backend: IDR minor units integer (100 = Rp1).
 */

import type {
  AgingBucketRow,
  CollectionPriorityItem,
  CustomerRecord,
  InvoiceRecord,
  InvoiceStatus,
  OrderStatus,
  ReceivablesSnapshot,
  SalesOrderItem,
} from "./data";

export class PendapatanApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string[]>;

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "PendapatanApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `rev-${crypto.randomUUID()}`;
  }
  return `rev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function request<T>(
  path: string,
  init?: RequestInit & { idempotent?: boolean },
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (init?.idempotent) {
    headers.set("Idempotency-Key", makeIdempotencyKey());
  }

  const response = await fetch(`/api/backend/revenue/${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers,
  });

  const payload = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        code?: string;
        message?: string;
        fieldErrors?: Record<string, string[]>;
        data?: T;
      }
    | null;

  if (!response.ok || payload?.success === false) {
    throw new PendapatanApiError(
      payload?.message || `Permintaan gagal (${response.status})`,
      response.status,
      payload?.code,
      payload?.fieldErrors,
    );
  }

  return (payload?.data ?? payload) as T;
}

export interface BackendCustomer {
  customerId: number;
  customerCode: string;
  customerName: string;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  region?: string | null;
  paymentTermDays: number;
  creditLimit: number;
  activeExposure: number;
  customerStatus: string;
  version: number;
}

export interface BackendProduct {
  productId: number;
  sku: string;
  productName: string;
  packSpec?: string;
  unit: string;
  hppMinor?: number;
  unitCostMinor: number;
  sellingPriceMinor: number;
  unitPriceMinor?: number;
  qtyAvailable?: number;
}

export interface BackendWarehouse {
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  region?: string;
}

export interface RevenueProductOption {
  id: number;
  sku: string;
  name: string;
  packSpec: string;
  unit: string;
  hpp: number;
  unitPrice: number;
  availableStock: number;
}

export interface RevenueWarehouseOption {
  id: string;
  code: string;
  name: string;
  region: string;
}

export interface BackendSalesOrderItem {
  soDetailId?: number;
  productId: number;
  sku?: string | null;
  productName?: string | null;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface BackendSalesOrder {
  soId: number;
  soNumber: string;
  customerId: number;
  customerName?: string;
  createdByUserId?: string;
  createdBy?: string;
  soDate: string;
  warehouseId?: string | null;
  warehouseName?: string | null;
  paymentMethod?: "TUNAI" | "KREDIT" | string | null;
  totalAmount: number;
  subtotal?: number;
  discountAmount?: number;
  orderStatus: string;
  creditStatus: string;
  version: number;
  items?: BackendSalesOrderItem[];
  stockChecks?: Array<{
    productId?: number;
    availabilityResult?: string;
    checkDatetime?: string;
  }>;
  discountAuthorization?: { authStatus?: string } | null;
  creditApproval?: { decision?: string; notes?: string | null } | null;
}

export interface BackendDeliveryOrder {
  doId: number;
  doNumber: string;
  salesOrderId: number;
  deliveryStatus: string;
}

export interface BackendInvoice {
  invoiceId: number;
  invoiceNumber: string;
  customerId: number;
  customerName?: string;
  soId?: number | null;
  soNumber?: string | null;
  deliveryOrderIds?: number[];
  deliveryOrderNumbers?: string[];
  dueDate: string;
  issuedAt?: string;
  grandTotal: number;
  paidAmount: number;
  remainingBalance: number;
  status: string;
  paymentStatus?: string;
  notes?: string | null;
}

export interface BackendReceiptAllocation {
  id?: number | null;
  allocationId?: number | null;
  receiptId: number;
  invoiceId: number;
  invoiceNumber?: string | null;
  allocatedAmount?: number;
  amount?: number;
  createdAt?: string | null;
}

export interface BackendCashReceipt {
  receiptId: number;
  receiptNumber: string;
  customerId: number;
  customerName?: string;
  receiptDate?: string | null;
  receivedAt: string;
  totalAmount: number;
  paymentMethod: string;
  status?: string;
  bankReferenceNumber?: string | null;
  allocations?: BackendReceiptAllocation[];
}

export interface InstallmentHistoryItem {
  id: string;
  installmentNumber: number;
  installmentLabel: string;
  dateLabel: string;
  amount: number;
  receiptNumber: string;
}

export interface BackendArAgingReport {
  asOfDate: string;
  summary?: {
    current?: number;
    days1To30?: number;
    days31To60?: number;
    days61To90?: number;
    over90?: number;
    totalOutstanding?: number;
  };
  buckets?: {
    current?: number;
    days1To30?: number;
    days31To60?: number;
    days61To90?: number;
    over90?: number;
    totalOutstanding?: number;
  };
  customers?: Array<{
    customerId: number;
    customerName: string;
    totalOutstanding: number;
    overdueAmount?: number;
    maxOverdueDays?: number;
    invoices?: Array<{
      invoiceId: number;
      invoiceNumber: string;
      overdueDays?: number;
      remainingBalance: number;
    }>;
  }>;
}

export const pendapatanApi = {
  products: () =>
    request<{ items: BackendProduct[]; total: number }>("products"),
  warehouses: () =>
    request<{ items: BackendWarehouse[]; total: number }>("warehouses"),
  customers: () =>
    request<{ items: BackendCustomer[]; total: number }>("customers?limit=100"),
  /**
   * Semua SO (backend membatasi 100 per halaman dan mengurutkan dari yang
   * terlama), diurutkan terbaru lebih dulu agar SO baru tampil di atas
   * Daftar Pesanan.
   */
  salesOrders: async () => {
    const items: BackendSalesOrder[] = [];
    let cursor: string | null | undefined;
    for (let page = 0; page < 50; page += 1) {
      const query = cursor
        ? `sales-orders?limit=100&cursor=${encodeURIComponent(cursor)}`
        : "sales-orders?limit=100";
      const res = await request<{
        items: BackendSalesOrder[];
        total: number;
        nextCursor?: string | null;
      }>(query);
      items.push(...res.items);
      cursor = res.nextCursor;
      if (!cursor || res.items.length === 0) break;
    }
    items.sort((a, b) => Number(b.soId) - Number(a.soId));
    return { items, total: items.length };
  },
  salesOrderById: (soId: number) =>
    request<BackendSalesOrder>(`sales-orders/${soId}`),
  createSalesOrder: (body: {
    customerId: number;
    orderChannel: "DIRECT";
    warehouseId?: string;
    warehouseName?: string;
    paymentMethod?: "TUNAI" | "KREDIT";
    items: Array<{ productId: number; quantity: number; unitPrice?: number }>;
  }) =>
    request<BackendSalesOrder>("sales-orders", {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  approveDiscount: (
    soId: number,
    body: { expectedVersion: number; decision: "APPROVED" | "REJECTED"; notes?: string },
  ) =>
    request<BackendSalesOrder>(`sales-orders/${soId}/discount-approval`, {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  approveCredit: (
    soId: number,
    body: { expectedVersion: number; decision: "APPROVED" | "REJECTED"; notes?: string },
  ) =>
    request<BackendSalesOrder>(`sales-orders/${soId}/credit-approval`, {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  confirmSalesOrder: (soId: number, body: { expectedVersion: number }) =>
    request<BackendSalesOrder>(`sales-orders/${soId}/confirm`, {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  deliveryOrdersBySalesOrder: (soId: number) =>
    request<{ items: BackendDeliveryOrder[]; total: number }>(
      `delivery-orders?salesOrderId=${encodeURIComponent(String(soId))}&limit=100`,
    ),
  signDeliveryOrder: (
    doId: number,
    body: { receiverName: string; signedDoDate?: string; proofUrl?: string },
  ) =>
    request<BackendDeliveryOrder>(`delivery-orders/${doId}/sign`, {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  createInvoice: (body: { salesOrderId: number; deliveryOrderIds: number[]; notes?: string }) =>
    request<BackendInvoice>("invoices", {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  verifyStock: (soId: number, body: { notes?: string } = {}) =>
    request<Record<string, unknown>>(`sales-orders/${soId}/verify-stock`, {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  createDeliveryOrder: (body: {
    salesOrderId: number;
    carrier: {
      carrierName: string;
      vehiclePlate: string;
      driverName: string;
    };
    items: Array<{ productId: number; quantity: number }>;
    notes?: string;
  }) =>
    request<Record<string, unknown>>("delivery-orders", {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  invoices: () =>
    request<{ items: BackendInvoice[]; total: number }>("invoices?limit=100"),
  threeWayMatch: (body: {
    salesOrderId: number;
    deliveryOrderIds: number[];
    taxRateBps?: number;
  }) =>
    request<{ matched: boolean }>("invoices/three-way-match", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cashReceipts: () =>
    request<{ items: BackendCashReceipt[]; total: number }>(
      "cash-receipts?limit=100",
    ),
  cashReceiptsByInvoice: (invoiceId: number) =>
    request<{ items: BackendCashReceipt[]; total: number }>(
      `cash-receipts?invoiceId=${encodeURIComponent(String(invoiceId))}&limit=100`,
    ),
  createCashReceipt: (body: {
    customerId: number;
    paymentMethod: "BANK_TRANSFER" | "VIRTUAL_ACCOUNT" | "GIRO" | "CHEQUE" | "CASH";
    bankReferenceNumber: string;
    totalAmount: number;
    allocations: Array<{ invoiceId: number; amount: number }>;
    notes?: string;
  }) =>
    request<Record<string, unknown>>("cash-receipts", {
      method: "POST",
      idempotent: true,
      body: JSON.stringify(body),
    }),
  arAging: (asOfDate?: string) =>
    request<BackendArAgingReport>(
      asOfDate ? `ar-aging?asOfDate=${encodeURIComponent(asOfDate)}` : "ar-aging",
    ),
};

export function minorToRupiah(minor: number | null | undefined): number {
  return Math.round(Number(minor ?? 0) / 100);
}

export function rupiahToMinor(rupiah: number): number {
  return Math.round(Number(rupiah) * 100);
}

export function formatIndoDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "-";
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function mapProduct(p: BackendProduct): RevenueProductOption {
  return {
    id: Number(p.productId),
    sku: p.sku,
    name: p.productName,
    packSpec: p.packSpec || "",
    unit: p.unit || "karton",
    hpp: minorToRupiah(p.hppMinor ?? p.unitCostMinor),
    unitPrice: minorToRupiah(p.sellingPriceMinor ?? p.unitPriceMinor),
    availableStock: Number(p.qtyAvailable ?? 0),
  };
}

export function mapWarehouse(w: BackendWarehouse): RevenueWarehouseOption {
  return {
    id: String(w.warehouseId),
    code: w.warehouseCode,
    name: w.warehouseName,
    region: w.region || "Indonesia",
  };
}

export function mapReceiptsToInstallmentHistory(
  receipts: BackendCashReceipt[],
  invoiceId: number,
): InstallmentHistoryItem[] {
  const validRows = receipts
    .filter((r) => (r.status ?? "VALIDATED") !== "CANCELLED")
    .map((r) => {
      const alloc = (r.allocations ?? []).find(
        (a) => Number(a.invoiceId) === Number(invoiceId),
      );
      const amountMinor = alloc
        ? Number(alloc.allocatedAmount ?? alloc.amount ?? 0)
        : Number(r.totalAmount ?? 0);
      const rawDate = r.receiptDate || r.receivedAt;
      const sortKey = Date.parse(rawDate || "") || r.receiptId;
      return {
        receipt: r,
        amountMinor,
        rawDate,
        sortKey,
      };
    })
    .filter((entry) => entry.amountMinor > 0)
    .sort(
      (a, b) =>
        a.sortKey - b.sortKey || a.receipt.receiptId - b.receipt.receiptId,
    );

  return validRows.map((entry, idx) => ({
    id: `${entry.receipt.receiptId}-${invoiceId}-${idx}`,
    installmentNumber: idx + 1,
    installmentLabel: `${idx + 1}/3`,
    dateLabel: formatIndoDate(entry.rawDate),
    amount: minorToRupiah(entry.amountMinor),
    receiptNumber: entry.receipt.receiptNumber,
  }));
}

export function mapCustomer(c: BackendCustomer): CustomerRecord {
  return {
    id: String(c.customerId),
    code: c.customerCode,
    name: c.customerName,
    city: c.region || "Indonesia",
    creditLimit: minorToRupiah(c.creditLimit),
    activeExposure: minorToRupiah(c.activeExposure),
    paymentTermsDays: Number(c.paymentTermDays ?? 0),
    status: c.customerStatus === "ACTIVE" ? "Aktif" : "Menunggu verifikasi",
  };
}

/** Persetujuan diskon & kredit sudah tuntas (atau tidak diperlukan). */
function approvalsCleared(so: BackendSalesOrder): boolean {
  const discountPending =
    so.discountAuthorization?.authStatus === "PENDING";
  const creditPending =
    so.creditStatus === "PENDING" || so.creditStatus === "ON_HOLD";
  return !discountPending && !creditPending && so.creditStatus !== "REJECTED";
}

/**
 * Hasil cek stok terakhir setiap produk pada SO bernilai AVAILABLE.
 * Konfirmasi SO di server sudah mereservasi stok, jadi SO CONFIRMED dengan cek
 * terakhir AVAILABLE siap dibuatkan DO.
 */
function latestStockChecksAvailable(so: BackendSalesOrder): boolean {
  const checks = so.stockChecks ?? [];
  if (checks.length === 0) return false;
  const latestByProduct = new Map<string, { at: string; result?: string }>();
  for (const check of checks) {
    const key = String(check.productId ?? "");
    const at = check.checkDatetime ?? "";
    const prev = latestByProduct.get(key);
    if (!prev || at >= prev.at) {
      latestByProduct.set(key, { at, result: check.availabilityResult });
    }
  }
  return [...latestByProduct.values()].every((c) => c.result === "AVAILABLE");
}

export function mapOrderStatus(so: BackendSalesOrder): OrderStatus {
  switch (so.orderStatus) {
    case "DRAFT":
    case "PENDING_APPROVAL":
      // SO tanpa persetujuan tertunda tinggal dikonfirmasi gudang bersama cek stok.
      return approvalsCleared(so) ? "Perlu cek stok" : "Menunggu verifikasi";
    case "CONFIRMED":
      return latestStockChecksAvailable(so) ? "Siap dikirim" : "Perlu cek stok";
    case "PARTIALLY_DELIVERED":
      return "Siap dikirim";
    case "PROCESSING":
    case "DELIVERED":
    case "COMPLETED":
    default:
      return "Dikirim";
  }
}

function actionLabelForStatus(status: OrderStatus): string {
  switch (status) {
    case "Menunggu verifikasi":
      return "Tinjau kredit";
    case "Perlu cek stok":
      return "Cek stok";
    case "Siap dikirim":
      return "Buat DO";
    case "Dikirim":
      return "Lihat pesanan";
  }
}

export interface MappedSalesOrder extends SalesOrderItem {
  soId: number;
  soDate: string;
  version: number;
  backendStatus: string;
  paymentMethod: "TUNAI" | "KREDIT";
}

export function mapSalesOrder(so: BackendSalesOrder): MappedSalesOrder {
  const status = mapOrderStatus(so);
  const items = so.items ?? [];
  const itemCount = items.length;
  const paymentMethod = so.paymentMethod === "TUNAI" ? "TUNAI" : "KREDIT";
  const followUp: SalesOrderItem["followUp"] =
      so.orderStatus === "DRAFT" || so.orderStatus === "PENDING_APPROVAL"
        ? status === "Perlu cek stok"
          ? "CONFIRM"
          : null
        : so.orderStatus === "PROCESSING"
          ? "SIGN_DO"
          : so.orderStatus === "DELIVERED" && paymentMethod === "KREDIT"
            ? "ISSUE_INVOICE"
            : null;
  const formattedLines = items
    .map((item) => {
      const label = item.productName || `Produk #${item.productId}`;
      const unit = item.unit || "karton";
      return `${label} (${item.quantity} ${unit})`;
    })
    .join(", ");

  return {
    id: String(so.soId),
    soId: so.soId,
    soDate: so.soDate,
    version: so.version ?? 1,
    backendStatus: so.orderStatus,
    paymentMethod,
    createdByUserId: so.createdByUserId || so.createdBy,
    number: so.soNumber,
    customerId: String(so.customerId),
    customerName: so.customerName || `Customer #${so.customerId}`,
    dateLabel: formatIndoDate(so.soDate),
    amount: minorToRupiah(so.totalAmount),
    status,
    actionLabel:
      followUp === "SIGN_DO"
        ? "Konfirmasi diterima"
        : followUp === "ISSUE_INVOICE"
          ? "Terbitkan faktur"
          : actionLabelForStatus(status),
    warehouse: so.warehouseName || "Gudang Jadi Cimahi",
    itemsSummary:
      itemCount > 0 ? formattedLines : `Sales Order ${so.soNumber}`,
    creditNote:
      paymentMethod === "TUNAI"
        ? "Pembayaran Tunai (langsung diakui tanpa persetujuan kredit)."
        : so.creditStatus === "APPROVED"
          ? "Kredit disetujui."
          : so.creditStatus === "REJECTED"
            ? "Kredit ditolak."
            : "Menunggu tinjauan kredit.",
    stockNote:
      status === "Siap dikirim" || status === "Dikirim"
        ? "Stok terverifikasi dan siap diproses."
        : "Menunggu verifikasi ketersediaan stok.",
    followUp,
  };
}

/** Faktur yang sudah terbit untuk SO menghapus langkah "Terbitkan faktur". */
export function withInvoiceFollowUp(
  orders: MappedSalesOrder[],
  invoices: Array<{ soId?: number | null; status?: string }>,
): MappedSalesOrder[] {
  const invoiced = new Set(
    invoices
      .filter((inv) => inv.soId != null)
      .map((inv) => Number(inv.soId)),
  );
  return orders.map((order) =>
    order.followUp === "ISSUE_INVOICE" && invoiced.has(order.soId)
      ? { ...order, followUp: null }
      : order,
  );
}

export interface MappedInvoice extends InvoiceRecord {
  invoiceId: number;
  customerId: number;
  soId?: number | null;
  deliveryOrderIds: number[];
}

export function mapInvoiceStatus(inv: BackendInvoice): InvoiceStatus {
  const raw = inv.status?.toUpperCase();
  if (raw === "PAID") return "Lunas";
  if (raw === "OVERDUE") return "Lewat jatuh tempo";
  if (raw === "DRAFT") return "Perlu pencocokan";
  return "Menunggu pembayaran";
}

export function mapInvoice(inv: BackendInvoice): MappedInvoice {
  const status = mapInvoiceStatus(inv);
  const actionLabel =
    status === "Perlu pencocokan"
      ? "Verifikasi 3-way"
      : status === "Lunas"
        ? "Lihat invoice"
        : "Catat pembayaran";
  return {
    id: String(inv.invoiceId),
    invoiceId: inv.invoiceId,
    customerId: inv.customerId,
    soId: inv.soId,
    deliveryOrderIds: inv.deliveryOrderIds ?? [],
    number: inv.invoiceNumber,
    customerName: inv.customerName || `Customer #${inv.customerId}`,
    soNumber: inv.soNumber || "-",
    doNumber: inv.deliveryOrderNumbers?.[0] || "-",
    dueDateLabel: formatIndoDate(inv.dueDate),
    totalAmount: minorToRupiah(inv.grandTotal),
    remainingAmount: minorToRupiah(inv.remainingBalance),
    status,
    actionLabel,
    matchingNote:
      inv.notes ||
      (status === "Lunas"
        ? "Invoice telah dilunasi."
        : "Invoice terbit berdasarkan Signed DO."),
    inTable: true,
  };
}

export function mapArAgingToSnapshot(
  report: BackendArAgingReport,
  receipts: BackendCashReceipt[],
): ReceivablesSnapshot {
  const b = report.summary || report.buckets || {};
  const current = minorToRupiah(b.current);
  const d1_30 = minorToRupiah(b.days1To30);
  const d31_60 = minorToRupiah(b.days31To60);
  const d61_90 = minorToRupiah(b.days61To90);
  const over90 = minorToRupiah(b.over90);
  const totalOutstanding = minorToRupiah(b.totalOutstanding);
  const overdueReceivables = d1_30 + d31_60 + d61_90 + over90;
  const paymentsThisMonth = receipts.reduce(
    (sum, r) => sum + minorToRupiah(r.totalAmount),
    0,
  );

  const aging: AgingBucketRow[] = [
    { label: "Belum jatuh tempo", amount: current, tone: "current" },
    { label: "1–30 hari", amount: d1_30, tone: "overdue" },
    { label: "31–60 hari", amount: d31_60, tone: "overdue" },
    { label: "61–90 hari", amount: d61_90, tone: "overdue" },
    { label: "> 90 hari", amount: over90, tone: "overdue" },
  ];

  const priorities: CollectionPriorityItem[] = [];
  for (const cust of report.customers ?? []) {
    for (const inv of cust.invoices ?? []) {
      if ((inv.overdueDays ?? 0) > 0 && inv.remainingBalance > 0) {
        priorities.push({
          id: String(inv.invoiceId),
          customerName: cust.customerName,
          invoiceNumber: inv.invoiceNumber,
          overdueDays: inv.overdueDays ?? 0,
          amount: minorToRupiah(inv.remainingBalance),
        });
      }
    }
  }
  priorities.sort((aItem, bItem) => bItem.overdueDays - aItem.overdueDays);

  return {
    key: "2026-11-16",
    label: formatIndoDate(report.asOfDate),
    totalReceivables: totalOutstanding,
    overdueReceivables,
    paymentsThisMonth,
    aging,
    priorities: priorities.slice(0, 5),
  };
}
