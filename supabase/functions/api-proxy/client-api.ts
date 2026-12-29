import { advisorPatch } from "./advisor.ts";
import { searchTerms } from "./search.ts";
import { matchRoute, validateBody } from "./contract.ts";
import {
  ApiProblem,
  buildOutfitSuggestion,
  compareMeasurements,
  compareQuotes,
  type Measurement,
  type QuoteRow,
  serviceUnavailable,
  type StylingItem,
} from "./domain.ts";
import { PUBLIC_EXAMPLES } from "./examples.generated.ts";
import { type Actor, EdgeStorage, type StorageAsset } from "./storage.ts";

import { tryOnCapability, chooseOutfit, memberGatewayConfig, type MemberGateway, parseConditions, recognizeGarment, stylingAdvice } from "./stylist.ts";

interface RpcEnvelope {
  ok: boolean;
  data?: unknown;
  status?: number;
  code?: string;
  message?: string;
  details?: Record<string, unknown> | null;
}

export interface EdgeEnv extends MemberGateway {
  userPhotosBucket: string;
  evidenceMode: "verified_snapshot" | "acceptance_fixture";
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
          a < b ? -1 : a > b ? 1 : 0
        ),
      )
      : v
  );
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeExpiresIn(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.trunc(value)
    : 3600;
}

async function authRequest(
  env: EdgeEnv,
  path: string,
  body?: object,
  token?: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${env.supabaseUrl}/auth/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: env.anonKey || env.serviceRoleKey,
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5500),
    redirect: "error",
  }).catch(() => serviceUnavailable());

  if (response.status === 204) return {};
  const result = (await response.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  if (!result || typeof result !== "object") serviceUnavailable();
  if (response.ok) return result;
  if (response.status >= 500) serviceUnavailable();
  if (response.status === 429) {
    throw new ApiProblem(429, "RATE_LIMITED", "操作过于频繁，请稍后重试。");
  }
  if (result.error_code === "email_not_confirmed") {
    throw new ApiProblem(
      403,
      "EMAIL_CONFIRMATION_REQUIRED",
      "请先完成邮箱确认。",
    );
  }
  if (path === "signup") {
    throw new ApiProblem(
      400,
      "VALIDATION_ERROR",
      "注册未成功，请检查邮箱和密码。",
    );
  }
  if (path.includes("grant_type=password")) {
    throw new ApiProblem(401, "INVALID_CREDENTIALS", "邮箱或密码错误。");
  }
  if (path.includes("refresh_token")) {
    throw new ApiProblem(401, "INVALID_REFRESH_TOKEN", "请重新登录。");
  }
  if (
    /expired/i.test(
      [result.msg, result.error_description, result.error_code].join(" "),
    )
  ) {
    throw new ApiProblem(401, "TOKEN_EXPIRED", "登录令牌已过期，请刷新会话。");
  }
  throw new ApiProblem(401, "UNAUTHENTICATED", "当前登录已失效。");
}

