export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";

export function formatINR(amount: number | undefined | null, compact = false): string {
  const val = Number(amount ?? 0);
  if (!Number.isFinite(val)) return "₹0";
  if (compact) {
    const abs = Math.abs(val);
    if (abs >= 10_000_000) {
      return `₹${(val / 10_000_000).toFixed(2)} Cr`;
    }
    if (abs >= 100_000) {
      return `₹${(val / 100_000).toFixed(2)} L`;
    }
  }
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: val % 1 === 0 ? 0 : 2,
  }).format(val);
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
  } catch {
    const err = new Error(
      "Agent runtime unreachable — the connection was interrupted. Check the backend is running and retry."
    ) as Error & { status?: number };
    err.status = 0;
    throw err;
  }
  if (!res.ok) {
    // Body can only be consumed once: read as text, then try JSON.
    const rawBody = await res.text().catch(() => "");
    let errPayload: unknown = rawBody;
    try {
      errPayload = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      errPayload = rawBody;
    }
    const err = new Error(
      typeof errPayload === "object" && errPayload !== null && "detail" in errPayload
        ? typeof (errPayload as { detail: unknown }).detail === "string"
          ? (errPayload as { detail: string }).detail
          : JSON.stringify((errPayload as { detail: unknown }).detail)
        : `HTTP ${res.status}`
    ) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = errPayload;
    throw err;
  }
  return res.json() as Promise<T>;
}
