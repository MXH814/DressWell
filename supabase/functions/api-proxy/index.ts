import { modelConfig } from "./stylist.ts";
import { type EdgeEnv, handleClientApi } from "./client-api.ts";
import { ApiProblem } from "./domain.ts";
import { handlePool, PoolError, poolPath } from "./product-pool.ts";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, idempotency-key, x-maintenance-token, x-request-id",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "X-Request-Id, Retry-After",
  "Cache-Control": "private, no-store",
};

function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function jsonOk(data: unknown, status = 200): Response {
  const requestId = createId("req");
  return new Response(
    JSON.stringify({
      success: true,
      requestId,
      data,
      error: null,
    }),
    {
      status,
      headers: {
        ...CORS_HEADERS,
        "X-Request-Id": requestId,
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
}

function jsonFail(
  code: string,
  message: string,
  status = 400,
  details?: Record<string, unknown>,
): Response {
  const requestId = createId("req");
  return new Response(
    JSON.stringify({
      success: false,
      requestId,
      data: null,
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    }),
    {
      status,
      headers: {
        ...CORS_HEADERS,
        "X-Request-Id": requestId,
        ...(status === 429 ? { "Retry-After": "30" } : {}),
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
}

function resolveApiPath(pathname: string): string {
  const idx = pathname.indexOf("/api/v1");
  if (idx >= 0) {
    return pathname.slice(idx);
  }
  const stripped = pathname
    .replace(/^\/functions\/v1\/api-proxy\/?/, "/")
    .replace(/^\/+/, "/");
  if (stripped === "/" || stripped === "") {
    return "/api/v1/health";
  }
  return `/api/v1${stripped}`;
}

async function proxyToUpstream(
  req: Request,
  upstreamBase: string,
  apiPath: string,
  search: string,
): Promise<Response> {
  const targetUrl = `${upstreamBase}${apiPath}${search}`;
  const forwardHeaders = new Headers();
  for (const [k, v] of req.headers.entries()) {
    const lower = k.toLowerCase();
    if (
      lower === "host" ||
      lower === "connection" ||
      lower === "content-length"
    ) {
      continue;
    }
    forwardHeaders.set(k, v);
  }

  const upstreamRes = await fetch(targetUrl, {
    method: req.method,
    headers: forwardHeaders,
    body:
      req.method === "GET" || req.method === "HEAD" ? undefined : req.body,
    redirect: "manual",
  });

  const outHeaders = new Headers(upstreamRes.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) {
    outHeaders.set(k, v);
  }
  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
}

function readEnv(): EdgeEnv {
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const userPhotosBucket =
    Deno.env.get("DRESSWELL_BUCKET_USER_PHOTOS") ??
    Deno.env.get("SUPABASE_STORAGE_BUCKET_USER_PHOTOS") ??
    "dresswell-user-photos";
  const rawEvidence = Deno.env.get("PRICE_EVIDENCE_MODE");
  const isProd = Deno.env.get("NODE_ENV") === "production";
  const evidenceMode =
    !isProd && rawEvidence === "acceptance_fixture"
      ? "acceptance_fixture"
      : "verified_snapshot";
  return {
    vision: modelConfig(name => Deno.env.get(name), "VISION"),
    chat: modelConfig(name => Deno.env.get(name), "CHAT"),
    supabaseUrl,
    anonKey,
    serviceRoleKey,
    userPhotosBucket,
    evidenceMode,
  };
}

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const apiPath = resolveApiPath(url.pathname);
  const pool = poolPath.exec(apiPath);
  if (pool) {
    try {
      return jsonOk(await handlePool(req, pool));
    } catch (error) {
      if (error instanceof PoolError) {
        return jsonFail(error.code, error.message, error.status);
      }
      throw error;
    }
  }

  const upstreamBase = (Deno.env.get("UPSTREAM_API_BASE_URL") ?? "").replace(
    /\/+$/,
    "",
  );

  // 1. Optional transparent pass-through when a separate NestJS upstream is explicitly configured
  if (upstreamBase) {
    try {
      return await proxyToUpstream(req, upstreamBase, apiPath, url.search);
    } catch {
      if (apiPath === "/api/v1/health/ready") {
        return jsonFail(
          "UPSTREAM_API_UNREACHABLE",
          "Configured upstream API is not ready",
          503,
        );
      }
      if (apiPath !== "/api/v1/health") {
        return jsonFail(
          "SERVICE_UNAVAILABLE",
          "服务暂时不可用，请稍后重试。",
          503,
        );
      }
    }
  }

  const env = readEnv();

  // 2. Native AIDAP Health & Readiness endpoints
  if (req.method === "GET" && apiPath === "/api/v1/health") {
    return jsonOk({
      status: "ok",
      service: "dresswell-aidap-api",
      mode: upstreamBase ? "upstream-degraded-fallback" : "aidap-edge-native",
      databaseProvider: "postgresql",
      authProvider: "supabase",
      storageProvider: "supabase",
    });
  }

  if (req.method === "GET" && apiPath === "/api/v1/health/ready") {
    const authHeaders = {
      apikey: env.serviceRoleKey || env.anonKey,
      Authorization: `Bearer ${env.serviceRoleKey || env.anonKey}`,
    };
    const [dbRes, authRes, bucketRes] = await Promise.allSettled([
      fetch(`${env.supabaseUrl}/rest/v1/User?select=id&limit=1`, {
        headers: authHeaders,
        signal: AbortSignal.timeout(3500),
      }),
      fetch(`${env.supabaseUrl}/auth/v1/settings`, {
        headers: authHeaders,
        signal: AbortSignal.timeout(3500),
      }),
      fetch(`${env.supabaseUrl}/storage/v1/bucket/${env.userPhotosBucket}`, {
        headers: authHeaders,
        signal: AbortSignal.timeout(3500),
      }),
    ]);
    const dbReady = dbRes.status === "fulfilled" && dbRes.value.ok;
    const authConfigured = authRes.status === "fulfilled" && authRes.value.ok;
    let bucketPrivate = false;
    if (bucketRes.status === "fulfilled" && bucketRes.value.ok) {
      const bucketInfo = (await bucketRes.value.json().catch(() => ({}))) as {
        public?: boolean;
      };
      bucketPrivate = bucketInfo.public === false;
    }
    if (!dbReady) {
      return jsonFail(
        "DATABASE_NOT_READY",
        "AIDAP PostgreSQL is not ready",
        503,
      );
    }
    if (!authConfigured) {
      return jsonFail("AUTH_NOT_READY", "AIDAP Auth is not ready", 503);
    }
    if (!bucketPrivate) {
      return jsonFail(
        "SERVICE_UNAVAILABLE",
        "Private storage bucket is not ready",
        503,
      );
    }
    return jsonOk({
      status: "ready",
      database: { provider: "postgresql", connected: dbReady },
      auth: { provider: "supabase", configured: authConfigured },
      storage: { provider: "supabase", userPhotosBucket: env.userPhotosBucket },
    });
  }

  // 3. Native AIDAP 35-operation OpenAPI client API
  const handled = await handleClientApi(req, apiPath, url, env);
  if (handled) {
    return jsonOk(handled.data, handled.status);
  }

  return jsonFail("RESOURCE_NOT_FOUND", "未找到该资源。", 404);
}

Deno.serve(async (req: Request) => {
  try {
    return await handleRequest(req);
  } catch (error) {
    if (error instanceof ApiProblem) {
      return jsonFail(error.code, error.message, error.status, error.details);
    }
    console.error({
      kind: error instanceof Error ? error.name : "unknown",
    });
    return jsonFail("SERVICE_UNAVAILABLE", "服务暂时不可用，请稍后重试。", 503);
  }
});
