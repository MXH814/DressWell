import { ApiProblem, invalidField } from "./domain.ts";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HTTP_URL_RE = /^https?:\/\/[^\s]+$/i;

const GARMENT_CATEGORIES = new Set([
  "top",
  "bottom",
  "outerwear",
  "dress",
  "shoes",
  "accessory",
  "other",
]);
const SLOT_POSITIONS = new Set([
  "top",
  "bottom",
  "outerwear",
  "dress",
  "shoes",
  "accessory",
]);
const WEARABILITIES = new Set(["wearable", "unavailable", "returned"]);
const EDITABLE_WEARABILITIES = new Set(["wearable", "unavailable"]);
const WARDROBE_STATUSES = new Set(["active", "archived"]);
const CANDIDATE_STATES = new Set([
  "saved_candidate",
  "pending_delivery",
  "kept",
  "returned",
]);
const COUPON_MODES = new Set(["eligible_only", "exclude_coupons"]);
const IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const SOURCE_TYPES = new Set(["wardrobe_photo", "candidate_screenshot"]);
const MEASUREMENT_DIMENSIONS = new Set([
  "chest",
  "shoulder",
  "waist",
  "hip",
  "sleeve_length",
  "body_length",
  "inseam",
  "foot_length",
]);
const MEASUREMENT_UNITS = new Set(["mm", "cm", "in"]);
const MEASUREMENT_BASES = new Set(["garment", "body", "unknown"]);
const MEASUREMENT_FORMS = new Set(["length", "circumference", "flat_width"]);

export type Role = "public" | "authenticated" | "member" | "quote_maintainer";

export interface RouteMatch {
  operation: string;
  role: Role;
  status: number;
  hasBody: boolean;
  keyed: boolean;
  path: Record<string, string>;
  query: Record<string, string | number>;
  idempotencyKey?: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function rejectUnknown(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix = "",
) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      invalidField(
        prefix ? `${prefix}.${key}` : key,
        "请检查字段类型、完整性和取值范围。",
      );
    }
  }
}

function checkStr(
  v: unknown,
  field: string,
  min: number,
  max: number,
): string {
  if (typeof v !== "string" || v.length < min || v.length > max) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  return v;
}

function checkNullableStr(
  v: unknown,
  field: string,
  min: number,
  max: number,
): string | null {
  if (v === null) return null;
  return checkStr(v, field, min, max);
}

function checkEnum(
  v: unknown,
  set: ReadonlySet<string>,
  field: string,
): string {
  if (typeof v !== "string" || !set.has(v)) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  return v;
}

function checkInt(
  v: unknown,
  field: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (
    typeof v !== "number" ||
    !Number.isInteger(v) ||
    !Number.isSafeInteger(v) ||
    v < min ||
    v > max
  ) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  return v;
}

function checkEmail(v: unknown, field: string): string {
  const s = checkStr(v, field, 1, 254);
  if (!EMAIL_RE.test(s)) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  return s;
}

function checkId(v: unknown, field: string): string {
  return checkStr(v, field, 1, 128);
}

function checkTagList(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length > 10) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < v.length; i++) {
    const s = checkStr(v[i], `${field}.${i}`, 1, 32);
    if (seen.has(s)) {
      invalidField(field, "请检查字段类型、完整性和取值范围。");
    }
    seen.add(s);
    out.push(s);
  }
  return out;
}

function checkManualConditions(v: unknown, field: string): string[] {
  if (!Array.isArray(v) || v.length > 8) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  return v.map((item, i) => checkStr(item, `${field}.${i}`, 1, 60));
}

function checkSlotSource(v: unknown, field: string): Record<string, unknown> {
  if (!isPlainObject(v)) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  if (v.type === "wardrobe") {
    rejectUnknown(v, new Set(["type", "itemId"]), field);
    return { type: "wardrobe", itemId: checkId(v.itemId, `${field}.itemId`) };
  }
  if (v.type === "candidate") {
    rejectUnknown(v, new Set(["type", "candidateId"]), field);
    return {
      type: "candidate",
      candidateId: checkId(v.candidateId, `${field}.candidateId`),
    };
  }
  invalidField(`${field}.type`, "请检查字段类型、完整性和取值范围。");
}

