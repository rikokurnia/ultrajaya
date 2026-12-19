"use client";

import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { User } from "@/shared/contracts/auth";
import { can } from "@/lib/auth/permissions";
import foundationStyles from "@/components/foundation.module.css";
import {
  PENDAPATAN_TABS,
  RECEIVABLES_SNAPSHOTS,
  formatRupiahCompact,
  formatRupiahFull,
  type CustomerRecord,
  type FollowUpItem,
  type InvoiceStatus,
  type OrderStatus,
  type PendapatanTab,
  type PeriodDataset,
  type PeriodOption,
  type QueueTask,
  type ReceivablesDateOption,
  type ReceivablesSnapshot,
} from "./data";
import {
  mapArAgingToSnapshot,
  mapCustomer,
  mapInvoice,
  mapProduct,
  mapSalesOrder,
  withInvoiceFollowUp,
  mapWarehouse,
  minorToRupiah,
  pendapatanApi,
  rupiahToMinor,
  type BackendCashReceipt,
  type MappedInvoice,
  type MappedSalesOrder,
  type RevenueProductOption,
  type RevenueWarehouseOption,
} from "./pendapatan-api";
import { buildLivePeriodDataset, buildLiveTaskQueue } from "./live-summary";
import { AgingBars, OrderStageBarChart, TrendLineChart } from "./trend-chart";
import {
  CreateOrderDrawer,
  CustomersDrawer,
  InvoiceDetailDrawer,
  InvoiceStatusPill,
  OrderDetailDrawer,
  OrderStatusPill,
  TaskDetailDrawer,
  TaskStatusPill,
} from "./drawers";
import styles from "./pendapatan.module.css";

function normalizeTab(raw?: string): PendapatanTab {
  if (raw === "pesanan" || raw === "piutang") return raw;
  return "ringkasan";
}

