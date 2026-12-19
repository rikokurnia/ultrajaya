"use client";

import { useState, type FormEvent } from "react";
import type { EmployeeRecord, PayrollPeriodKey } from "./data";
import styles from "./penggajian.module.css";

/**
 * Input rekap absensi & lembur bulanan oleh staf SDM dan payroll,
 * menggantikan input langsung dari backend/database.
 */
export function AttendanceRecapForm({
  employees,
  periodKey,
  periodLabel,
  onSubmit,
  onAutoFill,
}: {
  employees: EmployeeRecord[];
  periodKey: PayrollPeriodKey;
  periodLabel: string;
  onSubmit: (input: {
    employeeId: string;
    periodKey: PayrollPeriodKey;
    hoursWorked: number;
    overtimeHours: number;
    shiftLabel: string;
  }) => Promise<boolean>;
  onAutoFill?: () => Promise<void>;
}) {
  const [autoPending, setAutoPending] = useState(false);
  const [employeeId, setEmployeeId] = useState("");
  const [hoursWorked, setHoursWorked] = useState("176");
  const [overtimeHours, setOvertimeHours] = useState("0");
  const [shiftLabel, setShiftLabel] = useState("Pagi");
  const [pending, setPending] = useState(false);

  const hours = Number(hoursWorked);
  const overtime = Number(overtimeHours);
  const valid =
    employeeId !== "" &&
    Number.isFinite(hours) &&
    hours > 0 &&
    Number.isFinite(overtime) &&
    overtime >= 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid || pending) return;
    setPending(true);
    const ok = await onSubmit({
      employeeId,
      periodKey,
      hoursWorked: hours,
      overtimeHours: overtime,
      shiftLabel,
    });
    setPending(false);
    if (ok) {
      setEmployeeId("");
      setOvertimeHours("0");
    }
  }

  return (
    <section className={styles.card}>
      <div className={styles.cardHeader}>
        <div className={styles.cardHeaderStack}>
          <h2 className={styles.cardTitle}>
            Input Absensi &amp; Lembur — {periodLabel}
          </h2>
          <p className={styles.cardSubtitle}>
            Rekap jam kerja dan jam lembur (SPKL) per karyawan. Rekap yang belum
            diverifikasi dapat diinput ulang untuk koreksi. Tombol Isi Otomatis
            mengisi semua karyawan aktif (hari kerja × 8 jam, lembur dari SPKL).
          </p>
        </div>
        {onAutoFill && (
          <button
            type="button"
            className={styles.primaryButton}
            disabled={autoPending}
            onClick={async () => {
              setAutoPending(true);
              try {
                await onAutoFill();
              } finally {
                setAutoPending(false);
              }
            }}
          >
            {autoPending ? "Mengisi…" : "Isi Otomatis Semua Karyawan"}
          </button>
        )}
      </div>
      <form
        onSubmit={handleSubmit}
        className={styles.filterBar}
        aria-label="Input rekap absensi dan lembur"
      >
        <label className={styles.filterLabel} htmlFor="recap-employee">
          Karyawan
        </label>
        <div className={styles.selectControl}>
          <select
            id="recap-employee"
            value={employeeId}
            onChange={(e) => setEmployeeId(e.target.value)}
            required
          >
            <option value="">Pilih karyawan</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name} · {emp.department}
              </option>
            ))}
          </select>
        </div>
        <label className={styles.filterLabel} htmlFor="recap-hours">
          Jam kerja
        </label>
        <label className={styles.searchBox}>
          <input
            id="recap-hours"
            type="number"
            min={1}
            max={300}
            step={0.5}
            inputMode="decimal"
            value={hoursWorked}
            onChange={(e) => setHoursWorked(e.target.value)}
            required
          />
        </label>
        <label className={styles.filterLabel} htmlFor="recap-overtime">
          Jam lembur
        </label>
        <label className={styles.searchBox}>
          <input
            id="recap-overtime"
            type="number"
            min={0}
            max={120}
            step={0.5}
            inputMode="decimal"
            value={overtimeHours}
            onChange={(e) => setOvertimeHours(e.target.value)}
          />
        </label>
        <label className={styles.filterLabel} htmlFor="recap-shift">
          Shift
        </label>
        <div className={styles.selectControl}>
          <select
            id="recap-shift"
            value={shiftLabel}
            onChange={(e) => setShiftLabel(e.target.value)}
          >
            <option value="Pagi">Pagi</option>
            <option value="Siang">Siang</option>
            <option value="Malam">Malam</option>
          </select>
        </div>
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={!valid || pending}
        >
          {pending ? "Menyimpan…" : "Simpan Rekap"}
        </button>
      </form>
    </section>
  );
}