function checkSlotInput(v: unknown, field: string): Record<string, unknown> {
  if (!isPlainObject(v)) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  rejectUnknown(v, new Set(["position", "source", "locked"]), field);
  const position = checkEnum(v.position, SLOT_POSITIONS, `${field}.position`);
  const source = checkSlotSource(v.source, `${field}.source`);
  if (typeof v.locked !== "boolean") {
    invalidField(`${field}.locked`, "请检查字段类型、完整性和取值范围。");
  }
  return { position, source, locked: v.locked };
}

function checkMeasurement(v: unknown, field: string): Record<string, unknown> {
  if (!isPlainObject(v)) {
    invalidField(field, "请检查字段类型、完整性和取值范围。");
  }
  rejectUnknown(
    v,
    new Set(["dimension", "value", "unit", "basis", "form"]),
    field,
  );
  const dimension = checkEnum(
    v.dimension,
    MEASUREMENT_DIMENSIONS,
    `${field}.dimension`,
  );
  if (
    typeof v.value !== "number" ||
    !Number.isFinite(v.value) ||
    v.value <= 0
  ) {
    invalidField(`${field}.value`, "请检查字段类型、完整性和取值范围。");
  }
  const unit = checkEnum(v.unit, MEASUREMENT_UNITS, `${field}.unit`);
  const basis = checkEnum(v.basis, MEASUREMENT_BASES, `${field}.basis`);
  const form = checkEnum(v.form, MEASUREMENT_FORMS, `${field}.form`);
  return { dimension, value: v.value, unit, basis, form };
}

function checkCandidateFields(
  body: Record<string, unknown>,
  isCreate: boolean,
): Record<string, unknown> {
  rejectUnknown(
    body,
    new Set(["title", "category", "sourceUrl", "screenshotAssetId", "spec"]),
  );
  if (!isCreate && Object.keys(body).length === 0) {
    invalidField("body", "请检查字段类型、完整性和取值范围。");
  }
  const out: Record<string, unknown> = {};
  if (isCreate || body.title !== undefined) {
    out.title = checkStr(body.title, "title", 1, 80);
  }
  if (isCreate || body.category !== undefined) {
    out.category = checkEnum(body.category, GARMENT_CATEGORIES, "category");
  }
  if (body.sourceUrl !== undefined) {
    if (body.sourceUrl === null) {
      out.sourceUrl = null;
    } else {
      const s = checkStr(body.sourceUrl, "sourceUrl", 1, 2048);
      if (!HTTP_URL_RE.test(s) || !URL.canParse(s)) {
        invalidField("sourceUrl", "请检查字段类型、完整性和取值范围。");
      }
      out.sourceUrl = s;
    }
  }
  if (body.screenshotAssetId !== undefined) {
    out.screenshotAssetId = checkNullableStr(
      body.screenshotAssetId,
      "screenshotAssetId",
      1,
      128,
    );
  }
  if (isCreate) {
    const hasUrl = typeof out.sourceUrl === "string";
    const hasShot = typeof out.screenshotAssetId === "string";
    if (!hasUrl && !hasShot) {
      invalidField("sourceUrl", "请保留商品链接或截图。");
    }
  }
  if (body.spec !== undefined) {
    if (body.spec === null) {
      out.spec = null;
    } else if (!isPlainObject(body.spec) || Object.keys(body.spec).length === 0) {
      invalidField("spec", "请检查字段类型、完整性和取值范围。");
    } else {
      rejectUnknown(
        body.spec,
        new Set(["variantId", "styleCode", "color", "size"]),
        "spec",
      );
      const spec: Record<string, unknown> = {};
      if (body.spec.variantId !== undefined) {
        spec.variantId = checkId(body.spec.variantId, "spec.variantId");
      }
      if (body.spec.styleCode !== undefined) {
        spec.styleCode = checkStr(body.spec.styleCode, "spec.styleCode", 1, 80);
      }
      if (body.spec.color !== undefined) {
        spec.color = checkStr(body.spec.color, "spec.color", 1, 80);
      }
      if (body.spec.size !== undefined) {
        spec.size = checkStr(body.spec.size, "spec.size", 1, 80);
      }
      out.spec = spec;
    }
  }
  return out;
}

