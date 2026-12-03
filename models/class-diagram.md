# 穿好第 4 课分析类图

课堂互查稿。依据[软件需求规格说明书](../docs/requirements-srs.md)和[需求追溯矩阵 v0](../docs/requirements-traceability.md)。图中的类、关系和状态用于说明业务规则，数据库映射见文末。[下载 Mermaid 图源](class-diagram.mmd)。

```mermaid
classDiagram
    direction LR

    class User {
        +userId
    }
    class WardrobeItem {
        +itemId
        +category
        +wearability
    }
    class ImageAsset {
        +assetId
        +ownerUserId
        +visibility
    }
    class PurchaseCandidate {
        +candidateId
        +sourceUrl
        +state
    }
    class Outfit {
        +outfitId
        +savedAt
    }
    class OutfitSlot {
        +position
        +locked
    }
    class StylingRequest {
        +occasion
        +manualConditions
    }
    class TryOnFeedback {
        +feedbackId
        +text
    }
    class GarmentMeasurement {
        +dimension
        +value
        +unit
        +measurementBasis
    }
    class Product {
        +brand
        +styleCode
    }
    class ProductVariant {
        +colorCode
        +size
    }
    class PriceQuote {
        +quoteId
        +platform
        +shop
        +sourceUrl
        +stockStatus
        +listedPrice
        +discountConditions
        +shippingFee
        +verifiedAt
        +status
    }
    class ComparisonResult {
        +validPlatformCount
        +displayMode
    }
    class QuoteStatusChange {
        +reason
        +changedAt
        +newStatus
    }
    class PublicExample {
        +exampleId
        +publishedContent
    }

    User "1" --> "0..*" WardrobeItem : 管理
    User "1" --> "0..*" PurchaseCandidate : 收藏
    User "1" --> "0..*" Outfit : 保存
    User "0..1" --> "0..*" ImageAsset : 拥有
    WardrobeItem "0..*" --> "0..1" ImageAsset : 主图
    PurchaseCandidate "0..*" --> "0..1" ImageAsset : 截图
    PurchaseCandidate "0..1" --> "0..1" WardrobeItem : 留用后关联
    Outfit "1" *-- "1..*" OutfitSlot : 组成
    Outfit "1" *-- "0..*" TryOnFeedback : 留存
    Outfit "0..*" --> "0..1" StylingRequest : 场合与手填条件
    TryOnFeedback "0..*" --> "1..*" OutfitSlot : 涉及位置
    OutfitSlot "0..*" --> "0..1" WardrobeItem : 自有单品来源
    OutfitSlot "0..*" --> "0..1" PurchaseCandidate : 待购单品来源
    WardrobeItem "0..1" *-- "0..*" GarmentMeasurement : 旧衣实测
    PurchaseCandidate "0..*" --> "0..1" ProductVariant : 核实规格
    Product "1" *-- "0..*" ProductVariant : 颜色尺码
    ProductVariant "0..1" *-- "0..*" GarmentMeasurement : 规格尺寸
    ProductVariant "1" --> "0..*" PriceQuote : 同规格报价
    ComparisonResult "0..*" --> "1" ProductVariant : 比价规格
    ComparisonResult "0..*" --> "0..*" PriceQuote : 有效排序与异常说明
    PriceQuote "1" *-- "0..*" QuoteStatusChange : 状态历史

    note for OutfitSlot "{xor} 恰有一个来源\n自有衣物或待购候选"
    note for GarmentMeasurement "{xor} 恰有一个归属\n旧衣或商品规格"
```

## 图中互斥约束

- `OutfitSlot` 的两个 `0..1` 来源关联须恰好选一个，对应 UC-07、UC-08。已留用的候选可另行关联衣橱单品，原位置仍保存该候选引用。
- `GarmentMeasurement` 的两个 `0..1` 归属关联须恰好选一个，对应 UC-02、UC-03、UC-11。

## 业务规则

- 同一套搭配可以混用待购候选和自有衣物。换单品时保留已锁定的位置。反馈记录关联原搭配及对应位置，回看时保留当时涉及的单品信息。
- 收藏候选时可存来源链接、截图或两者，规格可以暂未核实。确认留用后，候选关联一件本人的衣橱单品并复用原图和已核实规格。原搭配继续使用同一个 `outfitId`，候选位置通过原 `candidateId` 找到留用后的单品。退货后仍可查看原记录，日常推荐只选当前可穿的衣橱单品。
- 尺寸对照先看成衣／人体等测量口径。可比时统一单位和测量形式，口径不明时说明缺项或不可比原因。透光性等实际穿着条件单独提示试穿。
- `PriceQuote` 保存报价来源、状态和核实依据。`ComparisonResult` 根据目标规格、库存、时效、用户的优惠资格和运费计算可核实到手价。按有效报价排序，按平台去重计数。同平台多店可作平台内比价，零条有效时显示原因。维护者只可更新报价状态，并保留变更历史。
- 私人图根据登录身份和资源归属授权，候选、衣橱、搭配及反馈限本人访问。访客查看独立发布的 `PublicExample`，其展示内容使用可公开的素材。

## 用例对应

| 用例 | 主要分析类 |
| --- | --- |
| UC-01、09、10、17、19 | `Product`、`ProductVariant`、`PriceQuote`、`ComparisonResult`、`QuoteStatusChange` |
| UC-02、03、11 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` |
| UC-04、05、06 | `User`、`WardrobeItem`、`PurchaseCandidate`、`ImageAsset` |
| UC-07、08、15、16、22 | `Outfit`、`OutfitSlot`、`StylingRequest`、`WardrobeItem`、`TryOnFeedback` |
| UC-12、13、14 | `PurchaseCandidate`、`WardrobeItem`、`Outfit`、`OutfitSlot` |
| UC-20、21 | `User`、`ImageAsset`、`PublicExample` |

## 顺序图对象与 AIDAP 参考映射

参考 [PR #42 的交互草稿](https://github.com/MXH814/DressWell/pull/42)和 [PR #40 的 AIDAP 基线 SQL](https://github.com/MXH814/DressWell/blob/4cdc22cdf303dbf97cfea2526b46dc4b246d28a9/infra/aidap/baseline-schema.sql)。PR #40 为待合并的实现参考。

| 顺序图对象 | 关联分析类和后端依据 |
| --- | --- |
| `AuthGuard`、`PrivateStorage` | `User.authUserId` 连接登录身份，`ImageAsset.ownerUserId` 指向业务用户 `User.id`。私有桶以登录身份限制对象访问，私有图片签发前核实资源归属。 |
| `WardrobeOutfitSvc` | AIDAP 有 `WardrobeItem` 和主图引用。`Outfit`、`OutfitSlot`、`TryOnFeedback` 与可穿状态是本次分析定义，逻辑持久化结构待概要设计落实。 |
| `CandidateLifecycleSvc` | `PurchaseCandidate` 是用户收藏及购买生命周期对象。基线 SQL 中 `CandidateItem` 属于查询 `CandidateSnapshot`，`SessionCartItem` 关联会话收藏；两张表可作为来源参考，用户收藏的留用与退货生命周期待设计。 |
| `PriceCompareSvc` | 可参考 `Product` 的平台、库存、价格和商品链接，以及 `ExternalSnapshot` 的外部响应。`ProductVariant`、`PriceQuote`、`QuoteStatusChange` 表达核实规格、报价及维护规则，完整持久化结构待设计。 |
