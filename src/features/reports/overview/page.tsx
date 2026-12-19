"use client";

import { useState } from "react";
import Link from "next/link";
import type { User } from "@/shared/contracts/auth";
import { canViewCycle } from "@/lib/auth/permissions";
import { CYCLES, type CycleKey } from "@/shared/cycles";
import { JournalsView } from "@/features/finance/journals-view";
import { FinancialStatementsView } from "@/features/finance/financial-statements-view";
import { PeriodClosingPanel } from "@/features/finance/period-closing-panel";
import {
  CycleOperationalReportPanel,
  type OperationalDocument,
} from "@/features/reports/cycle-operational-report-panel";
import {
  ProductionJournalPanel,
  type ProductionReportDocumentKey,
} from "@/features/cycles/produksi/production-journal-panel";
import styles from "@/components/foundation.module.css";
import productionStyles from "@/features/cycles/produksi/produksi.module.css";

type ViewMode = "laporan" | "jurnal";
type ReportDocument = {
  key: string;
  title: string;
  description: string;
  href: string;
  journalSources?: readonly string[];
  /** Mode Laporan: sub-tab jurnal pasangan untuk tombol "Lihat jurnal terkait". */
  relatedJournal?: string;
  operationalDocument?: OperationalDocument;
  productionDocumentKey?: ProductionReportDocumentKey;
};

const DOCUMENTS: Record<
  CycleKey,
  Record<ViewMode, ReportDocument[]>