async function userStoreRows(
  url: URL,
  init: RequestInit,
): Promise<Array<Record<string, unknown>>> {
  const response = await fetch(url, init).catch(() => {
    throw new ApiProblem(
      503,
      "USER_SYNC_FAILED",
      "无法同步账号，请稍后登录。",
    );
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ApiProblem(
      503,
      "USER_SYNC_FAILED",
      "无法同步账号，请稍后登录。",
    );
  }
  const rows: unknown = await response.json().catch(() => null);
  if (!Array.isArray(rows)) {
    throw new ApiProblem(
      503,
      "USER_SYNC_FAILED",
      "无法同步账号，请稍后登录。",
    );
  }
  return rows as Array<Record<string, unknown>>;
}

function actorFromRow(row: Record<string, unknown>): Actor {
  const role = row.role;
  if (
    row.isAnonymous === true ||
    row.status !== "active" ||
    (role !== "member" && role !== "quote_maintainer")
  ) {
    throw new ApiProblem(403, "FORBIDDEN", "当前账号不可用。");
  }
  return {
    userId: String(row.id),
    role,
    email: typeof row.email === "string" ? row.email : null,
    displayName: typeof row.displayName === "string" ? row.displayName : null,
    authUserId: String(row.authUserId),
  };
}

function userView(actor: Actor) {
  return {
    userId: actor.userId,
    role: actor.role,
    authUserId: actor.authUserId,
    email: actor.email,
    displayName: actor.displayName,
  };
}

async function syncUserRow(
  env: EdgeEnv,
  supaUser: Record<string, unknown>,
  fallbackDisplayName?: string,
): Promise<Actor> {
  const authUserId = supaUser.id;
  if (
    typeof authUserId !== "string" ||
    !authUserId ||
    !env.supabaseUrl ||
    !env.serviceRoleKey
  ) {
    throw new ApiProblem(503, "USER_SYNC_FAILED", "无法同步账号，请稍后登录。");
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

  const usersUrl = new URL(`${env.supabaseUrl}/rest/v1/User`);
  const existingUrl = new URL(usersUrl);
  existingUrl.searchParams.set("authUserId", `eq.${authUserId}`);
  existingUrl.searchParams.set("limit", "1");
  const serviceHeaders = {
    apikey: env.serviceRoleKey,
    Authorization: `Bearer ${env.serviceRoleKey}`,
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
        id: crypto.randomUUID(),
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
      [row] = await userStoreRows(existingUrl, { headers: serviceHeaders });
    }
  }
  if (typeof row?.id !== "string" || !row.id || row.authUserId !== authUserId) {
    throw new ApiProblem(503, "USER_SYNC_FAILED", "无法同步账号，请稍后登录。");
  }
  // Keep pre-migration compatibility when role column is missing on old schemas
  if (row.role === undefined) {
    row.role = "member";
  }
  return actorFromRow(row);
}

async function identifyActor(env: EdgeEnv, token: string): Promise<Actor> {
  if (!token) throw new ApiProblem(401, "UNAUTHENTICATED", "请先登录。");
  const supaUser = await authRequest(env, "user", undefined, token);
  if (typeof supaUser.id !== "string" || !supaUser.id || supaUser.is_anonymous) {
    throw new ApiProblem(401, "UNAUTHENTICATED", "请使用成员账号登录。");
  }
  const url = new URL(`${env.supabaseUrl}/rest/v1/User`);
  url.searchParams.set("authUserId", `eq.${supaUser.id}`);
  url.searchParams.set("limit", "1");
  const rows = await userStoreRows(url, {
    headers: {
      apikey: env.serviceRoleKey,
      Authorization: `Bearer ${env.serviceRoleKey}`,
    },
  });
  const row = rows[0];
  if (!row) {
    throw new ApiProblem(401, "UNAUTHENTICATED", "请重新登录以同步账号。");
  }
  if (row.role === undefined) {
    row.role = "member";
  }
  return actorFromRow(row);
}

const READ_OPS = new Set([
  "getAdvisorSnapshot",
  "getAssetForUpload",
  "listWardrobeItems",
  "getWardrobeItem",
  "getWardrobeMeasurements",
  "suggestOutfitContext",
  "listOutfits",
  "getOutfit",
  "listOutfitFeedback",
  "listCandidates",
  "getCandidate",
  "discoverProducts",
  "findProductsByStyleCode",
  "getProduct",
  "compareSizesContext",
  "comparePricesContext",
  "getQuoteForMaintenance",
]);

async function rpcCall<T = unknown>(
  env: EdgeEnv,
  op: string,
  actor: Actor,
  input: Record<string, unknown>,
): Promise<T> {
  const fnName = READ_OPS.has(op) ? "dresswell_api_read" : "dresswell_api_call";
  const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/${fnName}`, {
    method: "POST",
    headers: {
      apikey: env.serviceRoleKey,
      Authorization: `Bearer ${env.serviceRoleKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_op: op,
      p_actor: actor,
      p_input: {
        ...input,
        bucket: env.userPhotosBucket,
        evidenceMode: env.evidenceMode,
      },
    }),
    signal: AbortSignal.timeout(20000),
    redirect: "error",
  }).catch(() => serviceUnavailable());

  if (!res.ok) {
    await res.body?.cancel();
    serviceUnavailable();
  }
  const envelope = (await res.json().catch(() => null)) as RpcEnvelope | null;
  if (!envelope || typeof envelope !== "object" || typeof envelope.ok !== "boolean") {
    serviceUnavailable();
  }
  if (!envelope.ok) {
    throw new ApiProblem(
      envelope.status ?? 503,
      envelope.code ?? "SERVICE_UNAVAILABLE",
      envelope.message ?? "服务暂时不可用，请稍后重试。",
      envelope.details ?? undefined,
    );
  }
  return envelope.data as T;
}

async function parseJsonBody(req: Request, hasBody: boolean): Promise<unknown> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const text = await req.text().catch(() => null);
  if (text === null) {
    throw new ApiProblem(400, "VALIDATION_ERROR", "请检查请求格式。");
  }
  if (text.trim() === "") {
    return hasBody ? {} : undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiProblem(400, "VALIDATION_ERROR", "请检查请求格式。");
  }
}

