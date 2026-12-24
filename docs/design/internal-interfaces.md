# 服务端内部接口与异常处理

[概要设计](../server-architecture.md) · [穿搭推荐详细设计](detailed-styling.md) · [跨平台比价详细设计](detailed-pricing.md) · [ADR 目录](../adr/README.md) · [数据库 ER 图与约束](database-design.md) · [客户端 OpenAPI](../api/openapi.yaml) · [复核用例](#review)

客户端只依赖 OpenAPI。下面说明一次请求进入服务端后，哪个模块负责查数据，哪个模块允许改状态，失败时调用方还能保留什么。前两节对照线上默认运行的 AIDAP Edge 原生实现（[`supabase/functions/api-proxy/`](../../supabase/functions/api-proxy/index.ts) + [`infra/aidap/client-api.sql`](../../infra/aidap/client-api.sql)）及同契约 NestJS 参考实现（[#108 服务端代码](https://github.com/MXH814/DressWell/tree/4d35a07f8dec0e5824335854b96bf37a992e97a7/services/api-server/src)）。第三节的顾问和搜款属于设计提案，不增加公开路由。

## 1　身份、图片与读操作

`Actor` 是服务端确认的账号和角色，`Tx` 是调用方传入的数据库事务，`?` 表示可选。下表省略异步返回的 Promise。业务模块返回数据，由 HTTP 层统一封装结果和 `requestId`。参数不合法返回 `400 VALIDATION_ERROR`，查不到或无权读取的本人资源统一返回 `404 RESOURCE_NOT_FOUND`，未预期的依赖故障返回 `503 SERVICE_UNAVAILABLE`。

| 调用方 → 接收方 | 输入 | 成功输出 | 异常或空结果及调用方处理 |
| --- | --- | --- | --- |
| 请求入口 → 身份 `identify` | 会话令牌 | `Actor`，含业务用户 ID 与角色 | `401 TOKEN_EXPIRED` 时续签，失效则重新登录。角色无权执行时返回 `403 FORBIDDEN`，停止后续查询。 |
| 响应层 → 图片 `signReferences` | 含图片引用的结果、`actor`、`strict` | 就地补充 `signedUrl` 与 `expiresAt`，保持 `assetId` | 无权访问或缺失时，严格读取报 404，非严格响应保留空地址。签名过期按原 ID 重签，不能据 URL 变化判断换件。 |
| 穿搭 → 个人物品 `resolveSlots` | `tx, userId, slots[]`，每项有位置、来源、锁定标志 | 本人的 `OutfitSlot[]`，补齐快照、可穿性和图片引用 | 来源不可见报 404。位置重复、类别不符或实物重复报 400。已退货或不可穿报 `409 ITEM_NOT_WEARABLE`，保留草稿并要求重选。 |
| 试搭入口 → 穿搭 `suggest` | `tx, userId, {occasion, manualConditions, slots?, replacePosition?}` | `{slots,reasons,missing}`，只读预览 | 换件必须给出完整草稿和原位置。已锁定报 `409 SLOT_LOCKED`。无替代时成功返回原组合及缺项，只允许改变指定位置。 |
| 尺寸对照 → 目录 `compareMeasurements` | 本人旧衣与目标规格的 `Measurement[]`，每项给部位、数值、单位、对象及测量方式 | 分项返回 `status, deltaCm, reason` 和两侧原值。可比时按商品减旧衣 | 单侧缺项为 `missing`，口径不兼容为 `incomparable`，两者差值均为空。保留其余可比项，试穿提示由上层单独生成。 |
| 比价入口 → 报价 `compareQuotes` | 同款报价行及当前用户有效券资格、`variantId, couponMode, evidenceMode, now` | `PriceComparison`，含有效与排除列表、核算时间和有效平台数 | 错规格、缺货、失效、过期或依据不足按原因排除。有效平台为 0 或 1 时分别返回 `no_valid_quotes` 或 `single_platform`。依赖不可用才提示重试，保留选中规格。 |
| 搭配详情 → 位置 `storedSlot` | 已存位置行及关联的衣物或候选现态 | 保存时的 `snapshot` 与当前 `availability`，候选另含 `candidateState` | 失去可穿资格仍返回历史位置。关联缺失不得伪造成新衣物，恢复时字段不全即判失败。 |

**比价的计算边界。** 先按规格找到款式，以同一读取快照和同一时间核对报价。正式模式只有证据为 `verified` 且通过全部条件的行能入选。用整数分计算标价减可用优惠再加运费，按到手价、报价 ID 排序，按平台去重计数。券资格未知时不能直接扣券，用户选择 `exclude_coupons` 后按无券价重算。同一平台两家店只能算一个平台。

## 2　状态变更与事务

有幂等约定的写入统一走 `Db.write({actor, operation, key, path, body}, work)`。先锁定当前账号行并核对角色，再按账号、操作与键查回执。相同路径和请求体重放原业务结果，冲突返回 `409 IDEMPOTENCY_KEY_REUSED`。首次执行把 `work(tx)` 的结果和回执一起提交。签名与模型调用留在事务外。

| 调用方 → 处理模块 | 输入与前置条件 | 提交后输出 | 失败时的可观察结果 |
| --- | --- | --- | --- |
| 搭配保存 → 位置与衣橱 | 本人、场合、手填条件、1–6 个位置、幂等键 | 保存 `Outfit` 与全部位置，返回同一 `outfitId`、版本和明细 | 校验失败或明确回滚时不产生半套搭配。响应丢失用原键、原内容重试。 |
| 位置编辑 → 穿搭 | `outfitId, position, version`，新来源或锁定标志 | 重新核实来源并返回版本递增后的整套详情 | 旧版本报 `409 OUTFIT_VERSION_CONFLICT`，重读后让用户决定。锁定位置未解锁时禁止替换。 |
| 收货 → 候选与衣橱 | `candidateId, key`，`ownedCandidate` 校验本人且 `pending_delivery` | 创建一件衣物，复用图片和规格，候选改 `kept` 并保存关联，返回 `{candidate,wardrobeItem}` | 新键再次留用报 `409 CANDIDATE_STATE_CONFLICT`。明确失败后仍待收，保留原搭配。 |
| 退货 → 候选与衣橱 | `candidateId, key`，本人待收或已留用 | 待收仅把候选改为 `returned`，返回衣物为空。已留用同步改衣物可穿性，返回双方结果 | 任一步明确失败都回滚。已留用时保留原关联与原可穿性。结果未知时只用原键重试。 |
| [报价维护](detailed-pricing.md) → 报价与历史 | `quote_maintainer` 查询和作废均需 `quoteId`。作废还需 UUID 格式的 `Idempotency-Key` 和 `{"status":"invalid","reason":"店铺已撤回该报价"}`，原因 1–300 字符 | 两者均返回 `QuoteMaintenance`（`quote`、`history`）。仅 `active → invalid` 时新增一条变更 | 已失效则读取原历史。普通成员无权限。写历史失败时状态变更也回滚。 |

## 3　顾问模块如何调用现有能力

[顾问场景](styling-search-pricing.md)里的五个名称是内部调用约定。已具备直接试搭和指定规格比价的实现依据，其余能力需独立评审。扩展的命中引用限定在本人、指定轮次、指定结果快照内。

| 顾问调用 | 输入 | 输出 | 无法完成时 |
| --- | --- | --- | --- |
| 穿搭 `suggest` | `actor, occasion, manualConditions[], slots[], replacePosition?` | 复用第 1 节的 `OutfitSuggestion` | 已锁定就停止。缺项且用户允许找款时才进入搜款。 |
| 搜款 `search` | `actor, category, constraints, assetId?, features?, cursor?` | `snapshotId, hits[], nextCursor?`，每项含 `hitId, source, productId?, evidence, unknowns` | 无结果返回空集合。快照失效请重新选择。依赖超时仍保留草稿和条件。 |
| 目录 `resolveVariant` | `actor`，`(snapshotId, hitId)` 或 `productId`，颜色、尺码、尺码体系 | 已核实的唯一 `variantId`，或待选项，或待核实原因 | 多个结果先让用户选择。相似款和证据不足的命中不能发起同规格比价。 |
| 报价 `compare` | `actor, variantId, couponMode` | 按当前账号查资格，再交 `compareQuotes` 返回 `PriceComparison` | 规格消失则重选。报价源暂不可用可重试，不能将故障解释为零有效平台。 |
| 穿搭 `previewWithHit` | `actor, snapshotId, hitId, slots[], position` | 临时预览和原组合引用，不落库 | 位置锁定、命中失效或分类不匹配则保留原组合。主动收藏拿到 `candidateId` 后才允许保存。 |

<a id="review"></a>

## 4　课堂复核用例

以下是复核步骤和预期，实测结果由评审与联调另行登记。用例编号对应 [SRS v1.0](../requirements-srs.md)。

| 用例 | 操作 | 通过条件 |
| --- | --- | --- |
| UC-11 面试衬衫 | 只传 `itemId` 与 `variantId`。对照含透光提醒、空数组、仅含其他提醒三组 `tryOnNotes`。 | 客户端保留或读回 `occasion`。尺寸与提示分开展示，透光提醒恰好一次，其他提醒保留。 |
| UC-22 恢复 | 原账号 10 套中选已确认保存的一套，含有已核实规格的候选和两件自有衣物。断网至少 10 秒并结束进程，无其他设备改写。按 SRS 网络条件重开，用同一初始数据独立做 3 轮。 | 从点「已保存搭配」到详情完整可见，每轮 ≤30 秒。摘要不能代替详情。原 ID 唯一、三件单品及状态一致。候选位置取当前 `candidateState`，有规格才返回保存时的 `snapshot.candidateSpec`，本例缺任一项即失败。 |
| UC-17 报价失效 | 作废最低报价，重复请求，再重放其原始核验清单。 | 作废历史仅一条。旧 ID 仍在排除区，原因含 `invalidated`。重新核实上架须使用新 ID。 |
| UC-13 重复入橱 | 对同一待收候选并发留用，分别验证同键重放与不同键竞争。 | 最多生成一件衣物。同键返回相同结果，不同键只有一次成功。原搭配仍指向同一候选。 |
| UC-14 退货回滚 | 在隔离库中让衣物更新成功后候选写入失败。另用待收候选直接退货。 | 前者整笔回滚，候选仍留用，衣物状态不变。后者只有候选已退货，无新衣物。 |

[UC-11 和 UC-22 的服务端核对记录](https://github.com/MXH814/DressWell/pull/118#issuecomment-7773683616) · [商品报价同步复审](https://github.com/MXH814/DressWell/pull/110#pullrequestreview-6363792823)