> = {
  pendapatan: {
    laporan: [
      {
        key: "piutang",
        relatedJournal: "sales-journal",
        operationalDocument: "piutang",
        title: "Piutang",
        description:
          "Tinjau saldo piutang, umur tagihan, serta tindak lanjut invoice pelanggan.",
        href: "/cycles/pendapatan?tab=piutang",
      },
      {
        key: "kas",
        relatedJournal: "cash-receipt-journal",
        operationalDocument: "kas",
        title: "Kas",
        description:
          "Lihat aktivitas penerimaan kas dan rekonsiliasi pembayaran pada siklus pendapatan.",
        href: "/cycles/pendapatan",
      },
    ],
    jurnal: [
      {
        key: "sales-journal",
        title: "Sales Journal",
        description:
          "Jurnal transaksi penjualan, piutang pelanggan, dan pajak keluaran.",
        href: "/cycles/pendapatan?tab=piutang",
        journalSources: ["PENJUALAN_KREDIT", "CUSTOMER_INVOICE"],
      },
      {
        key: "cash-receipt-journal",
        title: "Cash Receipt Journal (Penerimaan Kas)",
        description:
          "Jurnal penerimaan kas dari penjualan tunai dan pelunasan piutang pelanggan.",
        href: "/cycles/pendapatan",
        journalSources: ["PENJUALAN_TUNAI", "PENERIMAAN_KAS", "CASH_RECEIPT"],
      },
    ],
  },
  pengeluaran: {
    laporan: [
      {
        key: "utang",
        relatedJournal: "purchase-journal",
        operationalDocument: "utang",
        title: "Utang",
        description:
          "Tinjau saldo utang pemasok, faktur, dan status pembayarannya.",
        href: "/cycles/pengeluaran?tab=utang",
      },
      {
        key: "kas",
        relatedJournal: "cash-disbursement-journal",
        operationalDocument: "kas",
        title: "Kas",
        description:
          "Lihat pembayaran pemasok dan pengeluaran kas pada siklus pengeluaran.",
        href: "/cycles/pengeluaran?tab=utang",
      },
    ],
    jurnal: [
      {
        key: "purchase-journal",
        title: "Jurnal Pembelian",
        description:
          "Jurnal pembelian bahan/barang dan pencatatan kewajiban kepada pemasok.",
        href: "/cycles/pengeluaran?tab=pembelian",
        journalSources: ["TRANSAKSI_UTANG", "PENGUJIAN"],
      },
      {
        key: "cash-disbursement-journal",
        title: "Jurnal Pengeluaran Kas",
        description:
          "Jurnal pembayaran utang pemasok dan transaksi pengeluaran kas.",
        href: "/cycles/pengeluaran?tab=utang",
        journalSources: ["PEMBAYARAN"],
      },
    ],
  },
  produksi: {
    laporan: [
      {
        key: "production-cost",
        relatedJournal: "finished-goods",
        title: "Laporan Biaya Produksi",
        description:
          "Ringkasan biaya bahan baku, upah langsung, overhead, dan HPP per batch.",
        href: "/cycles/produksi?tab=gudang-hpp",
        productionDocumentKey: "production-cost",
      },
    ],
    jurnal: [
      {
        key: "raw-material-usage",
        title: "Jurnal Pemakaian Bahan Baku",
        description:
          "Pemakaian bahan baku yang dibebankan ke Barang Dalam Proses.",
        href: "/cycles/produksi?tab=gudang-hpp",
        journalSources: ["PRODUKSI_PEMAKAIAN_BAHAN"],
        productionDocumentKey: "raw-material-usage",
      },
      {
        key: "direct-labor-overhead",
        title: "Jurnal Upah Langsung & Overhead",
        description:
          "Akumulasi biaya tenaga kerja langsung dan overhead produksi.",
        href: "/cycles/produksi?tab=gudang-hpp",
        journalSources: ["PRODUKSI_TKL", "PRODUKSI_BOP"],
        productionDocumentKey: "direct-labor-overhead",
      },
      {
        key: "finished-goods",
        title: "Jurnal Produk Selesai",
        description:
          "Pemindahan biaya batch selesai dari Barang Dalam Proses ke persediaan barang jadi.",
        href: "/cycles/produksi?tab=gudang-hpp",
        journalSources: ["PRODUKSI_PENYELESAIAN"],
        productionDocumentKey: "finished-goods",
      },
    ],
  },
  penggajian: {
    laporan: [
      {
        key: "payroll-summary",
        relatedJournal: "payroll-accrual",
        operationalDocument: "payroll-summary",
        title: "Rekap Penggajian",
        description:
          "Ringkasan periode penggajian dan komponen biaya karyawan.",
        href: "/cycles/penggajian?tab=penggajian",
      },
    ],
    jurnal: [
      {
        key: "payroll-accrual",
        title: "Jurnal Gaji (termasuk BPJS perusahaan)",
        description:
          "Akrual beban gaji dan kontribusi BPJS yang ditanggung perusahaan.",
        href: "/cycles/penggajian?tab=penggajian",
        journalSources: ["PENGGAJIAN_AKRUAL"],
      },
      {
        key: "payroll-payment",
        title: "Jurnal Pembayaran Gaji",
        description:
          "Pencatatan pembayaran gaji kepada karyawan.",
        href: "/cycles/penggajian?tab=penggajian",
        journalSources: ["PENGGAJIAN_PEMBAYARAN"],
      },
      {
        key: "tax-bpjs-remittance",
        title: "Jurnal Setoran Pajak & BPJS",
        description:
          "Pencatatan setoran PPh 21 dan kewajiban BPJS.",
        href: "/tax",
        // Setoran PPh 21 & BPJS belum membentuk jurnal otomatis; rinciannya ada di menu Pajak.
        journalSources: [],
      },
    ],
  },
};

