# 穿好第 4 课待购候选状态图

课堂互查稿。状态主体是个人收藏的待购候选 `PurchaseCandidate`。依据 [SRS](../docs/requirements-srs.md) 的 UC-05、06、07、12～15，以及[需求追溯矩阵 v0](../docs/requirements-traceability.md)。

```mermaid
stateDiagram-v2
    direction LR
    state "待购" as SavedCandidate
    state "已买待收" as PendingDelivery
    state "已留用" as Kept
    state "已退货" as Returned

    [*] --> SavedCandidate: 本人保存链接或截图（UC-06）
    SavedCandidate --> PendingDelivery: 本人标记已买待收（UC-12）
    PendingDelivery --> Kept: 确认留用并完成入橱（UC-13）
    PendingDelivery --> Returned: 试穿后直接登记退货（UC-14 A）
    Kept --> Returned: 入橱后登记退货并停用对应衣物（UC-14 B）
```

| 状态 | 操作结果 | 可穿推荐 |
| --- | --- | --- |
| 待购 `saved_candidate` | 本人可查看候选来源，可把候选和自有衣物组合成购前搭配。 | 候选未入橱。 |
| 已买待收 `pending_delivery` | 原候选和原搭配可查看，等待使用者登记留用或退货。 | 候选未入橱。 |
| 已留用 `kept` | 候选关联本人的一件衣橱单品，复用原图片和已核实规格。原搭配、候选与位置的标识可继续使用。 | 关联单品当前为「可穿」时可推荐。 |
| 已退货 `returned` | 保留原候选和历史搭配。路径 A 没有入橱单品，路径 B 同时将已入橱单品设为「已退货」。 | 两条路径均排除。 |

## 需对齐的状态规则

- 上表状态名是分析模型的命名。`WardrobeItem.wearability` 使用「可穿」「不可穿」「已退货」描述衣橱单品的推荐资格。普通衣物可在可穿与不可穿之间调整；已退货的单品保留历史，排除在可穿推荐之外。AIDAP `WardrobeItem.status` 的默认值是 `active`，具体字段映射留待概要设计。
- 留用成功时，同时完成候选变为 `kept`、衣物入橱和原候选与入橱单品的关联。路径 B 成功时，同时更新候选和入橱单品。两处状态都成功保存后才返回成功，重复打开原搭配继续使用原 `outfitId`。
- 只打开或保存搭配、查看反馈、放弃留用但未登记退货，均保留候选原状态。UC-22 的断网重开属于搭配读取场景，服务端已保存的搭配应按原标识找回。

## 课堂互查

| 用例 | 核对点 |
| --- | --- |
| UC-12 | 标记已买待收后仍能打开买前搭配，日常推荐里没有这件候选。 |
| UC-13 | 确认留用后查看同一个搭配，核对原图片、已核实规格及整套单品。 |
| UC-14 A | 从已买待收直接退货，保留退货记录，衣橱中没有新增单品。 |
| UC-14 B | 留用入橱后退货，候选和入橱衣物的记录都反映退货，日常推荐排除该件。 |
