# DressWell 服务端概要设计

**2026-12-23 · 第六课概要设计 & 第七课部署口径统一**　[核心构件详细设计：穿搭推荐](design/detailed-styling.md) · [跨平台比价](design/detailed-pricing.md) · [ADR 目录](adr/README.md) · [数据库 ER 图与第三范式](design/database-design.md) · [内部接口与异常处理](design/internal-interfaces.md) · [AI 穿搭、搜款与比价详解](design/styling-search-pricing.md) · [部署与迁移总览](design/server-decisions.md) · [需求追溯](requirements-traceability.md)

> “明天要走很多路，保留这条牛仔裤，换双适合下雨穿的鞋。家里没有就找一双，300 元以内。”

用户想先用好自己的衣服。服务端先看衣橱，能换就返回整套搭配。确实缺鞋且用户希望购买时，再把缺少的单品交给搜款。能找到相似鞋就可以试搭，只有核实了具体色码和报价，才可以说哪家在预算内。收货后保留同一套搭配，下次还能继续换鞋。

这里有三种各自独立的判断。**穿搭决定怎样组合，搜款决定哪些商品值得看，比价决定哪些报价可以一起算。** 商品目录负责确认款式和规格，个人衣橱负责确认用户实际拥有什么。模型可以提出建议，每个结论都能回到对应的数据。

## 1　服务边界与实际部署架构

业务模块按统一 OpenAPI 契约（35 个客户端操作 + 3 个商品池维护路由）清晰分层，共享 AIDAP PostgreSQL、Supabase Auth 与私有对象存储。在运行形态上明确区分**线上实际落地方案**与**重计算备选方案**（详见 [ADR 0001](adr/0001-modular-monolith-and-aidap-edge-deployment.md)）：

- **实际线上部署方案（默认，纯 AIDAP Edge 原生）**：由 AIDAP 统一网关与自定义路由 `/api/v1` 直接进入 Deno Edge Function [`supabase/functions/api-proxy/`](../supabase/functions/api-proxy/index.ts)，原生执行全部 35 个客户端操作及商品池导入，通过 PostgreSQL 事务 RPC [`infra/aidap/client-api.sql`](../infra/aidap/client-api.sql)（`STABLE dresswell_api_read` 单快照只读、`VOLATILE dresswell_api_call` 账号行锁 + 幂等回执）保证一致性，共享 5 分钟空闲自动休眠。
- **备选上游与离线任务**。[NestJS 服务](../services/api-server/) 保留为本地联调基线与离线目录同步入口。独立上游就绪后，`UPSTREAM_API_BASE_URL` 可切换客户端业务请求。商品池的统计、导入和批次查询始终留在 Edge，见[路由对照表](adr/0003-single-identity-routing-and-gradual-migration.md)。[两端对照测试](../services/api-server/test/edge-parity.test.mjs)覆盖零元券、输入边界与读快照一致性。

```mermaid
flowchart TB
    U["移动端与 Web（IGA Pages / 本地代理）"] -->|同源或 CORS /api/v1| G["AIDAP 统一网关与自定义路由"]
    U -->|签名直传与读取| Storage["私有 Storage（用户私图 / 目录素材）"]
    G --> E["实际线上方案：AIDAP Edge api-proxy（Deno 原生承载 35 接口 + 商品池）"]
    E --> Auth["Supabase Auth"]
    E --> Storage
    E --> RPC["PostgreSQL 事务 RPC（dresswell_api_read STABLE / dresswell_api_call VOLATILE）"]
    RPC --> DB[("AIDAP PostgreSQL（37 表 RLS + 商品池 + 业务事实）")]
    E -->|商品池三个路由始终本地处理| Pool["Edge handlePool"]
    Pool --> DB
    E -.->|仅业务请求配置 UPSTREAM_API_BASE_URL 后转发| API["备选方案：独立 NestJS API（services/api-server 模块化单体）"]
    API -.-> DB
    API -.-> Auth
    API -.-> Storage
    Batch["离线批处理：catalog:sync / 规划中的索引与模型任务"] -.-> DB
    Batch -.-> Model["模型与检索索引（规划扩展）"]
```

### 逻辑业务模块划分（Edge 领域层与 NestJS 参考实现共用同一契约边界）

```mermaid
flowchart TB
    H["身份、权限与 OpenAPI 契约校验"] --> F["已落地在线操作：换鞋、衣橱、候选、查款、比价、收货、维护"]
    H -.-> O["规划扩展：顾问会话（理解意图与组织多轮结果）"]
    F --> S["穿搭（detailed-styling）"]
    F --> C["目录与尺寸（catalog）"]
    F --> P["跨平台比价（detailed-pricing）"]
    F --> W["个人物品（衣橱、候选、留用与退货）"]
    S --> W
    S --> C
    P --> C
    O -.-> S
    O -.-> D["规划扩展：搜款与向量索引（discovery）"]
    O -.-> P
    O -.-> C
    D -.-> C
    O -.-> M["模型适配器（按需推理）"]
    S -.-> M
    D -.-> M
```

