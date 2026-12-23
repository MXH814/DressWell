# 核心构件详细设计：穿搭推荐（Styling）

[返回服务端概要](../server-architecture.md) · [数据库设计](database-design.md) · [内部接口](internal-interfaces.md) · [对外契约](../api/openapi.yaml) · [跨平台比价详细设计](detailed-pricing.md) · [ADR 目录](../adr/README.md)

**关联基线需求与故事**：[UC-05](../requirements-traceability.md#uc-05)（排除不可穿衣物，#18）、[UC-07](../requirements-traceability.md#uc-07)（用已有衣物试搭，#20）、[UC-08](../requirements-traceability.md#uc-08)（只换指定单品，#21）、[UC-15](../requirements-traceability.md#uc-15)（按场合及手填条件搭配，#28）、[UC-16](../requirements-traceability.md#uc-16)（保存试穿反馈，#29）、[UC-20](../requirements-traceability.md#uc-20)（私有图片归属，#32）、[UC-22](../requirements-traceability.md#uc-22)（恢复已保存搭配，#35）。

---

## 1　构件职责与边界

穿搭推荐构件（`styling`）负责在不改变用户持久化衣橱的前提下，基于用户本人当前**在用且可穿**的衣物生成只读搭配草稿、在锁定其余单品的情况下替换单个指定位置，并在用户显式保存或修改已存搭配时维护搭配位置快照、乐观锁版本与试穿反馈。

| 边界维度 | 构件承担的职责 | 明确不承担的职责 |
| --- | --- | --- |
| **草稿推荐与只换单件** | 解析前端草稿槽位、核对归属与可穿性、排除已用实物、按显式标签证据打分选件、生成可追溯的推荐理由与缺项说明 | 不隐式写入 `Outfit`；不凭图片像素或商品标题捏造防水、透气等未标记属性；不主动抓取外部商家商品 |
| **持久化与版本控制** | 在单事务内保存 `Outfit` + `OutfitSlot` 快照；更新槽位时校验乐观锁 `version` 并递增；绑定反馈到提交时的 `outfitVersion` 与单品快照 | 不允许客户端传入的 `title`、`availability`、`image` 或 `candidateSpec` 覆盖服务端真实记录 |
| **数据隔离与图片** | 仅查询当前认证成员 `userId` 的衣橱与候选；草稿/详情只返回 `assetId` 引用，由响应层在事务外批量签发短时只读 URL | 不暴露他人资源（越权与不存在统一返回 `404`）；不向 `quote_maintainer` 或匿名访客开放 |
| **运行形态（双实现等价）** | 线上默认由 AIDAP Edge `api-proxy`（[`domain.ts`](../../supabase/functions/api-proxy/domain.ts#L342-L447)）+ PostgreSQL `STABLE` RPC [`dresswell_api_read`](../../infra/aidap/client-api.sql#L421-L447) / `VOLATILE` RPC [`dresswell_api_call`](../../infra/aidap/client-api.sql#L648) 执行；同契约 NestJS 参考实现位于 [`services/api-server/src/outfits/`](../../services/api-server/src/outfits/suggestions.ts) | 两者共用同一份 OpenAPI 契约与算法规则，由 CI 实库一致性测试验证输出等价 |

---

## 2　输入与输出契约

以 [`docs/api/openapi.yaml`](../api/openapi.yaml#L404-L493) 为唯一对外规范，本构件核心入口为 `POST /api/v1/outfits/suggestions`（`suggestOutfit`），配套持久化操作包括 `saveOutfit`、`listOutfits`、`getOutfit`、`updateOutfitSlot`、`listOutfitFeedback`、`createOutfitFeedback`。

### 2.1 `suggestOutfit` 输入参数

| 字段 | 类型与约束 | 必填 | 说明 |
| --- | --- | --- | --- |
| `occasion` | `string`（1–60 Unicode 码点，`Occasion`） | 是 | 用户手填场合（如 `通勤`、`日常`、`面试`），与衣物 `sceneTags` 精确匹配 |
| `manualConditions` | `string[]`（0–8 项，每项 1–60 Unicode 码点，`ManualConditions`） | 是 | 手填附加条件（如 `["下雨", "需要步行"]`），进入评分前自动去重 |
| `slots` | `OutfitSlotInput[]`（0–6 项） | 否（整套推荐可省略；局部替换必填） | 当前草稿中的已知位置：`{ position, source: {type:'wardrobe',itemId} \| {type:'candidate',candidateId}, locked: boolean }` |
| `replacePosition` | `SlotPosition`（`top \| bottom \| dress \| shoes \| outerwear \| accessory`） | 否 | 指定只替换的单个位置（如 `shoes`）；提交时该位置必须在 `slots` 中存在且 `locked === false` |

### 2.2 `suggestOutfit` 输出结构（HTTP 200）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `slots` | `OutfitSlot[]` | 补齐服务端现态快照的槽位列表；包含 `position`、`source`、`locked`、`snapshot`（`title/category/color/size/candidateSpec?`）、`image`（`{assetId, signedUrl, expiresAt} \| null`）、`availability`（`wearable \| candidate \| unavailable \| returned`）及候选关联字段 |
| `reasons` | `string[]` | 基于命中的 `sceneTags` 生成的依据说明；若存在未被任何新选单品命中的 `manualConditions`，追加「缺少标签依据，请自行确认」提示 |
| `missing` | `{ position, reason }[]` | 缺失或无可替换单品的位置与中文原因（如局部换鞋无替代时原样保留旧鞋并记录 `position: "shoes"`） |

---

## 3　处理流程

推荐请求分为**只读单快照上下文查询**、**确定性选件计算**与**事务外私图签名**三段，避免在数据库事务内等待对象存储网络往返。

```mermaid
flowchart TD
    A["客户端 POST /api/v1/outfits/suggestions"] --> B["身份鉴权(member) + OpenAPI 契约校验"]
    B -->|校验失败| E1["400 VALIDATION_ERROR / 401 / 403"]
    B -->|通过| C["单快照只读查询(PG STABLE RPC / RepeatableRead)"]
    C --> D["resolveSlots: 校验槽位唯一、归属、类别、可穿性与物理去重"]
    D -->|任一校验失败| E2["400 / 404 / 409 ITEM_NOT_WEARABLE"]
    D -->|通过| F{"提交了 replacePosition?"}
    F -->|是| G{"目标槽位存在且未锁定?"}
    G -->|不存在| E3["400 VALIDATION_ERROR"]
    G -->|已锁定| E4["409 SLOT_LOCKED"]
    G -->|未锁定| H["仅查目标 category 的本人 active+wearable 候选(排除已用 physicalId)"]
    F -->|否| I["查询非 other 类别的本人 active+wearable 候选(排除已用 physicalId)"]
    H --> J["按规则打分排序并选件"]
    I --> J
    J --> K{"有可用候选?"}
    K -->|局部换件且无替代| L["保留原槽位并写入 missing.shoes"]
    K -->|整套推荐且必选位缺件| M["写入 missing 缺项列表"]
    K -->|命中最佳单品| N["写入新槽位 + 记录证据 reasons"]
    L --> O["补齐未命中条件的待确认提示"]
    M --> O
    N --> O
    O --> P["事务外批量签发私有图片 signedUrl(保持 assetId 不变)"]
    P --> Q["返回 200 OutfitSuggestion(不写 Outfit 表)"]
```

### 3.1 只读快照与槽位核对细节

1. **防客户端伪造**：`resolveSlots` 忽略客户端任何显示属性，仅接收 `{ position, source, locked }`，强制按 `userId` 回查数据库 `WardrobeItem` 与 `PurchaseCandidate`（含其关联的 `linkedWardrobeItemId` 现态）。
2. **物理单品去重（`physicalId`）**：若待购候选 `C1` 已留用并关联衣物 `W1`（`linkedWardrobeItemId = W1`），则 `C1` 与 `W1` 的物理标识均为 `W1`。校验规则保证：
   - 同一草稿中不能同时引用 `C1` 与 `W1`（否则报 `400 VALIDATION_ERROR`）；
   - 从衣橱召回新候选时，自动排除草稿中已出现的所有 `physicalId`，防止“把同一双已留用鞋又推荐出来替换自己”。
3. **可穿性门禁**：
   - `WardrobeItem`：仅 `status === 'active' && wearability === 'wearable'` 视为 `wearable`；`wearability === 'returned'` 视为 `returned`；其余（如 `archived` 或 `unavailable`）视为 `unavailable`。
   - `PurchaseCandidate`：`state === 'returned'` → `returned`；`state === 'kept'` → 委托关联衣物现态；`saved_candidate` / `pending_delivery` → `candidate`（允许用户显式放入草稿试搭，但**永不自动召回**进日常推荐）。
   - 若草稿中任意槽位解析为 `unavailable` 或 `returned`，直接抛出 `409 ITEM_NOT_WEARABLE`，客户端保留原草稿并提示重选。

---

## 4　核心算法规则

算法在 NestJS（[`suggestions.ts`](../../services/api-server/src/outfits/suggestions.ts#L12-L81)）与 AIDAP Edge（[`domain.ts`](../../supabase/functions/api-proxy/domain.ts#L342-L447)）中保持完全一致的确定性实现。

### 4.1 候选召回与稳定底序

- **筛选条件**：`userId = actor.userId`、`status = 'active'`、`wearability = 'wearable'`、`id NOT IN usedPhysicalIds`。
  - 局部替换模式：`category = replacePosition`。
  - 整套生成模式：`category <> 'other'`。
- **确定性基础序**：SQL 层固定按 `ORDER BY "createdAt" DESC, id DESC` 排序，JavaScript `Array.prototype.sort` 为稳定排序，保证同分单品在相同数据快照下输出顺序完全可复现。

### 4.2 标签证据打分公式

对每件候选衣物 `item`，令 `tags = Set(item.sceneTags)`、`conditions = Unique(manualConditions)`：

$$\text{matches} = \{ c \in \text{conditions} \mid c \in \text{tags} \}$$

$$\text{score}(item) = 4 \times |\text{matches}| + 2 \times \mathbb{I}(\text{occasion} \in \text{tags}) + 1 \times \mathbb{I}(\text{primaryAssetId} \neq \text{null})$$

- **权重含义**：显式手填条件（如 `下雨`、`需要步行`）权重最高（每项 `+4`），其次是目标场合（`+2`），最后是有清晰主图（`+1`），保证至少命中一项手填条件（`≥ 4`）严格高于仅命中场合（`2`）或仅带主图（`1`）。
- **严格事实原则**：仅以用户亲自标注的 `sceneTags` 作为证据，绝不从标题关键词（例如标题含“防雨”）或模型猜测中自动加分。

### 4.3 选位策略

1. **局部替换模式（`replacePosition` 非空）**：
   - 仅对 `replacePosition` 选取得分最高的 1 件单品；
   - 若找到，将草稿中原位置替换为新单品（`locked = false`），其余所有槽位保持原来源、原 `locked` 标志与原 `image.assetId` 不变；
   - 若无其他可穿候选，**原样保留原位置单品**，并在 `missing` 追加 `{ position, reason: "暂无其他可替换的<位置中文名>，已保留原搭配。" }`。
2. **整套推荐模式（`replacePosition` 为空）**：
   - **主体互斥规则（`dress` vs `top + bottom`）**：若草稿未包含 `dress`，且同时未包含 `top` 与 `bottom`，且衣橱存在可穿 `dress`，当且仅当满足以下条件之一时优先选 `dress`：
     - `top` 或 `bottom` 至少一类缺件；或
     - $\text{score}(\text{best}(\text{dress})) > \max(\text{score}(\text{best}(\text{top})), \text{score}(\text{best}(\text{bottom})))$。
     - 否则按序补齐缺失的 `top` 和 `bottom`（必选位，缺件写入 `missing`）。
   - **鞋履必选位**：若草稿未包含 `shoes`，必选 `shoes`（缺件写入 `missing`）。
   - **可选叠穿位（`outerwear`、`accessory`）**：仅当草稿未包含该位置**且**最高候选满足 `score >= 2`（即至少命中目标场合或一项手填条件）时才纳入；不满足阈值时静默跳过，不报缺项。

### 4.4 解释与待确认提示规则

- 每件被选中的单品，将其命中的 `occasion` 与 `matches` 去重拼接，生成 `"<title>标有「<证据>」。"`。
- 若所有新选单品均无命中标签但 `slots` 非空，补充兜底说明：局部替换返回 `"已保留其他位置的选择。"`，整套推荐返回 `"按现有可穿单品组合，场合适配度需试穿确认。"`。
- 对 `manualConditions` 中未被任何选中单品 `sceneTags` 覆盖的条件，汇总追加 `"本次推荐缺少「<条件>」的标签依据，请自行确认。"`，提醒用户不要误信未核实的穿戴属性。

---

## 5　异常分支与边界处理

| 场景 | 检测位置 | HTTP 状态与错误码 | 服务端与客户端行为 |
| --- | --- | --- | --- |
| 匿名或令牌过期 / 非法 | 入口鉴权 | `401 UNAUTHENTICATED` / `TOKEN_EXPIRED` | `TOKEN_EXPIRED` 时客户端同会话单次续签并重试一次；其余清空预览重新登录 |
| 角色为 `quote_maintainer` | 角色校验 | `403 FORBIDDEN` | 拒绝读取或建议私人衣橱 |
| 草稿重复 `position` / 类别与槽位不符 / 同一实物出现两次 | `resolveSlots` | `400 VALIDATION_ERROR` | 拒绝计算，返回 `fields` 明细 |
| `replacePosition` 不在草稿 `slots` 中 | `suggest` | `400 VALIDATION_ERROR` | 拒绝局部替换，要求提交完整草稿 |
| 槽位引用他人或不存在的衣物/候选 | `resolveSlots` | `404 RESOURCE_NOT_FOUND` | 不区分“不存在”与“无权访问”，避免泄露他人 ID |
| 槽位指向已退货、已归档或不可穿单品 | `resolveSlots` | `409 ITEM_NOT_WEARABLE` | 拒绝悄悄改掉用户锁定项，客户端保留原画面并提示重选 |
| 请求替换 `locked: true` 的位置 | `suggest` / `updateOutfitSlot` | `409 SLOT_LOCKED` | 必须先显式解锁才允许替换 |
| 编辑已存搭配时 `version` 过期 | `updateOutfitSlot` / `createOutfitFeedback` | `409 OUTFIT_VERSION_CONFLICT` | 要求客户端重新读取最新 `Outfit` 后再提交 |
| 无其他可穿替代鞋 | `suggest` | `200 OK`（`missing` 含 `shoes`） | 非错误；原样保留当前鞋及锁定衣物，界面提示缺项 |
| 私图签名服务瞬态异常 | 事务外 `signReferences` | 非严格场景降级 `signedUrl: null`（保留 `assetId`） | 客户端按 `assetId` 核对同一张图，不因无图/签名刷新误判换件 |

---

## 6　关键技术取舍

1. **确定性规则引擎先行，大模型作为可降级可选层**：当前 `v0.1–v0.3` 的核心痛点是“不可穿不乱推、锁定不乱动、条件有依据”，使用零外部延迟的确定性规则与显式 `sceneTags` 打分，既保证同输入可复测、零幻觉，也使未来引入大模型重排时具备可靠的降级基线。
2. **只读预览（`STABLE` 单快照）与显式保存（`VOLATILE` 账号行锁 + 幂等回执）分离**：换鞋试搭属于高频探索行为，不写库、不占锁；用户点击保存或修改搭配时才走 `User FOR UPDATE` 与 `WriteReceipt`（`Idempotency-Key`），确保高并发写与弱网重试不产生重复搭配或半套残缺数据。
3. **槽位历史快照与现态分离（支撑 UC-13 / UC-22）**：`OutfitSlot` 固化保存时的 `snapshot`（含 `candidateSpec`）与 `assetId`，读取时联表计算当前 `availability` 与 `candidateState`。这样购前试搭在收货留用或退货后仍可原样打开、回看当时规格与反馈，同时又能准确反映今天能不能穿。

---

## 7　代码实现与自动化测试追溯

- **AIDAP Edge 线上主实现**：[`supabase/functions/api-proxy/domain.ts`](../../supabase/functions/api-proxy/domain.ts#L342-L447)、[`infra/aidap/client-api.sql`](../../infra/aidap/client-api.sql#L213-L342)（`dresswell_resolve_slots`）与 [`suggestOutfitContext`](../../infra/aidap/client-api.sql#L421-L447)。
- **NestJS 参考实现**：[`services/api-server/src/outfits/suggestions.ts`](../../services/api-server/src/outfits/suggestions.ts)、[`slots.ts`](../../services/api-server/src/outfits/slots.ts)、[`outfits.controller.ts`](../../services/api-server/src/outfits/outfits.controller.ts)。
- **回归测试**：[`services/api-server/test/api.test.mjs`](../../services/api-server/test/api.test.mjs)（衣橱过滤、锁定冲突、版本冲突、反馈快照）、[`services/api-server/test/preview.mjs`](../../services/api-server/test/preview.mjs)（无替代鞋、只换鞋、409 保留预览、双击防重）、[`services/api-server/test/edge-parity.test.mjs`](../../services/api-server/test/edge-parity.test.mjs)（NestJS 与 Edge 契约等价验证）。
