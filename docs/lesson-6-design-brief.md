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

### 手机选规格，服务端算到手价

```mermaid
flowchart LR
    UI["手机界面"] -->|HTTPS| GW["AIDAP 网关"]
    GW --> API["NestJS 接口层"]
    subgraph B["业务模块"]
      C["商品目录"]
      Q["报价计算"]
      W["衣橱与搭配"]
    end
    API --> C
    API --> Q
    API --> W
    C --> DB["Prisma 与 PostgreSQL"]
    Q --> DB
    W --> DB
    JOB["批量导入与索引 · 规划"] -.-> DB
```

**界面与入口**　手机收集颜色、尺码和用券选择，显示报价来源。网关按路径转发，接口层核验身份和参数。

**业务层**　目录列出可选规格。报价模块核对库存、时效、优惠和运费，算价并排序。衣橱与搭配模块管理用户已有的衣物和组合。

**数据层**　一次查询按同一数据库快照读取报价和本人的券资格。批量处理独立安排，点击查价时直接读取已采集数据。

[系统架构图](server-architecture.md) · [目标部署图](design/server-decisions.md?plain=1#L5-L28) · [报价读取实现](../services/api-server/src/pricing/prices.controller.ts#L25-L40)

## 03 选型

### ADR 01　五个人，一个仓库，怎么部署？

| 决策 | 选择与理由 |
| --- | --- |
| **选了什么** | 在线业务采用分层的模块化单体。NestJS 业务 API 整体发布，耗时的图像处理和索引更新计划独立执行。 |
| **为什么** | 同一条比价请求要核对规格、店铺报价和个人券资格。进程内调用方便联调，一次数据库事务能读到一致的数据。 |
| **放弃了什么** | 暂不拆成微服务，放弃按业务独立发布和扩容。也不把所有工作放进一个网关函数，避免批量任务和在线请求共用超时、重试策略。 |

**什么时候拆**　如果检索持续拖慢查价和换鞋，优先把检索独立部署，保留调用接口。

**AI 辅助开发**　修改算价规则时，只提供报价接口、计算函数和脱敏样例。无需提供登录凭证、用户照片或数据库连接信息。

[ADR 01 原文](design/server-decisions.md) · [模块职责与协作](design/styling-search-pricing.md) · [架构评审 #106](https://github.com/MXH814/DressWell/pull/106)

## 04 核心表

### 一款夹克、两种颜色、三条报价

```mermaid
erDiagram
    direction LR
    CatalogProduct ||--o{ ProductVariant : 定义规格
    ProductVariant |o--o{ PriceQuote : 核实规格
    CatalogProduct ||--o{ PriceQuote : 归属款式
```

| 核心表 | 主键与外键 | 本例中存什么 |
| --- | --- | --- |
| 款式 `CatalogProduct` | 主键 `id` | 1 款夹克，记录品牌、款号和名称 |
| 规格 `ProductVariant` | 主键 `id`，外键 `productId` 指向款式 | 黑 M 和灰 M 各一行。同款、同色、同码不能重复 |
| 报价 `PriceQuote` | 主键 `id`，外键 `productId` 指向款式，`variantId` 可空 | 黑 M 两条，灰 M 一条。各自记录平台、价格、库存和有效期 |

**一对多**　一款可有多种规格，每种规格可有多家报价。每条报价只属于一款，最多关联一种规格。款式和规格组成复合外键，防止串款。

[完整 ER 图](design/database-design.md#2从商品池到可比较报价) · [款式与规格表](../services/api-server/prisma/schema.prisma#L567-L591) · [报价表与约束](../services/api-server/prisma/schema.prisma#L663-L684) · [图源](../models/pricing-er.mmd?plain=1)

## 05 范式

### 十家店卖同一款，改款名要更新几张表？

**只改款式表中的一行。** 规格和报价都通过编号找到它。各家店的原始标题留在采集记录里。

| 检查 | 在这笔比价里怎么做 |
| --- | --- |
| 第一范式 · 一格一个值 | 报价逐条存。标价、优惠和运费分列，金额按整数分计算。 |
| 第二范式 · 依赖整个键 | 券资格取决于「报价编号＋用户编号」。标价只跟报价有关，留在报价表。 |
| 第三范式 · 避免传递依赖 | 规格编号指向款式，款式决定品牌和款名。后两项只随款式维护。 |

**有意保留的重复**　规格已核实时，报价里的款式编号可以推出来。保留它，才能先归档只认出款式的报价。未核实规格的报价不能参与指定规格排序。若严格拆分，可将待核实报价单独存表。

[范式分析与其他例外](design/database-design.md?plain=1#L142-L157) · [券资格联合主键](../services/api-server/prisma/schema.prisma#L686-L696) · [数据库评审 #123](https://github.com/MXH814/DressWell/pull/123)

## 06 选规格

### 接口一　这款夹克有哪些颜色和尺码？

`GET /api/v1/catalog/products/{productId}`　·　`getProduct`

| 契约 | 一次具体请求 |
| --- | --- |
| 输入 | 请求头带 `Authorization: Bearer …`，路径参数 `productId` 填 `product_jacket`。无需请求体。 |
| 输出 | `200` 返回商品编号、品牌、款号、名称、类别及 `variants` 规格列表。每个选项都有规格编号、颜色和尺码。 |
| 异常 | 登录凭证过期返回 `401 TOKEN_EXPIRED`，刷新会话后重试一次。款式不存在返回 `404 RESOURCE_NOT_FOUND`。 |

**从返回的规格列表中选中一项**

```json
{"variantId": "variant_black_m", "color": "黑色", "size": "M"}
```

下一条请求使用 **variant_black_m**。即使另一款夹克也有黑色 M 码，两者的规格编号仍不同。

[OpenAPI 定义](api/openapi.yaml#L578-L592) · [商品响应样例](api/openapi.yaml#L2736-L2762) · [目录实现](../services/api-server/src/catalog/catalog.controller.ts#L30-L37) · [错误处理](api/openapi.yaml#L75-L111)

## 07 比价

### 接口二　我的黑色 M 码，在哪买更便宜？

`POST /api/v1/price-comparisons`　·　`comparePrices`　·　沿用登录凭证

```json
{"variantId": "variant_black_m", "couponMode": "eligible_only"}
```

| 契约 | 客户端看到什么 |
| --- | --- |
| 输入 | 规格编号必填。优惠模式可省略，默认只扣本人可用的券。改传 `exclude_coupons` 则按无券价计算。 |
| 成功 `200` | `mode` 为 `cross_platform`，`validPlatformCount` 为 2。模拟样例的 `validQuotes` 依次为 B 159 元、A 167 元，灰 M 进入 `excludedQuotes`。 |
| 数据不足 `200` | 只剩一个有效平台时为 `single_platform`，没有有效报价时为 `no_valid_quotes`，同时说明排除原因。 |
| 请求出错 | 缺规格编号返回 `400`，规格不存在返回 `404`。服务暂不可用返回 `503`，保留选择并提示重试。 |

**内部调用**　`compareQuotes` 接收报价、券资格、规格、优惠模式、证据模式和时间，返回排序、排除原因与平台数。

[接口契约](api/openapi.yaml#L608-L625) · [请求字段](api/openapi.yaml#L1442-L1452) · [响应样例](api/openapi.yaml#L2825-L2895) · [内部接口](design/internal-interfaces.md) · [算价与排序](../services/api-server/src/pricing/compare.ts#L28-L69)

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