export function ReportsPage({
  user,
  initialCycle: requestedCycle,
  initialView,
  initialDocument,
}: {
  user: User;
  initialCycle?: string;
  initialView?: string;
  initialDocument?: string;
}) {
  // Semua Finance (staf & Manager Finance) boleh melihat seluruh laporan
  // dan jurnal; peran lain hanya siklus yang ditugaskan.
  const isFinance =
    user.finance === true ||
    user.financeReader === true ||
    user.role === "FINANCE_STAFF";
  const allowedCycles = isFinance
    ? CYCLES
    : CYCLES.filter((cycle) => canViewCycle(user, cycle.key));
  // Deep link opsional, mis. /reports?cycle=penggajian&view=jurnal&doc=payroll-accrual
  const initialCycle =
    allowedCycles.find((cycle) => cycle.key === requestedCycle)?.key ??
    allowedCycles[0]?.key ??
    "pendapatan";
  const initialMode: ViewMode = initialView === "jurnal" ? "jurnal" : "laporan";
  const [activeCycle, setActiveCycle] = useState<CycleKey>(initialCycle);
  const [viewMode, setViewMode] = useState<ViewMode>(initialMode);
  // Laporan keuangan bersifat perusahaan (lintas siklus), hanya untuk Finance.
  const [showStatements, setShowStatements] = useState(
    isFinance && initialView === "keuangan",
  );
  const [activeDocument, setActiveDocument] = useState(
    DOCUMENTS[initialCycle][initialMode].find((d) => d.key === initialDocument)
      ?.key ?? DOCUMENTS[initialCycle][initialMode][0].key,
  );

  const visibleCycle = allowedCycles.some(
    (cycle) => cycle.key === activeCycle,
  )
    ? activeCycle
    : allowedCycles[0]?.key;
  const cycleInfo = CYCLES.find((cycle) => cycle.key === visibleCycle);
  const documents = visibleCycle ? DOCUMENTS[visibleCycle][viewMode] : [];
  const selectedDocument =
    documents.find((document) => document.key === activeDocument) ??
    documents[0];

  function selectCycle(cycle: CycleKey) {
    setActiveCycle(cycle);
    setActiveDocument(DOCUMENTS[cycle][viewMode][0].key);
  }

  function selectViewMode(mode: ViewMode) {
    setShowStatements(false);
    setViewMode(mode);
    if (visibleCycle) {
      setActiveDocument(DOCUMENTS[visibleCycle][mode][0].key);
    }
  }

  // "Lihat jurnal terkait": pindah ke mode Jurnal pada siklus yang sama dan
  // langsung buka sub-tab jurnal pasangannya.
  function openRelatedJournal(document: ReportDocument) {
    if (!visibleCycle) return;
    const target =
      DOCUMENTS[visibleCycle].jurnal.find((d) => d.key === document.relatedJournal)?.key ??
      DOCUMENTS[visibleCycle].jurnal[0].key;
    setShowStatements(false);
    setViewMode("jurnal");
    setActiveDocument(target);
  }

  return (
    <section>
      <header className={styles.banner}>
        <h1>Laporan</h1>
      </header>

      {allowedCycles.length === 0 || !visibleCycle || !cycleInfo ? (
        <section className={productionStyles.card}>
          <div className={productionStyles.cardTitleGroup}>
            <h2 className={productionStyles.cardTitle}>Laporan Siklus</h2>
            <p>
              Akun Anda belum memiliki penugasan siklus aktif untuk melihat laporan.
            </p>
          </div>
        </section>
      ) : (
        <>
          {/* Navigasi utama: jenis tampilan di atas pilihan siklus. */}
          <div className={styles.reportNav}>
            <div className={styles.segmented} role="group" aria-label="Pilih tampilan laporan">
              <button
                type="button"
                className={styles.segmentedButton}
                aria-pressed={!showStatements && viewMode === "laporan"}
                onClick={() => selectViewMode("laporan")}
              >
                Laporan
              </button>
              <button
                type="button"
                className={styles.segmentedButton}
                aria-pressed={!showStatements && viewMode === "jurnal"}
                onClick={() => selectViewMode("jurnal")}
              >
                Jurnal
              </button>
              {isFinance && (
                <button
                  type="button"
                  className={styles.segmentedButton}
                  aria-pressed={showStatements}
                  onClick={() => setShowStatements(true)}
                >
                  Laporan Keuangan
                </button>
              )}
            </div>
            {showStatements && (
              <span className={styles.reportNavHint}>
                Konsolidasi seluruh siklus PT Ultrajaya
              </span>
            )}
          </div>

          {showStatements ? (
            <div className={styles.reportCyclePanel}>
              <FinancialStatementsView
                canWriteReconciliation={user.role === "FINANCE_STAFF"}
                canFinalizeReconciliation={
                  user.role === "MANAGER_APPROVER" && user.finance === true
                }
                extra={
                  <PeriodClosingPanel
                    canClose={
                      user.role === "MANAGER_APPROVER" && user.finance === true
                    }
                  />
                }
              />
            </div>
          ) : (
            <>
              <div
                className={styles.reportTabs}
                role="tablist"
                aria-label="Pilih siklus laporan"
              >
                {allowedCycles.map((cycle) => (
                  <button
                    key={cycle.key}
                    type="button"
                    role="tab"
                    aria-selected={visibleCycle === cycle.key}
                    aria-controls="report-cycle-panel"
                    id={`report-cycle-tab-${cycle.key}`}
                    onClick={() => selectCycle(cycle.key)}
                  >
                    Siklus {cycle.title}
                  </button>
                ))}
              </div>

              <div
                id="report-cycle-panel"
                role="tabpanel"
                aria-labelledby={`report-cycle-tab-${visibleCycle}`}
                className={styles.reportCyclePanel}
              >
                <div
                  className={styles.reportTabs}
                  role="tablist"
                  aria-label={`Dokumen ${viewMode} siklus ${cycleInfo.title}`}
                >
                  {documents.map((document) => (
                    <button
                      key={document.key}
                      type="button"
                      role="tab"
                      aria-selected={(selectedDocument?.key ?? "") === document.key}
                      aria-controls="report-document-panel"
                      id={`report-document-tab-${document.key}`}
                      onClick={() => setActiveDocument(document.key)}
                    >
                      {document.title}
                    </button>
                  ))}
                </div>

                {selectedDocument && (
                  <div
                    id="report-document-panel"
                    role="tabpanel"
                    aria-labelledby={`report-document-tab-${selectedDocument.key}`}
                    className={styles.reportDocumentPanel}
                  >
                    {visibleCycle === "produksi" &&
                    selectedDocument.productionDocumentKey ? (
                      <>
                        {viewMode === "laporan" && (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
                            {isFinance && (
                              <button
                                type="button"
                                className={productionStyles.secondaryButton}
                                onClick={() => openRelatedJournal(selectedDocument)}
                              >
                                Lihat jurnal terkait
                              </button>
                            )}
                            <Link href={selectedDocument.href} className={productionStyles.primaryButton}>
                              Buka modul Siklus {cycleInfo.title}
                            </Link>
                          </div>
                        )}
                        <ProductionJournalPanel
                          key={selectedDocument.productionDocumentKey}
                          user={user}
                          documentKey={selectedDocument.productionDocumentKey}
                        />
                      </>
                    ) : viewMode === "laporan" &&
                      selectedDocument.operationalDocument &&
                      visibleCycle !== "produksi" ? (
                      <CycleOperationalReportPanel
                        key={`${visibleCycle}-${selectedDocument.key}`}
                        cycle={visibleCycle}
                        document={selectedDocument.operationalDocument}
                        title={selectedDocument.title}
                        description={selectedDocument.description}
                        cycleTitle={cycleInfo.title}
                        moduleHref={selectedDocument.href}
                        canOpenJournal={isFinance}
                        onOpenJournal={() => openRelatedJournal(selectedDocument)}
                      />
                    ) : isFinance ? (
                      <JournalsView
                        key={`${visibleCycle}-${selectedDocument.key}`}
                        cycle={visibleCycle}
                        sources={selectedDocument.journalSources}
                        documentTitle={selectedDocument.title}
                        postableCycles={
                          user.role === "FINANCE_STAFF" &&
                          canViewCycle(user, "pengeluaran")
                            ? ["pengeluaran"]
                            : []
                        }
                      />
                    ) : (
                      <section className={productionStyles.card}>
                        <div className={productionStyles.cardHeader}>
                          <div className={productionStyles.cardTitleGroup}>
                            <h2 className={productionStyles.cardTitle}>
                              {selectedDocument.title}
                            </h2>
                            <p>{selectedDocument.description}</p>
                          </div>
                          <Link
                            href={selectedDocument.href}
                            className={productionStyles.primaryButton}
                          >
                            Buka Siklus {cycleInfo.title}
                          </Link>
                        </div>
                        <div className={productionStyles.drawerNotice}>
                          <p>
                            Buku jurnal hanya dapat dibuka oleh Finance (staf dan
                            Manager Finance). Transaksi sumbernya tetap dapat
                            dilihat pada modul siklus.
                          </p>
                        </div>
                      </section>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
