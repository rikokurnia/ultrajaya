import { z } from "zod";

const jurnalStatusSchema = z.enum(["Draft", "Diposting"]).nullable();

const jurnalRecordSchema = z.object({
  jurnal_id: z.number().int().positive(),
  no_jurnal: z.string().nullable(),
  tanggal_jurnal: z.string().nullable(),
  deskripsi: z.string().nullable(),
  jenis_sumber: z.string().nullable(),
  sumber_id: z.number().int().positive().nullable(),
  status: jurnalStatusSchema,
  dibuat_oleh: z.number().int(),
  diposting_oleh: z.number().int().nullable(),
  tanggal_posting: z.string().nullable(),
});

const jurnalDetailSchema = z.object({
  jurnal_detail_id: z.number().int().positive(),
  jurnal_id: z.number().int().positive(),
  akun_id: z.number().int().positive(),
  debit: z.union([z.number(), z.string()]).nullable(),
  kredit: z.union([z.number(), z.string()]).nullable(),
});

const jurnalDetailRecordSchema = jurnalRecordSchema.extend({
  details: z.array(jurnalDetailSchema),
});

const jurnalListSchema = z.object({
  items: z.array(jurnalRecordSchema),
  total: z.number().int().nonnegative(),
  nextCursor: z.number().int().positive().nullable(),
});

export type JurnalProduksiRecord = z.infer<typeof jurnalRecordSchema>;
export type JurnalProduksiDetail = z.infer<typeof jurnalDetailSchema>;
export type JurnalProduksiWithDetails = z.infer<
  typeof jurnalDetailRecordSchema
>;
export type JurnalProduksiList = z.infer<typeof jurnalListSchema>;

export class JurnalProduksiApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "JurnalProduksiApiError";
  }
}

type JurnalListFilters = {
  status?: "Draft" | "Diposting";
  tanggal_mulai?: string;
  tanggal_akhir?: string;
  cursor?: number;
};

export type JurnalProduksiCreateInput = {
  tanggal_jurnal: string;
  deskripsi: string;
  jenis_sumber:
    | "PRODUKSI_PEMAKAIAN_BAHAN"
    | "PRODUKSI_TKL"
    | "PRODUKSI_BOP"
    | "PRODUKSI_PENYELESAIAN"
    | "PRODUKSI_KERUGIAN_ABNORMAL";
  sumber_id: number;
  details: Array<{
    akun_id: number;
    debit: number | string;
    kredit: number | string;
  }>;
};

const API_PATH = "/api/backend/siklus-produksi/akuntansi/jurnal";

async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${API_PATH}${path}`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new JurnalProduksiApiError(
      `Backend mengembalikan response yang tidak valid (${response.status}).`,
      response.status,
    );
  }

  const envelope = z
    .object({
      success: z.boolean().optional(),
      message: z.string().optional(),
      data: z.unknown().optional(),
    })
    .passthrough()
    .safeParse(payload);

  const payloadMessage =
    typeof payload === "object" &&
    payload !== null &&
    "message" in payload &&
    typeof payload.message === "string"
      ? payload.message
      : null;
  const authorizationReason =
    typeof payload === "object" &&
    payload !== null &&
    "authorization" in payload &&
    typeof payload.authorization === "string"
      ? payload.authorization
      : null;
  const authorizationMessage =
    authorizationReason === "ROLE_DUTY_NOT_ALLOWED"
      ? "Role pengguna belum mendapat duty jurnal."
      : authorizationReason === "CYCLE_ASSIGNMENT_NOT_FOUND"
        ? "Pengguna belum memiliki assignment Siklus Produksi yang aktif."
        : authorizationReason === "DUTY_NOT_ASSIGNED"
          ? "Duty jurnal belum ditetapkan pada assignment pengguna."
          : authorizationReason === "ACCOUNT_INACTIVE"
            ? "Akun pengguna tidak aktif."
            : authorizationReason === "USER_NOT_FOUND"
              ? "Pengguna tidak ditemukan pada data aplikasi."
              : null;

  if (!response.ok || envelope.success === false) {
    throw new JurnalProduksiApiError(
      [
        payloadMessage ?? `Permintaan gagal (${response.status}).`,
        authorizationMessage,
      ]
        .filter((message): message is string => message !== null)
        .join(" "),
      response.status,
    );
  }

  if (!envelope.success || envelope.data === undefined) {
    throw new JurnalProduksiApiError(
      "Struktur response jurnal produksi tidak sesuai kontrak.",
      response.status,
    );
  }

  const parsedData = schema.safeParse(envelope.data);
  if (!parsedData.success) {
    throw new JurnalProduksiApiError(
      "Data jurnal produksi dari backend tidak valid.",
      response.status,
    );
  }

  return parsedData.data;
}

export function listJurnalProduksi(
  filters: JurnalListFilters,
): Promise<JurnalProduksiList> {
  const params = new URLSearchParams({ limit: "20" });

  if (filters.status) params.set("status", filters.status);
  if (filters.tanggal_mulai) {
    params.set("tanggal_mulai", filters.tanggal_mulai);
  }
  if (filters.tanggal_akhir) {
    params.set("tanggal_akhir", filters.tanggal_akhir);
  }
  if (filters.cursor !== undefined) {
    params.set("cursor", String(filters.cursor));
  }

  return request(`?${params.toString()}`, jurnalListSchema);
}

export function getJurnalProduksiById(
  id: number,
): Promise<JurnalProduksiWithDetails> {
  return request(`/${id}`, jurnalDetailRecordSchema);
}

export function createJurnalProduksi(
  input: JurnalProduksiCreateInput,
): Promise<JurnalProduksiWithDetails> {
  return request("", jurnalDetailRecordSchema, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function updateJurnalProduksi(
  id: number,
  input: JurnalProduksiCreateInput,
): Promise<JurnalProduksiWithDetails> {
  return request(`/${id}`, jurnalDetailRecordSchema, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function postJurnalProduksi(
  id: number,
): Promise<JurnalProduksiWithDetails> {
  return request(`/${id}/post`, jurnalDetailRecordSchema, {
    method: "POST",
  });
}
