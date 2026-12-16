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

class UserSyncError extends Error {}
class AccountDisabled extends Error {}

async function authBody(req: Request): Promise<Record<string, unknown>> {
  const value = await req.json().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeExpiresIn(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.trunc(value)
    : 3600;
}

function authFailure(
  status: number,
  payload: Record<string, unknown>,
  fallback: Response,
  bearer = false,
): Response {
  if (status === 429) return jsonFail("RATE_LIMITED", "请稍后再试。", 429);
  if (status >= 500) {
    return jsonFail("SERVICE_UNAVAILABLE", "登录服务暂时不可用。", 503);
  }
  if (payload.error_code === "email_not_confirmed") {
    return jsonFail("EMAIL_CONFIRMATION_REQUIRED", "请先完成邮箱确认。", 403);
  }
  if (
    bearer &&
    /expired/i.test(
      String(
        payload.msg ?? payload.error_description ?? payload.error_code ?? "",
      ),
    )
  ) {
    return jsonFail("TOKEN_EXPIRED", "会话已过期，请刷新。", 401);
  }
  return fallback;
}

async function userStoreRows(
  url: URL,
  init: RequestInit,
): Promise<Array<Record<string, unknown>>> {
  const response = await fetch(url, init).catch((cause) => {
    throw new UserSyncError("Business user store request failed", { cause });
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new UserSyncError(
      "Business user store returned HTTP " + response.status,
    );
  }
  const rows: unknown = await response.json().catch(() => null);
  if (!Array.isArray(rows)) {
    throw new UserSyncError("Business user store returned an invalid response");
  }
  return rows;
}

async function syncUserRow(
  supabaseUrl: string,
  serviceRoleKey: string,
  supaUser: Record<string, unknown>,
  fallbackDisplayName?: string,
): Promise<Record<string, unknown>> {
  const authUserId = supaUser.id;
  if (
    typeof authUserId !== "string" ||
    !authUserId ||
    !supabaseUrl ||
    !serviceRoleKey
  ) {
    throw new UserSyncError(
      "Business user identity or store configuration is missing",
    );
  }

  const email =
    typeof supaUser.email === "string" && supaUser.email.trim().length > 0
      ? supaUser.email.trim().toLowerCase()
      : null;
  const userMeta =
    supaUser.user_metadata && typeof supaUser.user_metadata === "object"
      ? (supaUser.user_metadata as Record<string, unknown>)
      : {};
  const rawDisplayName =
    (typeof userMeta.display_name === "string" &&
      userMeta.display_name.trim()) ||
    (typeof userMeta.displayName === "string" && userMeta.displayName.trim()) ||
    fallbackDisplayName ||
    null;
  const displayName = rawDisplayName ? rawDisplayName.slice(0, 80) : null;

  const usersUrl = new URL(supabaseUrl + "/rest/v1/User");
  const existingUrl = new URL(usersUrl);
  existingUrl.searchParams.set("authUserId", "eq." + authUserId);
  existingUrl.searchParams.set("limit", "1");
  const serviceHeaders = {
    apikey: serviceRoleKey,
    Authorization: "Bearer " + serviceRoleKey,
    "Content-Type": "application/json",
  };

  let [row] = await userStoreRows(existingUrl, { headers: serviceHeaders });
  if (!row) {
    usersUrl.searchParams.set("on_conflict", "authUserId");
    const nowIso = new Date().toISOString();
    [row] = await userStoreRows(usersUrl, {
      method: "POST",
      headers: {
        ...serviceHeaders,
        Prefer: "resolution=ignore-duplicates,return=representation",
      },
      body: JSON.stringify({
        id: createId("usr"),
        authUserId,
        authProvider: "supabase",
        email,
        displayName,
        isAnonymous: Boolean(supaUser.is_anonymous),
        status: "active",
        metadata: {},
        createdAt: nowIso,
        updatedAt: nowIso,
      }),
    });
    if (!row) {
      // A simultaneous first login inserted the row. Read its persisted ID.
      [row] = await userStoreRows(existingUrl, { headers: serviceHeaders });
    }
  }
  if (typeof row?.id !== "string" || !row.id || row.authUserId !== authUserId) {
    throw new UserSyncError(
      "Business user store did not return the persisted identity",
    );
  }
  if (row.status !== "active") throw new AccountDisabled();
  const persistedDisplay =
    typeof row.displayName === "string" && row.displayName.length > 0
      ? row.displayName.slice(0, 80)
      : displayName;
  return {
    userId: row.id,
    // Pre-migration User rows have no role. Never grant access from user_metadata.
    role: row.role === "quote_maintainer" ? "quote_maintainer" : "member",
    authUserId: row.authUserId,
    email: typeof row.email === "string" ? row.email : email,
    displayName: persistedDisplay ?? null,
    isAnonymous: Boolean(row.isAnonymous),
    status: row.status ?? "active",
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

  // 1. Transparent pass-through when full NestJS upstream is active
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

  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const userPhotosBucket =
    Deno.env.get("DRESSWELL_BUCKET_USER_PHOTOS") ??
    Deno.env.get("SUPABASE_STORAGE_BUCKET_USER_PHOTOS") ??
    "dresswell-user-photos";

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
      apikey: serviceRoleKey || anonKey,
      Authorization: `Bearer ${serviceRoleKey || anonKey}`,
    };
    const [dbRes, authRes] = await Promise.allSettled([
      fetch(`${supabaseUrl}/rest/v1/User?select=id&limit=1`, {
        headers: authHeaders,
      }),
      fetch(`${supabaseUrl}/auth/v1/settings`, { headers: authHeaders }),
    ]);
    const dbReady = dbRes.status === "fulfilled" && dbRes.value.ok;
    const authConfigured = authRes.status === "fulfilled" && authRes.value.ok;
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
    return jsonOk({
      status: "ready",
      database: { provider: "postgresql", connected: dbReady },
      auth: { provider: "supabase", configured: authConfigured },
      storage: { provider: "supabase", userPhotosBucket },
    });
  }

  // 3. Native AIDAP Auth endpoints (/api/v1/auth/* & /api/v1/users/me)
  if (req.method === "POST" && apiPath === "/api/v1/auth/anonymous") {
    const body = await authBody(req);
    const displayName =
      typeof body.displayName === "string" ? body.displayName.trim() : undefined;
    const res = await fetch(`${supabaseUrl}/auth/v1/signup`, {
      method: "POST",
      headers: {
        apikey: anonKey || serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        data: displayName ? { display_name: displayName } : {},
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok || !payload.access_token || !payload.user) {
      return jsonFail(
        "AUTH_ANONYMOUS_FAILED",
        String(
          payload.msg ?? payload.error_description ?? "Anonymous sign-in failed",
        ),
        res.status || 400,
      );
    }
    const user = await syncUserRow(
      supabaseUrl,
      serviceRoleKey,
      payload.user as Record<string, unknown>,
      displayName,
    );
    return jsonOk({
      tokenType: "Bearer",
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token ?? null,
      expiresIn: normalizeExpiresIn(payload.expires_in),
      user,
    });
  }

  if (req.method === "POST" && apiPath === "/api/v1/auth/register") {
    const body = await authBody(req);
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const displayName =
      typeof body.displayName === "string" ? body.displayName.trim() : undefined;
    if (
      !email ||
      email.length > 254 ||
      password.length < 8 ||
      password.length > 128 ||
      (body.displayName !== undefined &&
        (!displayName || displayName.length > 80)) ||
      Object.keys(body).some(
        (k) => !["email", "password", "displayName"].includes(k),
      )
    ) {
      return jsonFail("VALIDATION_ERROR", "请检查邮箱、密码和昵称。", 400);
    }
    const res = await fetch(`${supabaseUrl}/auth/v1/signup`, {
      method: "POST",
      headers: {
        apikey: anonKey || serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        password,
        data: displayName ? { display_name: displayName } : {},
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (!res.ok) {
      return authFailure(
        res.status,
        payload,
        jsonFail("VALIDATION_ERROR", "请检查注册信息。", 400),
      );
    }
    const supaUser = (payload.user ?? payload) as Record<string, unknown>;
    const user = await syncUserRow(
      supabaseUrl,
      serviceRoleKey,
      supaUser,
      displayName,
    );
    const hasActiveToken =
      typeof payload.access_token === "string" &&
      payload.access_token.length > 0 &&
      typeof payload.refresh_token === "string" &&
      payload.refresh_token.length > 0;
    return jsonOk(
      {
        tokenType: "Bearer",
        accessToken: hasActiveToken ? payload.access_token : null,
        refreshToken: hasActiveToken ? payload.refresh_token : null,
        expiresIn: hasActiveToken
          ? normalizeExpiresIn(payload.expires_in)
          : null,
        confirmationRequired: !hasActiveToken,
        user,
      },
      201,
    );
  }

  if (req.method === "POST" && apiPath === "/api/v1/auth/login") {
    const body = await authBody(req);
    if (
      typeof body.email !== "string" ||
      !body.email ||
      body.email.length > 254 ||
      typeof body.password !== "string" ||
      !body.password ||
      body.password.length > 128 ||
      Object.keys(body).some((k) => !["email", "password"].includes(k))
    ) {
      return jsonFail("VALIDATION_ERROR", "请检查邮箱和密码。", 400);
    }
    const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: anonKey || serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: body.email,
        password: body.password,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (
      !res.ok ||
      !payload.access_token ||
      !payload.refresh_token ||
      !payload.user
    ) {
      return authFailure(
        res.status,
        payload,
        jsonFail("INVALID_CREDENTIALS", "邮箱或密码错误。", 401),
      );
    }
    const user = await syncUserRow(
      supabaseUrl,
      serviceRoleKey,
      payload.user as Record<string, unknown>,
    );
    return jsonOk({
      tokenType: "Bearer",
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      expiresIn: normalizeExpiresIn(payload.expires_in),
      confirmationRequired: false,
      user,
    });
  }

  if (req.method === "POST" && apiPath === "/api/v1/auth/refresh") {
    const body = await authBody(req);
    if (
      typeof body.refreshToken !== "string" ||
      !body.refreshToken ||
      Object.keys(body).length !== 1
    ) {
      return jsonFail("VALIDATION_ERROR", "请提供刷新令牌。", 400);
    }
    const res = await fetch(
      `${supabaseUrl}/auth/v1/token?grant_type=refresh_token`,
      {
        method: "POST",
        headers: {
          apikey: anonKey || serviceRoleKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: body.refreshToken }),
      },
    );
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (
      !res.ok ||
      !payload.access_token ||
      !payload.refresh_token ||
      !payload.user
    ) {
      return authFailure(
        res.status,
        payload,
        jsonFail("INVALID_REFRESH_TOKEN", "请重新登录。", 401),
      );
    }
    const user = await syncUserRow(
      supabaseUrl,
      serviceRoleKey,
      payload.user as Record<string, unknown>,
    );
    return jsonOk({
      tokenType: "Bearer",
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      expiresIn: normalizeExpiresIn(payload.expires_in),
      confirmationRequired: false,
      user,
    });
  }

  if (req.method === "POST" && apiPath === "/api/v1/auth/logout") {
    const authHeader = req.headers.get("authorization") ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return jsonFail("UNAUTHENTICATED", "请先登录。", 401);
    }
    const res = await fetch(`${supabaseUrl}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: {
        apikey: anonKey || serviceRoleKey,
        Authorization: authHeader,
      },
    });
    if (!res.ok) {
      return authFailure(
        res.status,
        (await res.json().catch(() => ({}))) as Record<string, unknown>,
        jsonFail("UNAUTHENTICATED", "会话无效。", 401),
        true,
      );
    }
    return jsonOk({ loggedOut: true });
  }

  if (req.method === "GET" && apiPath === "/api/v1/users/me") {
    const authHeader = req.headers.get("authorization") ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) {
      return jsonFail("UNAUTHENTICATED", "请先登录。", 401);
    }
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: anonKey || serviceRoleKey,
        Authorization: authHeader,
      },
    });
    if (!userRes.ok) {
      return authFailure(
        userRes.status,
        (await userRes.json().catch(() => ({}))) as Record<string, unknown>,
        jsonFail("UNAUTHENTICATED", "会话无效。", 401),
        true,
      );
    }
    const supaUser = (await userRes.json()) as Record<string, unknown>;
    const user = await syncUserRow(supabaseUrl, serviceRoleKey, supaUser);
    return jsonOk(user);
  }

  return jsonFail(
    "UPSTREAM_API_NOT_BOUND",
    `Endpoint ${apiPath} requires the full DressWell NestJS API upstream (UPSTREAM_API_BASE_URL).`,
    503,
    { apiPath },
  );
}

Deno.serve(async (req: Request) => {
  try {
    return await handleRequest(req);
  } catch (error) {
    if (error instanceof AccountDisabled) {
      return jsonFail("FORBIDDEN", "当前账号不可用。", 403);
    }
    if (!(error instanceof UserSyncError)) {
      return jsonFail("SERVICE_UNAVAILABLE", "服务暂时不可用。", 503);
    }
    console.error(error.message);
    return jsonFail(
      "USER_SYNC_FAILED",
      "Unable to load your user profile. Please try again.",
      503,
    );
  }
});
