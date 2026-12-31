# DressWell 移动客户端概要设计

第六课评审稿 · [需求规约](requirements-srs.md) · [追溯矩阵](requirements-traceability.md) · [接口契约 0.1.0-draft.2](api/openapi.yaml) · [设计追溯](design-traceability.md)

用户先在试搭间确认一套搭配。想换鞋时，保留上装和裤子。缺少可穿衣物时，进入个人衣橱登记或恢复单品。买前核价时，从试搭间进入同款比价，选定款号和色码再看各店到手价。

## 页面与数据归属

| 页面与需求 | 客户端负责 | 数据来源与保存时机 |
| --- | --- | --- |
| 试搭间 [UC-08](https://github.com/MXH814/DressWell/issues/21) | 显示无脸人台和当前组合，锁定鞋履之外的位置。替换前后核对位置和来源标识。 | 本地示例使用固定衣物。成员预览从搭配建议读取，成功后更新当前草稿。换鞋操作不会保存一套新搭配。 |
| 个人衣橱 [UC-04](https://github.com/MXH814/DressWell/issues/17)、[UC-05](https://github.com/MXH814/DressWell/issues/18) | 展示本人衣物，登记、修改类别和可穿状态。已退货项单独显示，继续保留历史。 | 衣物以服务端 itemId 为准。服务端确认写入后再更新列表。返回试搭间时，若衣物发生变化，重新获取组合。 |
| 同款比价 [UC-09](https://github.com/MXH814/DressWell/issues/22)、[UC-01](https://github.com/MXH814/DressWell/issues/14)、[UC-10](https://github.com/MXH814/DressWell/issues/23) | 保留款号，按颜色和尺码选择规格，展示各店到手价、来源、核验时间与排除原因。 | 查询只读商品快照。示例页显式标注模拟数据。接入真实服务后，优惠资格和运费以服务端核价为准。 |

试搭页在打开其他页面时保留当前示例和选择。个人数据只在当前成员会话内展示。退出个人预览时销毁会话和衣橱视图。身份失效时返回登录，清空上个账号的草稿。示例页独立运行，服务异常时保留错误提示。

## 第七课客户端构件设计

### 页面如何交接数据

[Studio](../client/src/main.tsx) 保留示例搭配、鞋履状态和当前入口。比价、访客示例与个人试搭各自管理页面数据。退出个人试搭时卸载成员页面，回到原来的示例搭配。

| 操作 | 输入与状态变化 | 接口结果与失败恢复 |
| --- | --- | --- |
| 访客看搭配（UC-21） | [PublicExamples](../client/src/PublicExamples.tsx) 从加载中进入有数据、空列表或失败。切换示例只改当前下标。 | 匿名请求 `GET /public/examples`，省略 Cookie 和成员令牌。退出时取消请求。列表失败可重试，单张图片失败仍保留单品名称。 |
| 登记衣物（UC-04、05） | [Wardrobe](../client/src/Wardrobe.tsx) 保留分页位置、编辑草稿和待确认的写入。服务端确认后按 itemId 更新列表，切换可穿状态后返回试搭会重新生成。 | [wardrobeApi](../client/src/wardrobeApi.ts) 把上传和登记分开。相同草稿重试沿用幂等键，已确认上传的照片沿用 assetId。列表加载失败重试原偏移量。 |
| 生成与换鞋（UC-15、08） | [PersonalPreview](../client/src/PersonalPreview.tsx) 保留已确认的条件、单品、推荐理由和缺项。编辑时先保留旧方案。只有完整响应通过校验才替换。 | `POST /outfits/suggestions` 按场合生成整套，或提交原组合并指定鞋位。无替代鞋时保留原鞋，其他位置的缺项保留到整套重新生成。续签失败会清空个人页，普通请求失败可重试。 |
| 选规格、核对到手价（UC-01、09、10） | [PriceComparison](../client/src/PriceComparison.tsx) 记录款号、规格和是否用券。修改款号立即清除旧结果，切换规格或优惠后重新核价。 | 首页由 [prices.ts](../client/src/prices.ts) 计算 DW-101 样例。个人试搭页通过 [priceApi.ts](../client/src/priceApi.ts) 读取目录、规格与报价，沿用成员会话。查无商品保留输入，核价失败可按原规格刷新。同平台多店按一个平台计数。 |

条件编辑、场合标签、锁定照片和会话续签分别对应 [#103](https://github.com/MXH814/DressWell/pull/103)、[#112](https://github.com/MXH814/DressWell/pull/112)、[#149](https://github.com/MXH814/DressWell/pull/149)、[#157](https://github.com/MXH814/DressWell/pull/157)。联调时需同时包含这些改动。

### 网关地址与请求边界

[构建流程](../.github/workflows/deploy-aidap.yml) 将网关地址传给 Vite。[apiUrl](../client/src/previewApi.ts) 为访客和成员请求统一拼接路径。留空时由页面所在站点代理 `/api/v1`。分开部署时使用指定的 HTTPS 网关，已有版本前缀时直接沿用。跨域请求需要网关允许页面来源、Authorization、Content-Type 和 Idempotency-Key。登录和续签只向业务网关发送，图片上传和展示沿用存储服务签发的地址。

## 客户端和服务端怎样配合

以下路径均相对业务网关的 `/api/v1`。客户端用响应中的业务标识关联记录。临时图片地址只负责显示，同一件衣物可以换用新的签名地址。

### 登录和会话续签

`POST /auth/login` 和 `POST /auth/refresh` 成功时均返回 `ActiveSession`。客户端从 `data` 读取 `confirmationRequired: false`、`user.role`、访问令牌、刷新令牌及有效期。个人衣橱面向 `member`。注册时若 `confirmationRequired: true`，令牌为空，提示用户先完成邮箱确认再登录。[会话实现](../services/api-server/src/identity/auth.ts)

成员请求收到 `401 TOKEN_EXPIRED` 时，同一会话的并发请求共用一次续签。用新返回的 `accessToken` 和 `refreshToken` 一起替换旧值，每个原请求最多重发一次，写操作沿用原幂等键和请求体。续签失败或重发后仍未通过认证，清除会话、私图和个人搭配，回到登录页。

### 登记一件夹克

1. 用户从个人衣橱选择外套类别，可附照片。附图时，先向 `POST /assets/images/upload-url` 申请上传地址。按返回的 PUT 地址和请求头直传，再向 `POST /assets/images/{assetId}/complete` 确认。应用登录令牌只随业务网关的成员请求发送。
2. 以类别、可选名称和已确认的 primaryAssetId 调用 `POST /wardrobe/items`。同一次登记重试复用幂等键和原请求体，编辑后产生新操作。失败保留表单。
3. `GET /wardrobe/items` 分页加载。修改类别或可穿状态时，`PATCH /wardrobe/items/{itemId}` 只提交变更字段。成功后用响应刷新条目。暂不可穿的夹克仍可管理，后续建议应排除该单品。

### 换鞋时保留原组合

成员登录后向 `POST /outfits/suggestions` 请求预览。换鞋时沿用原搭配的场合 `occasion` 和手填条件 `manualConditions`，提交完整的 `slots`，将 `replacePosition` 设为 `shoes`，锁定其余位置。[试搭顺序图](../models/try-on-sequence.mmd)

响应中的 `missing` 是必返数组。对照本次请求，逐一核对非鞋位的 `position`、`source` 和 `locked`。同一件有图的锁定衣物还要保持 `image.assetId` 一致。

- 仅当 `missing` 中有 `position === 'shoes'` 的条目时，保留原鞋并显示该条目的原因。
- 若 `missing` 为空或只列出其他位置，且返回的是另一双可穿、未锁定的鞋，更新鞋履。
- 锁定项身份、锁定状态或图片标识改变，或替代鞋不可穿、响应不完整时，保留原搭配并提示重试。

换鞋成功和无替代鞋时，均采用本次响应的 `signedUrl` 与 `expiresAt`。原地址到期后，可用 `POST /assets/images/signed-urls` 提交去重的 `assetIds`（每批 1 至 50 个），按标识更新图片。同批任一图片无权访问时，整批返回 404。页面保留单品文字，避免继续请求旧地址。[私图签发](../services/api-server/src/assets/storage.ts)

### 面试衬衫的尺寸结果与试穿提示

用户在试搭页选择“面试”，客户端保留 `occasion`，重开已保存搭配时从详情读回。调用 `POST /size-comparisons` 时只提交参考旧衣的 `itemId` 和目标款的 `variantId`。页面分开展示 `dimensions` 和 `tryOnNotes`。即使胸围差值为 0，透光性仍须实穿核对。[UC-11 验收场景](design-traceability.md#uc-11-面试衬衫) · [服务端尺寸对照](../services/api-server/src/catalog/catalog.controller.ts)

面试衬衫缺少透光资料时，按当前搭配和规格处理提醒。切换选择后，清除旧结果，丢弃与当前选择不符的延迟响应。

| 服务端返回的试穿提醒 | 客户端展示 |
| --- | --- |
| 已含透光提醒 | 保留一条透光提醒及其他独立建议。 |
| 空数组 | 补充“透光性待确认，建议穿上面试当天的内搭，在窗边试穿”。 |
| 仅有叠穿等其他建议 | 保留原建议，再补充一次透光提醒。 |

### 断网后找回已保存搭配

收到 `POST /outfits` 的保存成功回执后，记录服务端确认的 `outfitId`。原账号重开时，`GET /outfits` 分页返回摘要。用原标识定位唯一记录，再调用 `GET /outfits/{outfitId}` 取整套详情，包括场合、条件和各位置单品。[搭配读取](../services/api-server/src/outfits/outfits.controller.ts) · [槽位快照与当前状态](../services/api-server/src/outfits/slots.ts)

- 保存时的款号、颜色、尺码和核实结果取自候选槽的 `snapshot.candidateSpec`。从 v0.2 起，保存时有规格才带此字段。手填未核实的规格保留 `verification: unverified`，后续编辑候选不能覆盖历史快照。
- 候选槽用 `source.candidateId` 标识，`candidateState` 显示当前状态。自有单品按 `source.itemId` 核对，读取 `availability`。例如黑色 M 码候选在保存后改成灰色 L 码并登记已买待收，原搭配仍显示黑色 M 码，当前状态显示已买待收。
- UC-22 验收固定使用已核实规格。账号预置 10 套搭配，记录目标的待购款、两件自有单品和各自状态。断网至少 10 秒并结束进程，期间无其他设备改写。按 [SRS 指定的网络条件](requirements-srs.md#非功能需求用例和验收标准) 恢复网络（下行 20 Mb/s、上行 5 Mb/s、往返时延 50±10 ms），从点击“已保存搭配”计到目标详情完整可见，包含打开详情的时间。相同初始条件独立测 3 轮，每轮均须在 30 秒内完成。打不开列表、原标识缺失或重复、三件单品或规格缺项、状态不一致、超时，任一项发生即判该轮失败。

### 核对黑色 M 码的价格

按款号调用 `GET /catalog/products`，选中商品后通过 `GET /catalog/products/{productId}` 读取可选规格。向 `POST /price-comparisons` 提交 variantId。切换规格时清除旧结果，响应必须属于当前规格。有效报价按到手价排序，再按平台标识去重计数。同一平台多家店仍是平台内比价。失效、缺货、错码和运费或券资格待核实的记录单列。[比价顺序图](../models/price-comparison-sequence.mmd)

## 评审与验证

- 手机端用 320×568 和 390×844 两个视口验证换鞋前后的锁定区域、衣物登记失败重试、可穿状态切换，以及双平台、单平台、无有效报价三种结果。预览服务的启动方式见[客户端说明](../client/README.md)。
- 接口联调需记录账号数据准备、请求与响应、页面结果和失败重试。UC-19 使用 100 条固定快照，预热后用 5 个同等优惠资格的登录会话并发查询 4 轮，共 20 次。每次查询单独计时，从点击查询到该次正确报价列表和各自来源完整可见。20 次均须按顺序显示平台 B 的 159 元和平台 A 的 167 元，至少 19 次耗时不超过 2 秒。任一次查询超过 10 秒或结果错误即失败。[UC-19 验收条件](requirements-srs.md#非功能需求用例和验收标准)

### 12 月 24 日客户端联调记录

[任务 #172](https://github.com/MXH814/DressWell/issues/172) 按[阶段验证步骤](verification.md)在临时副本中组合 #103（ae8efee）、#112（4a9aff6）、#143（c0b49cb）、#149（59889a2）、#157（0e8f60f）与本次地址配置。Chrome 的 390×844 和 320×568 视口各用一个空衣橱账号。页面使用 Vite 生产构建，网关和页面分别监听本机 55731 与 55733 端口，网关转发到隔离的 NestJS、Supabase Auth、PostgreSQL 和私有存储。浏览器直接发起 HTTP 请求。

| 步骤 | 两个视口的实际结果 |
| --- | --- |
| 打开公开示例，再登录个人衣橱 | 匿名读取公开搭配。登录后首套建议为空，每个视口共 24 个业务请求都发往配置的网关。 |
| 登记白衬衫、牛仔裤、运动鞋和乐福鞋 | 四件均上传照片，创建响应中的场合标签与输入一致。把乐福鞋设为暂不可穿，返回试搭选中运动鞋。 |
| 填写通勤、下雨、需要步行，点击只换鞋 | 推荐理由包含这三项输入。无其他可穿鞋，页面提示保留原鞋。重开衣橱时乐福鞋的开关仍关闭。 |
| 恢复乐福鞋，再次只换鞋 | 运动鞋换为乐福鞋。按登记响应逐件核对，白衬衫和牛仔裤的 itemId 与照片 assetId 均保持一致，两个位置均锁定，场合和两条手填条件保留。 |

这次验证覆盖本地组合版本。共享环境部署、真机回读和 Edge 与 NestJS 的双服务对照仍待验证。比价入口使用本地样例。

### 12 月 17 日客户端核对记录

已对照 [#118 的服务端结论](https://github.com/MXH814/DressWell/pull/118#issuecomment-7773683616) 和主分支 `40d3b83` 的实现，用临时账号在隔离的 Auth、PostgreSQL 和私有 Storage 环境中调用接口。

- 登录和续签均返回有效成员会话。换鞋成功和无替代鞋时，上装与裤子的来源、锁定状态和图片标识一致，签名地址能读回原图。
- UC-11 用平铺宽 57 cm 的旧衣对照成衣胸围 114 cm 的目标款，胸围差值为 0，`tryOnNotes` 仍含透光提示。
- UC-22 先保存已核实的黑色 M 码，再把候选手填为灰色 L 码并登记已买待收。两套搭配的详情分别保留 M 码（已核实）和 L 码（未核实），候选当前状态均为 `pending_delivery`。这次主动修改候选只用于检验快照规则。

页面验收仍需补齐 UC-11 的三种提醒和重开截图、UC-22 无其他设备改写时的三轮恢复计时。当前主分支的个人试搭页已处理令牌刷新和响应内图片地址更新。角色与图片标识校验、并发续签合并及私图批量重签仍需在客户端补齐。