export function validateBody(
  operation: string,
  rawBody: unknown,
  hasBody: boolean,
): Record<string, unknown> {
  if (!hasBody) {
    if (
      rawBody !== undefined &&
      rawBody !== null &&
      !(isPlainObject(rawBody) && Object.keys(rawBody).length === 0)
    ) {
      invalidField("body", "此操作无需请求体。");
    }
    return {};
  }
  if (!isPlainObject(rawBody)) {
    invalidField("body", "请检查字段类型、完整性和取值范围。");
  }
  const b = rawBody;

  switch (operation) {
    case "register": {
      rejectUnknown(b, new Set(["email", "password", "displayName"]));
      const email = checkEmail(b.email, "email");
      const password = checkStr(b.password, "password", 8, 128);
      const out: Record<string, unknown> = { email, password };
      if (b.displayName !== undefined) {
        out.displayName = checkStr(b.displayName, "displayName", 1, 80);
      }
      return out;
    }
    case "login": {
      rejectUnknown(b, new Set(["email", "password"]));
      return {
        email: checkEmail(b.email, "email"),
        password: checkStr(b.password, "password", 8, 128),
      };
    }
    case "refreshSession": {
      rejectUnknown(b, new Set(["refreshToken"]));
      return { refreshToken: checkStr(b.refreshToken, "refreshToken", 1, 4096) };
    }
    case "createImageUpload": {
      rejectUnknown(
        b,
        new Set(["contentType", "sizeBytes", "fileName", "sourceType"]),
      );
      if (
        typeof b.contentType !== "string" ||
        !IMAGE_CONTENT_TYPES.has(b.contentType)
      ) {
        if (b.contentType === undefined) {
          invalidField("contentType", "请检查字段类型、完整性和取值范围。");
        }
        throw new ApiProblem(400, "INVALID_IMAGE_TYPE", "不支持此图片格式。");
      }
      if (
        typeof b.sizeBytes !== "number" ||
        !Number.isInteger(b.sizeBytes) ||
        !Number.isSafeInteger(b.sizeBytes) ||
        b.sizeBytes < 1
      ) {
        invalidField("sizeBytes", "请检查字段类型、完整性和取值范围。");
      }
      if (b.sizeBytes > 15728640) {
        throw new ApiProblem(
          413,
          "IMAGE_TOO_LARGE",
          "图片不能超过 15 MiB。",
        );
      }
      const sourceType = checkEnum(b.sourceType, SOURCE_TYPES, "sourceType");
      const out: Record<string, unknown> = {
        contentType: b.contentType,
        sizeBytes: b.sizeBytes,
        sourceType,
      };
      if (b.fileName !== undefined) {
        out.fileName = checkStr(b.fileName, "fileName", 1, 200);
      }
      return out;
    }
    case "signImageReads": {
      rejectUnknown(b, new Set(["assetIds"]));
      if (
        !Array.isArray(b.assetIds) ||
        b.assetIds.length < 1 ||
        b.assetIds.length > 50
      ) {
        invalidField("assetIds", "请检查字段类型、完整性和取值范围。");
      }
      const seen = new Set<string>();
      const assetIds = b.assetIds.map((id, i) => {
        const s = checkId(id, `assetIds.${i}`);
        if (seen.has(s)) {
          invalidField("assetIds", "请检查字段类型、完整性和取值范围。");
        }
        seen.add(s);
        return s;
      });
      return { assetIds };
    }
    case "createWardrobeItem": {
      rejectUnknown(
        b,
        new Set([
          "primaryAssetId",
          "title",
          "category",
          "brand",
          "color",
          "size",
          "sceneTags",
          "notes",
        ]),
      );
      const out: Record<string, unknown> = {
        category: checkEnum(b.category, GARMENT_CATEGORIES, "category"),
      };
      if (b.primaryAssetId !== undefined) {
        out.primaryAssetId = checkId(b.primaryAssetId, "primaryAssetId");
      }
      if (b.title !== undefined) out.title = checkStr(b.title, "title", 1, 80);
      if (b.brand !== undefined) out.brand = checkStr(b.brand, "brand", 1, 80);
      if (b.color !== undefined) out.color = checkStr(b.color, "color", 1, 80);
      if (b.size !== undefined) out.size = checkStr(b.size, "size", 1, 80);
      if (b.sceneTags !== undefined) {
        out.sceneTags = checkTagList(b.sceneTags, "sceneTags");
      }
      if (b.notes !== undefined) {
        out.notes = checkStr(b.notes, "notes", 0, 500);
      }
      return out;
    }
    case "updateWardrobeItem": {
      rejectUnknown(
        b,
        new Set([
          "primaryAssetId",
          "title",
          "category",
          "brand",
          "color",
          "size",
          "sceneTags",
          "notes",
          "status",
          "wearability",
        ]),
      );
      if (Object.keys(b).length === 0) {
        invalidField("body", "请检查字段类型、完整性和取值范围。");
      }
      const out: Record<string, unknown> = {};
      if (b.primaryAssetId !== undefined) {
        out.primaryAssetId = checkNullableStr(
          b.primaryAssetId,
          "primaryAssetId",
          1,
          128,
        );
      }
      if (b.title !== undefined) out.title = checkStr(b.title, "title", 1, 80);
      if (b.category !== undefined) {
        out.category = checkEnum(b.category, GARMENT_CATEGORIES, "category");
      }
      if (b.brand !== undefined) {
        out.brand = checkNullableStr(b.brand, "brand", 1, 80);
      }
      if (b.color !== undefined) {
        out.color = checkNullableStr(b.color, "color", 1, 80);
      }
      if (b.size !== undefined) {
        out.size = checkNullableStr(b.size, "size", 1, 80);
      }
      if (b.sceneTags !== undefined) {
        out.sceneTags = checkTagList(b.sceneTags, "sceneTags");
      }
      if (b.notes !== undefined) {
        out.notes = checkNullableStr(b.notes, "notes", 0, 500);
      }
      if (b.status !== undefined) {
        out.status = checkEnum(b.status, WARDROBE_STATUSES, "status");
      }
      if (b.wearability !== undefined) {
        out.wearability = checkEnum(
          b.wearability,
          EDITABLE_WEARABILITIES,
          "wearability",
        );
      }
      return out;
    }
    case "putWardrobeMeasurements": {
      rejectUnknown(b, new Set(["items"]));
      if (!Array.isArray(b.items) || b.items.length > 24) {
        invalidField("items", "请检查字段类型、完整性和取值范围。");
      }
      const items = b.items.map((m, i) => checkMeasurement(m, `items.${i}`));
      const keys = items.map((m) => `${m.dimension}/${m.form}`);
      if (new Set(keys).size !== keys.length) {
        invalidField("items", "同一维度和测量形式不能重复。");
      }
      return { items };
    }
    case "suggestOutfit": {
      rejectUnknown(
        b,
        new Set(["occasion", "manualConditions", "slots", "replacePosition"]),
      );
      const out: Record<string, unknown> = {
        occasion: checkStr(b.occasion, "occasion", 1, 60),
        manualConditions: checkManualConditions(
          b.manualConditions,
          "manualConditions",
        ),
      };
      if (b.slots !== undefined) {
        if (!Array.isArray(b.slots) || b.slots.length > 6) {
          invalidField("slots", "请检查字段类型、完整性和取值范围。");
        }
        out.slots = b.slots.map((s, i) => checkSlotInput(s, `slots.${i}`));
      }
      if (b.replacePosition !== undefined) {
        if (b.slots === undefined) {
          invalidField("slots", "请检查字段类型、完整性和取值范围。");
        }
        out.replacePosition = checkEnum(
          b.replacePosition,
          SLOT_POSITIONS,
          "replacePosition",
        );
      }
      return out;
    }
    case "saveOutfit": {
      rejectUnknown(b, new Set(["occasion", "manualConditions", "slots"]));
      if (
        !Array.isArray(b.slots) ||
        b.slots.length < 1 ||
        b.slots.length > 6
      ) {
        invalidField("slots", "请检查字段类型、完整性和取值范围。");
      }
      return {
        occasion: checkStr(b.occasion, "occasion", 1, 60),
        manualConditions: checkManualConditions(
          b.manualConditions,
          "manualConditions",
        ),
        slots: b.slots.map((s, i) => checkSlotInput(s, `slots.${i}`)),
      };
    }
    case "updateOutfitSlot": {
      rejectUnknown(b, new Set(["version", "source", "locked"]));
      const out: Record<string, unknown> = {
        version: checkInt(b.version, "version", 1),
      };
      if (b.source === undefined && b.locked === undefined) {
        invalidField("body", "请检查字段类型、完整性和取值范围。");
      }
      if (b.source !== undefined) out.source = checkSlotSource(b.source, "source");
      if (b.locked !== undefined) {
        if (typeof b.locked !== "boolean") {
          invalidField("locked", "请检查字段类型、完整性和取值范围。");
        }
        out.locked = b.locked;
      }
      return out;
    }
    case "createOutfitFeedback": {
      rejectUnknown(b, new Set(["version", "text", "positions"]));
      if (
        !Array.isArray(b.positions) ||
        b.positions.length < 1 ||
        b.positions.length > 6
      ) {
        invalidField("positions", "请检查字段类型、完整性和取值范围。");
      }
      const seen = new Set<string>();
      const positions = b.positions.map((p, i) => {
        const s = checkEnum(p, SLOT_POSITIONS, `positions.${i}`);
        if (seen.has(s)) {
          invalidField("positions", "请检查字段类型、完整性和取值范围。");
        }
        seen.add(s);
        return s;
      });
      return {
        version: checkInt(b.version, "version", 1),
        text: checkStr(b.text, "text", 1, 500),
        positions,
      };
    }
    case "createCandidate":
      return checkCandidateFields(b, true);
    case "updateCandidate":
      return checkCandidateFields(b, false);
    case "compareSizes": {
      rejectUnknown(b, new Set(["itemId", "variantId"]));
      return {
        itemId: checkId(b.itemId, "itemId"),
        variantId: checkId(b.variantId, "variantId"),
      };
    }
    case "comparePrices": {
      rejectUnknown(b, new Set(["variantId", "couponMode"]));
      const out: Record<string, unknown> = {
        variantId: checkId(b.variantId, "variantId"),
      };
      if (b.couponMode !== undefined) {
        out.couponMode = checkEnum(b.couponMode, COUPON_MODES, "couponMode");
      }
      return out;
    }
    case "invalidateQuote": {
      rejectUnknown(b, new Set(["status", "reason"]));
      if (b.status !== "invalid") {
        invalidField("status", "请检查字段类型、完整性和取值范围。");
      }
      return {
        status: "invalid",
        reason: checkStr(b.reason, "reason", 1, 300),
      };
    }
    default:
      return {};
  }
}