实线表示默认请求路径，虚线表示可选上游或规划中的顾问、搜款及批处理扩展。图中连接表示设计关系，具体版本的托管页面与共享网关联调结果见[部署记录](design/server-decisions.md)。明确操作（如换鞋、查价、打开历史搭配）不依赖大模型，在模型停用时仍可完整使用。详细决策见 [ADR 目录](adr/README.md) 与[部署与迁移总览](design/server-decisions.md)。

| 模块 | 可以决定和写入的内容 | 向其他模块提供什么 |
| --- | --- | --- |
| 顾问会话 `advisor` | 当轮原话、选中对象、已确认限制、检索结果引用和轮次 | 把一句话拆为有限的只读操作，组合搭配卡、商品卡与报价卡。写操作沿用专用接口 |
| 穿搭 `styling` | 搭配、位置、版本、试穿反馈 | 用可选单品生成预览，指出缺什么。用户保存后返回稳定的 `outfitId` |
| 搜款 `discovery` | 搜索结果快照、索引和排序依据 | 接受图片、关键词或缺少的单品，返回相似程度、来源和已核实的关联 |
| 商品目录 `catalog` | 平台商品、款式、规格、规格映射、商品尺寸及核实依据 | 提供 `productId`、`variantId` 和可复查的规格证据。统一款号与尺码口径 |
| 报价 `pricing` | 报价、优惠条件、资格依据、失效记录 | 给定规格和登录身份，返回有效价、排除原因、覆盖的平台数及核算时间 |
| 个人物品 `personal` | 私有衣物及实测尺寸、待购候选、留用与退货关联 | 提供本人可穿清单、候选试搭来源、当前可穿状态 |
| 账号与图片 `identity / assets` | 业务用户、角色、图片归属和上传状态 | 提供本人身份、私图短时访问和独立发布的公开示例 |

**依赖方向。** 顾问会话可以先后调用穿搭、搜款、比价。穿搭返回组合与缺项，搜款返回命中项，比价核算有效价并解释排除原因。三者互不发起下一步购买动作。模型适配器只接收完成当前任务所需的数据，不具备任意 SQL、通用网络请求或代用户写入的权限。

## 2　一次跨模块请求

```mermaid
sequenceDiagram
    actor U as 用户
    participant A as 顾问会话
    participant S as 穿搭与衣橱
    participant D as 搜款
    participant C as 商品目录
    participant P as 比价
    U->>A: 锁定牛仔裤，换雨天步行鞋，缺了再找，预算 300 元
    A->>S: 当前组合、锁定位置、条件、替换鞋履
    alt 衣橱有合适的鞋
        S-->>A: 只改鞋，附证据与待确认项
        A-->>U: 展示整套预览，结束本轮
    else 衣橱缺鞋
        S-->>A: 保留原组合，返回缺项
        A->>D: 鞋履、雨天、步行、预算
        D->>C: 读取已核实的款式与规格映射
        C-->>D: 款式、可选色码及证据范围
        D-->>A: 排序后的商品和相似款
        A-->>U: 展示可试搭商品，价格未核实时标明
        U->>A: 第二双，黑色 42 码，哪家便宜
        A->>C: 从上轮结果定位商品，解析黑色 42 码
        alt 唯一核实的规格
            C-->>A: variantId
            A->>P: variantId、会话身份、优惠模式
            P-->>A: 有效与排除报价、平台数、核算时间
            A-->>U: 展示可核实到手价及是否在预算内
        else 缺规格或有歧义
            C-->>A: 缺失字段或可选范围
            A-->>U: 仅补问影响判断的字段，保留已选中商品
        end
    end
```

图中是目标体验。按按钮换鞋仍遵循现有接口。即使没有替代鞋，普通换鞋请求也只返回原组合和缺项。若用户只想看自己已有的衣物，服务端不会向外部商家发起查询。

## 3　让实物、商品和搭配保持各自的身份

[数据库设计](design/database-design.md)列出了两张 ER 图和对应约束。下表包含后续提案，物理表与第五课分析类的名称并非一一对应。

