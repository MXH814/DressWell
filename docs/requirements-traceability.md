# 穿好需求追溯矩阵 v0

[第六课设计追溯](design-traceability.md)按交付增量列出每个用例对应的页面、服务端职责、接口操作与验收结果。

本期共 21 个用例，其中 18 个功能用例、3 个非功能需求用例（性能、安全、可用性）。业务描述和 Given / When / Then 见[需求规格说明书](requirements-srs.md)，便于组内阅读的版本见[需求评审清单](第三周需求评审清单.md)。

表中的负责人在 GitHub 上负责需求确认及跟踪。此表记录需求预计交付的增量，开发、测试分工及迭代排期由组长依据团队分工协调。

本表的需求、用例、故事与交付增量已对照 [SRS v1.0 正式附件](https://github.com/MXH814/DressWell/releases/tag/v1.0) 核对。

主要分析类列对应[类图及用例映射](../models/class-diagram.md#用例对应)，其中 UC-07、UC-08 的 `OutfitSlot` 与 UC-02、UC-03、UC-11 的 `GarmentMeasurement` 见[图中互斥约束](../models/class-diagram.md#图中互斥约束)。

点击表中的用例编号可打开 v1.0 标签中的逐条验收条件。顺序图列可跳到图源中的具体场景，A/B/C 与[三张顺序图](../models/sequence-diagrams.md)中的阶段一致。候选转换链接到[状态图](../models/state-diagram.md)的对应场景。空项表示该类图稿没有独立场景。

| 用户故事 | 需求 | 用例 | 业务主题 | Issue | 需求负责人 | 交付增量 | 主要分析类 | 顺序图 | 候选状态图 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US-01 | FR-01 | [UC-01](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L62) | 指定规格跨平台比价与降级 | [#14](https://github.com/MXH814/DressWell/issues/14) | 胡知鱼（@Chloeee-fish） | v0.2 必做 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L42) | — |
| US-02 | FR-02 | [UC-02](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L63) | 用旧衣对照尺码 | [#15](https://github.com/MXH814/DressWell/issues/15) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-03 | FR-03 | [UC-03](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L64) | 识别无法比较的尺寸 | [#16](https://github.com/MXH814/DressWell/issues/16) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-04 | FR-04 | [UC-04](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L65) | 登记衣物 | [#17](https://github.com/MXH814/DressWell/issues/17) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`WardrobeItem`、`ImageAsset` | — | — |
| US-05 | FR-05 | [UC-05](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L66) | 排除不可穿衣物 | [#18](https://github.com/MXH814/DressWell/issues/18) | 胡知鱼（@Chloeee-fish） | v0.1 | `WardrobeItem`、`OutfitSlot` | [图 1 A/B](../models/try-on-sequence.mmd?plain=1#L27-L54) | — |
| US-06 | FR-06 | [UC-06](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L67) | 保存待购候选 | [#19](https://github.com/MXH814/DressWell/issues/19) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`ImageAsset` | — | [建立待购](../models/state-diagram.mmd?plain=1#L10) |
| US-07 | FR-07 | [UC-07](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L68) | 用已有衣物试搭 | [#20](https://github.com/MXH814/DressWell/issues/20) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 A–C](../models/try-on-sequence.mmd?plain=1#L27-L75) | — |
| US-08 | FR-08 | [UC-08](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L69) | 只换指定单品 | [#21](https://github.com/MXH814/DressWell/issues/21) | 胡知鱼（@Chloeee-fish） | v0.1 | `Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 B](../models/try-on-sequence.mmd?plain=1#L55-L65) | — |
| US-09 | FR-09 | [UC-09](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L70) | 按款号找同款 | [#22](https://github.com/MXH814/DressWell/issues/22) | 胡知鱼（@Chloeee-fish） | v0.2 | `Product`、`ProductVariant` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L27) | — |
| US-10 | FR-10 | [UC-10](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L71) | 识别过期与待核实报价 | [#23](https://github.com/MXH814/DressWell/issues/23) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L28-L42) | — |
| US-11 | FR-11 | [UC-11](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L72) | 提示实际试穿核对 | [#24](https://github.com/MXH814/DressWell/issues/24) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-12 | FR-12 | [UC-12](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L73) | 登记已买待收 | [#25](https://github.com/MXH814/DressWell/issues/25) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`Outfit` | [图 3 A](../models/keep-return-sequence.mmd?plain=1#L8-L12) | [待购 → 已买待收](../models/state-diagram.md#uc-12) |
| US-13 | FR-13 | [UC-13](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L74) | 留用后复用原搭配 | [#26](https://github.com/MXH814/DressWell/issues/26) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit`、`OutfitSlot` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L14-L40) | [已买待收 → 已留用（含放弃和失败）](../models/state-diagram.md#uc-13) |
| US-14 | FR-14 | [UC-14](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L75) | 记录退货并排除推荐 | [#27](https://github.com/MXH814/DressWell/issues/27) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L41-L50) / [图 3 C](../models/keep-return-sequence.mmd?plain=1#L53-L73) | [已买待收／已留用 → 已退货（含路径 B 失败）](../models/state-diagram.md#uc-14) |
| US-15 | FR-15 | [UC-15](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L76) | 按场合及手填条件搭配 | [#28](https://github.com/MXH814/DressWell/issues/28) | 胡知鱼（@Chloeee-fish） | v0.1 | [`StylingRequest`](../models/class-diagram.mmd?plain=1#L30)、`WardrobeItem`、`Outfit` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L46-L49) / [图 3 C](../models/keep-return-sequence.mmd?plain=1#L64-L67)（仅退货后可穿筛选） | — |
| US-16 | FR-16 | [UC-16](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L77) | 保存试穿反馈 | [#29](https://github.com/MXH814/DressWell/issues/29) | 胡知鱼（@Chloeee-fish） | v0.3 | `TryOnFeedback`、`Outfit`、`OutfitSlot` | [图 3 C](../models/keep-return-sequence.mmd?plain=1#L75-L81) | — |
| US-17 | FR-17 | [UC-17](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L78) | 维护失效报价 | [#30](https://github.com/MXH814/DressWell/issues/30) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`QuoteStatusChange` | [图 2 B](../models/price-comparison-sequence.mmd?plain=1#L45-L64) | — |
| US-19 | NFR-01 | [UC-19](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L96) | 核对查价响应时间 | [#31](https://github.com/MXH814/DressWell/issues/31) | 胡知鱼（@Chloeee-fish） | v0.2 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L43) | — |
| US-20 | NFR-02 | [UC-20](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L97) | 保护私人衣物照片 | [#32](https://github.com/MXH814/DressWell/issues/32) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`ImageAsset` | [图 1 鉴权](../models/try-on-sequence.mmd?plain=1#L20-L44) | — |
| US-21 | FR-19 | [UC-21](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L79) | 访客查看公开示例 | [#33](https://github.com/MXH814/DressWell/issues/33) | 胡知鱼（@Chloeee-fish） | v0.1 | `PublicExample`、`User`、`ImageAsset` | [图 1 访客](../models/try-on-sequence.mmd?plain=1#L12-L19) | — |
| US-22 | NFR-03 | [UC-22](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L98) | 中断后恢复已保存搭配 | [#35](https://github.com/MXH814/DressWell/issues/35) | 胡知鱼（@Chloeee-fish） | v0.2 | `Outfit`、`OutfitSlot`、`PurchaseCandidate` | [图 1 C](../models/try-on-sequence.mmd?plain=1#L77-L103) | — |

US-03 补充 US-02 缺少可比尺寸时的处理。US-18／FR-18／UC-18 为定时报价复核提醒，保留编号供后续验证，不计入本期基线。

## 图 3 核对范围

UC-12 对应阶段 A，登记已买待收后仍可打开原搭配。UC-13 对应阶段 B，留用成功时按原标识找回整套搭配，放弃或保存失败时保留待收。UC-14 对应阶段 B/C 的入橱前后两条退货路径，均保留历史并排除后续推荐。UC-16 对应阶段 C 的反馈保存和回看。

UC-15 在图 3 的两个入口只对应退货后的可穿筛选。该行的用例链接可核对 FR-15 的手填场合和条件、推荐理由及缺项提示，类链接可定位承载手填输入的 `StylingRequest`。