interface QueryRule {
  name: string;
  required?: boolean;
  type: "int" | "enum" | "str";
  min?: number;
  max?: number;
  enumSet?: ReadonlySet<string>;
}

interface RouteDef {
  operation: string;
  method: string;
  regex: RegExp;
  pathParams: Array<{ name: string; enumSet?: ReadonlySet<string> }>;
  queryRules?: QueryRule[];
  role: Role;
  status: number;
  hasBody: boolean;
  keyed?: boolean;
}

const LIMIT_RULE: QueryRule = { name: "limit", type: "int", min: 1, max: 50 };
const OFFSET_RULE: QueryRule = { name: "offset", type: "int", min: 0 };

const ROUTES: RouteDef[] = [
  { operation: "register", method: "POST", regex: /^\/api\/v1\/auth\/register$/, pathParams: [], role: "public", status: 201, hasBody: true },
  { operation: "login", method: "POST", regex: /^\/api\/v1\/auth\/login$/, pathParams: [], role: "public", status: 200, hasBody: true },
  { operation: "refreshSession", method: "POST", regex: /^\/api\/v1\/auth\/refresh$/, pathParams: [], role: "public", status: 200, hasBody: true },
  { operation: "logout", method: "POST", regex: /^\/api\/v1\/auth\/logout$/, pathParams: [], role: "authenticated", status: 200, hasBody: false },
  { operation: "getMe", method: "GET", regex: /^\/api\/v1\/users\/me$/, pathParams: [], role: "authenticated", status: 200, hasBody: false },
  { operation: "listPublicExamples", method: "GET", regex: /^\/api\/v1\/public\/examples$/, pathParams: [], role: "public", status: 200, hasBody: false },
  { operation: "createImageUpload", method: "POST", regex: /^\/api\/v1\/assets\/images\/upload-url$/, pathParams: [], role: "member", status: 201, hasBody: true, keyed: true },
  { operation: "completeImageUpload", method: "POST", regex: /^\/api\/v1\/assets\/images\/([^/]+)\/complete$/, pathParams: [{ name: "assetId" }], role: "member", status: 200, hasBody: false },
  { operation: "signImageReads", method: "POST", regex: /^\/api\/v1\/assets\/images\/signed-urls$/, pathParams: [], role: "member", status: 200, hasBody: true },
  {
    operation: "listWardrobeItems",
    method: "GET",
    regex: /^\/api\/v1\/wardrobe\/items$/,
    pathParams: [],
    queryRules: [
      LIMIT_RULE,
      OFFSET_RULE,
      { name: "category", type: "enum", enumSet: GARMENT_CATEGORIES },
      { name: "wearability", type: "enum", enumSet: WEARABILITIES },
      { name: "status", type: "enum", enumSet: WARDROBE_STATUSES },
    ],
    role: "member",
    status: 200,
    hasBody: false,
  },
  { operation: "createWardrobeItem", method: "POST", regex: /^\/api\/v1\/wardrobe\/items$/, pathParams: [], role: "member", status: 201, hasBody: true, keyed: true },
  { operation: "getWardrobeItem", method: "GET", regex: /^\/api\/v1\/wardrobe\/items\/([^/]+)$/, pathParams: [{ name: "itemId" }], role: "member", status: 200, hasBody: false },
  { operation: "updateWardrobeItem", method: "PATCH", regex: /^\/api\/v1\/wardrobe\/items\/([^/]+)$/, pathParams: [{ name: "itemId" }], role: "member", status: 200, hasBody: true },
  { operation: "getWardrobeMeasurements", method: "GET", regex: /^\/api\/v1\/wardrobe\/items\/([^/]+)\/measurements$/, pathParams: [{ name: "itemId" }], role: "member", status: 200, hasBody: false },
  { operation: "putWardrobeMeasurements", method: "PUT", regex: /^\/api\/v1\/wardrobe\/items\/([^/]+)\/measurements$/, pathParams: [{ name: "itemId" }], role: "member", status: 200, hasBody: true },
  { operation: "suggestOutfit", method: "POST", regex: /^\/api\/v1\/outfits\/suggestions$/, pathParams: [], role: "member", status: 200, hasBody: true },
  { operation: "listOutfits", method: "GET", regex: /^\/api\/v1\/outfits$/, pathParams: [], queryRules: [LIMIT_RULE, OFFSET_RULE], role: "member", status: 200, hasBody: false },
  { operation: "saveOutfit", method: "POST", regex: /^\/api\/v1\/outfits$/, pathParams: [], role: "member", status: 201, hasBody: true, keyed: true },
  { operation: "getOutfit", method: "GET", regex: /^\/api\/v1\/outfits\/([^/]+)$/, pathParams: [{ name: "outfitId" }], role: "member", status: 200, hasBody: false },
  {
    operation: "updateOutfitSlot",
    method: "PATCH",
    regex: /^\/api\/v1\/outfits\/([^/]+)\/slots\/([^/]+)$/,
    pathParams: [{ name: "outfitId" }, { name: "position", enumSet: SLOT_POSITIONS }],
    role: "member",
    status: 200,
    hasBody: true,
  },
  {
    operation: "listOutfitFeedback",
    method: "GET",
    regex: /^\/api\/v1\/outfits\/([^/]+)\/feedback$/,
    pathParams: [{ name: "outfitId" }],
    queryRules: [LIMIT_RULE, OFFSET_RULE],
    role: "member",
    status: 200,
    hasBody: false,
  },
  {
    operation: "createOutfitFeedback",
    method: "POST",
    regex: /^\/api\/v1\/outfits\/([^/]+)\/feedback$/,
    pathParams: [{ name: "outfitId" }],
    role: "member",
    status: 201,
    hasBody: true,
    keyed: true,
  },
  {
    operation: "listCandidates",
    method: "GET",
    regex: /^\/api\/v1\/purchase-candidates$/,
    pathParams: [],
    queryRules: [LIMIT_RULE, OFFSET_RULE, { name: "state", type: "enum", enumSet: CANDIDATE_STATES }],
    role: "member",
    status: 200,
    hasBody: false,
  },
  { operation: "createCandidate", method: "POST", regex: /^\/api\/v1\/purchase-candidates$/, pathParams: [], role: "member", status: 201, hasBody: true, keyed: true },
  { operation: "getCandidate", method: "GET", regex: /^\/api\/v1\/purchase-candidates\/([^/]+)$/, pathParams: [{ name: "candidateId" }], role: "member", status: 200, hasBody: false },
  { operation: "updateCandidate", method: "PATCH", regex: /^\/api\/v1\/purchase-candidates\/([^/]+)$/, pathParams: [{ name: "candidateId" }], role: "member", status: 200, hasBody: true },
  { operation: "markCandidatePurchased", method: "POST", regex: /^\/api\/v1\/purchase-candidates\/([^/]+)\/mark-purchased$/, pathParams: [{ name: "candidateId" }], role: "member", status: 200, hasBody: false, keyed: true },
  { operation: "keepCandidate", method: "POST", regex: /^\/api\/v1\/purchase-candidates\/([^/]+)\/keep$/, pathParams: [{ name: "candidateId" }], role: "member", status: 200, hasBody: false, keyed: true },
  { operation: "returnCandidate", method: "POST", regex: /^\/api\/v1\/purchase-candidates\/([^/]+)\/return$/, pathParams: [{ name: "candidateId" }], role: "member", status: 200, hasBody: false, keyed: true },
  {
    operation: "findProductsByStyleCode",
    method: "GET",
    regex: /^\/api\/v1\/catalog\/products$/,
    pathParams: [],
    queryRules: [
      { name: "styleCode", required: true, type: "str", min: 1, max: 80 },
      { name: "brand", type: "str", min: 1, max: 80 },
      LIMIT_RULE,
      OFFSET_RULE,
    ],
    role: "member",
    status: 200,
    hasBody: false,
  },
  { operation: "getProduct", method: "GET", regex: /^\/api\/v1\/catalog\/products\/([^/]+)$/, pathParams: [{ name: "productId" }], role: "member", status: 200, hasBody: false },
  { operation: "compareSizes", method: "POST", regex: /^\/api\/v1\/size-comparisons$/, pathParams: [], role: "member", status: 200, hasBody: true },
  { operation: "comparePrices", method: "POST", regex: /^\/api\/v1\/price-comparisons$/, pathParams: [], role: "member", status: 200, hasBody: true },
  { operation: "getQuoteForMaintenance", method: "GET", regex: /^\/api\/v1\/price-quotes\/([^/]+)$/, pathParams: [{ name: "quoteId" }], role: "quote_maintainer", status: 200, hasBody: false },
  { operation: "invalidateQuote", method: "PATCH", regex: /^\/api\/v1\/price-quotes\/([^/]+)\/status$/, pathParams: [{ name: "quoteId" }], role: "quote_maintainer", status: 200, hasBody: true, keyed: true },
];

