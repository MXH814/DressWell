# 穿好第 4 课待购候选状态图

课堂互查稿。状态主体是个人收藏的待购候选 `PurchaseCandidate`。依据 [SRS](../docs/requirements-srs.md) 的 UC-05、06、07、12～15，以及[需求追溯矩阵 v1.0](../docs/requirements-traceability.md)。[下载 Mermaid 图源](state-diagram.mmd)。

```mermaid
stateDiagram-v2
    direction LR
    state "待购" as SavedCandidate
    state "已买待收" as PendingDelivery
    state "已留用" as Kept
    state "已退货" as Returned
    state KeepResult <<choice>>
    state ReturnResult <<choice>>

    [*] --> SavedCandidate: 本人保存链接或截图（UC-06）
    SavedCandidate --> PendingDelivery: 本人标记已买待收（UC-12）
    PendingDelivery --> PendingDelivery: 放弃留用且未登记退货，保留原搭配（UC-13）
    PendingDelivery --> KeepResult: 确认留用（UC-13）
    KeepResult --> Kept: [提交成功] 完成入橱和关联
    KeepResult --> PendingDelivery: [保存失败] 回滚、保留原搭配并提示重试
    PendingDelivery --> Returned: 入橱前退货登记成功（UC-14 A）
    Kept --> ReturnResult: 入橱后登记退货（UC-14 B）
    ReturnResult --> Returned: [提交成功] 同步候选和衣物退货状态
    ReturnResult --> Kept: [保存失败] 回滚、保留原搭配并提示重试
```

| 状态 | 操作结果 | 可穿推荐 |
| --- | --- | --- |
| 待购 `saved_candidate` | 本人可查看候选来源，可把候选和自有衣物组合成购前搭配。 | 候选未入橱。 |
| 已买待收 `pending_delivery` | 原候选和原搭配可查看，等待使用者登记留用或退货。 | 候选未入橱。 |
| 已留用 `kept` | 候选关联本人的一件衣橱单品，复用原图片和已核实规格。原搭配、候选与位置的标识可继续使用。 | 关联单品当前为「可穿」时可推荐。 |
| 已退货 `returned` | 保留原候选和历史搭配。路径 A 没有入橱单品，路径 B 同时将已入橱单品设为「已退货」。 | 两条路径均排除。 |

## 状态与保存规则

- 上表状态名是分析模型的命名。`WardrobeItem.wearability` 使用「可穿」「不可穿」「已退货」描述衣橱单品的推荐资格。普通衣物可在可穿与不可穿之间调整，已退货的单品保留历史并排除在可穿推荐之外。AIDAP `WardrobeItem.status` 的默认值是 `active`，具体字段映射留待概要设计。
- 确认留用和入橱后退货各使用一次原子保存。留用写入候选状态、衣橱单品和两者的关联，入橱后退货同步写入候选和衣橱单品的退货状态。服务端在整笔提交后返回成功。任一写入失败时，整笔回滚并确认操作前的记录一致后返回失败，客户端收到失败结果后提示用户重试。
- 原候选 `candidateId` 和原搭配 `outfitId` 贯穿状态转换。只打开或保存搭配、查看反馈时，候选保持当前状态。UC-22 的断网重开可按原 `outfitId` 找回服务端已保存的搭配。

## 课堂互查

### UC-12

待购 → 已买待收。标记后仍能打开原购前搭配，候选尚未入橱，日常推荐里没有这件衣物。

### UC-13

- **确认留用并保存成功**　已买待收 → 已留用。核对入橱衣物、候选关联、原图片和已核实规格，重新打开同一个原搭配。
- **放弃留用且未登记退货**　保持已买待收。返回原详情，候选、未入橱资格和原搭配都保持原样。
- **确认留用保存失败**　保持已买待收。核对没有残留的新衣橱单品或关联，原搭配仍可打开。服务端确认回滚后返回失败，客户端提示「留用保存失败，可重试」。

### UC-14

- **路径 A**　已买待收 → 已退货。保留退货记录和历史搭配，衣橱中没有新增单品。
- **路径 B 保存成功**　已留用 → 已退货。候选与已入橱衣物均标为已退货，原搭配可回看，日常推荐排除该衣物。
- **路径 B 保存失败**　保持已留用。保持候选与原衣物的状态和关联，衣物仍按登记退货前的可穿状态参与推荐，原搭配仍可打开。服务端确认回滚后返回失败，客户端提示「退货登记失败，可重试」。