export function PendapatanView({
  user,
  initialTab,
}: {
  user: User;
  initialTab?: string;
}) {
  const [activeTab, setActiveTab] = useState<PendapatanTab>(() =>
    normalizeTab(initialTab),
  );
  const [period, setPeriod] = useState<PeriodOption>("30d");
  const [receivablesDate, setReceivablesDate] =
    useState<ReceivablesDateOption>(() =>
      new Date().toISOString().slice(0, 10),
    );

  // Backend data state
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [products, setProducts] = useState<RevenueProductOption[]>([]);
  const [warehouses, setWarehouses] = useState<RevenueWarehouseOption[]>([]);
  const [orders, setOrders] = useState<MappedSalesOrder[]>([]);
  const [invoices, setInvoices] = useState<MappedInvoice[]>([]);
  const [cashReceipts, setCashReceipts] = useState<BackendCashReceipt[]>([]);
  const [liveAgingSnapshot, setLiveAgingSnapshot] =
    useState<ReceivablesSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pesanan state
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    "ALL" | OrderStatus
  >("ALL");
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [customersOpen, setCustomersOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Piutang state
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<
    "ALL" | InvoiceStatus
  >("ALL");
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(
    null,
  );

  // Task queue drawer
  const [selectedTask, setSelectedTask] = useState<QueueTask | null>(null);

  const loadRevenueData = useCallback(async (asOfDate: string) => {
    setLoading(true);
    setLoadError(null);
    const [prodRes, whRes, custRes, soRes, invRes, crRes, agingRes] =
      await Promise.allSettled([
        pendapatanApi.products(),
        pendapatanApi.warehouses(),
        pendapatanApi.customers(),
        pendapatanApi.salesOrders(),
        pendapatanApi.invoices(),
        pendapatanApi.cashReceipts(),
        pendapatanApi.arAging(asOfDate),
      ]);

    const errors: string[] = [];

    if (prodRes.status === "fulfilled") {
      setProducts(prodRes.value.items.map(mapProduct));
    }

    if (whRes.status === "fulfilled") {
      setWarehouses(whRes.value.items.map(mapWarehouse));
    }

    if (custRes.status === "fulfilled") {
      setCustomers(custRes.value.items.map(mapCustomer));
    } else {
      errors.push(custRes.reason?.message || "Gagal memuat pelanggan");
    }

    if (soRes.status === "fulfilled") {
      const mappedOrders = soRes.value.items.map(mapSalesOrder);
      setOrders(
        invRes.status === "fulfilled"
          ? withInvoiceFollowUp(mappedOrders, invRes.value.items)
          : mappedOrders,
      );
    } else {
      errors.push(soRes.reason?.message || "Gagal memuat Sales Order");
    }

    if (invRes.status === "fulfilled") {
      setInvoices(invRes.value.items.map(mapInvoice));
    } else {
      errors.push(invRes.reason?.message || "Gagal memuat Invoice");
    }

    const receiptsList =
      crRes.status === "fulfilled" ? crRes.value.items : [];
    if (crRes.status === "fulfilled") {
      setCashReceipts(receiptsList);
    }

    if (agingRes.status === "fulfilled") {
      setLiveAgingSnapshot(mapArAgingToSnapshot(agingRes.value, receiptsList));
    }

    if (errors.length > 0) {
      setLoadError(errors[0]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRevenueData(receivablesDate);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRevenueData, receivablesDate]);

  const activeTabMeta =
    PENDAPATAN_TABS.find((t) => t.key === activeTab) ?? PENDAPATAN_TABS[0];

  function selectTab(next: PendapatanTab) {
    setActiveTab(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "ringkasan") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", next);
      }
      window.history.replaceState(null, "", url.toString());
    }
  }

  // Compute dynamic stage counts directly from loaded orders
  const stageCounts: Record<OrderStatus, number> = {
    "Menunggu verifikasi": orders.filter(
      (o) => o.status === "Menunggu verifikasi",
    ).length,
    "Perlu cek stok": orders.filter((o) => o.status === "Perlu cek stok").length,
    "Siap dikirim": orders.filter((o) => o.status === "Siap dikirim").length,
    Dikirim: orders.filter((o) => o.status === "Dikirim").length,
  };

  const filteredOrders = orders.filter((order) => {
    if (orderStatusFilter !== "ALL" && order.status !== orderStatusFilter) {
      return false;
    }
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      order.number.toLowerCase().includes(q) ||
      order.customerName.toLowerCase().includes(q)
    );
  });

  const filteredInvoices = invoices.filter((inv) => {
    if (!inv.inTable) return false;
    if (invoiceStatusFilter !== "ALL" && inv.status !== invoiceStatusFilter) {
      return false;
    }
    const q = invoiceSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.number.toLowerCase().includes(q) ||
      inv.customerName.toLowerCase().includes(q)
    );
  });

  const selectedOrder =
    orders.find((order) => order.id === selectedOrderId) ?? null;
  const selectedInvoice =
    invoices.find((inv) => inv.id === selectedInvoiceId) ?? null;

  const liveOpenReceivables = invoices.reduce(
    (sum, inv) => sum + inv.remainingAmount,
    0,
  );
  const todayIso = new Date().toISOString().slice(0, 10);
  const periodDataset: PeriodDataset = buildLivePeriodDataset(
    period,
    todayIso,
    orders,
    cashReceipts.map((r) => ({
      date: r.receiptDate || r.receivedAt,
      amount: minorToRupiah(r.totalAmount),
    })),
    liveOpenReceivables,
  );
  const todayTaskQueue = buildLiveTaskQueue(orders, invoices);
  const receivablesSnapshot =
    liveAgingSnapshot ??
    RECEIVABLES_SNAPSHOTS[receivablesDate] ??
    RECEIVABLES_SNAPSHOTS["2026-11-16"];

  const dynamicFollowUps: FollowUpItem[] = [
    ...orders
      .filter((o) => o.status !== "Dikirim")
      .slice(0, 2)
      .map((o) => ({
        id: `fu-so-${o.id}`,
        label: `${o.number} (${o.customerName}) — ${o.status}`,
        actionLabel: o.actionLabel,
        targetTab: "pesanan" as const,
        reference: o.number,
      })),
    ...invoices
      .filter((inv) => inv.status !== "Lunas")
      .slice(0, 2)
      .map((inv) => ({
        id: `fu-inv-${inv.id}`,
        label: `${inv.number} (${inv.customerName}) — ${formatRupiahCompact(inv.remainingAmount)}`,
        actionLabel: inv.actionLabel,
        targetTab: "piutang" as const,
        reference: inv.number,
      })),
  ];

  const orderFollowUps: FollowUpItem[] = orders
    .filter((o) => o.status !== "Dikirim")
    .slice(0, 3)
    .map((o) => ({
      id: `ofu-${o.id}`,
      label: `${o.number} · ${o.customerName} (${o.status})`,
      actionLabel: o.actionLabel,
      targetTab: "pesanan" as const,
      reference: o.number,
    }));

  async function handleCreateOrder(input: {
    customerId: string;
    productId: number;
    quantity: number;
    unitPrice: number;
    warehouseId: string;
    warehouseName: string;
    paymentMethod: "KREDIT" | "TUNAI";
  }) {
    await pendapatanApi.createSalesOrder({
      customerId: Number(input.customerId),
      orderChannel: "DIRECT",
      warehouseId: input.warehouseId,
      warehouseName: input.warehouseName,
      paymentMethod: input.paymentMethod,
      items: [
        {
          productId: input.productId,
          quantity: input.quantity,
          unitPrice: rupiahToMinor(input.unitPrice),
        },
      ],
    });
    await loadRevenueData(receivablesDate);
  }

  async function handleAdvanceOrder(orderId: string) {
    const target = orders.find((o) => o.id === orderId);
    if (!target) return;

    const detail = await pendapatanApi.salesOrderById(target.soId);
    let currentVersion = detail.version ?? target.version;

    if (target.status === "Menunggu verifikasi") {
      // Manajer hanya memutus persetujuan yang memang tertunda.
      if (detail.discountAuthorization?.authStatus === "PENDING") {
        const afterDiscount = await pendapatanApi.approveDiscount(target.soId, {
          expectedVersion: currentVersion,
          decision: "APPROVED",
          notes: "Disetujui melalui UI",
        });
        currentVersion = afterDiscount.version ?? currentVersion + 1;
      }
      if (detail.creditStatus === "PENDING") {
        await pendapatanApi.approveCredit(target.soId, {
          expectedVersion: currentVersion,
          decision: "APPROVED",
          notes: "Kredit disetujui melalui UI",
        });
      }
    } else if (target.status === "Perlu cek stok") {
      // SO yang belum dikonfirmasi (DRAFT/PENDING_APPROVAL) dikonfirmasi dulu,
      // lalu stoknya diverifikasi gudang.
      if (
        detail.orderStatus === "DRAFT" ||
        detail.orderStatus === "PENDING_APPROVAL"
      ) {
        await pendapatanApi.confirmSalesOrder(target.soId, {
          expectedVersion: currentVersion,
        });
      }
      await pendapatanApi.verifyStock(target.soId, {
        notes: "Stok terverifikasi melalui UI",
      });
    } else if (target.status === "Siap dikirim") {
      const items = (detail.items ?? []).map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }));
      await pendapatanApi.createDeliveryOrder({
        salesOrderId: target.soId,
        carrier: {
          carrierName: "Armada Ultrajaya",
          vehiclePlate: "D 9001 UJ",
          driverName: "Pengemudi Ultrajaya",
        },
        items,
        notes: `Pengiriman ${target.warehouse}`,
      });
    } else if (target.followUp === "SIGN_DO") {
      const { items: deliveryOrders } =
        await pendapatanApi.deliveryOrdersBySalesOrder(target.soId);
      const inTransit = deliveryOrders.filter(
        (d) => d.deliveryStatus === "IN_TRANSIT" || d.deliveryStatus === "DISPATCHED",
      );
      if (inTransit.length === 0) {
        throw new Error("Tidak ada Delivery Order yang menunggu konfirmasi penerimaan.");
      }
      for (const deliveryOrder of inTransit) {
        await pendapatanApi.signDeliveryOrder(deliveryOrder.doId, {
          receiverName: target.customerName,
          proofUrl: `ui://tanda-terima/${deliveryOrder.doNumber}`,
        });
      }
    } else if (target.followUp === "ISSUE_INVOICE") {
      const { items: deliveryOrders } =
        await pendapatanApi.deliveryOrdersBySalesOrder(target.soId);
      const signed = deliveryOrders
        .filter((d) => d.deliveryStatus === "SIGNED" || d.deliveryStatus === "DELIVERED")
        .map((d) => d.doId);
      if (signed.length === 0) {
        throw new Error("Belum ada Delivery Order yang sudah diterima pelanggan.");
      }
      await pendapatanApi.createInvoice({
        salesOrderId: target.soId,
        deliveryOrderIds: signed,
        notes: `Faktur penjualan ${target.number}`,
      });
    }

    await loadRevenueData(receivablesDate);
  }

  async function handleVerifyMatching(invoiceId: string) {
    const target = invoices.find((inv) => inv.id === invoiceId);
    if (!target || !target.soId || target.deliveryOrderIds.length === 0) {
      throw new Error("Data SO/DO untuk pencocokan 3-way tidak lengkap.");
    }
    await pendapatanApi.threeWayMatch({
      salesOrderId: target.soId,
      deliveryOrderIds: target.deliveryOrderIds,
    });
    await loadRevenueData(receivablesDate);
  }

  async function handleRecordPayment(invoiceId: string, paidAmount: number) {
    const target = invoices.find((inv) => inv.id === invoiceId);
    if (!target) return;
    const minorAmount = rupiahToMinor(paidAmount);
    await pendapatanApi.createCashReceipt({
      customerId: target.customerId,
      paymentMethod: "BANK_TRANSFER",
      bankReferenceNumber: `TRF-${Date.now()}`,
      totalAmount: minorAmount,
      allocations: [{ invoiceId: target.invoiceId, amount: minorAmount }],
      notes: `Pelunasan ${target.number}`,
    });
    await loadRevenueData(receivablesDate);
  }

  function handleOpenFollowUp(targetTab: PendapatanTab, reference?: string) {
    selectTab(targetTab);
    if (!reference) return;
    if (targetTab === "pesanan") {
      const match = orders.find((o) => o.number === reference);
      if (match) setSelectedOrderId(match.id);
    } else if (targetTab === "piutang") {
      const match = invoices.find((inv) => inv.number === reference);
      if (match) setSelectedInvoiceId(match.id);
    }
  }

  return (
    <section className={styles.page}>
      <header className={foundationStyles.banner}>
        <h1>{activeTabMeta.bannerTitle}</h1>
      </header>

      <div
        className={styles.tabBar}
        role="tablist"
        aria-label="Submenu Pendapatan"
        onKeyDown={(e) => {
          if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
          e.preventDefault();
          const idx = PENDAPATAN_TABS.findIndex((t) => t.key === activeTab);
          const next =
            PENDAPATAN_TABS[
              (idx +
                (e.key === "ArrowRight" ? 1 : PENDAPATAN_TABS.length - 1)) %
                PENDAPATAN_TABS.length
            ];
          selectTab(next.key);
          document.getElementById(`pendapatan-tab-${next.key}`)?.focus();
        }}
      >
        {PENDAPATAN_TABS.map((tab) => (
          <button
            key={tab.key}
            id={`pendapatan-tab-${tab.key}`}
            type="button"
            role="tab"
            className={styles.tabButton}
            tabIndex={activeTab === tab.key ? 0 : -1}
            aria-selected={activeTab === tab.key}
            onClick={() => selectTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`pendapatan-tab-${activeTab}`}
        className={styles.page}
      >
        {loadError && (
          <div className={styles.drawerNotice} role="alert">
            Gagal menyinkronkan data backend: {loadError}
          </div>
        )}
        {loading && orders.length === 0 && invoices.length === 0 && (
          <div className={styles.drawerNotice} role="status">
            Memuat data siklus pendapatan dari server...
          </div>
        )}
        {activeTab === "ringkasan" && (
          <>
            <div className={styles.filterBar}>
              <label htmlFor="pendapatan-period" className="sr-only">
                Periode ringkasan
              </label>
              <div className={styles.selectControl}>
                <select
                  id="pendapatan-period"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as PeriodOption)}
                >
                  <option value="30d">30 hari terakhir</option>
                  <option value="7d">7 hari terakhir</option>
                  <option value="90d">90 hari terakhir</option>
                </select>
              </div>
            </div>

            <div className={styles.kpiGrid}>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Nilai Pesanan</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahFull(periodDataset.orderValue)}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Pembayaran Diterima</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahFull(periodDataset.paymentReceived)}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Piutang Terbuka</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahFull(periodDataset.openReceivables)}
                </strong>
              </article>
            </div>

            <div className={styles.splitGrid}>
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    Tren Pesanan dan Pembayaran
                  </h2>
                </div>
                <TrendLineChart dataset={periodDataset} />
              </section>

              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Perlu Ditindaklanjuti</h2>
                </div>
                <ul className={styles.followUpList}>
                  {dynamicFollowUps.length === 0 ? (
                    <li className={styles.followUpItem}>
                      <span className={styles.followUpText}>
                        Tidak ada tindak lanjut tertunda.
                      </span>
                    </li>
                  ) : (
                    dynamicFollowUps.map((item) => (
                      <li className={styles.followUpItem} key={item.id}>
                        <span className={styles.followUpText}>{item.label}</span>
                        <button
                          type="button"
                          className={styles.textLink}
                          onClick={() =>
                            handleOpenFollowUp(item.targetTab, item.reference)
                          }
                        >
                          {item.actionLabel}
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </div>

            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Antrean Tugas Hari Ini</h2>
              </div>
              <div
                className={styles.tableWrap}
                role="region"
                tabIndex={0}
                aria-label="Antrean Tugas Hari Ini"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Tugas</th>
                      <th scope="col">Referensi</th>
                      <th scope="col">Status</th>
                      <th scope="col">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todayTaskQueue.length === 0 && (
                      <tr>
                        <td colSpan={4}>
                          {loading
                            ? "Memuat tugas dari server..."
                            : "Tidak ada tugas tertunda."}
                        </td>
                      </tr>
                    )}
                    {todayTaskQueue.map((row) => (
                      <tr key={row.id}>
                        <td>{row.task}</td>
                        <td className={styles.tabular}>{row.reference}</td>
                        <td>
                          <TaskStatusPill status={row.status} />
                        </td>
                        <td>
                          <button
                            type="button"
                            className={styles.textLink}
                            onClick={() => setSelectedTask(row)}
                          >
                            {row.actionLabel}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {activeTab === "pesanan" && (
          <>
            <div className={styles.toolbar}>
              <label className={styles.searchBox}>
                <Search aria-hidden />
                <span className="sr-only">Cari nomor SO atau pelanggan</span>
                <input
                  type="search"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Cari nomor SO atau pelanggan"
                />
              </label>

              <div className={styles.selectControl}>
                <label htmlFor="order-status-filter" className="sr-only">
                  Filter status pesanan
                </label>
                <select
                  id="order-status-filter"
                  value={orderStatusFilter}
                  onChange={(e) =>
                    setOrderStatusFilter(e.target.value as "ALL" | OrderStatus)
                  }
                >
                  <option value="ALL">Semua status</option>
                  <option value="Menunggu verifikasi">
                    Menunggu verifikasi
                  </option>
                  <option value="Perlu cek stok">Perlu cek stok</option>
                  <option value="Siap dikirim">Siap dikirim</option>
                  <option value="Dikirim">Dikirim</option>
                </select>
              </div>

              {can(user, "sales_orders:write") && (
                <button
                  type="button"
                  className={styles.primaryButton}
                  onClick={() => setCreateOrderOpen(true)}
                >
                  Buat Sales Order
                </button>
              )}
            </div>

            <div className={styles.kpiGrid}>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>
                  Menunggu Verifikasi Kredit
                </span>
                <strong className={styles.kpiValue}>
                  {stageCounts["Menunggu verifikasi"]}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Perlu Cek Stok</span>
                <strong className={styles.kpiValue}>
                  {stageCounts["Perlu cek stok"]}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Siap Dikirim</span>
                <strong className={styles.kpiValue}>
                  {stageCounts["Siap dikirim"]}
                </strong>
              </article>
            </div>

            <div className={styles.splitGrid}>
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>
                    Pesanan Terbuka per Tahap
                  </h2>
                </div>
                <OrderStageBarChart
                  stages={[
                    {
                      label: "Menunggu Verifikasi Kredit",
                      count: stageCounts["Menunggu verifikasi"],
                      gradient: ["#1e63f4", "#2985ff"],
                    },
                    {
                      label: "Perlu Cek Stok",
                      count: stageCounts["Perlu cek stok"],
                      gradient: ["#0a76f6", "#159ef7"],
                    },
                    {
                      label: "Siap Dikirim",
                      count: stageCounts["Siap dikirim"],
                      gradient: ["#0699f0", "#0ec4ec"],
                    },
                  ]}
                />
              </section>

              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Perlu Ditindaklanjuti</h2>
                </div>
                <ul className={styles.followUpList}>
                  {orderFollowUps.length === 0 ? (
                    <li className={styles.followUpItem}>
                      <span className={styles.followUpText}>
                        {loading
                          ? "Memuat pesanan dari server..."
                          : "Semua pesanan telah diproses."}
                      </span>
                    </li>
                  ) : (
                    orderFollowUps.map((item) => (
                      <li className={styles.followUpItem} key={item.id}>
                        <span className={styles.followUpText}>{item.label}</span>
                        <button
                          type="button"
                          className={styles.textLink}
                          onClick={() => {
                            const target = orders.find(
                              (o) => o.number === item.reference,
                            );
                            if (target) setSelectedOrderId(target.id);
                          }}
                        >
                          {item.actionLabel}
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </div>

            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Daftar Pesanan</h2>
                <button
                  type="button"
                  className={`${styles.textLink} ${styles.underlinedLink}`}
                  onClick={() => setCustomersOpen(true)}
                >
                  Kelola pelanggan
                </button>
              </div>
              <div
                className={styles.tableWrap}
                role="region"
                tabIndex={0}
                aria-label="Daftar Pesanan"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">No. SO</th>
                      <th scope="col">Pelanggan</th>
                      <th scope="col">Tanggal</th>
                      <th scope="col">Nilai Pesanan</th>
                      <th scope="col">Status</th>
                      <th scope="col">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className={styles.emptyRow}>
                          Tidak ada Sales Order yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredOrders.map((order) => (
                        <tr key={order.id}>
                          <td className={styles.tabular}>{order.number}</td>
                          <td>{order.customerName}</td>
                          <td>{order.dateLabel}</td>
                          <td className={styles.tabular}>
                            {formatRupiahFull(order.amount)}
                          </td>
                          <td>
                            <OrderStatusPill status={order.status} />
                          </td>
                          <td>
                            <button
                              type="button"
                              className={styles.textLink}
                              onClick={() => setSelectedOrderId(order.id)}
                            >
                              {order.actionLabel}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {activeTab === "piutang" && (
          <>
            <div className={styles.filterBar}>
              <label htmlFor="receivables-date" className={styles.filterLabel}>
                Per tanggal
              </label>
              <input
                id="receivables-date"
                type="date"
                className={styles.dateInput}
                value={receivablesDate}
                onChange={(e) => {
                  if (e.target.value) setReceivablesDate(e.target.value);
                }}
              />
            </div>

            <div className={styles.kpiGrid}>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Total Piutang</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahCompact(receivablesSnapshot.totalReceivables)}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Lewat Jatuh Tempo</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahCompact(receivablesSnapshot.overdueReceivables)}
                </strong>
              </article>
              <article className={styles.kpiCard}>
                <span className={styles.kpiLabel}>Pembayaran Bulan Ini</span>
                <strong className={styles.kpiValue}>
                  {formatRupiahCompact(receivablesSnapshot.paymentsThisMonth)}
                </strong>
              </article>
            </div>

            <div className={styles.splitGrid}>
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Aging Piutang</h2>
                </div>
                <AgingBars buckets={receivablesSnapshot.aging} />
              </section>

              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Prioritas Penagihan</h2>
                </div>
                <ul className={styles.followUpList}>
                  {receivablesSnapshot.priorities.map((item) => (
                    <li className={styles.priorityItem} key={item.id}>
                      <div className={styles.priorityMain}>
                        <span className={styles.priorityCustomer}>
                          {item.customerName}
                        </span>
                        <span className={styles.priorityInvoice}>
                          {item.invoiceNumber}
                        </span>
                        <span className={`${styles.pill} ${styles.pillDanger}`}>
                          {item.overdueDays} hari terlambat
                        </span>
                      </div>
                      <div className={styles.priorityRight}>
                        <span className={styles.priorityAmount}>
                          {formatRupiahCompact(item.amount)}
                        </span>
                        <button
                          type="button"
                          className={styles.textLink}
                          onClick={() => {
                            const target = invoices.find(
                              (inv) => inv.number === item.invoiceNumber,
                            );
                            if (target) setSelectedInvoiceId(target.id);
                          }}
                        >
                          Lihat invoice
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Daftar Invoice</h2>
                <div className={styles.headerControls}>
                  <label className={styles.searchBox}>
                    <Search aria-hidden />
                    <span className="sr-only">Cari invoice atau pelanggan</span>
                    <input
                      type="search"
                      value={invoiceSearch}
                      onChange={(e) => setInvoiceSearch(e.target.value)}
                      placeholder="Cari invoice atau pelanggan"
                    />
                  </label>
                  <div className={styles.selectControl}>
                    <label htmlFor="invoice-status-filter" className="sr-only">
                      Filter status invoice
                    </label>
                    <select
                      id="invoice-status-filter"
                      value={invoiceStatusFilter}
                      onChange={(e) =>
                        setInvoiceStatusFilter(
                          e.target.value as "ALL" | InvoiceStatus,
                        )
                      }
                    >
                      <option value="ALL">Semua status</option>
                      <option value="Perlu pencocokan">Perlu pencocokan</option>
                      <option value="Menunggu pembayaran">
                        Menunggu pembayaran
                      </option>
                      <option value="Lewat jatuh tempo">
                        Lewat jatuh tempo
                      </option>
                      <option value="Lunas">Lunas</option>
                    </select>
                  </div>
                </div>
              </div>
              <div
                className={styles.tableWrap}
                role="region"
                tabIndex={0}
                aria-label="Daftar Invoice"
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Invoice</th>
                      <th scope="col">Pelanggan</th>
                      <th scope="col">Jatuh Tempo</th>
                      <th scope="col">Sisa Tagihan</th>
                      <th scope="col">Status</th>
                      <th scope="col">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={6} className={styles.emptyRow}>
                          Tidak ada invoice yang cocok dengan filter.
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className={styles.tabular}>{inv.number}</td>
                          <td>{inv.customerName}</td>
                          <td>{inv.dueDateLabel}</td>
                          <td className={styles.tabular}>
                            {formatRupiahCompact(inv.remainingAmount)}
                          </td>
                          <td>
                            <InvoiceStatusPill status={inv.status} />
                          </td>
                          <td>
                            <button
                              type="button"
                              className={styles.textLink}
                              onClick={() => setSelectedInvoiceId(inv.id)}
                            >
                              {inv.actionLabel}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>

      <CreateOrderDrawer
        open={createOrderOpen}
        onOpenChange={setCreateOrderOpen}
        user={user}
        customers={customers}
        products={products}
        warehouses={warehouses}
        onCreateOrder={handleCreateOrder}
      />
      <CustomersDrawer
        open={customersOpen}
        onOpenChange={setCustomersOpen}
        customers={customers}
      />
      <OrderDetailDrawer
        order={selectedOrder}
        onOpenChange={(open) => {
          if (!open) setSelectedOrderId(null);
        }}
        user={user}
        onAdvanceOrder={handleAdvanceOrder}
      />
      <InvoiceDetailDrawer
        invoice={selectedInvoice}
        onOpenChange={(open) => {
          if (!open) setSelectedInvoiceId(null);
        }}
        user={user}
        onRecordPayment={handleRecordPayment}
        onVerifyMatching={handleVerifyMatching}
      />
      <TaskDetailDrawer
        task={selectedTask}
        onOpenChange={(open) => {
          if (!open) setSelectedTask(null);
        }}
        onNavigateTarget={handleOpenFollowUp}
      />
    </section>
  );
}
