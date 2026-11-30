const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-maintenance-token, x-request-id",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function createRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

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
  let dbReady = false;
  let bucketsReady = false;
  let aiGatewayReady = false;
  let upstreamReady: boolean | null = null;
  let foundBuckets: string[] = [];

  if (supabaseUrl && Object.keys(authHeaders).length > 0) {
    const [authRes, dbRes, storageRes, aiRes] = await Promise.allSettled([
      fetch(`${supabaseUrl}/auth/v1/settings`, { headers: authHeaders }),
      fetch(`${supabaseUrl}/rest/v1/User?select=id&limit=1`, {
        headers: authHeaders,
      }),
      fetch(`${supabaseUrl}/storage/v1/bucket`, { headers: authHeaders }),
      fetch(`${supabaseUrl}/v1/models`, { headers: authHeaders }),
    ]);

    authReady = authRes.status === "fulfilled" && authRes.value.ok;
    dbReady = dbRes.status === "fulfilled" && dbRes.value.ok;

    if (storageRes.status === "fulfilled" && storageRes.value.ok) {
      const buckets = (await storageRes.value.json().catch(() => [])) as Array<{
        id?: string;
        name?: string;
      }>;
      foundBuckets = buckets
        .map((b) => b.id ?? b.name ?? "")
        .filter((name) => name.length > 0);
      bucketsReady =
        foundBuckets.includes(userPhotosBucket) &&
        foundBuckets.includes(catalogAssetsBucket);
    }

    aiGatewayReady =
      aiRes.status === "fulfilled" &&
      (aiRes.value.ok || aiRes.value.status === 401);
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
        service: "dresswell-aidap-cloud",
        aidap: {
          region: Deno.env.get("AIDAP_REGION") ?? "cn-beijing",
          workspaceId,
          branchId,
        },
        database: { provider: "postgresql", connected: dbReady },
        auth: { provider: "supabase", ready: authReady },
        storage: {
          provider: "supabase",
          ready: bucketsReady,
          buckets: foundBuckets,
        },
        aiGateway: { ready: aiGatewayReady },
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
