const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-maintenance-token, x-request-id",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function createRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

interface BucketRecord {
  id?: string;
  name?: string;
  public?: boolean;
  file_size_limit?: number | null;
  allowed_mime_types?: string[] | null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const startedAt = Date.now();
  const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const workspaceId = Deno.env.get("AIDAP_WORKSPACE_ID") ?? "dandy-ivy-2dcdf546";
  const branchId = Deno.env.get("AIDAP_BRANCH_ID") ?? "br-zappy-cow-0c18ba64";
  const upstreamUrl = (Deno.env.get("UPSTREAM_API_BASE_URL") ?? "").replace(
    /\/+$/,
    "",
  );
  const userPhotosBucket =
    Deno.env.get("DRESSWELL_BUCKET_USER_PHOTOS") ??
    Deno.env.get("SUPABASE_STORAGE_BUCKET_USER_PHOTOS") ??
    "dresswell-user-photos";
  const catalogAssetsBucket =
    Deno.env.get("DRESSWELL_BUCKET_CATALOG_ASSETS") ??
    Deno.env.get("SUPABASE_STORAGE_BUCKET_CATALOG_ASSETS") ??
    "dresswell-catalog-assets";

  const authHeaders: Record<string, string> = serviceRoleKey
    ? {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      }
    : anonKey
      ? { apikey: anonKey }
      : {};

  let authReady = false;
  let authAnonymousEnabled: boolean | null = null;
  let authAutoconfirm: boolean | null = null;
  let dbReady = false;
  let dbSnapshot: Record<string, unknown> | null = null;
  let bucketsReady = false;
  let aiGatewayReady = false;
  let aiModelsCount: number | null = null;
  let upstreamReady: boolean | null = null;
  let foundBuckets: string[] = [];
  let bucketDetails: Array<Record<string, unknown>> = [];

  if (supabaseUrl && Object.keys(authHeaders).length > 0) {
    const [authRes, dbRes, rpcRes, storageRes, aiRes] = await Promise.allSettled([
      fetch(`${supabaseUrl}/auth/v1/settings`, { headers: authHeaders }),
      fetch(`${supabaseUrl}/rest/v1/User?select=id&limit=1`, {
        headers: authHeaders,
      }),
      fetch(`${supabaseUrl}/rest/v1/rpc/dresswell_ops_readiness`, {
        method: "POST",
        headers: { ...authHeaders, "Content-Type": "application/json" },
        body: "{}",
      }),
      fetch(`${supabaseUrl}/storage/v1/bucket`, { headers: authHeaders }),
      fetch(`${supabaseUrl}/v1/models`, { headers: authHeaders }),
    ]);

    if (authRes.status === "fulfilled" && authRes.value.ok) {
      authReady = true;
      const settings = (await authRes.value.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (typeof settings.external_anonymous_users_enabled === "boolean") {
        authAnonymousEnabled = settings.external_anonymous_users_enabled;
      }
      if (typeof settings.mailer_autoconfirm === "boolean") {
        authAutoconfirm = settings.mailer_autoconfirm;
      }
    }

    dbReady = dbRes.status === "fulfilled" && dbRes.value.ok;
    if (rpcRes.status === "fulfilled" && rpcRes.value.ok) {
      dbSnapshot = (await rpcRes.value.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
    }

    if (storageRes.status === "fulfilled" && storageRes.value.ok) {
      const buckets = (await storageRes.value.json().catch(() => [])) as BucketRecord[];
      foundBuckets = buckets
        .map((b) => b.id ?? b.name ?? "")
        .filter((name) => name.length > 0);
      bucketsReady =
        foundBuckets.includes(userPhotosBucket) &&
        foundBuckets.includes(catalogAssetsBucket);
      bucketDetails = buckets
        .filter((b) =>
          [userPhotosBucket, catalogAssetsBucket].includes(b.id ?? b.name ?? ""),
        )
        .map((b) => {
          const mimes = Array.isArray(b.allowed_mime_types)
            ? b.allowed_mime_types
            : [];
          return {
            id: b.id ?? b.name ?? "",
            isPrivate: b.public === false,
            maxSizeMB: b.file_size_limit
              ? Math.round((b.file_size_limit / (1024 * 1024)) * 10) / 10
              : null,
            heicSupported:
              mimes.includes("image/heic") && mimes.includes("image/heif"),
          };
        });
    }

    if (aiRes.status === "fulfilled") {
      aiGatewayReady = aiRes.value.ok || aiRes.value.status === 401;
      if (aiRes.value.ok) {
        const modelsJson = (await aiRes.value.json().catch(() => ({}))) as {
          data?: unknown[];
        };
        if (Array.isArray(modelsJson.data)) {
          aiModelsCount = modelsJson.data.length;
        }
      }
    }
  }

  if (upstreamUrl) {
    try {
      const res = await fetch(`${upstreamUrl}/api/v1/health/ready`, {
        signal: AbortSignal.timeout(5000),
      });
      upstreamReady = res.ok;
    } catch {
      upstreamReady = false;
    }
  }

  const allCoreReady = authReady && dbReady && bucketsReady;
  const status = allCoreReady ? 200 : 503;

  return new Response(
    JSON.stringify({
      success: allCoreReady,
      requestId: createRequestId(),
      data: {
        status: allCoreReady ? "ready" : "degraded",
        latencyMs: Date.now() - startedAt,
        service: "dresswell-aidap-cloud",
        aidap: {
          region: Deno.env.get("AIDAP_REGION") ?? "cn-beijing",
          workspaceId,
          branchId,
        },
        database: {
          provider: "postgresql",
          connected: dbReady,
          readiness: dbSnapshot,
        },
        auth: {
          provider: "supabase",
          ready: authReady,
          anonymousEnabled: authAnonymousEnabled,
          autoconfirm: authAutoconfirm,
        },
        storage: {
          provider: "supabase",
          ready: bucketsReady,
          buckets: foundBuckets,
          details: bucketDetails,
        },
        aiGateway: {
          ready: aiGatewayReady,
          modelsCount: aiModelsCount,
        },
        upstreamApi: {
          configured: Boolean(upstreamUrl),
          ready: upstreamReady,
        },
      },
      error: allCoreReady
        ? null
        : {
            code: "AIDAP_SUBSYSTEM_NOT_READY",
            message: "One or more AIDAP subsystems are still initializing.",
          },
    }),
    {
      status,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
      },
    },
  );
});
