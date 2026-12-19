import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

const DEFAULT_BACKEND_URL = "https://backend-sia.vercel.app";

function resolveBackendBaseUrl(): string {
  const rawBaseUrl =
    process.env.NEXT_PUBLIC_API_URL ||
    process.env.BE_API_URL ||
    DEFAULT_BACKEND_URL;

  return rawBaseUrl.trim().replace(/\/+$/, "");
}

function normalizeSetCookie(rawCookie: string, isHttps: boolean): string {
  const parts = rawCookie
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return rawCookie;

  const [nameValue, ...attrs] = parts;
  const filteredAttrs = attrs.filter((attr) => {
    const lower = attr.toLowerCase();
    return (
      !lower.startsWith("domain=") &&
      !lower.startsWith("samesite=") &&
      !lower.startsWith("path=") &&
      lower !== "secure"
    );
  });

  filteredAttrs.push("Path=/", "SameSite=Lax");
  if (isHttps) {
    filteredAttrs.push("Secure");
  }

  return [nameValue, ...filteredAttrs].join("; ");
}

async function proxyRequest(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { path } = await context.params;
    const baseUrl = resolveBackendBaseUrl();

    if (!baseUrl) {
      throw new Error("URL backend belum dikonfigurasi");
    }

    const endpoint = path.map(encodeURIComponent).join("/");
    const url = `${baseUrl}/api/${endpoint}${request.nextUrl.search}`;

    const headers = new Headers();

    const cookie = request.headers.get("cookie");
    const contentType = request.headers.get("content-type");
    const authorization = request.headers.get("authorization");
    const idempotencyKey = request.headers.get("idempotency-key");

    if (cookie) headers.set("cookie", cookie);
    if (contentType) headers.set("content-type", contentType);
    if (authorization) headers.set("authorization", authorization);
    if (idempotencyKey) headers.set("idempotency-key", idempotencyKey);

    const options: RequestInit = {
      method: request.method,
      headers,
      cache: "no-store",
    };

    if (!["GET", "HEAD"].includes(request.method)) {
      options.body = await request.text();
    }

    console.log("PROXY TARGET:", url);
    console.log("PROXY METHOD:", request.method);

    const isHttps =
      request.nextUrl.protocol === "https:" ||
      request.headers.get("x-forwarded-proto") === "https";

    const response = await fetch(url, options);

    const responseHeaders = new Headers();
    const responseContentType = response.headers.get("content-type");

    if (responseContentType) {
      responseHeaders.set("content-type", responseContentType);
    }

    // Teruskan cookie dari BE ke browser melalui FE (dinormalisasi untuk domain FE)
    for (const setCookie of response.headers.getSetCookie()) {
      responseHeaders.append("set-cookie", normalizeSetCookie(setCookie, isHttps));
    }

    return new NextResponse(await response.text(), {
      status: response.status,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error("Backend Proxy Error:", error);

    return NextResponse.json(
      {
        success: false,
        message: "Tidak dapat terhubung ke backend",
      },
      { status: 502 }
    );
  }
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;