# dresswell 第六课概要设计

**第 11 组**　从挑衣比价到日常搭配，你的 AI 衣橱管家

[开讲前检查](#09-课前检查)　｜　架构 3 分钟 [场景](#01-场景) · [分层](#02-分层) · [选型](#03-选型)　｜　数据库 2 分钟 [核心表](#04-核心表) · [范式](#05-范式)　｜　接口 2 分钟 [选规格](#06-选规格) · [比价](#07-比价)　｜　[提问 1 分钟](#08-提问)

## 01 场景

### 同一件夹克，为什么标价高的反而便宜？

我在衣橱里搭好了一套衣服，想买其中那件**黑色 M 码夹克**。三条报价里，该选哪一条？

| 平台 A · 黑色 M | 平台 B · 黑色 M | 平台 A · 灰色 M |
| --- | --- | --- |
| 标价 159 元，运费 8 元 | 标价 169 元，可用券 10 元，包邮 | 标价 139 元，颜色不符 |
| 到手 **167 元** | 到手 **159 元** | **不参与排序** |

**如果不用券**　平台 A 仍为 167 元，平台 B 变为 169 元。换一个优惠条件，排序就变了。

[UC-01 模拟验收样例](requirements-srs.md#uc-01-跨平台与降级验收) · [三条示例报价](api/openapi.yaml#L2825-L2895) · [设计追溯](design-traceability.md#v02-买前搭配与比价)

## 02 分层

### 系统目标架构　一次查价经过哪些模块？

```mermaid
flowchart LR
    U["手机 / Web"] --> G["AIDAP 网关"]
    G --> V["身份、权限与参数校验"]
    subgraph A["NestJS 业务 API"]
        V --> P["目录与报价"]
        V --> W["衣橱、候选与搭配"]
        V -.-> C["顾问与搜款"]
        P --> R["Prisma 数据访问"]
        W --> R
        C -.-> P
    end
    V --> H["Supabase Auth"]
    R --> D[("PostgreSQL")]
    W --> S["私有图片存储"]
    C -.-> M["模型与检索索引"]
    T["批处理 · 商品导入与索引更新"] -.-> D
    T -.-> M
    classDef focus fill:#d4f4e5,stroke:#087562,stroke-width:2px
    class U,G,V,P,R,D focus
    linkStyle 0,1,2,5,9 stroke:#087562,stroke-width:3px
```

**查价路径**　界面选规格，网关转发，接口层验证账号和参数。目录确认规格，报价模块核算到手价，数据层从同一快照读报价与券资格。

**外部依赖**　认证服务核验身份。图片通过签名地址存取。虚线代表规划中的顾问、检索与批处理路径，查已采集报价无需等待模型推理。

[完整模块协作图](server-architecture.md) · [部署边界与外部依赖](design/server-decisions.md?plain=1#L5-L28) · [报价读取事务](../services/api-server/src/pricing/prices.controller.ts#L25-L40)

## 03 选型

### ADR 01　五个人维护一个仓库，怎么部署？

| 决策 | 依据与代价 |
| --- | --- |
| **选了什么** | 分层的模块化单体。在线业务 API 整体发布，耗时的批量处理计划独立运行。 |
| **为什么** | 规格、报价和个人券资格需要一起核对。进程内调用便于联调，一次数据库事务能读到一致的数据。 |
| **放弃了什么** | 暂不拆微服务，接受业务模块一起发布、不能各自扩容的代价。也不让单个网关函数兼做批处理，避免与在线请求共用超时和重试策略。 |

**高内聚、低耦合**　优惠核验、算价和排序集中在报价模块。调用方只依赖约定的输入输出。如果检索持续拖慢查价，可沿接口拆出检索服务。

**信息隐藏与 AI**　模块边界也限定上下文。改券规则只需接口、计算函数和脱敏样例，提示词无需包含数据库连接、凭证或用户照片。

[ADR 01 原文](design/server-decisions.md) · [内部接口定义](design/internal-interfaces.md) · [架构评审 #106](https://github.com/MXH814/DressWell/pull/106)

## 04 核心表

### 从已保存的试搭找到可比价的规格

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

**搭配与比价的连接点**　搭配位置可以指向待购候选。候选核实到具体规格后，才能比较这一规格的报价。

[衣橱与搭配 ER 图](design/database-design.md) · [商品与报价 ER 图](design/database-design.md#2从商品池到可比较报价) · [衣橱图源](../models/wardrobe-er.mmd?plain=1) · [报价图源](../models/pricing-er.mmd?plain=1)

### 一款夹克、两种规格、三条报价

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

**主外键**　各表的 `id` 是主键。款式到规格、规格到报价均为一对多。每条报价必属一款，最多关联一种规格。仅列关键字段。

**约束**　规格表的 `(productId, color, size)` 唯一。报价表用 `(productId, variantId)` 引用规格表的 `(productId, id)`，防止串款。

[款式与规格表](../services/api-server/prisma/schema.prisma#L567-L591) · [报价表](../services/api-server/prisma/schema.prisma#L663-L684) · [唯一索引](../services/api-server/prisma/migrations/20261212000000_client_api/migration.sql#L153-L156) · [外键约束](../services/api-server/prisma/migrations/20261212000000_client_api/migration.sql#L222-L225)

## 05 范式

### 十家店卖同一款，改款名要更新几张表？

**只改款式表中的一行。** 规格和报价按编号引用，保留各店采集时的原始标题。

| 检查 | 数据与函数依赖 | 设计选择 |
| --- | --- | --- |
| 1NF · 原子性 | 一条报价一行，金额用整数分 | 标价、运费、优惠分列，各店报价可单独作废。 |
| 2NF · 消除部分依赖 | (报价编号, 用户编号) → 券资格 | 券资格依赖整个组合键，标价只依赖报价编号，留在报价表。 |
| 3NF · 消除传递依赖 | 规格编号 → 款式编号 → 品牌、款名 | 规格表只保存款式编号，品牌和标准款名在款式表维护。 |

**保留的例外**　规格已核实时，报价中的款式编号可由规格推出。保留它是为了先归档只知道款式的报价。缺规格的报价不参与排序，严格拆分时可另存待核实表。

[范式分析与其他例外](design/database-design.md?plain=1#L142-L157) · [券资格联合主键](../services/api-server/prisma/schema.prisma#L687-L696) · [数据库评审 #123](https://github.com/MXH814/DressWell/pull/123)

## 06 选规格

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
    "brand": "示例品牌",
    "styleCode": "DW-JACKET-012",
    "title": "黑色夹克", "category": "outerwear",
    "variants": [{
      "variantId": "variant_black_m",
      "color": "黑色", "size": "M"
    }]
  },
  "error": null
}
```

[OpenAPI 定义](api/openapi.yaml#L578-L592) · [商品响应样例](api/openapi.yaml#L2736-L2762) · [目录实现](../services/api-server/src/catalog/catalog.controller.ts#L30-L37) · [错误处理](api/openapi.yaml#L75-L111)

## 07 比价

### 接口二　比较指定规格的到手价

`POST /api/v1/price-comparisons`　·　`comparePrices`　·　沿用登录凭证

**请求体**　规格编号必填。优惠模式可选，默认只扣本人可用的券。

```json
{"variantId": "variant_black_m", "couponMode": "eligible_only"}
```

**200 响应中的 data 节选**　金额单位为分，模拟验收数据。

```json
{
  "mode": "cross_platform",
  "validPlatformCount": 2,
  "validQuotes": [
    {"quoteId": "quote_b", "payableMinor": 15900},
    {"quoteId": "quote_a", "payableMinor": 16700}
  ],
  "excludedQuotes": [{
    "exclusionReasons": ["variant_mismatch"]
  }]
}
```

**内部函数**　`compareQuotes(rows, variantId, couponMode, evidenceMode, now): PriceComparison`。报价行含当前用户的券资格，返回排序结果、排除原因和有效平台数。

**边界**　缺规格编号返回 `400 VALIDATION_ERROR`，规格不存在返回 `404 RESOURCE_NOT_FOUND`，服务不可用返回 `503 SERVICE_UNAVAILABLE`。查询成功但无有效报价仍返回 `200`，模式为 `no_valid_quotes`。

[接口契约](api/openapi.yaml#L608-L625) · [请求字段](api/openapi.yaml#L1442-L1452) · [完整响应样例](api/openapi.yaml#L2825-L2894) · [内部接口](design/internal-interfaces.md) · [算价函数签名与实现](../services/api-server/src/pricing/compare.ts#L28-L69)

## 08 提问

### 同一件夹克，换个条件还能比吗？

| 现场追问 | 判断依据 |
| --- | --- |
| 平台 B 的券怎么处理？ | 可用时 B 159 元排第一。确认不能用或主动不用券时，A 167 元排第一。默认模式下资格未知，B 暂不参与排序。 |
| 两家店就等于两个平台吗？ | 按有效报价的 `platform` 去重。同一平台两家店仍只算一个平台。 |
| 这些价格来自实时抓取吗？ | 本例是模拟验收数据。正式比价只接收已核实、未过期且有货的同规格报价，还需核清运费和优惠。 |
| 哪个接口给谁用？ | 用户点手机界面，客户端按 OpenAPI 调用业务 API。服务端内部调用计算函数，登录身份由外部认证服务核验。 |

[优惠与排序测试](../services/api-server/test/pricing.mjs#L74-L106) · [平台去重测试](../services/api-server/test/pricing.mjs#L118-L132) · [历史快照与核验规则](../data/product-quality.md) · [OpenAPI 全文](api/openapi.yaml)

## 09 课前检查

### 指定规格比价的需求、用例与模型

| 检查项 | 仓库入口 | 核对内容 |
| --- | --- | --- |
| 分析规约 v1 | [定稿首页](requirements-analysis.md) · [评审记录](requirements-analysis.md?plain=1#L65) | 第五课规约已定稿，仓库记录教师口头评审通过。 |
| 分析模型 | [类图](../models/class-diagram.mmd?plain=1) · [状态图](../models/state-diagram.mmd?plain=1) · [试搭](../models/try-on-sequence.mmd?plain=1) · [比价](../models/price-comparison-sequence.mmd?plain=1) · [收货](../models/keep-return-sequence.mmd?plain=1) | 一张类图、一张状态图、三张顺序图，均有可编辑源文件。 |
| 追溯矩阵 v1 | [UC-01 所在行](requirements-traceability.md#uc-01) · [按类反查](requirements-traceability.md#按分析类反查用例) | 21 条基线用例、21 条用户故事、15 个分析类。 |

**需求**　[FR-01](requirements-srs.md?plain=1#L62) 要求按指定规格比价。**用例**　[UC-01](requirements-traceability.md#uc-01) 核算到手价并区分平台。**模型**　[类图](../models/class-diagram.mmd?plain=1#L48-L60) 与 [顺序图 2A](../models/price-comparison-sequence.mmd?plain=1#L9-L42) 给出规格、报价、比较结果及交互。

### 设计与评审入口

[架构与 ADR](design/server-decisions.md) · [数据库设计](design/database-design.md) · [内外接口追溯](design-traceability.md) · [分析定稿 #129](https://github.com/MXH814/DressWell/pull/129) · [OpenAPI #78](https://github.com/MXH814/DressWell/pull/78)

**购后延伸**　同键重试沿用原回执，写入失败整笔回滚。留用成功后，原搭配通过候选关联到新衣物。

[留用与退货的异常处理](design/internal-interfaces.md?plain=1#L25-L32) · [并发留用和读回原搭配测试](../services/api-server/test/api.test.mjs#L202-L221)