| 业务对象 | 存储建议 | 必须成立的约束 |
| --- | --- | --- |
| 平台刊登的商品 | 沿用基线 `Product`，代码中命名为 `Listing` | `platform + externalId` 只标识一条来源记录。保留原文、商品链接、图片链接、采集时间与批次 |
| 标准款与规格 | 新增 `CatalogProduct → ProductVariant`，后续可用 `ListingVariant` 记录来源 SKU、核实依据和有效性 | 对外 `productId` 指标准款。`variantId` 指确定的颜色和尺码，区分尺码体系。一条来源可提供多个规格 |
| 店铺报价 | `PriceQuote → QuoteStatusChange` | 每笔报价记录来源、规格证据、有效期、金额分项和状态。未映射记录不能进入有效排序 |
| 搜索结果与收藏 | `CandidateSnapshot / CandidateItem` 保存当轮命中。另建 `PurchaseCandidate` 保存用户主动收藏 | 搜索翻页、索引刷新或会话清理都不能删除收藏。仅有截图也能先保存 |
| 本人拥有的衣物 | `WardrobeItem` 增加 `wearability`，与 `status` 分列。`PurchaseCandidate.linkedWardrobeItemId` 可空且唯一 | 日常推荐只取本人 `active + wearable`。试搭允许明确选中的待购款，已退货不能重新标为可穿 |
| 已保存搭配 | `Outfit → OutfitSlot`，`TryOnFeedback` 指向搭配版本并保存涉及位置的快照 | `(outfitId, position)` 唯一。每个位置恰选 `itemId`、`candidateId` 之一，保存来源、锁定、规格、图片 ID 与展示快照 |
| 尺寸 | `GarmentMeasurement` 在 #108 中由衣物或规格的 `measurements` 承载 | 归属互斥。保留测量部位、单位、成衣或人体口径及测量形式 |

私有表按业务用户隔离，跨表引用用同一所有者约束。旧表名保留，减少对现有导入、统计和运维脚本的影响。[第五课类图](../models/class-diagram.md)中的 `Product` 对应标准款。现有 [SQL 基线](../infra/aidap/baseline-schema.sql) 的同名表记录的是各平台的商品，两者需要显式映射。

### 收货后为什么能继续用原搭配

假设买前搭配 `O1` 的外套位置引用候选 `C1`。留用后创建衣物 `W1`，只增加 `C1 → W1` 的关联。读取 `O1` 时，保存时的外套规格来自位置快照，今天能不能穿由 `W1` 决定。即使后来退货，原搭配和当时的反馈仍然可查。

- **保存与编辑。** 整套和位置同事务写入，提交后返回 ID。编辑按 `version` 条件更新，冲突返回 `OUTFIT_VERSION_CONFLICT`。反馈按提交版本核实位置并保存原文和单品快照。
- **留用。** 在同一事务内锁定本人账号行并核对候选待收状态，创建衣物，复用原图和已核实规格，写入唯一关联并改为 `kept`。并发的第二次留用不能生成第二件衣物。
- **退货。** 待收时只改候选。留用后在本人账号锁内先更新关联衣物的可穿性，再将候选置为已退货，保留关联。明确回滚才提示保存失败。提交结果未知时使用同一幂等键取回结果。
- **重试。** 契约声明幂等键的操作按账号、操作名和键唯一，事务内保存由路径参数和请求体共同生成的指纹与业务结果，至少保留 24 小时。相同键不同内容返回 `IDEMPOTENCY_KEY_REUSED`。重放前重新核对权限，图片按需重签。

## 4　和现有客户端怎样衔接

以 [#78 已合入的 OpenAPI](api/openapi.yaml) 为设计输入。[内部接口](design/internal-interfaces.md)按模块说明输入、输出和失败分支。下表分配其 35 个操作，路径和响应继续只在 OpenAPI 中定义。

| 归属 | 操作 | 用例与依赖 |
| --- | --- | --- |
| 账号、公开示例与图片（9） | `register`、`login`、`refreshSession`、`logout`、`getMe`、`listPublicExamples`、`createImageUpload`、`completeImageUpload`、`signImageReads` | UC-20、21，全部私有流程 |
| 个人物品（6） | `listWardrobeItems`、`createWardrobeItem`、`getWardrobeItem`、`updateWardrobeItem`、`getWardrobeMeasurements`、`putWardrobeMeasurements` | UC-02、03、04、05 |
| 穿搭（7） | `suggestOutfit`、`listOutfits`、`saveOutfit`、`getOutfit`、`updateOutfitSlot`、`listOutfitFeedback`、`createOutfitFeedback` | UC-07、08、13、15、16、22 |
| 候选与收货，归个人物品（7） | `listCandidates`、`createCandidate`、`getCandidate`、`updateCandidate`、`markCandidatePurchased`、`keepCandidate`、`returnCandidate` | UC-06、12、13、14 |
| 目录及尺寸（3） | `findProductsByStyleCode`、`getProduct`、`compareSizes` | UC-02、03、09、11 |
| 比价（3） | `comparePrices`、`getQuoteForMaintenance`、`invalidateQuote` | UC-01、09、10、17、19 |

[SRS v1.0](requirements-srs.md) 已覆盖手填条件搭配、按款号查询、指定规格比价和收货复用。**图片找新款、自然语言找新款及跨轮顾问属于扩展提案。** 通过需求变更和同一份 OpenAPI 增量接入，保留现有 35 个操作的语义。自动学习个人偏好、自动读天气和日程仍单独评估。

第一条可独立演示的完整路径是换鞋、找款、选规格、比价、保存试搭。即使手头只有一个平台的可信报价，也可以如实演示单平台结果。下一轮用同一套搭配验证收货、退货和断网恢复。具体的模型降级、评测口径、迁移和回退见[能力设计](design/styling-search-pricing.md)与[部署决策](design/server-decisions.md)。
