# 穿好需求追溯矩阵 v0

本期共 21 个用例，其中 18 个功能用例、3 个非功能需求用例（性能、安全、可用性）。业务描述和 Given / When / Then 见[需求规格说明书](requirements-srs.md)，便于组内阅读的版本见[需求评审清单](第三周需求评审清单.md)。

表中的负责人在 GitHub 上负责需求确认及跟踪。此表记录需求预计交付的增量，开发、测试分工及迭代排期由组长依据团队分工协调。

本表的需求、用例、故事与交付增量已对照 [SRS v1.0 正式附件](https://github.com/MXH814/DressWell/releases/tag/v1.0) 核对。

主要分析类列对应[类图及用例映射](../models/class-diagram.md#用例对应)，其中 UC-07、UC-08 的 `OutfitSlot` 与 UC-02、UC-03、UC-11 的 `GarmentMeasurement` 见[图中互斥约束](../models/class-diagram.md#图中互斥约束)。

顺序图与候选状态图的初次核对使用[顺序图 #42](https://github.com/MXH814/DressWell/blob/6faf4757993e72238b2ac05b964a4bf8dcb0e231/models/sequence-diagrams.md)和[状态图 #46](https://github.com/MXH814/DressWell/blob/42d09e1291a2c2146ef8f0cce24d1ce67cca355d/models/state-diagram.md#课堂互查)的固定提交。顺序图列的 A/B/C 对应图内阶段，空项表示该图稿无独立对应场景。图稿覆盖范围、待修订点及需求变更影响见[第四课核对记录](week4-requirements-review.md)。

| 用户故事 | 需求 | 用例 | 业务主题 | Issue | 需求负责人 | 交付增量 | 主要分析类 | 顺序图 | 候选状态图 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US-01 | FR-01 | UC-01 | 指定规格跨平台比价与降级 | [#14](https://github.com/MXH814/DressWell/issues/14) | 胡知鱼（@Chloeee-fish） | v0.2 必做 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd) | — |
| US-02 | FR-02 | UC-02 | 用旧衣对照尺码 | [#15](https://github.com/MXH814/DressWell/issues/15) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-03 | FR-03 | UC-03 | 识别无法比较的尺寸 | [#16](https://github.com/MXH814/DressWell/issues/16) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-04 | FR-04 | UC-04 | 登记衣物 | [#17](https://github.com/MXH814/DressWell/issues/17) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`WardrobeItem`、`ImageAsset` | — | — |
| US-05 | FR-05 | UC-05 | 排除不可穿衣物 | [#18](https://github.com/MXH814/DressWell/issues/18) | 胡知鱼（@Chloeee-fish） | v0.1 | `WardrobeItem`、`OutfitSlot` | [图 1 A/B](../models/try-on-sequence.mmd) | — |
| US-06 | FR-06 | UC-06 | 保存待购候选 | [#19](https://github.com/MXH814/DressWell/issues/19) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`ImageAsset` | — | 建立待购 |
| US-07 | FR-07 | UC-07 | 用已有衣物试搭 | [#20](https://github.com/MXH814/DressWell/issues/20) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 A–C](../models/try-on-sequence.mmd) | — |
| US-08 | FR-08 | UC-08 | 只换指定单品 | [#21](https://github.com/MXH814/DressWell/issues/21) | 胡知鱼（@Chloeee-fish） | v0.1 | `Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 B](../models/try-on-sequence.mmd) | — |
| US-09 | FR-09 | UC-09 | 按款号找同款 | [#22](https://github.com/MXH814/DressWell/issues/22) | 胡知鱼（@Chloeee-fish） | v0.2 | `Product`、`ProductVariant` | [图 2 A](../models/price-comparison-sequence.mmd) | — |
| US-10 | FR-10 | UC-10 | 识别过期与待核实报价 | [#23](https://github.com/MXH814/DressWell/issues/23) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd) | — |
| US-11 | FR-11 | UC-11 | 提示实际试穿核对 | [#24](https://github.com/MXH814/DressWell/issues/24) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-12 | FR-12 | UC-12 | 登记已买待收 | [#25](https://github.com/MXH814/DressWell/issues/25) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`Outfit` | [图 3 A](../models/keep-return-sequence.mmd) | [待购 → 已买待收](../models/state-diagram.md#uc-12) |
| US-13 | FR-13 | UC-13 | 留用后复用原搭配 | [#26](https://github.com/MXH814/DressWell/issues/26) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit`、`OutfitSlot` | [图 3 B](../models/keep-return-sequence.mmd) | [已买待收 → 已留用（含放弃和失败）](../models/state-diagram.md#uc-13) |
| US-14 | FR-14 | UC-14 | 记录退货并排除推荐 | [#27](https://github.com/MXH814/DressWell/issues/27) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit` | [图 3 B/C](../models/keep-return-sequence.mmd) | [已买待收／已留用 → 已退货（含路径 B 失败）](../models/state-diagram.md#uc-14) |
| US-15 | FR-15 | UC-15 | 按场合及手填条件搭配 | [#28](https://github.com/MXH814/DressWell/issues/28) | 胡知鱼（@Chloeee-fish） | v0.1 | `StylingRequest`、`WardrobeItem`、`Outfit` | [图 3 B/C](../models/keep-return-sequence.mmd)（仅退货后过滤） | — |
| US-16 | FR-16 | UC-16 | 保存试穿反馈 | [#29](https://github.com/MXH814/DressWell/issues/29) | 胡知鱼（@Chloeee-fish） | v0.3 | `TryOnFeedback`、`Outfit`、`OutfitSlot` | [图 3 C](../models/keep-return-sequence.mmd) | — |
| US-17 | FR-17 | UC-17 | 维护失效报价 | [#30](https://github.com/MXH814/DressWell/issues/30) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`QuoteStatusChange` | [图 2 B](../models/price-comparison-sequence.mmd) | — |
| US-19 | NFR-01 | UC-19 | 核对查价响应时间 | [#31](https://github.com/MXH814/DressWell/issues/31) | 胡知鱼（@Chloeee-fish） | v0.2 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd) | — |
| US-20 | NFR-02 | UC-20 | 保护私人衣物照片 | [#32](https://github.com/MXH814/DressWell/issues/32) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`ImageAsset` | [图 1 鉴权](../models/try-on-sequence.mmd) | — |
| US-21 | FR-19 | UC-21 | 访客查看公开示例 | [#33](https://github.com/MXH814/DressWell/issues/33) | 胡知鱼（@Chloeee-fish） | v0.1 | `PublicExample`、`User`、`ImageAsset` | [图 1 访客](../models/try-on-sequence.mmd) | — |
| US-22 | NFR-03 | UC-22 | 中断后恢复已保存搭配 | [#35](https://github.com/MXH814/DressWell/issues/35) | 胡知鱼（@Chloeee-fish） | v0.2 | `Outfit`、`OutfitSlot`、`PurchaseCandidate` | [图 1 C](../models/try-on-sequence.mmd) | — |

US-03 补充 US-02 缺少可比尺寸时的处理。US-18／FR-18／UC-18 为定时报价复核提醒，保留编号供后续验证，不计入本期基线。
