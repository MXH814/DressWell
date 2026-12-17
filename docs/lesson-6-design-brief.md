# dresswell 第六课课堂汇报

**第 11 组 · 概要设计**　从挑衣比价到日常搭配，你的 AI 衣橱管家

[01 场景](#01-场景) · [02 架构](#02-架构) · [03 选型](#03-选型) · [04 衣橱](#04-衣橱) · [05 比价](#05-比价) · [06 契约](#06-契约) · [07 事务](#07-事务) · [08 验证](#08-验证) · [课堂备查](#课堂备查)

## 01 场景

### 点了两次「确认留用」，衣橱里会有几件夹克？

买前把夹克和自己的上衣、裤子、鞋存成一套。收到黑色 M 码夹克后，第一次点「确认留用」时网络断了。用户重试，再打开原来的搭配。

| 买前试搭 | 收到夹克 | 重新打开 |
| --- | --- | --- |
| 搭配 **O1** 的外套位置指向候选 **C1**，其余三件来自本人衣橱 | 已登记购买，C1 处于「已买待收」。用户确认留用，手机未收到响应 | 若留用成功，应当只新增一件衣物 **W1**，O1 仍能找到它 |

**三个设计问题**　谁来完成这次操作？哪些数据一起保存？客户端怎么安全重试？

[需求分析规约](requirements-analysis.md#从待收到留用或退货) · [FR-13 验收条件](requirements-srs.md?plain=1#L74) · [追溯矩阵 v1](requirements-traceability.md#uc-13)

## 02 架构

### 请求经过哪些地方？

```mermaid
flowchart LR
    A["手机端"] -->|HTTPS| G["AIDAP 网关"]
    G -->|业务请求| B["NestJS 接口层"]
    subgraph API["一个业务 API · 模块化单体"]
      B --> C["候选与衣橱"]
      B --> D["搭配与反馈"]
      B --> E["商品与报价"]
    end
    C --> P[("PostgreSQL")]
    D --> P
    E --> P
    B --> S["身份与图片服务"]
    T["后台批处理 · 规划"] -.->|异步更新| P
```

**一次留用**　网关转发业务请求。接口层校验身份和参数，候选模块协调入橱，数据库保证整笔提交。搭配模块按原编号读回结果。

**运行边界**　认证依赖 Supabase Auth，图片原件放私有 Storage。图片处理、索引更新等耗时任务计划独立运行，用户点留用无需等待模型推理。

[服务端架构图](server-architecture.md) · [目标部署图与 ADR 01](design/server-decisions.md) · [客户端设计](client-design.md)

## 03 选型

### 为什么让业务模块一起部署？

| 备选方案 | 这件夹克会遇到什么问题 | 决策 |
| --- | --- | --- |
| 单个 Edge 函数承担所有工作 | 图像处理、批量导入与用户请求共用执行环境，超时和恢复难以分开处理 | 网关保留路由等职责 |
| 按业务拆微服务并各自存储 | 衣物创建成功、候选更新失败时，需要跨服务协调或补偿 | 当前不拆 |
| **模块化单体，后台任务独立** | 候选、衣橱和回执共用一次本地事务。代价是业务模块需要一起发布 | **当前选型** |

**何时重新考虑**　如果检索持续挤占换鞋、查价的资源，优先拆出检索。接口边界保持稳定，调用方不用了解索引实现。

**AI 的权限边界**　顾问可以提议搭配，不能决定用户已收货、哪条报价已核实。留用由用户明确触发，身份、状态和写入规则由服务端执行。

[架构决策记录](design/server-decisions.md) · [报价证据与模型边界](design/server-decisions.md?plain=1#L60-L65) · [顾问扩展设计](design/internal-interfaces.md?plain=1#L35-L47)

## 04 衣橱

### 买前的搭配，收货后为什么还能用？

```mermaid
erDiagram
    direction LR
    Outfit ||--o{ OutfitSlot : 包含
    OutfitSlot }o--o| PurchaseCandidate : 候选来源
    OutfitSlot }o--o| WardrobeItem : 自有来源
    PurchaseCandidate |o--o| WardrobeItem : 留用关联
```

| 核心表 | 记录什么 | 约束与作用 |
| --- | --- | --- |
| `Outfit` 搭配 | O1 属于谁、场合、版本 | 用固定的搭配 ID 找回同一套 |
| `OutfitSlot` 搭配位置 | 主键为搭配 ID 和位置。衣物 ID、候选 ID 恰填一个 | 同套搭配的外套位置不会出现两次，也不会同时指向两个来源 |
| `PurchaseCandidate` 待购候选 | C1 的购买状态和关联衣物 ID | 留用后必须有关联，同一件衣物至多关联一个候选 |
| `WardrobeItem` 衣橱单品 | W1 的归属、颜色、尺码和可穿状态 | 复合外键限定同一账号，退货后排除推荐 |

**留用前**　O1 → 外套位置 → C1　　**留用后**　O1 → 外套位置 → C1 → W1

本例在买前已核实款号、颜色和尺码，并保存了图片。黑色 M 码来自位置快照，今天还能不能穿由当前状态决定。入橱后退货，关联保留，W1 退出推荐。

[衣橱 ER 全图](design/database-design.md) · [建表约束](../services/api-server/prisma/migrations/20261212000000_client_api/migration.sql#L239-L249) · [读回历史搭配](../services/api-server/src/outfits/slots.ts#L31-L61)

## 05 比价

### 一件夹克有十家店，改款名要改几次？

```mermaid
erDiagram
    direction LR
    CatalogProduct ||--o{ ProductVariant : 款式有多种色码
    ProductVariant |o--o{ PriceQuote : 规格对应多店报价
    PriceQuote ||--o{ CouponEligibility : 按人核券
    User ||--o{ CouponEligibility : 用户资格
```

| 范式 | 用什么问题检查 | 设计选择 |
| --- | --- | --- |
| 1NF | 十个价格挤在同一格里，怎么单独作废一家？ | 每条店铺报价单独一行，金额按人民币整分存储 |
| 2NF | 只知道店铺报价，能判断我有没有券吗？ | 券资格由 `(quoteId, userId)` 共同决定，账号信息留在用户表 |
| 3NF | 每条报价都复制品牌和款名，改名会不会漏？ | 规格指向款式，品牌和款名只随款式维护，改一处即可 |

**保留的例外**　位置表的 `userId` 只依赖复合主键中的搭配 ID，保留它是为了让复合外键拒绝跨账号关联。未核实规格的报价也可先按款式归档。不能据此宣称整库严格满足第三范式。

[报价 ER 全图](design/database-design.md#2从商品池到可比较报价) · [函数依赖和冗余取舍](design/database-design.md#3第三范式如何检查) · [报价计算](../services/api-server/src/pricing/compare.ts#L28-L69)

## 06 契约

### 客户端点一次留用，究竟发送什么？

`POST /api/v1/purchase-candidates/{candidateId}/keep`　·　`keepCandidate`　·　UC-13

| 契约项 | 约定 |
| --- | --- |
| 请求 | 路径指定候选 ID。请求头带 `Authorization: Bearer …` 和 `Idempotency-Key`（UUID）。无需请求体 |
| 成功 | `200`，`data.candidate.state` 为 `kept`，`linkedWardrobeItemId` 与 `data.wardrobeItem.itemId` 相同 |
| 无权读取 | 候选不存在或属于其他账号均返回 `404`，避免泄露他人记录 |
| 结果未知 | 超时后用原键、原路径重试。新操作生成新键。冲突时根据 `409` 的错误码处理 |

**响应示例节选（data）**　C1 对应 `candidate_jacket`，W1 对应 `item_jacket`。

```json
{
  "candidate": {"candidateId": "candidate_jacket", "state": "kept", "linkedWardrobeItemId": "item_jacket"},
  "wardrobeItem": {"itemId": "item_jacket", "color": "黑色", "size": "M"}
}
```

[OpenAPI 留用定义](api/openapi.yaml#L680-L700) · [幂等键](api/openapi.yaml#L760-L765) · [响应示例](api/openapi.yaml#L3071-L3111) · [错误码](api/openapi.yaml#L90-L106)

## 07 事务

### 服务端怎样避免多出一件衣服？

| 内部调用 | 输入与结果 | 出错时怎么办 |
| --- | --- | --- |
| 接口层 → `Db.write` | 传入当前账号、操作、键、路径和内容。事务先锁该账号行，再查写入回执 | 已有同键同内容的回执就返回原结果。内容不同返回 `409 IDEMPOTENCY_KEY_REUSED` |
| 留用逻辑 → `ownedCandidate` | 用账号和 C1 查本人候选，要求状态为「已买待收」 | 新键重复留用时状态已变，返回 `409 CANDIDATE_STATE_CONFLICT`，客户端重读 |
| 留用逻辑 → 衣橱和候选 | 创建 W1，把 C1 改为已留用并关联 W1，返回两条记录 | 回执与业务数据一起提交。任一步明确失败则整笔回滚 |
| 搭配详情 → `storedSlot` | 按 O1 读原位置，合并当时的快照与今天的状态 | 退货后仍能看见原搭配，衣物标为已退货 |

**两道保障**　事务解决“只存了一半”，幂等键和回执解决“已经存好，但手机没收到响应”。

[内部接口定义](design/internal-interfaces.md) · [事务与回执](../services/api-server/src/db.ts#L31-L54) · [留用实现](../services/api-server/src/candidates/candidates.controller.ts#L109-L125)

## 08 验证

### 同一件夹克，四种结果怎么验？

| 操作 | 期望看到的结果 | 依据 |
| --- | --- | --- |
| 同键并发确认两次 | 两次返回相同衣物 ID，只新增一件 | [并发测试](../services/api-server/test/api.test.mjs#L202-L207) |
| 留用成功后换新键再点 | 返回状态冲突，原衣物不变 | [状态断言](../services/api-server/test/api.test.mjs#L208-L213) |
| 衣物已写入事务，候选更新明确失败 | 本次新增衣物回滚，仍为待收，原搭配保留 | [事务设计](design/internal-interfaces.md?plain=1#L25-L32) |
| 留用后登记退货 | 原四件仍可查看，退货的夹克不再参与推荐 | [退货与历史测试](../services/api-server/test/api.test.mjs#L214-L221) |

**回到开头**　提交成功，重试后仍只有一件。整笔回滚，本次没有新增衣物。网络断开只能说明客户端没收到结果，要用原键重试确认。

[本地联调记录](api/local-integration.md?plain=1#L65-L76) · [数据库异常复核](https://github.com/MXH814/DressWell/pull/123#issuecomment-7776301351) · [验收用例](design/internal-interfaces.md#review)

## 课堂备查

### 需求、设计与验证依据

| 问题 | 现场打开 | 回答要点 |
| --- | --- | --- |
| 从哪条需求推到这次写入？ | [用例与设计](design-traceability.md#v03-从购入到日常穿着) · [分析规约](requirements-analysis.md) · [追溯矩阵](requirements-traceability.md#uc-13) | FR-13 → UC-13 → 候选、单品和搭配位置 → `keepCandidate` → 重开原搭配核对四件、图片和规格。 |
| 为什么不实时抓取全网？ | [数据说明](../data/README.md) · [比价接口](api/openapi.yaml#L608-L625) | 商品池存历史来源，平台刊登和标准款分别建模。按规格、库存、核实时间和优惠资格过滤。两家同平台店铺只能算一个平台。 |
| 券如何影响排序？ | [比价验收样例](requirements-srs.md#uc-01-跨平台与降级验收) | 课程样例中 B 平台 169 元减 10 元为 159 元，A 平台 159 元加 8 元运费为 167 元。若改按无券价，A 的 167 元低于 B 的 169 元。 |
| 外部服务怎样交互？ | [客户端图片流程](client-design.md) · [上传契约](api/openapi.yaml#L253-L303) | 业务 API 校验身份与归属，手机拿签名地址直传私有存储，再通知 API 确认。业务令牌只发给同源 API。图片地址会过期，按资产 ID 续签。 |
| 如果要严格拆表？ | [范式分析原文](design/database-design.md?plain=1#L142-L157) | 位置表可经搭配查所有者，但要另设跨账号保护。已核实报价可经规格找款式，未核实记录另存。需要逐项约束的尺寸和标签拆为明细表。 |
| 什么已经测过？ | [隔离环境实测范围](api/local-integration.md?plain=1#L65-L77) · [客户端验收边界](client-design.md) | 已有本地契约测试和部分手机视口记录。第 8 屏列的是验收判据。不能将本地接口时间当作线上端到端时间，也不能将扩展提案当作已上线功能。 |

### 设计文档与评审

[架构与 ADR #106](https://github.com/MXH814/DressWell/pull/106) · [数据库与内部接口 #123](https://github.com/MXH814/DressWell/pull/123) · [OpenAPI #78](https://github.com/MXH814/DressWell/pull/78) · [服务端实现 #108](https://github.com/MXH814/DressWell/pull/108) · [客户端核对 #135](https://github.com/MXH814/DressWell/pull/135) · [分析规约与矩阵 #129](https://github.com/MXH814/DressWell/pull/129)

[衣橱 ER 源文件](../models/wardrobe-er.mmd?plain=1) · [报价 ER 源文件](../models/pricing-er.mmd?plain=1) · [Prisma 表结构](../services/api-server/prisma/schema.prisma) · [OpenAPI 3.1 全文](api/openapi.yaml)
