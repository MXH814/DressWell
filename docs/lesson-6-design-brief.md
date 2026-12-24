# dresswell 第六课概要设计

**第 11 组**　从挑衣比价到日常搭配，你的 AI 衣橱管家

## 汇报导航

**[课前检查](#课前检查)** → **[追溯矩阵 v1.0](#追溯矩阵-v10)** → **[概要设计](#01-夹克比价)**　·　[提问与备查](#09-现场提问)

| 环节 | 本页跳转 | 设计原文 |
| --- | --- | --- |
| 架构 · 3 分钟 | [夹克比价](#01-夹克比价) → [系统架构](#02-系统架构) → [架构选型](#03-架构选型) | [模块协作图](server-architecture.md) · [架构决策记录](design/server-decisions.md) |
| 数据库 · 2 分钟 | [业务 ER 图](#04-业务关系) → [三张核心表](#05-三张核心表) → [三范式](#06-三范式) | [数据库设计](design/database-design.md) · [表结构](../services/api-server/prisma/schema.prisma#L567-L696) |
| 接口 · 2 分钟 | [GET 选规格](#07-选规格) → [POST 比到手价](#08-比到手价) | [OpenAPI](api/openapi.yaml#L578-L625) · [内部接口](design/internal-interfaces.md) |
| 提问 · 1 分钟 | [换券、换店、报价失效](#09-现场提问) | [验收用例](requirements-srs.md#uc-01-跨平台与降级验收) · [比价测试](../services/api-server/test/pricing.mjs#L74-L132) |

---

## 课前检查

**[下一步 · 追溯矩阵 v1.0](#追溯矩阵-v10)**　·　[返回导航](#汇报导航)

### 需求分析规约与模型定稿

[需求分析规约 v1.0 · 分析范围](requirements-analysis.md#分析范围) 沿用 [SRS v1.0](https://github.com/MXH814/DressWell/releases/tag/v1.0)，覆盖 **18 个功能用例和 3 个非功能用例**。系统负责试搭、比价和购后记录，下单付款由商家完成。[定稿 PR #129](https://github.com/MXH814/DressWell/pull/129)

五份分析模型源文件已合入 [main 的 models 目录](https://github.com/MXH814/DressWell/tree/main/models)。以用户收货后决定留用为例，三种图分别回答三个问题。

| 视角 | 可编辑源文件 | UC-13 留用后复用原搭配 |
| --- | --- | --- |
| 类图 · 谁负责保存信息？ | [分析类](../models/class-diagram.mmd?plain=1) | 待购候选记录购买阶段，衣橱单品代表已拥有的衣物，搭配位置保留原来的选择。 |
| 状态图 · 哪些状态可以转换？ | [留用与回滚](../models/state-diagram.mmd?plain=1#L10-L15) | 从“已买待收”出发，保存成功才转为“已留用”。保存失败则回滚，保留原搭配并提示重试。 |
| 顺序图 · 各方怎样协作？ | [试搭](../models/try-on-sequence.mmd?plain=1) · [比价](../models/price-comparison-sequence.mmd?plain=1) · [收货](../models/keep-return-sequence.mmd?plain=1#L14-L40) | 图 3 B 中，候选与留用服务发起事务，衣橱与搭配服务登记单品。单品写入和候选关联一起提交或回滚。 |

**本次概要设计草稿**　[系统架构图](#02-系统架构) · [数据库 ER 图](#04-业务关系) · [对外 API 契约](#07-选规格) · [模块内部接口](design/internal-interfaces.md)

**[下一步 · 追溯矩阵 v1.0](#追溯矩阵-v10)**　·　[返回导航](#汇报导航)

---

## 追溯矩阵 v1.0

**[进入概要设计](#01-夹克比价)**　·　[返回导航](#汇报导航)

**核对标准**　从每条需求能找到对应的用例和模型元素，从模型元素也能查回用例及需求。矩阵按 **需求 ID ↔ 用例 ↔ 模型元素** 阅读，另有用户故事、Issue 和交付增量供跟踪。

| 需求 ID | 用例与验收条件 | 对应模型元素 |
| --- | --- | --- |
| [FR-01](requirements-srs.md?plain=1#L62) 指定规格比价 | [UC-01](requirements-traceability.md#uc-01) 按到手价排序，按不同平台计数。至少两个有效平台才能标为跨平台。 | [类图](../models/class-diagram.mmd?plain=1#L48-L67) 中的商品规格、报价、比较结果。[图 2 A](../models/price-comparison-sequence.mmd?plain=1#L27-L42) 分别处理多平台、单平台和无有效报价。 |
| [FR-13](requirements-srs.md?plain=1#L74) 留用后找回原搭配 | [UC-13](requirements-traceability.md#uc-13) 留用成功后无需重新录入，仍能打开原搭配。 | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L14-L40) 描述事务如何提交或回滚，[候选状态图](../models/state-diagram.mmd?plain=1#L12-L15) 给出成功和失败后的状态。 |

**反向抽查**　[比较结果类 ComparisonResult](../models/class-diagram.mmd?plain=1#L64-L67) 保存有效平台数和展示模式。[按类反查](requirements-traceability.md#按分析类反查用例)可找到三条用例。

| 用例 → 需求 | 检查什么 |
| --- | --- |
| [UC-01 → FR-01](requirements-traceability.md#uc-01) | 同一平台两家店，仍只计一个平台。 |
| [UC-10 → FR-10](requirements-traceability.md#uc-10) | 失效或待核实的报价单列，不能参与有效排序。 |
| [UC-19 → NFR-01](requirements-traceability.md#uc-19) | [性能验收标准](requirements-analysis.md#非功能需求的判定)要求 20 次结果全部正确，至少 19 次在 2 秒内显示，单次不得超过 10 秒。 |

**覆盖核对**　21 个基线用例分别关联 21 条用户故事。将[矩阵原表](requirements-traceability.md#uc-01)的“主要分析类”列与[反查索引](requirements-traceability.md?plain=1#L49-L69)逐项比对，15 个分析类与用例之间的 58 组对应关系双向一致。[基线与图源检查脚本](../.github/scripts/trace.py)

**[进入概要设计](#01-夹克比价)**　·　[返回导航](#汇报导航)

---

## 01 夹克比价

**[下一步 · 系统架构](#02-系统架构)**　·　[返回导航](#汇报导航)

**从需求到设计**　[FR-01 ↔ UC-01](#追溯矩阵-v10) 要求比较同一规格的到手价，并说明覆盖几个平台。[设计追溯表](design-traceability.md#v02-买前搭配与比价)将它分给目录和报价模块，分别通过 `getProduct` 确认规格、`comparePrices` 核算排名和平台数。

### 同一件夹克，为什么标价高的反而便宜？

我在衣橱里搭好了一套衣服，想买其中那件**黑色 M 码夹克**。下面三条模拟报价里，该选哪一条？

| 平台 A · 黑色 M | 平台 B · 黑色 M | 平台 A · 灰色 M |
| --- | --- | --- |
| 标价 159 元，运费 8 元 | 标价 169 元，可用券 10 元，包邮 | 标价 139 元，颜色不符 |
| 到手 **167 元** | 到手 **159 元** | **不参与排序** |

**不用券会怎样？**　平台 A 仍为 167 元，平台 B 变为 169 元，A 反而便宜 2 元。

[UC-01 模拟验收样例](requirements-srs.md#uc-01-跨平台与降级验收) · [三条示例报价](api/openapi.yaml#L2825-L2895)

---

## 02 系统架构

**[下一步 · 架构选型](#03-架构选型)**　·　[返回导航](#汇报导航)

**系统架构（统一实际部署与备选方案）**　沿绿色路径看一次查价。当前线上默认由 **AIDAP Edge `api-proxy` + PostgreSQL 事务 RPC** 原生承载全部 35 个 OpenAPI 接口；独立 NestJS 服务（`services/api-server`）作为同契约参考实现与未来重计算阶段的可切换上游保留（详见 [ADR 0001](adr/0001-modular-monolith-and-aidap-edge-deployment.md)）。

```mermaid
flowchart LR
    U["手机 / Web"] --> G["AIDAP 网关 (/api/v1)"]
    G --> V["身份、权限与契约校验"]
    subgraph A["线上默认：AIDAP Edge api-proxy + PG 事务 RPC（备选上游：独立 NestJS）"]
        V --> P["目录与报价"]
        V --> W["衣橱、候选与搭配"]
        V -.-> C["顾问与搜款（规划）"]
        P --> R["PG STABLE / VOLATILE RPC（参考：Prisma）"]
        W --> R
        C -.-> P
    end
    V --> H["Supabase Auth"]
    R --> D[("PostgreSQL")]
    W -->|签发地址| S["私有图片存储"]
    U -->|签名读写| S
    C -.-> M["模型与检索索引"]
    T["离线批处理 · catalog:sync 与索引更新"] -.-> D
    T -.-> M
    classDef focus fill:#d4f4e5,stroke:#087562,stroke-width:2px
    class U,G,V,P,R,D focus
    linkStyle 0,1,2,5,9 stroke:#087562,stroke-width:3px
```

| 界面层 | 业务层（Edge 原生 / NestJS 参考） | 数据访问层 |
| --- | --- | --- |
| 选规格、切换用券条件、展示排名 | 校验身份与 OpenAPI 参数，目录核对规格，报价模块算价和排序 | 线上走 PG `STABLE` 单快照 RPC（参考实现用 Prisma 可重复读事务）读取报价与本人券资格 |

**接口边界**　用户在界面选规格，客户端通过 OpenAPI 约定的接口查价，业务模块内部调用算价函数。认证交给 Supabase Auth，图片凭签名地址存取。

**虚线**　规划中的顾问、检索与离线批处理。查询已采集的报价无需等待模型推理。

[完整模块与部署图](server-architecture.md) · [ADR 0001（运行架构选型）](adr/0001-modular-monolith-and-aidap-edge-deployment.md) · [跨平台比价详细设计](design/detailed-pricing.md) · [报价读取实现（Edge RPC）](../infra/aidap/client-api.sql#L582-L618) · [参考实现（NestJS）](../services/api-server/src/pricing/prices.controller.ts#L25-L40)

**[下一步 · 架构选型](#03-架构选型)**　·　[返回导航](#汇报导航)

---

## 03 架构选型

**[下一步 · 业务关系](#04-业务关系)**　·　[返回导航](#汇报导航)

### ADR 0001　五个人维护一个仓库，业务模块怎么部署？

| 决策 | 依据与代价 |
| --- | --- |
| **选了什么** | 统一模块化业务边界；`v0.1–v0.3` 线上默认由 **AIDAP Edge `api-proxy` + PostgreSQL 事务 RPC** 原生承载，独立 NestJS 模块化单体（`services/api-server`）保留为同契约参考实现、离线 `catalog:sync` 工具及重计算阶段可切换上游。 |
| **为什么** | 规格、报价和个人券资格需要单快照/单事务一致核对；纯 AIDAP 原生方案共享 5 分钟自动休眠且无 `Serverless APIG` ≥ ¥100 余额门槛，同时保留独立批处理与 `UPSTREAM_API_BASE_URL` 无损外迁路径。 |
| **放弃了什么** | 暂不拆微服务，也不在 `v0.1–v0.3` 引入额外的 `veFaaS + Serverless APIG` 常驻网关层；严禁将离线批量导库、批量向量计算塞进在线 Edge 函数。 |

**高内聚、低耦合**　优惠核验、算价和排序集中在报价模块。调用方只依赖约定的输入输出。如果检索持续拖慢查价，可沿接口拆出检索服务。

**信息隐藏与 AI**　模块边界也限定上下文。改券规则只需接口、计算函数和脱敏样例，提示词无需包含数据库连接、凭证或用户照片。

[ADR 0001 原文](adr/0001-modular-monolith-and-aidap-edge-deployment.md) · [ADR 索引](adr/README.md) · [内部接口定义](design/internal-interfaces.md) · [架构评审 #106](https://github.com/MXH814/DressWell/pull/106)

---

## 04 业务关系

**[下一步 · 三张核心表](#05-三张核心表)**　·　[返回导航](#汇报导航)

**从试搭找到报价**　搭配位置 `OutfitSlot` → 待购候选 `PurchaseCandidate` → 商品规格 `ProductVariant` → 报价 `PriceQuote`

```mermaid
erDiagram
    direction LR
    User ||--o{ Outfit : 保存
    User ||--o{ WardrobeItem : 拥有
    User ||--o{ PurchaseCandidate : 收藏
    Outfit ||--o{ OutfitSlot : 包含
    Outfit ||--o{ TryOnFeedback : 反馈
    WardrobeItem |o--o{ OutfitSlot : 自有
    PurchaseCandidate |o--o{ OutfitSlot : 待购
    PurchaseCandidate |o--o| WardrobeItem : 留用
    PurchaseCandidate }o--o| ProductVariant : 核实规格
    CatalogProduct ||--o{ ProductVariant : 定义
    CatalogProduct ||--o{ PriceQuote : 归属
    ProductVariant |o--o{ PriceQuote : 报价
    PriceQuote ||--o{ CouponEligibility : 核券
    User ||--o{ CouponEligibility : 资格
    PriceQuote ||--o| QuoteStatusChange : 作废
    User ||--o{ QuoteStatusChange : 操作
```

**读图**　双竖线表示恰好一个，圆圈表示可以没有，分叉表示多个。候选核实到具体规格后，才能比较这一规格的报价。

[衣橱与搭配 ER 图](design/database-design.md) · [商品与报价 ER 图](design/database-design.md#2从商品池到可比较报价) · [衣橱图源](../models/wardrobe-er.mmd?plain=1) · [报价图源](../models/pricing-er.mmd?plain=1)

**[下一步 · 三张核心表](#05-三张核心表)**　·　[返回导航](#汇报导航)

---

## 05 三张核心表

**[下一步 · 三范式](#06-三范式)**　·　[返回导航](#汇报导航)

**一款夹克、两种规格、三条报价**　黑色 M 码有两条报价，灰色 M 码有一条。

```mermaid
erDiagram
    direction LR
    CatalogProduct ||--o{ ProductVariant : 定义
    ProductVariant |o--o{ PriceQuote : 规格
    CatalogProduct ||--o{ PriceQuote : 款式
    CatalogProduct {
        text id PK
        text brand
        text styleCode
        text title
    }
    ProductVariant {
        text id PK
        text productId FK
        text color
        text size
    }
    PriceQuote {
        text id PK
        text productId FK
        text variantId FK "可空"
        text platform
        bigint listPriceMinor
        bigint shippingMinor
        bigint couponMinor
    }
```

**主外键**　图中仅列关键字段。`PK` 是主键，`FK` 是外键。款式到规格、规格到报价均为一对多。每条报价必属一款，最多关联一种规格。

**约束**　规格表的 `(productId, color, size)` 唯一。报价表用 `(productId, variantId)` 引用规格表的 `(productId, id)`，防止串款。

[款式与规格表](../services/api-server/prisma/schema.prisma#L567-L591) · [报价表](../services/api-server/prisma/schema.prisma#L663-L684) · [唯一索引](../services/api-server/prisma/migrations/20261212000000_client_api/migration.sql#L153-L156) · [外键约束](../services/api-server/prisma/migrations/20261212000000_client_api/migration.sql#L222-L225)

**[下一步 · 三范式](#06-三范式)**　·　[返回导航](#汇报导航)

---

## 06 三范式

**[下一步 · 选规格](#07-选规格)**　·　[返回导航](#汇报导航)

### 十家店卖同一款，改标准款名要更新几张表？

**只改款式表中的一行。** 规格和报价按编号引用，保留各店采集时的原始标题。

| 检查 | 数据与函数依赖 | 设计选择 |
| --- | --- | --- |
| 1NF · 原子性 | 一条报价一行，金额用整数分 | 标价、运费、优惠分列，各店报价可单独作废。 |
| 2NF · 消除部分依赖 | (报价编号, 用户编号) → 券资格 | 券资格依赖整个组合键，标价只依赖报价编号，留在报价表。 |
| 3NF · 消除传递依赖 | 规格编号 → 款式编号 → 品牌、款名 | 规格表只保存款式编号，品牌和标准款名在款式表维护。 |

**保留的例外**　规格已核实时，报价中的款式编号可由规格推出。保留它是为了先归档只知道款式的报价。缺规格的报价不参与排序，严格拆分时可另存待核实表。

[范式分析与其他例外](design/database-design.md?plain=1#L142-L157) · [券资格联合主键](../services/api-server/prisma/schema.prisma#L687-L696) · [数据库评审 #123](https://github.com/MXH814/DressWell/pull/123)

---

## 07 选规格

**[下一步 · 比到手价](#08-比到手价)**　·　[返回导航](#汇报导航)

### 接口一　读取商品详情，选定黑色 M 码

`GET /api/v1/catalog/products/product_jacket`　·　`getProduct`

| 请求与响应 | OpenAPI 3.1 约定 |
| --- | --- |
| 输入 | 路径参数 `productId`，请求头 `Authorization: Bearer …`，无请求体。 |
| 200 | 返回款式信息及 `variants`。选中一项，将它的 `variantId` 交给比价接口。 |
| 401 | `TOKEN_EXPIRED`，刷新会话后重试一次。 |
| 404 | `RESOURCE_NOT_FOUND`，款式不存在，提示重新选款。 |

**200 响应示例**

```json
{
  "success": true, "requestId": "req_example",
  "data": {
    "productId": "product_jacket",
    "brand": "示例品牌", "styleCode": "DW-JACKET-012",
    "title": "黑色夹克", "category": "outerwear",
    "variants": [{"variantId": "variant_black_m", "color": "黑色", "size": "M"}]
  },
  "error": null
}
```

[OpenAPI 定义](api/openapi.yaml#L578-L592) · [商品响应样例](api/openapi.yaml#L2736-L2762) · [目录实现](../services/api-server/src/catalog/catalog.controller.ts#L30-L37) · [错误处理](api/openapi.yaml#L75-L111)

**[下一步 · 比到手价](#08-比到手价)**　·　[返回导航](#汇报导航)

---

## 08 比到手价

**[下一步 · 现场提问](#09-现场提问)**　·　[返回导航](#汇报导航)

### 接口二　比较指定规格的到手价

`POST /api/v1/price-comparisons`　·　`comparePrices`　·　沿用登录凭证

**请求体**　规格编号必填。优惠模式可选，默认只扣本人可用的券。

```json
{"variantId": "variant_black_m", "couponMode": "eligible_only"}
```

**200 响应中的 data 节选**　金额单位为分，模拟验收数据。

```json
{
  "mode": "cross_platform", "validPlatformCount": 2,
  "evidenceMode": "acceptance_fixture",
  "validQuotes": [
    {"quoteId": "quote_b", "payableMinor": 15900},
    {"quoteId": "quote_a", "payableMinor": 16700}
  ],
  "excludedQuotes": [{"exclusionReasons": ["variant_mismatch"]}]
}
```

**对应 UC-01**　`validPlatformCount` 为 2，`mode` 为 `cross_platform`。若只剩同一平台的两家店，平台数为 1，模式改为 `single_platform`。

**内部函数**　`compareQuotes(rows, variantId, couponMode, evidenceMode, now)` 返回 `PriceComparison`。报价行包含本人券资格，服务端决定证据模式和核算时间。

| 缺规格编号 | 规格不存在 | 服务不可用 | 查询成功，无有效报价 |
| --- | --- | --- | --- |
| 400 `VALIDATION_ERROR` | 404 `RESOURCE_NOT_FOUND` | 503 `SERVICE_UNAVAILABLE` | 200 `no_valid_quotes` |

[接口契约](api/openapi.yaml#L608-L625) · [请求字段](api/openapi.yaml#L1442-L1452) · [完整响应样例](api/openapi.yaml#L2825-L2894) · [内部接口](design/internal-interfaces.md) · [算价函数签名与实现](../services/api-server/src/pricing/compare.ts#L28-L69)

**[下一步 · 现场提问](#09-现场提问)**　·　[返回导航](#汇报导航)

---

## 09 现场提问

**[返回导航](#汇报导航)**　·　[回看比价接口](#08-比到手价)　·　[完整响应样例](api/openapi.yaml#L2825-L2894)

### 同一件夹克，换个条件还能比吗？

| 现场追问 | 判断依据 |
| --- | --- |
| 平台 B 的券怎么处理？ | 可用时 B 159 元排第一。确认不能用或主动不用券时，A 167 元排第一。默认模式下资格未知，B 暂不参与排序。 |
| 两家店就等于两个平台吗？ | 按有效报价的 `platform` 去重。同一平台两家店仍只算一个平台。 |
| 一条报价过期了呢？ | 过期报价标记为 `expired`，保留排除原因。只剩一个有效平台时，返回 `single_platform`。 |
| 这些价格来自实时抓取吗？ | 本例是模拟验收数据。正式比价只接收已核实、未过期且有货的同规格报价，还需核清运费和优惠。 |
| 哪个接口给谁用？ | 用户点手机界面，客户端按 OpenAPI 调用业务 API。服务端内部调用计算函数，登录身份由外部认证服务核验。 |

[优惠与排序测试](../services/api-server/test/pricing.mjs#L74-L106) · [平台去重测试](../services/api-server/test/pricing.mjs#L118-L132) · [历史快照与核验规则](../data/product-quality.md) · [OpenAPI 全文](api/openapi.yaml)

### 设计与评审入口

[架构与 ADR](design/server-decisions.md) · [数据库设计](design/database-design.md) · [内外接口追溯](design-traceability.md) · [分析定稿 #129](https://github.com/MXH814/DressWell/pull/129) · [OpenAPI #78](https://github.com/MXH814/DressWell/pull/78)

**购后延伸**　同键重试沿用原回执，写入失败整笔回滚。留用成功后，原搭配通过候选关联到新衣物。

[留用与退货的异常处理](design/internal-interfaces.md?plain=1#L25-L32) · [并发留用和读回原搭配测试](../services/api-server/test/api.test.mjs#L202-L221)
