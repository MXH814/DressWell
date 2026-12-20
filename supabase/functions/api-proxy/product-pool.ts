// These three routes use AIDAP directly, including when a separate client API is bound.
export const poolPath = /^\/api\/v1\/product-pool\/(stats|import|batches\/([A-Za-z0-9_-]{1,100}))\/?$/;

type Row = Record<string, unknown>;
const MAX_BYTES = 2 * 1024 * 1024;
const platforms = new Set([
  "suning",
  "taobao",
  "tmall",
  "vipshop",
  "xianyu",
  "jd",
  "dewu",
  "pdd",
  "douyin",
  "manual",
]);
const stockStates = new Set(["in_stock", "out_of_stock", "unknown"]);

export class PoolError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !value.includes("\0");
}

function httpUrl(value: unknown) {
  return text(value) && /^https?:\/\//i.test(value) && URL.canParse(value);
}

async function readBatch(req: Request): Promise<Row> {
  if (!req.body) throw new PoolError(400, "INVALID_BATCH", "Missing JSON body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, body = "";
  let batch: unknown;
  try {
    for await (const chunk of req.body) {
      bytes += chunk.byteLength;
      if (bytes > MAX_BYTES) throw new PoolError(413, "BATCH_TOO_LARGE", "Maximum 2 MiB per batch");
      body += decoder.decode(chunk, { stream: true });
    }
    batch = JSON.parse(body + decoder.decode());
  } catch (e) {
    if (e instanceof PoolError) throw e;
    throw new PoolError(400, "INVALID_BATCH", "Invalid UTF-8 JSON");
  }
  if (
    !isRow(batch) || !text(batch.batchSource) || !Array.isArray(batch.items) ||
    batch.items.length < 1 || batch.items.length > 500
  ) {
    throw new PoolError(400, "INVALID_BATCH", "Expected batchSource and 1–500 items");
  }
  const seen = new Set<string>();
  for (const [i, item] of batch.items.entries()) {
    if (
      !isRow(item) || !text(item.platform) || !platforms.has(item.platform) ||
      !text(item.externalId) || item.externalId !== item.externalId.trim() ||
      item.externalId.length > 256 ||
      !text(item.title) || !text(item.price) || !/^\d{1,12}(\.\d{1,2})?$/.test(item.price) ||
      item.currency !== "CNY" || !text(item.stockStatus) || !stockStates.has(item.stockStatus) ||
      !httpUrl(item.productUrl) || (item.imageUrl != null && !httpUrl(item.imageUrl)) ||
      (item.rawPayload !== undefined && !isRow(item.rawPayload)) ||
      ["shopName", "shopType", "brandHint"].some((k) => item[k] != null && typeof item[k] !== "string")
    ) {
      throw new PoolError(400, "INVALID_PRODUCT", "Invalid product at items[" + i + "]");
    }
    const key = item.platform + ":" + item.externalId;
    if (seen.has(key)) {
      throw new PoolError(
        400,
        "DUPLICATE_PRODUCT",
        "Duplicate platform + externalId at items[" + i + "]",
      );
    }
    seen.add(key);
  }
  return { batchSource: batch.batchSource, items: batch.items };
}

function requireMaintenanceToken(req: Request) {
  const token = Deno.env.get("MAINTENANCE_API_TOKEN");
  if (!token?.trim()) {
    throw new PoolError(503, "MAINTENANCE_API_TOKEN_REQUIRED", "Maintenance is not configured");
  }
  const provided = req.headers.get("x-maintenance-token") ?? "";
  let different = token.length ^ provided.length;
  for (let i = 0; i < token.length; i++) {
    different |= token.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  if (different) throw new PoolError(403, "MAINTENANCE_TOKEN_INVALID", "Invalid maintenance token");
}

async function store(path: string, body?: Row): Promise<unknown> {
  const base = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const unavailable = new PoolError(503, "PRODUCT_POOL_UNAVAILABLE", "Product storage is unavailable");
  if (!base || !key) throw unavailable;
  try {
    const res = await fetch(base + "/rest/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      console.error("Product pool storage HTTP " + res.status);
      await res.body?.cancel();
      throw unavailable;
    }
    return await res.json();
  } catch {
    throw unavailable;
  }
}

export async function handlePool(req: Request, route: RegExpExecArray) {
  const [, action, batchId] = route;
  if (req.method !== (action === "import" ? "POST" : "GET")) {
    throw new PoolError(405, "METHOD_NOT_ALLOWED", "Unexpected product pool method");
  }
  if (action === "stats") {
    const stats = await store("rpc/dresswell_product_pool_stats", {});
    if (
      !isRow(stats) || !Number.isInteger(stats.totalProducts) || !Array.isArray(stats.platformGroups)
    ) {
      throw new PoolError(503, "PRODUCT_POOL_UNAVAILABLE", "Invalid product statistics");
    }
    return stats;
  }
  requireMaintenanceToken(req);
  const rows = batchId
    ? await store("ProductImportBatch?id=eq." + batchId + "&limit=1")
    : await store("rpc/dresswell_import_products", { payload: await readBatch(req) });
  if (batchId && Array.isArray(rows) && !rows.length) {
    throw new PoolError(404, "BATCH_NOT_FOUND", "Import batch not found");
  }
  if (!Array.isArray(rows) || !isRow(rows[0]) || !text(rows[0].id)) {
    throw new PoolError(503, "PRODUCT_POOL_UNAVAILABLE", "Missing import result");
  }
  const { id, batchSource, status, totalCount, succeededCount, failedCount, createdAt, rawMetadata } =
    rows[0];
  return {
    batchId: id,
    batchSource,
    status,
    totalCount,
    succeededCount,
    failedCount,
    createdAt,
    productCount: succeededCount,
    insertedCount: isRow(rawMetadata) ? rawMetadata.insertedCount : undefined,
    updatedCount: isRow(rawMetadata) ? rawMetadata.updatedCount : undefined,
  };
}
