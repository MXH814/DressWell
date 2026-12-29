import { ApiProblem, notFound, serviceUnavailable } from "./domain.ts";

export interface Actor {
  userId: string;
  role: "member" | "quote_maintainer";
  email: string | null;
  displayName: string | null;
  authUserId: string;
}

export interface StorageAsset {
  id: string;
  objectKey: string;
  mimeType: string | null;
  sizeBytes: number | null;
  sourceType: string;
  uploadStatus: string;
  bucketName: string | null;
}

const READ_SECONDS = 600;

function hexOf(bytes: Uint8Array, end: number): string {
  let out = "";
  for (let i = 0; i < Math.min(end, bytes.length); i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function asciiOf(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  for (let i = start; i < Math.min(end, bytes.length); i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function imageMatches(bytes: Uint8Array, mimeType: string): boolean {
  switch (mimeType) {
    case "image/jpeg":
      return hexOf(bytes, 3) === "ffd8ff";
    case "image/png":
      return hexOf(bytes, 8) === "89504e470d0a1a0a";
    case "image/webp":
      return asciiOf(bytes, 0, 4) === "RIFF" && asciiOf(bytes, 8, 12) === "WEBP";
    case "image/heic":
    case "image/heif":
      return /^ftyp(heic|heix|hevc|hevx|mif1|msf1)$/.test(asciiOf(bytes, 4, 12));
    default:
      return false;
  }
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (segment.length % 4)) % 4);
  const decoded = atob(padded);
  return JSON.parse(decoded) as Record<string, unknown>;
}

export class EdgeStorage {
  constructor(
    private readonly supabaseUrl: string,
    private readonly serviceRoleKey: string,
    private readonly bucket: string,
  ) {}

  private async request(path: string, body?: object, full = false): Promise<Response> {
    const res = await fetch(`${this.supabaseUrl}/storage/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${this.serviceRoleKey}`,
        apikey: this.serviceRoleKey,
        ...(body
          ? { "Content-Type": "application/json" }
          : full ? {} : { Range: "bytes=0-31" }),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    }).catch(() => serviceUnavailable());

    if (!res.ok) {
      const info = (await res.json().catch(() => ({}))) as {
        statusCode?: string | number;
      };
      if (!body && (res.status === 404 || Number(info.statusCode) === 404)) {
        throw new ApiProblem(409, "UPLOAD_NOT_COMPLETE", "图片尚未上传。");
      }
      serviceUnavailable();
    }
    return res;
  }

  private fullUrl(path: string): string {
    if (!path.startsWith("/object/")) serviceUnavailable();
    return `${this.supabaseUrl}/storage/v1${path}`;
  }

  readPhoto(asset: StorageAsset, actor: Actor) {
    if (!asset.objectKey.startsWith('users/' + actor.authUserId + '/')) notFound();
    return this.request('/object/authenticated/' + this.bucket + '/' + asset.objectKey, undefined, true);
  }

  async issueUploadTicket(asset: StorageAsset) {
    if (asset.uploadStatus === "uploaded") {
      throw new ApiProblem(
        409,
        "UPLOAD_ALREADY_COMPLETED",
        "图片已上传，请读取原图片。",
        { assetId: asset.id },
      );
    }
    const res = await this.request(
      `/object/upload/sign/${this.bucket}/${asset.objectKey}`,
      {},
    );
    const { url } = (await res.json()) as { url: string };
    const uploadUrl = this.fullUrl(url);
    const jwt = new URL(uploadUrl).searchParams.get("token")?.split(".")[1];
    if (!jwt) serviceUnavailable();
    const { exp } = decodeBase64UrlJson(jwt) as { exp: number };
    return {
      assetId: asset.id,
      uploadStatus: "pending_upload",
      maxUploadBytes: 15728640,
      uploadTarget: {
        method: "PUT",
        uploadUrl,
        headers: { "Content-Type": asset.mimeType ?? "application/octet-stream" },
        expiresAt: new Date(exp * 1000).toISOString(),
      },
    };
  }

  async confirmUpload(asset: StorageAsset, actor: Actor) {
    if (!asset.objectKey.startsWith(`users/${actor.authUserId}/`)) {
      serviceUnavailable();
    }
    const res = await this.request(
      `/object/authenticated/${this.bucket}/${asset.objectKey}`,
    );
    const length = Number(
      res.headers.get("content-range")?.split("/")[1] ??
        res.headers.get("content-length"),
    );
    const contentType = res.headers.get("content-type")?.split(";")[0];
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (length !== asset.sizeBytes) {
      throw new ApiProblem(
        409,
        "UPLOAD_NOT_COMPLETE",
        "图片大小和申请记录不一致。",
      );
    }
    if (
      !contentType ||
      contentType !== asset.mimeType ||
      !imageMatches(bytes, contentType)
    ) {
      throw new ApiProblem(
        400,
        "INVALID_IMAGE_TYPE",
        "文件内容与声明的图片类型不符。",
      );
    }
  }

  async signReferences(value: unknown, actor: Actor, strict: boolean) {
    const refs: Array<{
      assetId: string;
      signedUrl: string | null;
      expiresAt: string | null;
    }> = [];

    function collect(item: unknown) {
      if (!item || typeof item !== "object") return;
      if (Array.isArray(item)) {
        item.forEach(collect);
        return;
      }
      const rec = item as Record<string, unknown>;
      if (
        "assetId" in rec &&
        "signedUrl" in rec &&
        "expiresAt" in rec &&
        rec.signedUrl === null &&
        typeof rec.assetId === "string"
      ) {
        refs.push(
          rec as {
            assetId: string;
            signedUrl: string | null;
            expiresAt: string | null;
          },
        );
      } else {
        Object.values(rec).forEach(collect);
      }
    }

    collect(value);
    if (!refs.length) return;

    const ids = [...new Set(refs.map((r) => r.assetId))];
    const q = new URL(`${this.supabaseUrl}/rest/v1/ImageAsset`);
    q.searchParams.set("select", "id,objectKey");
    q.searchParams.set(
      "id",
      `in.(${ids.map((id) => `"${id.replace(/"/g, "")}"`).join(",")})`,
    );
    q.searchParams.set("ownerUserId", `eq.${actor.userId}`);
    q.searchParams.set("bucketName", `eq.${this.bucket}`);
    q.searchParams.set("uploadStatus", "eq.uploaded");
    q.searchParams.set("deletedAt", "is.null");

    const assetsRes = await fetch(q, {
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
      },
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    }).catch(() => serviceUnavailable());

    if (!assetsRes.ok) {
      await assetsRes.body?.cancel();
      serviceUnavailable();
    }
    const assets = (await assetsRes.json()) as Array<{
      id: string;
      objectKey: string;
    }>;

    const prefix = `users/${actor.authUserId}/`;
    const paths = new Map(
      assets
        .filter((a) => a.objectKey.startsWith(prefix))
        .map((a) => [a.id, a.objectKey]),
    );
    if (strict && paths.size !== ids.length) notFound();
    if (!paths.size) return;

    const signed = new Map<string, string>();
    const expiresAt = new Date(Date.now() + READ_SECONDS * 1000).toISOString();
    const keys = [...paths.values()];
    for (let i = 0; i < keys.length; i += 50) {
      const res = await this.request(`/object/sign/${this.bucket}`, {
        paths: keys.slice(i, i + 50),
        expiresIn: READ_SECONDS,
      });
      const records = (await res.json()) as Array<{
        path: string;
        signedURL: string | null;
        error: string | null;
      }>;
      for (const record of records) {
        if (record.signedURL && !record.error) {
          signed.set(record.path, this.fullUrl(record.signedURL));
        }
      }
    }

    for (const ref of refs) {
      const signedUrl = signed.get(paths.get(ref.assetId) ?? "");
      if (signedUrl) {
        ref.signedUrl = signedUrl;
        ref.expiresAt = expiresAt;
      } else if (strict) {
        notFound();
      }
    }
  }
}