export function matchRoute(
  method: string,
  apiPath: string,
  url: URL,
  headers: Headers,
): RouteMatch | null {
  const normalized = apiPath.length > 1 ? apiPath.replace(/\/+$/, "") : apiPath;
  for (const def of ROUTES) {
    if (def.method !== method) continue;
    const m = def.regex.exec(normalized);
    if (!m) continue;

    const path: Record<string, string> = {};
    for (let i = 0; i < def.pathParams.length; i++) {
      const p = def.pathParams[i];
      let decoded: string;
      try {
        decoded = decodeURIComponent(m[i + 1]);
      } catch {
        invalidField(p.name, "参数格式或范围不符合要求。");
      }
      if (p.enumSet) {
        path[p.name] = checkEnum(decoded, p.enumSet, p.name);
      } else {
        path[p.name] = checkId(decoded, p.name);
      }
    }

    const query: Record<string, string | number> = {};
    for (const rule of def.queryRules ?? []) {
      const raw = url.searchParams.get(rule.name);
      if (raw === null) {
        if (rule.required) invalidField(rule.name, "请提供有效的参数。");
        continue;
      }
      if (rule.type === "int") {
        if (!/^\d+$/.test(raw)) {
          invalidField(rule.name, "参数格式或范围不符合要求。");
        }
        const num = Number(raw);
        query[rule.name] = checkInt(
          num,
          rule.name,
          rule.min ?? 0,
          rule.max ?? Number.MAX_SAFE_INTEGER,
        );
      } else if (rule.type === "enum" && rule.enumSet) {
        query[rule.name] = checkEnum(raw, rule.enumSet, rule.name);
      } else {
        query[rule.name] = checkStr(
          raw,
          rule.name,
          rule.min ?? 1,
          rule.max ?? 256,
        );
      }
    }

    let idempotencyKey: string | undefined;
    if (def.keyed) {
      const rawKey = headers.get("idempotency-key");
      if (rawKey === null) {
        invalidField("Idempotency-Key", "请提供有效的参数。");
      }
      if (!UUID_RE.test(rawKey)) {
        invalidField("Idempotency-Key", "参数格式或范围不符合要求。");
      }
      idempotencyKey = rawKey;
    }

    return {
      operation: def.operation,
      role: def.role,
      status: def.status,
      hasBody: def.hasBody,
      keyed: Boolean(def.keyed),
      path,
      query,
      idempotencyKey,
    };
  }
  return null;
}