export async function handleClientApi(
  req: Request,
  apiPath: string,
  url: URL,
  env: EdgeEnv,
): Promise<{ status: number; data: unknown } | null> {
  const match = matchRoute(req.method, apiPath, url, req.headers);
  if (!match) return null;

  const authHeader = req.headers.get("authorization") ?? "";
  const token = /^Bearer +([^\s]+)$/i.exec(authHeader)?.[1] ?? "";
  let actor: Actor | undefined;
  if (match.role !== "public") {
    actor = await identifyActor(env, token);
    if (match.role !== "authenticated" && actor.role !== match.role) {
      throw new ApiProblem(403, "FORBIDDEN", "该账号无权执行此操作。");
    }
  }

  // Use only the authenticated member on this request, never a shared or administrator secret.
  const modelFor = (kind: "chat" | "vision") => memberGatewayConfig(env, actor?.role, token, kind);

  const rawBody = await parseJsonBody(req, match.hasBody);
  const body = validateBody(match.operation, rawBody, match.hasBody);

  const fingerprint = match.keyed
    ? await sha256Hex(stableJson([match.path, match.hasBody ? body : null]))
    : undefined;

  const storage = new EdgeStorage(
    env.supabaseUrl,
    env.serviceRoleKey,
    env.userPhotosBucket,
  );

  let data: unknown;

  switch (match.operation) {
    case "getTryOnCapability":
      data = await tryOnCapability(env, actor?.role, token);
      break;

    case "listPublicExamples":
      data = PUBLIC_EXAMPLES;
      break;

    case "register": {
      const reply = await authRequest(env, "signup", {
        email: body.email,
        password: body.password,
        data: body.displayName ? { display_name: body.displayName } : {},
      });
      const supaUser = (reply.user ?? reply) as Record<string, unknown>;
      if (!supaUser.id || supaUser.is_anonymous) serviceUnavailable();
      const synced = await syncUserRow(
        env,
        supaUser,
        typeof body.displayName === "string" ? body.displayName : undefined,
      );
      if (!reply.access_token) {
        data = {
          tokenType: "Bearer",
          accessToken: null,
          refreshToken: null,
          expiresIn: null,
          confirmationRequired: true,
          user: userView(synced),
        };
      } else {
        if (!reply.refresh_token || !reply.expires_in) serviceUnavailable();
        data = {
          tokenType: "Bearer",
          accessToken: reply.access_token,
          refreshToken: reply.refresh_token,
          expiresIn: normalizeExpiresIn(reply.expires_in),
          confirmationRequired: false,
          user: userView(synced),
        };
      }
      break;
    }

    case "login": {
      const reply = await authRequest(env, "token?grant_type=password", {
        email: body.email,
        password: body.password,
      });
      const supaUser = (reply.user ?? reply) as Record<string, unknown>;
      if (
        !supaUser.id ||
        supaUser.is_anonymous ||
        !reply.access_token ||
        !reply.refresh_token ||
        !reply.expires_in
      ) {
        serviceUnavailable();
      }
      const synced = await syncUserRow(env, supaUser);
      data = {
        tokenType: "Bearer",
        accessToken: reply.access_token,
        refreshToken: reply.refresh_token,
        expiresIn: normalizeExpiresIn(reply.expires_in),
        confirmationRequired: false,
        user: userView(synced),
      };
      break;
    }

    case "refreshSession": {
      const reply = await authRequest(env, "token?grant_type=refresh_token", {
        refresh_token: body.refreshToken,
      });
      const supaUser = (reply.user ?? reply) as Record<string, unknown>;
      if (
        !supaUser.id ||
        supaUser.is_anonymous ||
        !reply.access_token ||
        !reply.refresh_token ||
        !reply.expires_in
      ) {
        serviceUnavailable();
      }
      const synced = await syncUserRow(env, supaUser);
      data = {
        tokenType: "Bearer",
        accessToken: reply.access_token,
        refreshToken: reply.refresh_token,
        expiresIn: normalizeExpiresIn(reply.expires_in),
        confirmationRequired: false,
        user: userView(synced),
      };
      break;
    }

    case "logout":
      await authRequest(env, "logout?scope=local", {}, token);
      data = { loggedOut: true };
      break;

    case "getMe":
      data = userView(actor!);
      break;

    case "createImageUpload": {
      const created = await rpcCall<{ assetId: string }>(
        env,
        "createImageUpload",
        actor!,
        {
          path: match.path,
          body,
          idempotencyKey: match.idempotencyKey,
          fingerprint,
        },
      );
      const asset = await rpcCall<StorageAsset>(
        env,
        "getAssetForUpload",
        actor!,
        { path: { assetId: created.assetId } },
      );
      data = await storage.issueUploadTicket(asset);
      break;
    }

    case "completeImageUpload": {
      const asset = await rpcCall<StorageAsset>(
        env,
        "getAssetForUpload",
        actor!,
        { path: match.path },
      );
      if (asset.bucketName !== env.userPhotosBucket) {
        throw new ApiProblem(404, "RESOURCE_NOT_FOUND", "资源不存在或不可访问。");
      }
      if (asset.uploadStatus !== "uploaded") {
        await storage.confirmUpload(asset, actor!);
        data = await rpcCall(env, "completeImageUpload", actor!, {
          path: match.path,
          body: { markUploaded: true },
        });
      } else {
        data = {
          assetId: asset.id,
          uploadStatus: "uploaded",
          imageRef: { assetId: asset.id, signedUrl: null, expiresAt: null },
        };
      }
      break;
    }

    case "signImageReads":
      data = {
        items: (body.assetIds as string[]).map((assetId) => ({
          assetId,
          signedUrl: null,
          expiresAt: null,
        })),
      };
      break;

    case "recognizeGarment": {
      const asset = await rpcCall<StorageAsset>(env, "getAssetForUpload", actor!, {
        path: { assetId: body.assetId },
      });
      if (asset.bucketName !== env.userPhotosBucket || asset.sourceType !== "wardrobe_photo") {
        throw new ApiProblem(404, "RESOURCE_NOT_FOUND", "资源不存在或不可访问。");
      }
      if (asset.uploadStatus !== "uploaded") {
        throw new ApiProblem(409, "UPLOAD_NOT_COMPLETE", "请先完成图片上传。");
      }
      data = { garment: await recognizeGarment(modelFor("vision"), asset, () => storage.readPhoto(asset, actor!)) };
      break;
    }

    case "discoverProducts":
    case "findProductsByStyleCode": {
      const query = match.query;
      const keyword = match.operation === "discoverProducts" ? query.keyword : query.styleCode;
      data = await rpcCall(env, match.operation, actor!, {
        query, terms: searchTerms(String(keyword)),
      });
      break;
    }
    case "stylingAdvice":
      data = { reply: await stylingAdvice(modelFor("chat"), body.turns as string[]) };
      break;
    case "parseStylingConditions": {
      const phrase = (body.text as string).trim();
      if (!phrase) throw new ApiProblem(400, "VALIDATION_ERROR", "请描述穿搭需求。");
      data = { conditions: await parseConditions(modelFor("chat"), phrase) };
      break;
    }

    case "suggestOutfit": {
      const ctx = await rpcCall<{
        slots: Array<Record<string, unknown>>;
        candidates: StylingItem[];
      }>(env, "suggestOutfitContext", actor!, { body });
      const input = {
        occasion: body.occasion as string,
        manualConditions: body.manualConditions as string[],
        replacePosition: body.replacePosition as string | undefined,
      };
      const build = (items: StylingItem[]) => buildOutfitSuggestion([...ctx.slots], items, input);
      const model = ctx.slots.length || input.replacePosition ? undefined : modelFor("chat");
      data = body.useAI ? await chooseOutfit(model, input, ctx.candidates, build) : build(ctx.candidates);
      break;
    }

    case "compareSizes": {
      const ctx = await rpcCall<{
        itemMeasurements: Measurement[];
        variantMeasurements: Measurement[];
      }>(env, "compareSizesContext", actor!, { body });
      const dimensions = compareMeasurements(
        ctx.itemMeasurements,
        ctx.variantMeasurements,
      );
      const tryOnNotes = [
        "尺寸无法判断活动余量和透光性，建议在实际光线下试穿确认。",
      ];
      if (!dimensions.length || dimensions.some((d) => d.status !== "comparable")) {
        tryOnNotes.push("请补充同一测量口径的成衣尺寸，再判断缺项。");
      }
      data = {
        itemId: body.itemId,
        variantId: body.variantId,
        dimensions,
        tryOnNotes,
      };
      break;
    }

    case "comparePrices": {
      const ctx = await rpcCall<{ now: string; quotes: QuoteRow[] }>(
        env,
        "comparePricesContext",
        actor!,
        { body },
      );
      const couponMode = (body.couponMode as
        | "eligible_only"
        | "exclude_coupons"
        | undefined) ?? "eligible_only";
      data = compareQuotes(
        ctx.quotes,
        body.variantId as string,
        couponMode,
        env.evidenceMode,
        ctx.now,
      );
      break;
    }

    default:
      data = await rpcCall(env, match.operation, actor!, {
        advisor: match.operation === "submitAdvisorTurn" ? advisorPatch((body as { text: string }).text) : undefined,
        path: match.path,
        query: match.query,
        body,
        idempotencyKey: match.idempotencyKey,
        fingerprint,
      });
      break;
  }

  if (actor) {
    const strict =
      match.operation === "signImageReads" ||
      match.operation === "completeImageUpload";
    await storage.signReferences(data, actor, strict);
  }

  return { status: match.status, data };
}
