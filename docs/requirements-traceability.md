# 穿好需求追溯矩阵 v1.0

2026 年 12 月 24 日 · [需求分析规约 v1.0](requirements-analysis.md) · [按分析类反查用例](#按分析类反查用例)

本表沿用 SRS v1.0 的 21 条需求，整合 [#73 的模型复核](https://github.com/MXH814/DressWell/pull/73#pullrequestreview-6293584849)和 [#118 的设计复核](https://github.com/MXH814/DressWell/pull/118#pullrequestreview-6372718345)。[第六课设计追溯](design-traceability.md)按交付增量列出每个用例对应的页面、服务端职责、接口操作与预期结果。[第七课构件追溯](lesson-7-acceptance.md)将穿搭推荐、跨平台比价关联到详细设计和测试用例。

[v0.2 用户验收记录](v02-user-acceptance.md)按故事回查买前操作、报价维护与非功能测试。查价见 [UC-19 页面计时](v02-user-acceptance.md#uc-19-查价计时)，已保存搭配回读见 [UC-22 断网恢复](v02-user-acceptance.md#uc-22-断网恢复)。

本期共 21 个用例，其中 18 个功能用例、3 个非功能需求用例（性能、安全、可用性）。业务描述和 Given / When / Then 见[需求规格说明书](requirements-srs.md)，便于组内阅读的版本见[需求评审清单](第三周需求评审清单.md)。

表中的负责人在 GitHub 上负责需求确认及跟踪。此表记录需求预计交付的增量，开发、测试分工及迭代排期由组长依据团队分工协调。

本表的需求、用例、故事与交付增量已对照 [SRS v1.0 正式附件](https://github.com/MXH814/DressWell/releases/tag/v1.0) 核对。

主要分析类列对应[类图及用例映射](../models/class-diagram.md#用例对应)，其中 UC-07、UC-08 的 `OutfitSlot` 与 UC-02、UC-03、UC-11 的 `GarmentMeasurement` 见[图中互斥约束](../models/class-diagram.md#图中互斥约束)。

点击表中的用例编号可打开 v1.0 标签中的逐条验收条件。顺序图列可跳到图源中的具体场景，A/B/C 与[三张顺序图](../models/sequence-diagrams.md)中的阶段一致。候选转换链接到[状态图](../models/state-diagram.md)的对应场景。空项表示该类图稿没有独立场景。

| 用户故事 | 需求 | 用例 | 业务主题 | Issue | 需求负责人 | 交付增量 | 主要分析类 | 顺序图 | 候选状态图 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| US-01 | FR-01 | [UC-01](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L62) | <a id="uc-01"></a>指定规格跨平台比价与降级 | [#14](https://github.com/MXH814/DressWell/issues/14) | 胡知鱼（@Chloeee-fish） | v0.2 必做 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L42) | — |
| US-02 | FR-02 | [UC-02](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L63) | <a id="uc-02"></a>用旧衣对照尺码 | [#15](https://github.com/MXH814/DressWell/issues/15) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-03 | FR-03 | [UC-03](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L64) | <a id="uc-03"></a>识别无法比较的尺寸 | [#16](https://github.com/MXH814/DressWell/issues/16) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-04 | FR-04 | [UC-04](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L65) | <a id="uc-04"></a>登记衣物 | [#17](https://github.com/MXH814/DressWell/issues/17) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`WardrobeItem`、`ImageAsset` | — | — |
| US-05 | FR-05 | [UC-05](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L66) | <a id="uc-05"></a>排除不可穿衣物 | [#18](https://github.com/MXH814/DressWell/issues/18) | 胡知鱼（@Chloeee-fish） | v0.1 | `WardrobeItem`、`OutfitSlot` | [图 1 A/B](../models/try-on-sequence.mmd?plain=1#L27-L54) | — |
| US-06 | FR-06 | [UC-06](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L67) | <a id="uc-06"></a>保存待购候选 | [#19](https://github.com/MXH814/DressWell/issues/19) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`ImageAsset` | — | [建立待购](../models/state-diagram.mmd?plain=1#L10) |
| US-07 | FR-07 | [UC-07](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L68) | <a id="uc-07"></a>用已有衣物试搭 | [#20](https://github.com/MXH814/DressWell/issues/20) | 胡知鱼（@Chloeee-fish） | v0.2 | `PurchaseCandidate`、`Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 A–C](../models/try-on-sequence.mmd?plain=1#L27-L75) | — |
| US-08 | FR-08 | [UC-08](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L69) | <a id="uc-08"></a>只换指定单品 | [#21](https://github.com/MXH814/DressWell/issues/21) | 胡知鱼（@Chloeee-fish） | v0.1 | `Outfit`、`OutfitSlot`、`WardrobeItem` | [图 1 B](../models/try-on-sequence.mmd?plain=1#L55-L65) | — |
| US-09 | FR-09 | [UC-09](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L70) | <a id="uc-09"></a>按款号找同款 | [#22](https://github.com/MXH814/DressWell/issues/22) | 胡知鱼（@Chloeee-fish） | v0.2 | `Product`、`ProductVariant` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L27) | — |
| US-10 | FR-10 | [UC-10](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L71) | <a id="uc-10"></a>识别过期与待核实报价 | [#23](https://github.com/MXH814/DressWell/issues/23) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L28-L42) | — |
| US-11 | FR-11 | [UC-11](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L72) | <a id="uc-11"></a>提示实际试穿核对 | [#24](https://github.com/MXH814/DressWell/issues/24) | 胡知鱼（@Chloeee-fish） | v0.2 | `WardrobeItem`、`GarmentMeasurement`、`ProductVariant` | — | — |
| US-12 | FR-12 | [UC-12](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L73) | <a id="uc-12"></a>登记已买待收 | [#25](https://github.com/MXH814/DressWell/issues/25) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`Outfit` | [图 3 A](../models/keep-return-sequence.mmd?plain=1#L8-L12) | [待购 → 已买待收](../models/state-diagram.md#uc-12) |
| US-13 | FR-13 | [UC-13](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L74) | <a id="uc-13"></a>留用后复用原搭配 | [#26](https://github.com/MXH814/DressWell/issues/26) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit`、`OutfitSlot` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L14-L40) | [已买待收 → 已留用（含放弃和失败）](../models/state-diagram.md#uc-13) |
| US-14 | FR-14 | [UC-14](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L75) | <a id="uc-14"></a>记录退货并排除推荐 | [#27](https://github.com/MXH814/DressWell/issues/27) | 胡知鱼（@Chloeee-fish） | v0.3 | `PurchaseCandidate`、`WardrobeItem`、`Outfit` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L41-L50) / [图 3 C](../models/keep-return-sequence.mmd?plain=1#L53-L73) | [已买待收／已留用 → 已退货（含路径 B 失败）](../models/state-diagram.md#uc-14) |
| US-15 | FR-15 | [UC-15](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L76) | <a id="uc-15"></a>按场合及手填条件搭配 | [#28](https://github.com/MXH814/DressWell/issues/28) | 胡知鱼（@Chloeee-fish） | v0.1 | [`StylingRequest`](../models/class-diagram.mmd?plain=1#L30)、`WardrobeItem`、`Outfit` | [图 3 B](../models/keep-return-sequence.mmd?plain=1#L46-L49) / [图 3 C](../models/keep-return-sequence.mmd?plain=1#L64-L67)（仅退货后可穿筛选） | — |
| US-16 | FR-16 | [UC-16](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L77) | <a id="uc-16"></a>保存试穿反馈 | [#29](https://github.com/MXH814/DressWell/issues/29) | 胡知鱼（@Chloeee-fish） | v0.3 | `TryOnFeedback`、`Outfit`、`OutfitSlot` | [图 3 C](../models/keep-return-sequence.mmd?plain=1#L75-L81) | — |
| US-17 | FR-17 | [UC-17](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L78) | <a id="uc-17"></a>维护失效报价 | [#30](https://github.com/MXH814/DressWell/issues/30) | 胡知鱼（@Chloeee-fish） | v0.2 | `PriceQuote`、`QuoteStatusChange` | [图 2 B](../models/price-comparison-sequence.mmd?plain=1#L45-L64) | — |
| US-19 | NFR-01 | [UC-19](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L96) | <a id="uc-19"></a>核对查价响应时间 | [#31](https://github.com/MXH814/DressWell/issues/31) | 胡知鱼（@Chloeee-fish） | v0.2 | `ProductVariant`、`PriceQuote`、`ComparisonResult` | [图 2 A](../models/price-comparison-sequence.mmd?plain=1#L9-L43) | — |
| US-20 | NFR-02 | [UC-20](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L97) | <a id="uc-20"></a>保护私人衣物照片 | [#32](https://github.com/MXH814/DressWell/issues/32) | 胡知鱼（@Chloeee-fish） | v0.1 | `User`、`ImageAsset` | [图 1 鉴权](../models/try-on-sequence.mmd?plain=1#L20-L44) | — |
| US-21 | FR-19 | [UC-21](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L79) | <a id="uc-21"></a>访客查看公开示例 | [#33](https://github.com/MXH814/DressWell/issues/33) | 胡知鱼（@Chloeee-fish） | v0.1 | `PublicExample`、`User`、`ImageAsset` | [图 1 访客](../models/try-on-sequence.mmd?plain=1#L12-L19) | — |
| US-22 | NFR-03 | [UC-22](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L98) | <a id="uc-22"></a>中断后恢复已保存搭配 | [#35](https://github.com/MXH814/DressWell/issues/35) | 胡知鱼（@Chloeee-fish） | v0.2 | `Outfit`、`OutfitSlot`、`PurchaseCandidate` | [图 1 C](../models/try-on-sequence.mmd?plain=1#L77-L103) | — |

US-03 补充 US-02 缺少可比尺寸时的处理。US-18／FR-18／UC-18 为定时报价复核提醒，保留编号供后续验证，不计入本期基线。

## 图 3 核对范围

UC-12 对应阶段 A，登记已买待收后仍可打开原搭配。UC-13 对应阶段 B，留用成功时按原标识找回整套搭配，放弃或保存失败时保留待收。UC-14 对应阶段 B/C 的入橱前后两条退货路径，均保留历史并排除后续推荐。UC-16 对应阶段 C 的反馈保存和回看。

UC-15 在图 3 的两个入口只对应退货后的可穿筛选。该行的用例链接可核对 FR-15 的手填场合和条件、推荐理由及缺项提示，类链接可定位承载手填输入的 `StylingRequest`。

## 按分析类反查用例

类名链接到图源定义，用例链接返回上表对应行。下表按“主要分析类”列反查，跨用例的鉴权、图片读取等通用协作另见[类图](../models/class-diagram.md)。

| 分析类 | 对应基线用例 |
| --- | --- |
| [`User`](../models/class-diagram.mmd?plain=1#L4) | [UC-04](#uc-04)、[UC-20](#uc-20)、[UC-21](#uc-21) |
| [`WardrobeItem`](../models/class-diagram.mmd?plain=1#L7) | [UC-02](#uc-02)、[UC-03](#uc-03)、[UC-04](#uc-04)、[UC-05](#uc-05)、[UC-07](#uc-07)、[UC-08](#uc-08)、[UC-11](#uc-11)、[UC-13](#uc-13)、[UC-14](#uc-14)、[UC-15](#uc-15) |
| [`ImageAsset`](../models/class-diagram.mmd?plain=1#L12) | [UC-04](#uc-04)、[UC-06](#uc-06)、[UC-20](#uc-20)、[UC-21](#uc-21) |
| [`PurchaseCandidate`](../models/class-diagram.mmd?plain=1#L17) | [UC-06](#uc-06)、[UC-07](#uc-07)、[UC-12](#uc-12)、[UC-13](#uc-13)、[UC-14](#uc-14)、[UC-22](#uc-22) |
| [`Outfit`](../models/class-diagram.mmd?plain=1#L22) | [UC-07](#uc-07)、[UC-08](#uc-08)、[UC-12](#uc-12)、[UC-13](#uc-13)、[UC-14](#uc-14)、[UC-15](#uc-15)、[UC-16](#uc-16)、[UC-22](#uc-22) |
| [`OutfitSlot`](../models/class-diagram.mmd?plain=1#L26) | [UC-05](#uc-05)、[UC-07](#uc-07)、[UC-08](#uc-08)、[UC-13](#uc-13)、[UC-16](#uc-16)、[UC-22](#uc-22) |
| [`StylingRequest`](../models/class-diagram.mmd?plain=1#L30) | [UC-15](#uc-15) |
| [`TryOnFeedback`](../models/class-diagram.mmd?plain=1#L34) | [UC-16](#uc-16) |
| [`GarmentMeasurement`](../models/class-diagram.mmd?plain=1#L38) | [UC-02](#uc-02)、[UC-03](#uc-03)、[UC-11](#uc-11) |
| [`Product`](../models/class-diagram.mmd?plain=1#L44) | [UC-09](#uc-09) |
| [`ProductVariant`](../models/class-diagram.mmd?plain=1#L48) | [UC-01](#uc-01)、[UC-02](#uc-02)、[UC-03](#uc-03)、[UC-09](#uc-09)、[UC-11](#uc-11)、[UC-19](#uc-19) |
| [`PriceQuote`](../models/class-diagram.mmd?plain=1#L52) | [UC-01](#uc-01)、[UC-10](#uc-10)、[UC-17](#uc-17)、[UC-19](#uc-19) |
| [`ComparisonResult`](../models/class-diagram.mmd?plain=1#L64) | [UC-01](#uc-01)、[UC-10](#uc-10)、[UC-19](#uc-19) |
| [`QuoteStatusChange`](../models/class-diagram.mmd?plain=1#L68) | [UC-17](#uc-17) |
| [`PublicExample`](../models/class-diagram.mmd?plain=1#L73) | [UC-21](#uc-21) |
