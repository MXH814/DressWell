# v0.2 用户验收记录

2026 年 12 月 31 日 · [任务 #208](https://github.com/MXH814/DressWell/issues/208) · [需求矩阵](requirements-traceability.md) · [验收条件](lesson-7-acceptance.md#v02-买前搭配与比价) · [测试计划](test-plan.md#非功能验收)

**结论**　11 条故事均已核对。9 条功能故事的页面样例通过，查价计时在本地模拟环境达到阈值。共享环境的持久化、跨角色撤价、完整链路查价和真机恢复仍须复验，暂不据此判定整轮通过。

**版本与方法**　Windows、Node.js 24.16.0、Chrome 159.0.8154.113。在 [95666a5](https://github.com/MXH814/DressWell/commit/95666a55d70a4c9820dbbdfa0fd092bfb453dbf9) 上运行客户端单测 12 项、浏览器测试 154 项（320 × 568、390 × 844），全部通过。同步到 [84d2cff](https://github.com/MXH814/DressWell/commit/84d2cffc5ebece943bf760616db0c4b1021522d6) 后复核，两版仅相差 #179 的两份文档，以下领域函数抽查与最终计时用后者。页面测试使用本地样例或模拟接口，领域函数直接传入固定数据。断网恢复另列分支和证据来源。

## 买前操作

| 故事 | 用户操作与判定依据 | 实测结果与证据 |
| --- | --- | --- |
| [UC-06 保存候选](https://github.com/MXH814/DressWell/issues/19) | 用原链接或截图保存上衣，核对出处和规格，失败重试不重复上传。 | [链接与截图](../client/tests/collection.spec.ts#L4-L111)两条路径均通过。链接可回看，手填 L 码标为待核实，重试沿用同一请求键且截图只上传一次。待查真实账号重开后的出处及衣橱状态。 |
| [UC-07 保存试搭](https://github.com/MXH814/DressWell/issues/20) | 用待购上衣搭配自有裤子和鞋，保存后重新登录并找回原组合。 | [丢失回执后重试](../client/tests/collection.spec.ts#L28-L71)，列表只有一套面试搭配。可区分白色 M 码待购衬衫、牛仔裤和帆布鞋，条件仍为“需要步行”。 |
| [UC-02 对照尺码](https://github.com/MXH814/DressWell/issues/15) | 旧夹克平铺宽 57 cm，对照成衣胸围 114 cm，核对换算与未测部位。 | [页面](../client/tests/collection.spec.ts#L113-L169)显示 57 × 2 = 114 cm，差 0 cm，肩宽和袖长待核对。[换算函数](../supabase/functions/api-proxy/domain.ts#L54-L124)同样返回 0。该页面样例用已保存的上衣，SRS 指定的 L 码夹克留给实物复验。 |
| [UC-03 无法比较](https://github.com/MXH814/DressWell/issues/16) | 将目标从成衣切到人体、口径未知或缺项，防止沿用原来的零差值。 | [页面](../client/tests/collection.spec.ts#L144-L169)显示胸围不可比较、肩宽待补充，旧差值消失。函数抽查中人体和未知口径均为 `incomparable`，缺项为 `missing`，差值均为空。 |
| [UC-11 试穿提醒](https://github.com/MXH814/DressWell/issues/24) | 面试衬衫尺寸相符时，仍需核对透光性。 | [三种响应](../client/tests/collection.spec.ts#L128-L169)均通过。无提醒时补充透光性，已有同类提醒只显示一次，只有叠穿提醒时两项并列。规格错配时拒绝显示结果。 |

## 搜索与核价

| 故事 | 用户操作与判定依据 | 实测结果与证据 |
| --- | --- | --- |
| [UC-09 按款号查找](https://github.com/MXH814/DressWell/issues/22) | 按已知款号找回商品，无匹配时保留输入并清除旧报价。 | [成员查找](../client/tests/member-prices.spec.ts#L37-L80)可按含空格和加号的款号翻页、选款及色码。[无结果](../client/tests/prices.spec.ts#L30)保留 NONE，旧最低价消失。 |
| [UC-01 指定规格比价](https://github.com/MXH814/DressWell/issues/14) | 排除灰色低价，分别检查同平台两店和跨平台两种数据。 | [同平台](../client/tests/member-prices.spec.ts#L37-L70)黑色 M 码为 149、155 元，函数抽查排除灰色 139 元。另用[跨平台样例](../client/tests/prices.spec.ts#L3-L28)，有券 B 159 元在 A 167 元前，无券 A 167 元在 B 169 元前。单平台与零报价均有提示。 |
| [UC-10 排除问题报价](https://github.com/MXH814/DressWell/issues/23) | 检查失效、无法核实或成本不全的报价，不能靠起售价参与排名。 | [排除项](../client/tests/member-prices.spec.ts#L54-L129)保留已知费用，标明失效和待核实原因，未知费用不算零。关闭用券后优惠为零，运费未知的记录仍不排名。 |
| [UC-17 撤下报价](https://github.com/MXH814/DressWell/issues/30) | 维护者填写原因并确认，回执丢失后重试，重新查询；成员刷新后报价退出排序。 | [维护页面](../client/tests/maintenance.spec.ts#L33-L92)拒绝普通成员，取消未提交，重试沿用同一请求键，回读一条原因。[核价函数](../supabase/functions/api-proxy/domain.ts#L176-L292)抽查依次作废 B、A，有效平台 2 → 1 → 0。两步分开验证，仍需同库跨角色复验。 |

## UC-19 查价计时

[故事 #31](https://github.com/MXH814/DressWell/issues/31) · [NFR-01](requirements-srs.md) · [本地脚本](../client/scripts/measure-uc19.mjs)

固定 100 条模拟报价，98 条干扰项覆盖错色、缺货和过期。5 个独立浏览器上下文使用相同的用券资格。Chrome 视口 390 × 844，网络参数为下行 20 Mb/s、上行 5 Mb/s、延迟 50 ms。S0-1 预热后，每轮并发查询 5 次，整轮完成再继续。

从点击黑色 M 或刷新报价开始，等新列表渲染后核对两条可见价格、店铺及来源链接。每次请求由本地 HTTP 服务实际调用 `compareQuotes`，通过响应标识排除旧结果。登录、商品目录和资格使用样例，未经过共享网关、真实认证及数据库。

| 轮次 | S0 | S1 | S2 | S3 | S4 | 页面结果 |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 130 | 146 | 146 | 146 | 146 | 5 次均为 B 159、A 167，来源正确 |
| 2 | 147 | 130 | 130 | 130 | 130 | 5 次均为 B 159、A 167，来源正确 |
| 3 | 179 | 179 | 180 | 179 | 179 | 5 次均为 B 159、A 167，来源正确 |
| 4 | 146 | 146 | 130 | 146 | 146 | 5 次均为 B 159、A 167，来源正确 |

单位为毫秒，向上取整。请求标识为列名加该会话的请求序号，S0 为 S0-2 至 S0-5，其余从 1 到 4。20 次全部正确且均在 2 秒内，最慢 180 ms，满足至少 19 次在 2 秒内且无一次超过 10 秒的本地判据。另在临时副本分别改错 B 的来源和 A 的到手价（167.01 元），脚本均以非零状态退出。

复跑时在 `client/` 使用 Node.js 24 和已安装的 Chrome，保留默认相对 API 地址。Windows PowerShell 下使用以下命令。

```powershell
npm.cmd ci
npm.cmd test
$env:CHROME_CHANNEL = "chrome"
npm.cmd run test:ui -- --workers=3 --reporter=dot
node --experimental-transform-types scripts/measure-uc19.mjs
```

## UC-22 断网恢复

[故事 #35](https://github.com/MXH814/DressWell/issues/35) · [任务 #203](https://github.com/MXH814/DressWell/issues/203) · [分支记录 #204](https://github.com/MXH814/DressWell/pull/204)

核对了 [aa336ee 的恢复脚本](https://github.com/MXH814/DressWell/blob/aa336ee3aa16a8e656360b310e1c4f3bbc9da265/services/api-server/test/recovery.mjs)。确认浏览器离线且 HTTP 探测失败后等待 10.1 秒，关闭浏览器进程，重启并用同一账号登录。从点击已保存搭配到详情完整可见，列表与界面各核对一次唯一性，逐件比对快照。下表引用 PR 作者的本地联调结果，本轮仅复核脚本和记录。

| 路径 | 第 1 轮 | 第 2 轮 | 第 3 轮 | 结果 |
| --- | ---: | ---: | ---: | --- |
| NestJS 直连 | 282 ms | 305 ms | 286 ms | 每轮均从 10 套中找回唯一目标 |
| Edge 转发到 NestJS | 234 ms | 254 ms | 276 ms | 每轮均从 10 套中找回唯一目标 |

两条路径均未超过每轮 30 秒，待购规格、三件来源、照片标识和状态与原记录一致。该证据限于分支上的本地服务和 Chrome 手机视口，无法据此确认共享部署、原生 Edge 或真机表现。

## 交付前还要核对

按[迭代分工](iteration-plan.md#分工与评审)，方鹭洋组织复验并记录缺陷，胡知鱼对照故事核验结果，两端开发协助准备同一发布版本。每次补记提交号、环境、脱敏请求标识和页面结果。

1. 用实际账号重开待购详情，确认原链接或截图仍在、衣橱未增加待购款。按 L 码夹克及面试衬衫各走一次对照流程。
2. 在隔离数据库中由维护者撤价，成员刷新核对平台数与历史，检查维护者不能访问私人衣橱。按 [#31](https://github.com/MXH814/DressWell/issues/31) 在接入认证、网关和数据库的同一版本复测 20 次。实际商品覆盖与模拟核价分开记录。
3. 结合 [#113](https://github.com/MXH814/DressWell/issues/113#issuecomment-8059777738) 和 [#203](https://github.com/MXH814/DressWell/issues/203)，在托管页用真机复验登录、登记、推荐、锁定换鞋及断网重启后的原搭配回读。
