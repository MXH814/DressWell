# 第六课需求与概要设计追溯

[需求与模型矩阵](requirements-traceability.md)记录故事、负责人和模型。下表按验收增量排列，点击用例可看 SRS v1.0 的原始验收条件，点击操作名可看本次评审的接口定义。页面列描述用户操作和服务端职责，实际交付以联调记录为准。第七课可从[穿搭推荐](lesson-7-acceptance.md#穿搭推荐)和[跨平台比价](lesson-7-acceptance.md#跨平台比价)反查需求、详细设计和验收条件。

[客户端设计](client-design.md)、[API 契约](api/openapi.yaml)和[服务端设计](server-architecture.md)均已合入。12 月 16 日评审采用 [#78 的 OpenAPI 0.1.0-draft.2](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L1-L11) 和 [#106 的服务端模块划分](https://github.com/MXH814/DressWell/blob/ca440cadb6a42daf138e7bb1a28ec1b37658cfdf/docs/server-architecture.md#L118-L133)，链接固定到当时核对的提交。表中列出契约 `x-uc` 对应的 30 个业务操作。同一行可包含读取、编辑等不同分支。另有 5 个通用身份操作，分别用于注册、登录、续签、退出及读取本人信息，见[会话接口](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L167-L240)。

## v0.1 衣橱与第一套搭配

| 基线用例 | 用户操作 → 服务端职责 | 契约操作 | 验收时看什么 |
| --- | --- | --- | --- |
| [UC-21](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L79) | 公开示例 → 公开资源 | [`listPublicExamples`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L243) | 访客可打开公开示例。直接访问私人衣橱、搭配或照片时，响应中不能出现私人内容。 |
| [UC-04](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L65) | 个人衣橱 → 图片与个人物品 | [`createImageUpload`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L256)、[`completeImageUpload`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L277)、[`listWardrobeItems`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L307)、[`createWardrobeItem`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L334)、[`getWardrobeItem`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L353)、[`updateWardrobeItem`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L364) | 附图时先申请地址、直传并确认，再用已确认的图片标识登记。回读同一件夹克，修改类别后列表与详情一致。 |
| [UC-20](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L97) | 衣物照片 → 身份与私有图片 | [`createImageUpload`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L256)、[`completeImageUpload`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L277)、[`signImageReads`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L292)、[`createWardrobeItem`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L334) | 乙持有甲的图片标识时拿不到内容。混合本人和他人标识申请读地址，按契约整批返回 404。甲可正常查看原图。 |
| [UC-05](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L66) | 衣橱与试搭间 → 个人物品、穿搭 | [`listWardrobeItems`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L307)、[`updateWardrobeItem`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L364)、[`suggestOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L407) | 把米白裙标为不可穿，衣橱里仍能管理，重新生成的建议里须排除它。 |
| [UC-15](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L76) | 试搭间 → 穿搭 | [`suggestOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L407)、[`saveOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L441) | 填写通勤、下雨、需要步行。核对可穿单品、理由和缺项。换鞋时沿用原条件，用户决定保存后才写入整套。 |
| [UC-08](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L69) | 试搭间 → 穿搭 | [`suggestOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L407)、[`updateOutfitSlot`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L476) | 换鞋预览保留其他位置、来源、锁定值和图片标识。无替代时保留原鞋并提示原因。显式修改已存搭配才提交版本，冲突后重读。 |

## v0.2 买前搭配与比价

| 基线用例 | 用户操作 → 服务端职责 | 契约操作 | 验收时看什么 |
| --- | --- | --- | --- |
| [UC-06](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L67) | 待购夹克 → 个人物品 | [`listCandidates`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L495)、[`createCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L513)、[`getCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L532)、[`updateCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L543) | 用链接或截图保存后，从候选列表打开详情能找回出处。候选尚未入橱。 |
| [UC-09](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L70) | 按款号查询 → 商品目录、比价 | [`findProductsByStyleCode`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L558)、[`getProduct`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L583)、[`comparePrices`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L611) | 无结果时保留款号并提示。命中后选定颜色、尺码，取对应规格标识再查价。 |
| [UC-02](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L63) | 尺码对照 → 个人物品、目录 | [`getWardrobeMeasurements`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L381)、[`putWardrobeMeasurements`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L392)、[`compareSizes`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L596) | 旧夹克腋下平铺宽 57 cm，换算成胸围 114 cm，与 L 码成衣胸围差 0 cm。展示换算和待核对的肩宽、袖长。 |
| [UC-03](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L64) | 尺码对照 → 个人物品、目录 | [`getWardrobeMeasurements`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L381)、[`putWardrobeMeasurements`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L392)、[`compareSizes`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L596) | 商品只有人体胸围或口径未知时，标明缺项或不可比的原因，差值为空，暂停该项建议。 |
| [UC-11](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L72) | 面试搭配 → 尺寸对照 | [`compareSizes`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L596) | 衬衫尺寸相符、透光性未知时，分别展示尺寸结果和试穿提醒。见[面试衬衫的验收场景](#uc-11-面试衬衫)。 |
| [UC-07](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L68) | 购前试搭 → 个人物品、穿搭 | [`listOutfits`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L426)、[`saveOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L441)、[`getOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L460)、[`updateCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L543) | 待购上衣与自有裤子、鞋组成一套。确认保存后按原搭配标识打开，核对三件来源，区分候选和自有衣物。 |
| [UC-22](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L98) | 已保存搭配 → 穿搭 | [`listOutfits`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L426)、[`saveOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L441)、[`getOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L460) | 列表只返回摘要。打开详情核对原标识、待购规格、全部单品及状态，计时包括打开详情的时间。 |
| [UC-01](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L62) | 同款比价 → 目录、比价 | [`getProduct`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L583)、[`comparePrices`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L611) | 同款同色同码，核对平台数、到手价顺序、来源和核实时间。优惠资格或运费未知的单列，补齐后再判断。 |
| [UC-10](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L71) | 报价明细 → 比价 | [`comparePrices`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L611) | 历史活动过期显示已失效，只有起售价显示待核实。说明各自的排除原因，两者均退出有效排序。 |
| [UC-17](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L78) | 报价维护 → 比价 | [`getQuoteForMaintenance`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L631)、[`invalidateQuote`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L646) | 报价维护者撤下失效报价后重读来源与变更历史。换成员账号查价，确认该报价退出排序。维护者无权读写私人衣橱。 |
| [UC-19](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L96) | 查询结果页 → 比价 | [`comparePrices`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L611) | 计时从点击查询到正确列表及各自来源完整可见。检查每次请求、结果和耗时，详见下方计时条件。 |

## v0.3 从购入到日常穿着

| 基线用例 | 用户操作 → 服务端职责 | 契约操作 | 验收时看什么 |
| --- | --- | --- | --- |
| [UC-12](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L73) | 待购清单 → 个人物品 | [`listCandidates`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L495)、[`getCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L532)、[`markCandidatePurchased`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L666) | 登记后显示已买待收，原方案可打开，衣橱可穿列表中还没有这件夹克。 |
| [UC-13](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L74) | 收货与原搭配 → 个人物品、穿搭 | [`getOutfit`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L460)、[`getCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L532)、[`keepCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L685) | 留用成功只入橱一次。重新打开原四件搭配，原图与已核实的款号、色码可找回。取消或明确回滚后仍为待收。 |
| [UC-14](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L75) | 退货登记 → 个人物品 | [`getCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L532)、[`returnCandidate`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L706) | 待收时退货只改候选。入橱后退货同步标记关联衣物。两条路径都保留历史，重新推荐时排除该件。 |
| [UC-16](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L77) | 搭配详情 → 穿搭 | [`listOutfitFeedback`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L725)、[`createOutfitFeedback`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L739) | 对牛仔裤和帆布鞋记录“裤脚蹭地”。回看时核对反馈原文、提交时的搭配版本及涉及的单品快照。 |

## 跨模块评审

**预览和保存如何区分？** 在[客户端换鞋流程](client-design.md#换鞋时保留原组合)中，预览成功只改变当前草稿。锁定项的签名地址可续期，核对同一图片应比较 `assetId`。分别用访客、成员和报价维护者核对公开示例、私有照片和报价维护权限，尤其要检查切换账号后旧草稿是否清空。[身份与网关决策 ADR 03](https://github.com/MXH814/DressWell/blob/ca440cadb6a42daf138e7bb1a28ec1b37658cfdf/docs/design/server-decisions.md#L77)

**同一平台两家店算几家？** 按有效报价的 `platform` 去重。A03 的 149 元、155 元可核对两家店，灰色 139 元不能混入黑色 M 码。另用标明模拟的双平台快照，B 为 169 − 10 = 159 元，A 为 159 + 8 = 167 元。去掉 B 后，即使 A 有两家店也只显示单平台。再去掉 A 的有效报价，显示暂无有效报价并说明原因。采集快照须经规格和报价核实才能计入。[降级条件](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L81-L90) · [报价证据决策 ADR 02](https://github.com/MXH814/DressWell/blob/ca440cadb6a42daf138e7bb1a28ec1b37658cfdf/docs/design/server-decisions.md#L60)

**原搭配如何跨越留用和退货？** 买前保存搭配 O1，外套位置引用候选 C1。留用时将 C1、衣物 W1 和两者的关联一起提交。打开 O1，原位置仍引用 C1，当前可穿性由 W1 决定。入橱后退货若明确回滚，C1 仍为已留用，W1 维持原状态。若提交后断网、结果未知，按原请求体和幂等键重试，再核对只产生一件衣物。[收货设计](https://github.com/MXH814/DressWell/blob/ca440cadb6a42daf138e7bb1a28ec1b37658cfdf/docs/server-architecture.md#L109-L116) · [重试规则](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L58-L65)

## 联调时需要保留的证据

两项计时均按下行 20 Mb/s、上行 5 Mb/s、往返时延 50±10 ms 执行。记录每轮界面结果和用时，保留脱敏的请求标识。服务端耗时只用于排查。[非功能验收原文](https://github.com/MXH814/DressWell/blob/v1.0/docs/requirements-srs.md?plain=1#L96-L98)

- **UC-19 查价。** 固定 100 条报价，其中 2 条为黑色 M 码的有效报价，其余 98 条包含低价错规格、缺货和失效项。预热一次，5 个同优惠资格的登录会话并发，每轮全部结束再开始下一轮，共 4 轮。每次发起 API 请求，20 次的有效列表均只显示 B 159 元、A 167 元及正确来源，至少 19 次在 2 秒内。任一次错误或超过 10 秒即失败。
- **UC-22 恢复。** 同账号预置 10 套，记下已确认保存的目标搭配及一件待购款、两件自有单品。断网至少 10 秒，期间结束进程，无其他设备改写。恢复网络后用原账号重开，从点击“已保存搭配”开始计时。相同初始数据独立做 3 轮，每轮均须在 30 秒内完整找回且只出现一次。列表打不开、缺项、重复、规格或状态不一致均失败。

## UC-11 面试衬衫

[访谈 A04](用户调研访谈纪要.md#a04) 中，白衬衫肩袖合身，站到窗边却能看清内搭轮廓。[故事 #24](https://github.com/MXH814/DressWell/issues/24) 要求用户查看面试搭配时能分开看到尺寸结果和透光性提醒。以下分工见[人工评审记录](#人工评审记录)。

1. **客户端保留场合。** 新搭配沿用用户在试搭间填写的 `occasion`，重开时从该套搭配详情读回。选择参考旧衣和目标衬衫规格后，只向 `compareSizes` 提交 `itemId` 和 `variantId`。面试场合留在搭配页。[试搭输入](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L1174-L1182) · [已存搭配](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L1235-L1255) · [尺寸请求](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L1405-L1411)
2. **服务端给出尺寸结果和通用提醒。** [#108 的尺寸对照实现](https://github.com/MXH814/DressWell/blob/4d35a07f8dec0e5824335854b96bf37a992e97a7/services/api-server/src/catalog/catalog.controller.ts#L39-L52) 按测量数据生成 `dimensions`，并通过 `tryOnNotes` 提醒用户在实际光线下核对透光性。尺寸相符也保留该提醒。
3. **客户端展示和补充提示。** 尺寸结果与试穿提醒分区显示。面试衬衫缺少透光资料时，若服务端已有透光提醒，展示一次即可。若 [`tryOnNotes`](https://github.com/MXH814/DressWell/blob/98b47fe86730b038717e3a84637a5d0f10ca22a5/docs/api/openapi.yaml?plain=1#L1412-L1423) 为空或只提到其他事项，保留已有提示，并补充“透光性待确认，建议穿上面试当天的内搭，在窗边试穿”。切换搭配或规格后，按当前选择重新展示。

**联调判据。** 固定同一件尺寸相符、透光性未知的衬衫，分别模拟含透光提醒、空数组、仅含叠穿提醒三种响应。逐次核对请求字段与页面截图。三次都应保留尺寸结论，单独显示一次透光性提醒，第三次还应保留叠穿提醒。再重开已保存的面试搭配，确认场合和提示仍对应当前衬衫。提示缺失、重复或将尺寸合适解释成不透光，均记为失败。

## UC-22 搭配详情待联调

保存和读取接口从 v0.1 提供。UC-07 与 UC-22 的购前搭配还需要 v0.2 的候选规格。客户端从 `listOutfits` 摘要中定位原 `outfitId`，再读取 `getOutfit` 详情。计时包含打开详情，止于三件单品、规格和状态全部可见。

| 核对对象 | 服务端返回条件 | 客户端恢复时的判定 |
| --- | --- | --- |
| 候选状态 | 从 v0.2 起，候选位置返回当前 `candidateState`。 | 按原候选标识核对。测试期间没有其他改写，缺失或状态改变均失败。 |
| 保存时的规格 | 保存时有规格才带 `snapshot.candidateSpec`。手填未核实的规格保留 `unverified`，后续商品资料不能覆盖历史快照。 | 本次验收使用已核实规格。缺失、规格不符或核实状态变化均失败。原本无规格的记录另测。 |
| 自有单品 | 每个位置按来源返回当前 `availability`。 | 按两件自有衣物的原标识逐一核对，不能只检查单品总数。 |

[搭配位置与历史快照](../services/api-server/src/outfits/slots.ts) · [规格核实](../services/api-server/src/candidates/candidates.controller.ts) · [三轮计时要求](#联调时需要保留的证据)

## 人工评审记录

2026 年 12 月 16 日，以下记录均针对 PR #118 的 `8fef118` 版内容。12 月 17 日同步主分支后，四份追溯文档保持一致，[PR #118 已合入](https://github.com/MXH814/DressWell/commit/40d3b837ebd69b3c0ea328e464c284bf65383808)。

| 评审人 | 记录与范围 |
| --- | --- |
| 马祥珲（组长） | [批准并提出跟进项](https://github.com/MXH814/DressWell/pull/118#pullrequestreview-6372718345)。核对 21 个用例和 55 处操作引用，要求升级矩阵并补录两端意见。 |
| 唐正浩（服务端） | [逐项确认 UC-11 与 UC-22](https://github.com/MXH814/DressWell/pull/118#issuecomment-7773683616)。说明提醒去重与补充、历史规格和现态的区别、详情恢复及计时边界。 |
| 臧真宇（客户端） | [批准同版 PR](https://github.com/MXH814/DressWell/pull/118#pullrequestreview-6374748991)。该次批准未附逐项文字说明。 |

后续联调需记录 UC-11 的三种响应和页面结果，以及 UC-22 的三轮真机耗时与逐项核对结果。
