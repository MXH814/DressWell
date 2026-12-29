import { buildEdit, type Reference } from "./edit.ts";

const model = "MiniMax-H3-Image";
const provider = "https://api.minimax.cn/v1";
const origin = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anon = Deno.env.get("SUPABASE_ANON_KEY");
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const headers = {
  "Cache-Control": "private, no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, idempotency-key, apikey",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}
function fail(error: string, status: number) {
  return reply({ error }, status);
}

// Resolve only a project-owned MiniMax credential. Never treat a different provider's
// chat/vision key or a Supabase credential as a MiniMax credential.
function credential() {
  if (Deno.env.get("DRESSWELL_TRY_ON") !== "true") return;
  const key = Deno.env.get("MINIMAX_IMAGE_API_KEY") ||
    (Deno.env.get("VISION_MODEL_BASE_URL")?.replace(/\/+$/, "") === provider
      ? Deno.env.get("VISION_MODEL_API_KEY") : undefined);
  if (key && key !== service && key !== anon && !/\s/.test(key)) return key;
}

function storage(path: string, rows?: unknown[]) {
  return fetch(origin + "/rest/v1/" + path, {
    method: rows ? "POST" : "GET",
    headers: {
      apikey: service!, Authorization: "Bearer " + service!,
      "Content-Type": "application/json", Prefer: "return=minimal",
    },
    body: rows ? JSON.stringify(rows) : undefined, redirect: "error",
    signal: AbortSignal.timeout(7000),
  });
}

async function member(req: Request) {
  const jwt = /^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!jwt || jwt === service || jwt === anon) return;
  const response = await fetch(origin + "/auth/v1/user", {
    headers: { apikey: anon!, Authorization: "Bearer " + jwt },
    redirect: "error", signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 500) throw Error();
    return;
  }
  const user = await response.json();
  if (user.is_anonymous || typeof user.id !== "string" || !uuid.test(user.id)) return;
  const match = await storage("User?select=id&status=eq.active&isAnonymous=eq.false&role=eq.member&authUserId=eq." + user.id + "&limit=1");
  if (!match.ok) throw Error();
  const id = (await match.json())?.[0]?.id;
  return typeof id === "string" && id ? id : undefined;
}

async function readInput(req: Request) {
  // Bound the stream even if the browser omitted Content-Length.
  const max = 16 * 1024 * 1024;
  if (!req.body || Number(req.headers.get("content-length")) > max ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") return;
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return; }
    text += decoder.decode(value, { stream: true });
  }
  const value = JSON.parse(text + decoder.decode());
  const { parts, portrait } = value;
  if (value.consent !== true || !Array.isArray(parts) || parts.length > 6 ||
      parts.some(p => !p || typeof p.position !== "string" || typeof p.data !== "string") ||
      (portrait !== undefined && typeof portrait !== "string")) return;
  const photos = [...(portrait !== undefined ? [portrait] : []), ...parts.map((p: Reference) => p.data)];
  if (photos.some(s => !s.startsWith("data:image/jpeg;base64,/9j/"))) return;
  // No provider, price tier, prompt, image URL or output count can be specified by a caller.
  return buildEdit(model, parts, portrait);
}

// A transaction inserts both the submitted UUID and a per-minute reservation. Concurrent
// clicks on different instances cannot both win. No user photos or generated output persist.
async function reserve(userId: string, key: string) {
  const now = Date.now();
  const since = new Date(now - 86400000).toISOString();
  const recent = await storage("WriteReceipt?select=userId&operation=eq.tryOnImage&createdAt=gte." + since + "&limit=50");
  if (!recent.ok) throw Error();
  const rows = await recent.json();
  if (rows.length >= 50 || rows.filter((r: { userId: string }) => r.userId === userId).length >= 10) return 429;
  const minute = Math.floor(now / 60000).toString(16).padStart(12, "0");
  const meta = { userId, fingerprint: model, result: { reserved: true } };
  const res = await storage("WriteReceipt", [
    { ...meta, operation: "tryOnImage", key },
    { ...meta, operation: "tryOnMinute", key: "00000000-0000-4000-8000-" + minute },
  ]);
  await res.body?.cancel();
  if (res.status === 409) return 409;
  if (!res.ok) throw Error();
  return 200;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (!["GET", "POST"].includes(req.method)) return fail("METHOD", 405);
  if (!/^https:\/\/br-[a-z0-9-]+\.supabase\.aidap-global\.[a-z0-9-]+\.volces\.com$/.test(origin) ||
      !anon || !service) return fail("CONFIGURATION", 503);
  try {
    const userId = await member(req);
    if (!userId) return fail("MEMBER_REQUIRED", 401);
    const key = credential();
    if (!key) return reply({ status: "disabled" }, req.method === "GET" ? 200 : 503);
    if (req.method === "GET") return reply({ status: "ready", origin, model });
    const id = req.headers.get("idempotency-key") ?? "";
    if (!uuid.test(id)) return fail("INVALID_REQUEST", 400);
    const payload = await readInput(req).catch(() => undefined);
    if (!payload) return fail("INVALID_IMAGES", 400);
    const status = await reserve(userId, id);
    if (status !== 200) return fail("LIMIT", status);
    try {
      const res = await fetch(provider + "/images/edits", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(285000),
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await res.json().catch(() => null);
      const image = result?.data?.[0]?.b64_json;
      if (!res.ok || typeof image !== "string" || image.length > 16 * 1024 * 1024 || !image.startsWith("/9j/")) {
        const code = result?.base_resp?.status_code ?? result?.error?.code;
        const reason = String(result?.base_resp?.status_msg ?? result?.error?.message ?? "");
        const kind = res.status === 402 || /余额|balance|credit|quota|充值/i.test(reason) ? "BUDGET" :
          res.status === 401 || res.status === 403 || /权限|unauthorized|not support|access denied|api key/i.test(reason) ? "MODEL_ACCESS" :
          res.status === 422 ? "REJECTED" : "PROVIDER";
        return reply({ error: kind, upstream: res.status, code: /^\d{1,7}$/.test(String(code)) ? Number(code) : null },
          res.status === 429 ? 429 : 502);
      }
      return reply({ data: [{ b64_json: image }] });
    } catch { return fail("UNCERTAIN", 504); }
  } catch { return fail("UNAVAILABLE", 503); }
});
