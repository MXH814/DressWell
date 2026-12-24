# 核心构件详细设计：跨平台比价（Pricing）

[返回服务端概要](../server-architecture.md) · [数据库设计](database-design.md) · [内部接口](internal-interfaces.md) · [对外契约](../api/openapi.yaml) · [穿搭推荐详细设计](detailed-styling.md) · [ADR 目录](../adr/README.md)

**关联基线需求与故事**：[UC-01](../requirements-traceability.md#uc-01)（跨平台指定规格比价，#14）、[UC-09](../requirements-traceability.md#uc-09)（按款号找同款，#22）、[UC-10](../requirements-traceability.md#uc-10)（识别过期与待核实报价，#23）、[UC-17](../requirements-traceability.md#uc-17)（维护失效报价，#30）、[UC-19](../requirements-traceability.md#uc-19)（查价响应时间性能目标，#31）。

---

## 1　构件职责与边界

跨平台比价构件（`pricing`）负责对指定商品规格（`variantId`）已采集并留存的报价快照执行严格资格过滤、按当前登录成员实时核算人民币整数分到手价、按跨平台规则统计覆盖模式，并为具备 `quote_maintainer` 角色的维护人员提供幂等、可审计的报价作废能力。

| 边界维度 | 构件承担的职责 | 明确不承担的职责 |
| --- | --- | --- |
| **指定规格比价** | 基于单次数据库读快照与统一核算时刻 `now`，区分同款下的有效报价与排除报价；按本人有效券资格核算到手价；按不同平台去重判定展示模式 | 不在在线查价请求中等待外部电商爬虫或大模型推理；不把未核实的历史采集记录或错规格低价混入有效排序 |
| **证据模式隔离** | 严格区分正式快照模式（`verified_snapshot`，仅 `verified` 可入选有效区）与非生产课程验收模式（`acceptance_fixture`，仅读写 `simulated` 夹具） | 禁止在生产环境（`NODE_ENV=production`）开启 `acceptance_fixture`；禁止用模拟报价冒充真实平台接入 |
| **报价失效维护** | 校验 `quote_maintainer` 角色；通过条件原子更新保证并发作废仅产生一条 `QuoteStatusChange` 变更记录；保留作废历史供审计与拦截旧清单重放 | 禁止普通 `member` 执行维护操作；禁止 `quote_maintainer` 越权访问任何成员的私人衣橱或搭配 |
| **运行形态** | 默认由 [Edge 分派](../../supabase/functions/api-proxy/client-api.ts#L276-L315)。读 RPC [`dresswell_api_read`](../../infra/aidap/client-api.sql#L347-L355)（`STABLE`）接收操作名 `comparePricesContext` 或 `getQuoteForMaintenance`。写 RPC [`dresswell_api_call`](../../infra/aidap/client-api.sql#L648-L658)（`VOLATILE`）接收操作名 `invalidateQuote` | 操作名通过 `p_op` 传入。算价见 [Edge](../../supabase/functions/api-proxy/domain.ts#L160-L296) 和 [NestJS](../../services/api-server/src/pricing/compare.ts) |

---

## 2　输入与输出契约

以 [`docs/api/openapi.yaml`](../api/openapi.yaml#L608-L664) 为唯一对外规范，本构件包含 3 个操作：`POST /api/v1/price-comparisons`（`comparePrices`）、`GET /api/v1/price-quotes/{quoteId}`（`getQuoteForMaintenance`）与 `PATCH /api/v1/price-quotes/{quoteId}/status`（`invalidateQuote`）。

### 2.1 `comparePrices` 输入参数（角色：`member`）

| 字段 | 类型与约束 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `variantId` | `string`（`Id`，1–128 字符） | 是 | — | 已通过 `getProduct` 选定的具体色码规格 ID |
| `couponMode` | `"eligible_only" \| "exclude_coupons"` | 否 | `"eligible_only"` | 优惠核算模式：`eligible_only` 仅扣本人经核实可用的券；`exclude_coupons` 按无券口径对比 |

### 2.2 `comparePrices` 输出结构（HTTP 200）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `variantId` | `string` | 本次核算的目标规格 ID |
| `evidenceMode` | `"verified_snapshot" \| "acceptance_fixture"` | 本次比价使用的证据模式，客户端据此区分正式核验与模拟验收数据 |
| `evaluatedAt` | `string`（ISO-8601 UTC） | 本次请求在数据库快照内取到的统一核算时间 `now` |
| `couponMode` | `"eligible_only" \| "exclude_coupons"` | 实际生效的优惠模式 |
| `mode` | `"cross_platform" \| "single_platform" \| "no_valid_quotes"` | 平台覆盖展示模式 |
| `validPlatformCount` | `integer`（`≥ 0`） | `validQuotes` 按 `platform` 去重后的有效平台数 |
| `validQuotes` | `ValidQuote[]` | 通过全部核验规则的有效报价，按 `(payableMinor ASC, quoteId ASC)` 排序，含 `listPriceMinor`、`discountMinor`、`shippingMinor`、`payableMinor`、`couponEligibility` 与来源信息 |
| `excludedQuotes` | `ExcludedQuote[]` | 同款下未入选的报价，保留原字段、`payableMinor: null` 及全部命中的 `exclusionReasons[]` |

### 2.3 报价维护的输入与输出（UC-17）

两个[维护操作](../api/openapi.yaml#L626-L659)都要求 `Authorization: Bearer <token>`，调用者须有 `quote_maintainer` 角色。路径参数 `quoteId` 必填，类型为 `Id`（1–128 字符）。普通成员调用返回 `403`。

| 操作 | 请求 | 除路径参数和鉴权外的输入 | 成功结果 |
| --- | --- | --- | --- |
| 查询 `getQuoteForMaintenance` | `GET /api/v1/price-quotes/{quoteId}` | 无请求体，无需幂等键 | `200`，`data` 为 `QuoteMaintenance`，含 `quote` 与 `history` |
| 作废 `invalidateQuote` | `PATCH /api/v1/price-quotes/{quoteId}/status` | 请求头 `Idempotency-Key` 必填且为 UUID。JSON 请求体必须包含 `status` 和 `reason` | `200`，`data` 为 `QuoteMaintenance`，含失效后的 `quote` 与 `history` |

作废请求体示例：

```json
{"status":"invalid","reason":"店铺已撤回该报价"}
```

[输入与响应结构](../api/openapi.yaml#L1536-L1559)限定 `status` 只能为 `"invalid"`，`reason` 为 1–300 字符，不接受额外字段。网络重试复用同一幂等键和请求内容，同键不同内容返回 `409`。`quote` 是 `QuoteSnapshot`，`history` 是 `QuoteStatusChange[]`，每条包含 `changeId`、`fromStatus`、`toStatus`、`reason` 和 `changedAt`。首次从 `active` 改为 `invalid` 时，状态和变更记录在同一事务提交。

---

## 3　处理流程

```mermaid
flowchart TD
    A["客户端 POST /api/v1/price-comparisons"] --> B["身份鉴权(member) + OpenAPI 参数校验"]
    B -->|失败| E1["400 VALIDATION_ERROR / 401 / 403"]
    B -->|通过| C["单快照只读事务(PG STABLE RPC / RepeatableRead)"]
    C --> D["按 variantId 查询 ProductVariant 获取 productId"]
    D -->|不存在| E2["404 RESOURCE_NOT_FOUND"]
    D -->|找到| E["取统一时间 v_now = now()"]
    E --> F["按 productId + evidence 策略查全款 PriceQuote<br/>并关联当前 userId 未过期的 CouponEligibility"]
    F --> G["逐条执行 9 项过滤规则与整数分到手价核算"]
    G --> H{"exclusionReasons 为空<br/>且 payableMinor 非空?"}
    H -->|是| I["归入 validQuotes"]
    H -->|否| J["归入 excludedQuotes(payableMinor=null, 保留全部排除原因)"]
    I --> K["validQuotes 按 (payableMinor ASC, quoteId ASC) 排序"]
    J --> K
    K --> L["按 platform 去重计算 validPlatformCount 并判定 mode"]
    L --> M["返回 200 PriceComparison"]
```

### 3.1 读取范围与并发一致性

- **为什么要查同一 `productId` 下的全部报价而不是只查 `variantId`？**
  按照 [UC-01 / 访谈 A03](../requirements-srs.md) 的验收要求，同款其他色码（如灰色 M 码 139 元）的低价引流记录必须明确出现在 `excludedQuotes` 并标注 `variant_mismatch`，向用户解释“为何没有参与黑色 M 码排序”，同时限制在同一 `productId` 内避免无关商品干扰。
- **证据隔离读取条件**：
  - 正式模式（`verified_snapshot`）：仅读取 `evidence IN ('verified', 'historical')`；其中 `historical` 永远在过滤阶段命中 `source_unverified` 而进入 `excludedQuotes`，绝不参与有效排序。
  - 验收夹具模式（`acceptance_fixture`）：仅读取 `evidence = 'simulated'`，与真实历史或正式快照完全隔离。
- **单快照一致性**。Edge 将操作名 `comparePricesContext` 传给 `STABLE` 函数 [`dresswell_api_read`](../../infra/aidap/client-api.sql#L347-L355)，在[比价分支](../../infra/aidap/client-api.sql#L582-L618)使用同一读快照与核算时间。NestJS 使用 `RepeatableRead` 事务。写入则由 `dresswell_api_call` 的 [`invalidateQuote` 分支](../../infra/aidap/client-api.sql#L1114-L1145)处理。

---

## 4　核心算法规则

[NestJS](../../services/api-server/src/pricing/compare.ts#L20-L71) 和 [AIDAP Edge](../../supabase/functions/api-proxy/domain.ts#L160-L296) 均用 `BigInt` 按整数分计算。

### 4.1 优惠资格与减免额决策（`discountOf`）

输入为单条报价 `row`、优惠金额 `couponMinor`（`bigint | null`）、当前用户未过期资格 `eligible`（`boolean | undefined`）及请求模式 `couponMode`：

| 判定顺序 | 条件 | 返回 `couponEligibility` | 返回减免额 `reduction` |
| --- | --- | --- | --- |
| 1 | `couponMode === "exclude_coupons"` **或** `couponMinor === 0n` | `"not_applicable"` | `0n` |
| 2 | `eligible === false`（已明确核实本人不可用） | `"ineligible"` | `0n` |
| 3 | `eligible === true` **且** `couponMinor !== null` | `"eligible"` | `couponMinor` |
| 4 | 其他情况（无资格记录、资格已过期，或有可用标志但缺券面额） | `"unknown"` | `null`（触发 `coupon_unverified`） |

> **关键边界**：即使报价带有 `couponCondition` 文案，只要其 `couponMinor === 0n`（无减免额），在两种 `couponMode` 下均判定为 `not_applicable / 0n`，避免把无优惠金额的报价误排为 `coupon_unverified`。

### 4.2 九类排除原因判定规则（可多选累加）

对每条报价行独立执行全部规则，**不提前短路**，完整收集所有命中的 `exclusionReasons`：

| 序号 | 排除原因代码 | 触发条件 |
| --- | --- | --- |
| 1 | `variant_mismatch` | `row.variantId !== targetVariantId`（含缺规格 `null`） |
| 2 | `out_of_stock` | `row.inventory === "out_of_stock"` |
| 3 | `inventory_unknown` | `row.inventory === "unknown"` |
| 4 | `invalidated` | `row.status === "invalid"` |
| 5 | `expired` | `row.validUntil !== null && row.validUntil <= now` |
| 6 | `source_unverified` | `row.evidence !== wantEvidence`（`verified` 或 `simulated`），或 `verifiedAt === null`，或 `verifiedAt > now`（未来核验时间），或 `validUntil === null` |
| 7 | `shipping_unverified` | `shippingMinor === null` |
| 8 | `coupon_unverified` | `discountOf` 返回 `reduction === null` |
| 9 | `price_unverified` | `listPriceMinor === null`，或 `reduction > listPriceMinor`（优惠大于标价异常），或 `payableMinor > Number.MAX_SAFE_INTEGER` |

### 4.3 到手价核算、排序与平台模式降级

1. **到手价公式（整数分 `BigInt`）**：
   $$\text{payableMinor} = \text{listPriceMinor} - \text{reduction} + \text{shippingMinor}$$
   仅当 `listPriceMinor`、`shippingMinor`、`reduction` 均非 `null` 且 `exclusionReasons.length === 0` 时归入 `validQuotes`；否则归入 `excludedQuotes` 且 `payableMinor = null`。
2. **稳定排序**：`validQuotes` 按 `payableMinor` 升序；到手价完全相同时按 `quoteId` 字典序升序，保证不同运行时排序完全一致。
3. **跨平台判定与自动降级**：
   $$\text{validPlatformCount} = |\{ q.\text{platform} \mid q \in \text{validQuotes} \}|$$
   - $\text{validPlatformCount} \ge 2$ → `mode = "cross_platform"`；
   - $\text{validPlatformCount} = 1$（包括同一平台下多家不同店铺）→ `mode = "single_platform"`；
   - $\text{validPlatformCount} = 0$ → `mode = "no_valid_quotes"`（HTTP 状态仍为 `200`，由前端展示排除原因与重选引导）。

### 4.4 报价作废的并发与幂等规则（`invalidateQuote`）

- 在账号行锁（`User FOR UPDATE`）与 `WriteReceipt` 幂等保护内执行条件更新：
  ```sql
  UPDATE public."PriceQuote"
  SET status = 'invalid'
  WHERE id = quoteId AND status = 'active' AND <evidence_filter>;
  ```
- 仅当 `ROW_COUNT > 0`（确实完成了 `active → invalid` 跃迁）时写入一条 `QuoteStatusChange(userId, quoteId, reason)`。
- **并发与重放效果**：
  - 同维护员用同一 `Idempotency-Key` 重试：命中 `WriteReceipt` 直接返回原结果；
  - 多位维护员同时作废同一报价：数据库行锁保证只有先成功改状态的事务写历史，后续事务读回既有 `invalid` 状态与唯一一条变更记录，绝不产生重复作废历史；
  - 后续若离线导入脚本 [`catalog-sync`](../../services/api-server/src/catalog/bridge.ts) 重放包含该旧 `quoteId` 的清单，保持 `invalid` 状态不变并计入 `skippedInvalidQuotes`，重新上架必须分配新的 `quoteId`。

---

## 5　异常分支与边界处理

| 场景 | 检测位置 | HTTP 状态与错误码 | 可观察结果 |
| --- | --- | --- | --- |
| 缺少 `variantId` 或非法 `couponMode` | 契约校验 | `400 VALIDATION_ERROR` | 返回字段错误明细，不查库 |
| 未登录 / 令牌过期 | 入口鉴权 | `401 UNAUTHENTICATED` / `TOKEN_EXPIRED` | 客户端续签一次或跳转登录 |
| 普通成员调用 `getQuoteForMaintenance` / `invalidateQuote` | 角色鉴权 | `403 FORBIDDEN` | 拒绝访问维护接口 |
| `quote_maintainer` 调用 `comparePrices` 或私人衣橱接口 | 角色鉴权 | `403 FORBIDDEN` | 角色边界严格隔离 |
| `variantId` 或 `quoteId` 不存在（或不属于当前 `evidenceMode`） | 数据库查询 | `404 RESOURCE_NOT_FOUND` | 保留界面原状态，提示重新选款 |
| 相同 `Idempotency-Key` 提交不同 `reason` 作废 | `WriteReceipt` 指纹比对 | `409 IDEMPOTENCY_KEY_REUSED` | 拒绝覆写原回执 |
| 全部报价均被排除（如缺货、过期、券资格未知） | `compareQuotes` | `200 OK`（`mode: "no_valid_quotes"`） | 非故障；区分于 503，保留 `excludedQuotes` 与原因供用户切换 `exclude_coupons` 或换规格 |
| 数据库/存储/认证依赖故障 | 异常拦截 | `503 SERVICE_UNAVAILABLE` | 明确提示服务暂不可用，禁止将依赖故障展示为“0 个有效平台” |

---

## 6　关键技术取舍

1. **全程 `BigInt` 人民币整数分，禁止浮点数算价**：避免 `159.9 - 10.0 + 8.0` 浮点误差，同时显式拦截 `reduction > listPriceMinor` 与超出 `Number.MAX_SAFE_INTEGER` 的异常金额。
2. **按请求计算比价结果**。优惠资格取决于 `(quoteId, userId)`，报价会过期，成员也可以切换用券模式。系统分开存储报价与个人资格，在同一读快照中汇总。[本地模拟测试](../api/local-integration.md#L92)使用 100 条报价，预热后 5 个会话各执行 4 轮，含 HTTP 与响应校验的 P95 为 63 ms。共享环境是否达到 UC-19 的 2 秒目标需另行实测。
3. **原始采集表 `Product` 与可比价表 `PriceQuote` 物理隔离**：138,662 条五平台采集记录保留在商品池表 `Product`（当前 `tagStatus='pending'`），只有经核实清单或显式投影的记录才进入 `CatalogProduct / ProductVariant / PriceQuote`，避免未核实标题价污染比价排序（详见 [ADR 0002](../adr/0002-verifiable-price-facts-and-catalog-separation.md)）。

---

## 7　代码实现与自动化测试追溯

- **AIDAP Edge 线上主实现**：[`supabase/functions/api-proxy/domain.ts`](../../supabase/functions/api-proxy/domain.ts#L160-L296)、[`infra/aidap/client-api.sql`](../../infra/aidap/client-api.sql#L582-L639)（`comparePricesContext` / `getQuoteForMaintenance`）与 [`invalidateQuote`](../../infra/aidap/client-api.sql#L1114-L1145)。
- **NestJS 参考实现**：[`services/api-server/src/pricing/compare.ts`](../../services/api-server/src/pricing/compare.ts)、[`prices.controller.ts`](../../services/api-server/src/pricing/prices.controller.ts)、[`services/api-server/src/catalog/bridge.ts`](../../services/api-server/src/catalog/bridge.ts)。
- **回归测试**。[`pricing.mjs`](../../services/api-server/test/pricing.mjs#L59-L137) 覆盖并发排序、券资格、平台去重、作废幂等与角色隔离。[`edge-parity.test.mjs`](../../services/api-server/test/edge-parity.test.mjs) 对照零元券、输入边界与快照一致性。[`evidence.test.mjs`](../../services/api-server/test/evidence.test.mjs) 检查默认模式的历史样本排除和模拟数据隔离。[`bridge.test.mjs`](../../services/api-server/test/bridge.test.mjs) 检查历史报价投影与核验清单并发写入。
