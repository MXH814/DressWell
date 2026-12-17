# 数据库设计与第三范式分析

[服务端概要](../server-architecture.md) · [内部接口](internal-interfaces.md) · [分析类图](../../models/class-diagram.md) · [需求追溯](../requirements-traceability.md)

**同一件夹克有三个标识。** 平台刊登记录说明数据从哪里来，商品规格决定能跟哪些报价比较，衣橱单品代表用户实际拥有的那一件。买前试搭先引用待购候选。收到货后只补上候选和衣物的关联，原搭配仍能按原编号打开。

本设计以 PostgreSQL 为例，按 [#108 的 Prisma 模型](https://github.com/MXH814/DressWell/blob/4d35a07f8dec0e5824335854b96bf37a992e97a7/services/api-server/prisma/schema.prisma)和[增量迁移 SQL](https://github.com/MXH814/DressWell/blob/4d35a07f8dec0e5824335854b96bf37a992e97a7/services/api-server/prisma/migrations/20261212000000_client_api/migration.sql)核对。两图共用 `User` 和 `PurchaseCandidate`，只画核心字段。图中的 PK、FK、UK 分别表示主键、外键和唯一键，圆圈表示可选，竖线表示一个，分叉表示多个。表中 `?` 表示可空，未写目标列的外键均指向 `id`。本页描述目标库结构，云端实际版本以部署记录为准。

## 1　保存搭配、收货与退货

[衣橱与搭配 ER 图源文件](../../models/wardrobe-er.mmd?plain=1) · UC-06、07、08、12–16、22

```mermaid
erDiagram
    direction TB
    User ||--o{ Outfit : 保存
    User ||--o{ WardrobeItem : 拥有
    User ||--o{ PurchaseCandidate : 收藏
    Outfit ||--o{ OutfitSlot : 包含
    Outfit ||--o{ TryOnFeedback : 收集
    WardrobeItem |o--o{ OutfitSlot : 自有来源
    PurchaseCandidate |o--o{ OutfitSlot : 候选来源
    PurchaseCandidate |o--o| WardrobeItem : 留用关联
    User {
        text id PK
        text authUserId UK
    }
    Outfit {
        text id PK
        text userId FK
        int version
    }
    OutfitSlot {
        text outfitId PK,FK
        text position PK
        text userId FK
        text itemId FK "与候选二选一"
        text candidateId FK
        jsonb snapshot
    }
    PurchaseCandidate {
        text id PK
        text userId FK
        text variantId FK "可空"
        text linkedWardrobeItemId FK
        text state
    }
    WardrobeItem {
        text id PK
        text userId FK
        text wearability
    }
    TryOnFeedback {
        text id PK
        text outfitId FK
        int outfitVersion
    }
```

| 表与主键 | 外键、候选键和约束 | 业务含义 |
| --- | --- | --- |
| `User(id)` | `authUserId` 唯一，`email?` 非空时唯一 | 业务账号与登录身份分开。`role` 限定为成员或报价维护员。 |
| `ImageAsset(id)` | `ownerUserId? → User` | 用户可有多张图。业务层在引用私图前校验所有者和上传状态。图片存对象存储，库内保留对象键。 |
| `WardrobeItem(id)` | `userId → User`，`primaryAssetId? → ImageAsset` | 用户可有多件衣物。仅 `active` 且 `wearable` 参与日常推荐。 |
| `PurchaseCandidate(id)` | `userId → User`，`screenshotAssetId? → ImageAsset`，`variantId? → ProductVariant`，`(userId, linkedWardrobeItemId?) → WardrobeItem(userId, id)`，最后一组列联合唯一 | 链接、截图至少有一项。留用前可以没有衣物。留用后一个候选至多关联一件本人衣物，反向也至多一个。 |
| `Outfit(id)` | `userId → User` | 一人多套搭配。`version` 在编辑时递增，读取历史搭配沿用 `id`。 |
| `OutfitSlot(outfitId, position)` | `(userId, outfitId) → Outfit(userId, id)`。`(userId, itemId?)` 和 `(userId, candidateId?)` 分别引用本人衣物和候选的 `(userId, id)` | 同一位置只出现一次。两个来源恰有一个非空。搭配与衣物、搭配与候选均借位置表形成多对多关系。 |
| `TryOnFeedback(id)` | `outfitId → Outfit` | 一套搭配可多次反馈。`outfitVersion` 和 `items` 记录反馈当时的版本与单品，编辑后仍能解释原话。 |
| `WriteReceipt(userId, operation, key)` | `userId → User` | 每人每操作独立记录幂等键、请求指纹与结果。业务写入和回执共同提交。 |

**数据库与服务各守一层。** `Outfit`、`WardrobeItem`、`PurchaseCandidate` 额外声明 `UNIQUE(userId,id)`，使复合外键能拒绝跨账号关联。`slot_source` 用 `num_nonnulls(itemId,candidateId)=1` 约束二选一。外键允许父表暂时没有位置，保存接口要求 1–6 个位置，服务在同一事务写入并校验同一实物不能重复。`OutfitSlot.assetId` 仅为快照引用，未声明图片外键。

**用 O1 的外套位置复核。** 买前记录 `O1 → C1`。留用成功后增加 `C1 → W1`，位置仍指 C1。退货后保留这条链，W1 退出可穿推荐。候选在 `saved_candidate` 或 `pending_delivery` 时关联必须为空，`kept` 时必须非空。`returned` 可空也可非空，分别对应入橱前、后退货。删除搭配会级联删除位置和反馈，仍被历史位置引用的单品与候选受外键限制。

## 2　从商品池到可比较报价

[规格与报价 ER 图源文件](../../models/pricing-er.mmd?plain=1) · UC-01、02、03、09、10、11、17、19

```mermaid
erDiagram
    direction TB
    CatalogProduct ||--o{ ProductVariant : 定义
    CatalogProduct ||--o{ PriceQuote : 归属
    ProductVariant |o--o{ PriceQuote : 核实规格
    ProductVariant |o--o{ PurchaseCandidate : 关联
    PriceQuote ||--o{ CouponEligibility : 按人核验
    User ||--o{ CouponEligibility : 持有
    PriceQuote ||--o| QuoteStatusChange : 作废一次
    User ||--o{ QuoteStatusChange : 执行
    CatalogProduct {
        text id PK
        text styleCode
        text brand
    }
    ProductVariant {
        text id PK
        text productId FK
        text color
        text size
    }
    PurchaseCandidate {
        text id PK
        text variantId FK
    }
    PriceQuote {
        text id PK
        text productId FK
        text variantId FK "可空"
        text platform
        text status
        timestamptz validUntil
    }
    User {
        text id PK
        text role
    }
    CouponEligibility {
        text quoteId PK,FK
        text userId PK,FK
        boolean eligible
        timestamptz validUntil
    }
    QuoteStatusChange {
        text id PK
        text quoteId FK,UK
        text userId FK
        text reason
    }
```

| 表与主键 | 外键、候选键和约束 | 业务含义 |
| --- | --- | --- |
| `ProductImportBatch(id)`、`Product(id)` | `Product.importBatchId? → ProductImportBatch`，`UNIQUE(platform, externalId)` | 一批多条刊登。外部编号可空，缺失时不能依赖该唯一索引去重。保留原始金额文本、链接、入库时间和来源。 |
| `CatalogProduct(id)` | `(styleCode, brand)` 为普通索引 | 对应分析类图的商品款式。按款号可能查到多个结果，先选款再选规格。 |
| `ProductVariant(id)` | `productId → CatalogProduct`，`UNIQUE(productId, color, size)`，`UNIQUE(productId, id)` | 一款多规格。黑色 M 与黑色 L 分开。尺码体系不清时不能强行合并。 |
| `PriceQuote(id)` | `productId → CatalogProduct`，`(productId, variantId?) → ProductVariant(productId, id)` | 一款多条报价，同一规格可有多个店铺。缺少规格的历史报价可保留，不能参与有效排序。 |
| `CouponEligibility(quoteId, userId)` | `quoteId → PriceQuote`，`userId → User` | 用户与报价多对多。记录此人的资格和截止时间。删除对应用户或报价时级联清理。 |
| `QuoteStatusChange(id)` | `quoteId → PriceQuote` 且唯一，`userId → User` | 每条报价至多一次作废，记录维护人、原因和时间。存在历史记录时限制删除被引用的报价和维护人。 |

**两个容易误读的关系。** 采集表 `Product` 与标准款 `CatalogProduct` 之间没有直接外键。核实来源、款式和色码后才可生成相应报价。`ListingVariant` 是后续映射提案。尺寸分析类当前落在衣物与规格各自的 `measurements` 中，比价结果按请求计算，不重复保存一张“最低价表”。

## 3　第三范式如何检查

假设把款式、色码、店铺报价和用户券资格放进一张表。同一款增加十家店，改一次标题就得同步多行。把某个用户的券写在报价里，还会改变其他人看到的价格。下面从这些会出错的更新反推拆表依据。

| 检查 | 主要函数依赖 | 设计结论 |
| --- | --- | --- |
| 第一范式（1NF） | 一行对应一个规格、一条报价或一个搭配位置 | 多店铺、多位置分别落行。金额字段逐项用人民币整分存储。JSON、数组作为整值读写的边界见下文。 |
| 第二范式（2NF） | `(quoteId,userId) → eligible, validUntil`。`(userId,operation,key) → fingerprint, result` | 券资格依赖整对键，账号信息留在用户表，报价自身的有效期留在报价表。幂等键离开账号或操作也无法确定结果。 |
| 第三范式（3NF） | `variantId → productId → brand, styleCode, title`。`quoteId → 维护记录` 在作废后成立 | 品牌、款号和标题依赖款式，颜色和尺码依赖规格。报价按自身标识保存价格条件。作废人信息按用户 ID 读取，作废原因只记在变更表。 |

对每个非平凡函数依赖 `X → A`，第三范式要求 X 是超键或 A 是主属性。按上述业务依赖，款式、规格、资格、作废记录的核心关系可按 3NF 组织。物理模型还保留以下有明确代价的例外。

1. **位置上的所有者。** `(outfitId,position) → userId` 中，`outfitId` 单独就能决定 `userId`。该字段对复合主键存在部分依赖。严格分解可从位置表移除它，经搭配查所有者。当前保留此列，以上述三组复合外键保证账号一致，避免只靠服务层检查。
2. **报价上的款式。** 已核实子集中存在 `quoteId → variantId → productId`。保留 `productId` 允许未映射报价按款式归档，并用复合外键防止同一行跨款。严格分解时可以分开存储含规格的报价和仅有款式的待核实报价。
3. **快照和集合。** 保存时的色码与今天的规格是两个时点的事实。`OutfitSlot.snapshot` 随保存或明确换件写入，读取时只补当前状态。`measurements`、`items` 和标签含集合，若按内部元素逐项考察，不能据此宣称整库严格满足 1NF 或 3NF。若需逐项更新、跨记录统计或加外键，再拆成尺寸明细、反馈位置和标签关联表。

## 4　复核入口

[内部调用与异常用例](internal-interfaces.md#review)给出输入和预期结果。检查时可先让同一候选重复留用，再让退货在第二次写入时失败，最后作废最低报价并重放原清单。分别检查衣物条数、候选与衣物状态、作废历史和排序。异常注入仅使用隔离数据。
