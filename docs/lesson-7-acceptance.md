# 第七课 · 核心构件追溯与用户验收

[穿搭推荐](#穿搭推荐) · [跨平台比价](#跨平台比价) · [三轮用户验收](#三轮用户验收) · [复核记录](ai-usage-log.md#第七课需求追溯与用户验收)

2026 年 12 月 24 日，按 [SRS v1.0](requirements-srs.md) 核对了 [21 条需求及故事卡](requirements-traceability.md)和[三个里程碑](github-workflow.md#交付日期)。v1.0 是需求基线，v0.1 至 v0.3 是产品增量。下表给出验收条件，实际执行进度单列在各轮末尾。

12 月 25 日已按 [PR #169](https://github.com/MXH814/DressWell/pull/169) 修订稿 `38b7268` 复核两张表。详设链接固定到该提交，接口字段与[当前契约](api/openapi.yaml)逐项核对。

## 穿搭推荐

从[概要设计第 2 节](design/styling-search-pricing.md?plain=1#L39-L51)进入 [`suggestOutfit`](api/openapi.yaml#L407-L425)。[衣橱查询](../infra/aidap/client-api.sql#L421-L447)只选本人在用、可穿且尚未入选的衣物，[推荐函数](../supabase/functions/api-proxy/domain.ts#L342-L446)再选件。下表对应 [#166 推荐用例](https://github.com/MXH814/DressWell/blob/dd817d30bc886370d6eaadfc26575a64f783a850/docs/test-cases.md?plain=1#L5-L18)。

| 需求与用例 | 详细设计和测试编号 | 用户怎样判断结果 |
| --- | --- | --- |
| [FR-05 / UC-05](requirements-traceability.md#uc-05) | [3.1、4.1 可穿筛选与实物去重](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-styling.md?plain=1#L75-L97) · R01、R02 | 把唯一的裤子设为不可穿，另存一条待购裤，衣橱里没有连衣裙。原裤仍能编辑，日常推荐提示缺下装，两条裤子都不自动入选。 |
| [FR-15 / UC-15](requirements-traceability.md#uc-15) | [4.2–4.4 标签、选位与说明](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-styling.md?plain=1#L99-L128) · R01、R02、R05 | 给上衣标“通勤”、鞋标“需要步行”，不标“下雨”。填写这三项后生成搭配，能指出哪件满足哪项，雨天适用性仍待确认。连衣裙与上衣加裤子不同时出现。空衣橱提示缺项，不虚构衣物。 |
| [FR-15 / UC-15](requirements-traceability.md#uc-15) | [2.1 手填条件](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-styling.md?plain=1#L26-L33) · R06、R07 | 8 条各 60 字的条件可提交。第 9 条或单条 61 字时保留输入并提示修改。服务暂不可用时保留输入，取消可回到原方案，重试成功才更新理由。 |
| [FR-08 / UC-08](requirements-traceability.md#uc-08) | [4.3 局部替换](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-styling.md?plain=1#L110-L115) · R03、R04、R08 | 锁定裤子，只换鞋。换成唯一的备用鞋后，裤子的来源、标识、锁定值和照片 `assetId` 都不变。备用鞋不可穿或已退货时保留原鞋并提示。若响应换掉锁定裤子，拒绝这次预览，提示失败并保留原稿。 |
| [FR-07 / UC-07](requirements-traceability.md#uc-07)、[FR-13 / UC-13](requirements-traceability.md#uc-13)、[FR-14 / UC-14](requirements-traceability.md#uc-14) | [3.1 候选与衣物的关联](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-styling.md?plain=1#L75-L84) · [购后复用](design-traceability.md#v03-从购入到日常穿着) | 手选待购款可试搭。留用后原候选和新衣物只算一件，不能用自己替换自己。退货后旧搭配可回看，新推荐排除该件。完整流程见后两轮，筛选用例不能代替购后验收。 |

**预览和保存分开验。** 换鞋预览带完整草稿和 `replacePosition=shoes`。未锁定的目标位置没有备选时，返回 200 并保留原组合。按[返回契约](api/openapi.yaml#L1189-L1205)遍历 `missing` 数组，找到 `position` 等于 `replacePosition` 的项并显示其 `reason`。R04 换鞋核对 `shoes`，另测换下装核对 `bottom`。目标已锁定时应返回 `409 SLOT_LOCKED` 并提示先解锁。预览后重开已保存的搭配，原记录不变。用户明确修改已存搭配才调 [`updateOutfitSlot`](api/openapi.yaml#L476-L493)，版本冲突时重读。

## 跨平台比价

[概要设计第 3、4 节](design/styling-search-pricing.md?plain=1#L53-L81)将找款、选规格、核价分开。`getProduct` 确认黑色 M 码的 `variantId` 后，[`comparePrices`](api/openapi.yaml#L611-L625)按[同一时刻的报价快照](../supabase/functions/api-proxy/domain.ts#L160-L296)过滤和排序。下表对应 [#166 比价用例](https://github.com/MXH814/DressWell/blob/dd817d30bc886370d6eaadfc26575a64f783a850/docs/test-cases.md?plain=1#L20-L31)。

| 需求与用例 | 详细设计和测试编号 | 用户怎样判断结果 |
| --- | --- | --- |
| [FR-09 / UC-09](requirements-traceability.md#uc-09)、[FR-01 / UC-01](requirements-traceability.md#uc-01) | [2.1 规格输入](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L26-L31) · [款号查询](api/openapi.yaml#L558-L580)与 P01 | 款号无匹配时保留输入并提示。命中后选黑色 M。[A03](用户调研访谈纪要.md#a03) 两店均包邮，甲 159 减 10 得 149 元，排在乙 155 元前。灰色 139 元不参与。两店证据不能证明跨平台。 |
| [FR-01 / UC-01](requirements-traceability.md#uc-01) | [4.1 优惠判定](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L101-L112) · P02 | 独立模拟快照中，A 为 159 加 8 元运费，B 为 169 元包邮。B 的 10 元券可用时顺序为 B 159、A 167，明确不可用时为 A 167、B 169。两次都显示两个平台、各自来源链接及核验时间。选择不计券也按后者排序。 |
| [FR-10 / UC-10](requirements-traceability.md#uc-10)、[FR-01 / UC-01](requirements-traceability.md#uc-01) | [4.2 排除原因](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L114-L128) · P03、P05、P06 | 到期即失效，只有起售价则待核实。默认按可用券核算时，若非零券的使用资格与运费均未知，须同时列明两项，不能按零补齐。上述报价均退出排序，保留来源和已知信息。 |
| [FR-01 / UC-01](requirements-traceability.md#uc-01) | [4.3 平台计数与降级](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L130-L140) · P04、P05 | 仅同平台两家店有效时保留两条，平台数为 1，提示仅限平台内比较。全部错码、缺货或过期时平台数为 0，保留规格并说明原因。两者都不能显示跨平台成功。服务故障另提示重试。 |
| [FR-17 / UC-17](requirements-traceability.md#uc-17) | [4.4 作废与重试](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L142-L154) · P03 及维护回读 | 维护者按报价标识撤下链接已失效的最低价，用同一请求重试，只出现一条变更历史，可查原来源与原因。换回成员重新查价，原报价退出排序并重算平台数。维护者不能读写私人衣橱。 |

**P03 维护回读。** 按[详设 2.3 节](https://github.com/MXH814/DressWell/blob/38b72681b6b3a549b2b1491ccbf505daa49c67e1/docs/design/detailed-pricing.md?plain=1#L46-L61)与[报价维护契约](api/openapi.yaml#L626-L659)，用 `quote_maintainer` 身份按 `quoteId` 查询（GET）和作废（PATCH）。查询无需请求体或幂等键。作废须传 UUID 格式的 `Idempotency-Key` 和 `{"status":"invalid","reason":"商家链接失效"}`，原因限 1–300 个字符。两次成功响应都应含 [`data.quote` 与 `data.history`](api/openapi.yaml#L1536-L1559)。原键原内容重试不新增历史，同键改原因返回 409，普通成员调用维护接口返回 403。

[模拟验收快照](requirements-srs.md#uc-01-跨平台与降级验收)只用于验证规则，真实双平台取样另留证据。

## 三轮用户验收

按[测试计划稿](https://github.com/MXH814/DressWell/blob/107e4376981d55f83f049380bd4ca9ab198b7b65/docs/test-plan.md)逐项记录提交版本、角色、输入、页面结果和脱敏证据。每项对照下列预期给出通过、失败或待验证。失败时关联缺陷并用原数据复测。计时和权限沿用 [SRS v1.0 非功能条款](requirements-srs.md#非功能需求用例和验收标准)。

### v0.1 衣橱与第一套搭配

| [6 个用例](design-traceability.md#v01-衣橱与第一套搭配) | 操作和通过条件 |
| --- | --- |
| UC-04、UC-05 | 附图登记夹克，按 R01 重开衣橱并修改类别，详情与列表一致。把米白裙设为不可穿，再生成一套，裙子仍在衣橱但不在建议中。 |
| UC-15、UC-08 | 在同一会话填写“通勤、下雨、需要步行”，对照[推荐和换鞋](#穿搭推荐)讲出选衣理由和缺项。锁定裤子后先把备用鞋设为不可穿，再恢复可穿，各换一次，核对原裤、照片与手填条件。 |
| UC-21、[NFR-02 / UC-20](requirements-traceability.md#uc-20) | 访客打开公开示例，再直访私人衣橱、搭配和照片，只有公开示例可见。另用乙账号持甲的私图标识请求，乙拿不到照片，随后甲仍能查看。 |

[整合回归记录](https://github.com/MXH814/DressWell/blob/3627e2e544165890c76d74a5616f37f74ee87b4d/docs/verification.md?plain=1#L3-L44)显示，`main@9d0fad9` 的客户端测试已覆盖手填条件、换鞋时锁定照片、访客示例和会话失效清理。共享网关的公开示例可读，未登录访问衣橱返回 401。[12 月 25 日共享环境复验](https://github.com/MXH814/DressWell/issues/113#issuecomment-8059777738)已通过公开示例和双账号私图隔离检查。6 次跨账号请求均返回 404，原主人 4 次下载均与原图一致。托管页真机连续操作仍待验证。

### v0.2 买前搭配与比价

| [11 个用例](design-traceability.md#v02-买前搭配与比价) | 操作和通过条件 |
| --- | --- |
| UC-06、UC-07 | 存待购上衣的截图或链接，重开可查出处。选自有裤子和鞋试搭并保存，重开可区分三件来源，待购上衣未入橱。 |
| UC-02、UC-03、UC-11 | 旧夹克腋下平铺 57 cm，换算胸围 114 cm，与 L 码成衣胸围 114 cm 一致，肩袖待查。换成人体尺寸或口径未知时不报差值。另看[面试衬衫](design-traceability.md#uc-11-面试衬衫)，尺寸相符时仍单列透光性试穿提醒。 |
| UC-09、UC-01、UC-10、UC-17 | 从失效链接改用款号搜索，按[比价表](#跨平台比价)核对规格、到手价和被排除的低价。维护者撤价后，成员刷新并核实有效平台数从 2 降到 1、再到 0 时的提示。 |
| [NFR-01 / UC-19](requirements-traceability.md#uc-19) | 固定 100 条报价，含 98 条干扰项。预热一次，5 个同资格会话并发查 4 轮。20 次都须实际请求并只显示 B 159、A 167 元及各自来源。从点击到列表完整可见，至少 19 次不超过 2 秒，任一次错误或超过 10 秒即失败。 |
| [NFR-03 / UC-22](requirements-traceability.md#uc-22) | 同账号 10 套中选已确认保存的三件套。断网至少 10 秒，期间结束进程，无其他改写。联网重开，从点击已保存搭配到详情完整可见，独立 3 轮均须在 30 秒内找回唯一原记录，标识、待购规格、单品和状态一致。 |

两项计时均用下行 20 Mb/s、上行 5 Mb/s、往返 50±10 ms，[逐轮保留界面与计时证据](design-traceability.md#联调时需要保留的证据)。[12 月 31 日逐项验收记录](v02-user-acceptance.md)列出 11 条故事的证据与待验项。查价本地模拟计时 20 次均在 2 秒内，断网恢复已有分支联调数据，仍需核对完整服务链路和真机。

### v0.3 从购入到日常穿着

| [4 个用例](design-traceability.md#v03-从购入到日常穿着) | 操作和通过条件 |
| --- | --- |
| UC-12、UC-13 | 为已核实规格、带图且有四件套方案的候选登记待收，原方案可打开，衣橱未新增。取消留用或提交明确回滚时仍为待收。确认留用后只入橱一次，原图、款号、色码和整套均可找回。 |
| UC-14 | 分别从待收和已留用状态退货。前者不新增衣物，后者同步更新关联衣物。两条路径都能查到已退货状态，重新推荐均排除该件。 |
| UC-16 | 对牛仔裤与帆布鞋保存“裤脚蹭地”。重开能看到原文及涉及的两件单品，换鞋后旧反馈仍指向提交时的组合。 |

本轮待走查两条退货路径和反馈回读。另按[故事 #25](https://github.com/MXH814/DressWell/issues/25)观察用户下单后是否主动登记待收，单独记录能否理解状态、找回方案。按提示完成操作只能证明流程可用。
