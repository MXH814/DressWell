# AI 使用台账

## 第三周　需求调研与评审

| 范围 | 工具与用途 | 当前人工把关记录 |
| --- | --- | --- |
| 调研 | Codex 根据已提供的 A01–A06 访谈纪要归纳证据和反例，根据 C01–C03 实测记录及截图整理竞品对照，生成调研报告草稿。 | 需求分析负责人已确认 A01–A06 为真人访谈。竞品记录的第二复核人和报告评审人待记录。 |
| 需求与场景 | Codex 起草 20 条用例及验收条件、需求追溯矩阵、用例图和三个场景。 | 需求分析负责人已确认 US-01 的优先级，其余需求确认、验收口径和合并放行待团队完成。 |
| 第三周评审修订 | Codex 依据胡知鱼给出的意见修改调研结论、SRS、用例图、README 和追溯关系，并整理用户故事 Issue。 | 胡知鱼的结论是“按意见修改后复核”，指出需收窄竞品结论、补齐比价异常与两条退货路径、增加访客权限用例并将提醒移出本期。组内复核和合并放行仍待完成。 |
| PR 记录 | Codex 根据组内反馈提交 [PR #34](https://github.com/MXH814/DressWell/pull/34)，创建 20 条需求跟踪 Issue，并核对文档检查结果。 | 已记录胡知鱼的修订意见。Copilot 指出了[调研执行成员记录缺口](https://github.com/MXH814/DressWell/pull/34#discussion_r4708972019)。胡知鱼确认实际执行情况，调研报告已按证据编号补登。独立人工评审待完成。 |
| 第二课要求补遗 | Codex 根据 [MXH814 的评审](https://github.com/MXH814/DressWell/pull/34#pullrequestreview-6076008560)补写故障恢复草案、故事证据链接和第二课讲解入口。 | 评审要求修改。已记录选作草案的恢复场景，需求取舍、性能和恢复阈值、截图独立复核与放行仍由成员据实确认。 |
| 11 月 27 日复审修订 | Codex 按 [MXH814 的复审](https://github.com/MXH814/DressWell/pull/34#pullrequestreview-6083741806)收窄首页与讲解范围，补写性能、恢复的可判定草案，并整理调研复核入口。 | 独立调研复核和修订后的人为需求确认尚待记录。具体负载、网络、次数和通过阈值由需求及测试／质量负责人确认，课堂与放行结果以实际记录为准。 |
| 跨平台验收补充 | 在[组长的跨平台修订](https://github.com/MXH814/DressWell/commit/786501b76c6cfd91ea2cd9d3288bd468d832685f)基础上，Codex 按 [UC-01 行内意见](https://github.com/MXH814/DressWell/pull/34#discussion_r4715988990)和 [R1 平台计数意见](https://github.com/MXH814/DressWell/pull/36#discussion_r4716007574)把双平台用例独立列出，并同步单平台和零有效平台的判据。 | A03 仍为真人两店核价证据。159／167 元是独立的模拟验收样例。[R1 实际取样已认领](https://github.com/MXH814/DressWell/pull/36#discussion_r4716089575)，双平台样本和复核结果待据实登记。 |
| 本期范围与验收口径 | Codex 按组员意见同步 SRS、竞品证据说明、评审清单及故事卡，并按组长明确同意代记范围确认。 | 胡知鱼选定 UC-19 和 UC-22。[马祥珲的范围确认](https://github.com/MXH814/DressWell/pull/34#issuecomment-7212213674) · [唐正浩的验收意见](https://github.com/MXH814/DressWell/pull/34#issuecomment-7211855847) · [臧真宇的复核](https://github.com/MXH814/DressWell/pull/34#pullrequestreview-6084626490) · [方鹭洋的复核](https://github.com/MXH814/DressWell/pull/34#issuecomment-7212180166)。 |

评审时补写实际复核人、修改或拒绝的条目与理由、对应 Issue／PR 及时间。各阶段 AI 参与比例由团队按实际贡献记录，用于期末《AI 使用报告》。

## 第六周　需求与概要设计追溯

2026 年 12 月 16 日，[任务 #117](https://github.com/MXH814/DressWell/issues/117)。Codex 对照 SRS v1.0、客户端设计、接口草案 #78 和服务端设计草案 #106，按契约的 `x-uc` 提取操作，起草[设计追溯表](design-traceability.md)并检查链接与用例覆盖。

复核时需区分接口首次提供的增量与完整用例的验收增量。例如搭配详情接口从 v0.1 提供，UC-22 还要在 v0.2 核对待购规格。

[PR #118](https://github.com/MXH814/DressWell/pull/118) 的 Copilot 评审指出 UC-11 的场合来源和提示责任尚不明确。Codex 对照访谈 A04、#78 的请求字段和 #108 的服务端草案，补写了[客户端保留场合、服务端返回通用提醒及客户端补充提示的方案](design-traceability.md#uc-11-面试衬衫)，列出三种响应的验收判据。12 月 16 日，组长复核了 55 处接口引用，服务端负责人补充了两项用例的验收边界，客户端负责人批准了同一版文档。详见[人工评审记录](design-traceability.md#人工评审记录)。实际联调结果待补。

12 月 17 日，[任务 #126](https://github.com/MXH814/DressWell/issues/126)。Codex 整合第五课需求分析规约，从矩阵的主要分析类列生成反查索引，核对图源行号与两端评审原文。依据[组长在 PR #129 的确认](https://github.com/MXH814/DressWell/pull/129#pullrequestreview-6385326101)，将规约和课程检查表同步更新为“第五课需求分析规约经教师口头评审通过”。

## 第七课需求追溯与用户验收

2026 年 12 月 24 日 · [任务 #170](https://github.com/MXH814/DressWell/issues/170) · [构件追溯与分轮验收表](lesson-7-acceptance.md)

Codex 按课堂反馈统一需求分析规约、矩阵和引用中的 v1.0 标记，保留原有需求、产品增量和 API 版本。对照 21 张故事卡、概要设计、OpenAPI、[#169 详设稿](https://github.com/MXH814/DressWell/pull/169)和 [#166 用例稿](https://github.com/MXH814/DressWell/pull/166)起草两张构件追溯表和三轮用户验收步骤。

### 已有人工复核与本稿处理

| 12 月 23 日的评审依据 | 本稿采用的意见 |
| --- | --- |
| 马祥珲复核[测试计划](https://github.com/MXH814/DressWell/pull/165#pullrequestreview-6479860996)和[构件用例](https://github.com/MXH814/DressWell/pull/166#pullrequestreview-6479861945) | 补明 UC-21 先打开公开示例再直访私人资源。P02 逐条查平台、来源和核验时间，P04、P05 核对界面未宣称跨平台成功。 |
| 唐正浩[复核两构件的 14 条用例](https://github.com/MXH814/DressWell/pull/166#pullrequestreview-6481900620) | 从 R01 至 R08 和 P01 至 P06 回查详设，区分换鞋预览和已存搭配的修改，单列优惠资格未知和明确无资格。 |
| 马祥珲[复跑客户端测试](https://github.com/MXH814/DressWell/pull/167#pullrequestreview-6479870737)，唐正浩[核对验证范围](https://github.com/MXH814/DressWell/pull/167#pullrequestreview-6481901236) | 分开记录主分支和手填条件分支。样例、模拟接口及服务端单独验证均不足以判定真机全流程通过。 |
| 马祥珲要求详设修正[替换缺项结构](https://github.com/MXH814/DressWell/pull/169#discussion_r5034877491)并[补齐报价维护契约](https://github.com/MXH814/DressWell/pull/169#discussion_r5034877498) | 对照当前契约，用数组元素的位置和原因判断无替代，补列作废所需的报价标识、幂等键、状态和原因。详设修订由原 PR 跟踪。 |

### 本次检查

Codex 在主分支 [c39902d](https://github.com/MXH814/DressWell/commit/c39902d35db968b63b0e334dbaaac815fdc3adaa) 的[推荐和比价函数](../supabase/functions/api-proxy/domain.ts)上用 Node.js 24.16.0 做了本地抽查。构造已筛选衣物和模拟报价，核对手填条件、空衣橱、连衣裙互斥、锁定与缺项、两种券资格的排序、同平台多店、到期与零有效报价、运费和券资格同时未知，结果符合表中对应预期。未执行数据库筛选、维护写入、页面联调或非功能实测。

### 第七课评审与跟进

12 月 24 日，马祥珲[批准了 PR #171 的 `08c013b` 版本](https://github.com/MXH814/DressWell/pull/171#pullrequestreview-6493158243)。他确认三轮分别覆盖 6、11、4 个用例，未发现重复或遗漏，两个构件的追溯表覆盖全部 14 条测试用例，并建议在 #169 修订后复查详设链接。

同日，Codex 对照 #169 的 `8a9e025` 稿逐项核对了 10 处引用，补上章节号并调整行号范围。[穿搭推荐](lesson-7-acceptance.md#穿搭推荐)的可穿筛选同时涉及第 3.1 节的实物去重和第 4.1 节的衣橱筛选。[跨平台比价](lesson-7-acceptance.md#跨平台比价)第 4.4 节说明作废与重试，维护请求与响应字段另查 OpenAPI。

### 12 月 25 日 · 第七课详设复核

Codex 对照 [#169 的修订提交](https://github.com/MXH814/DressWell/commit/483c8327c8f48fe7fa3ca15760ec69f59071bd4b)与复核版本 `38b7268`，逐项检查 [#171 合入的验收表](https://github.com/MXH814/DressWell/blob/593cef753b767f12e049c89d1b58b1a946b1f82a/docs/lesson-7-acceptance.md)、需求矩阵、OpenAPI 和 14 条[构件用例](test-cases.md)。两张表的 10 处详设引用均已换用修订版本。比价稿新增第 2.3 节后，第 4.1 至 4.4 节各下移 17 行，另在 P03 补充维护契约入口。

- [穿搭推荐 R01–R08](lesson-7-acceptance.md#穿搭推荐)覆盖可穿筛选、场合与条件、空衣橱、锁定换鞋和异常恢复。用空候选分别调用 `buildOutfitSuggestion` 替换下装和鞋，原组合保留，`missing` 数组分别返回 `bottom` 和 `shoes` 及对应原因。R06、R08 的输入保留与拒绝异常响应由客户端验证。
- [跨平台比价 P01–P06](lesson-7-acceptance.md#跨平台比价)覆盖规格、券资格、失效与待核实报价、平台降级及多项排除原因。用模拟报价调用 `compareQuotes` 核对排序、排除和平台数。按 OpenAPI 检查维护角色、报价标识、作废参数、重试规则及报价和历史字段，未执行真实作废写入。

[#169 合入主分支](https://github.com/MXH814/DressWell/commit/a05a549ede7563f9a7ede90dc409610cb3d891f3)后，Codex 确认两份详设与 `38b7268` 一致，并按胡知鱼的要求提交了[需求侧补充批准](https://github.com/MXH814/DressWell/pull/169#pullrequestreview-6498708569)。该批准仅针对 #169 的详设。[本次追溯更新 #178](https://github.com/MXH814/DressWell/issues/178) 另行评审。

## 12 月 31 日 · 第二轮用户验收

[任务 #208](https://github.com/MXH814/DressWell/issues/208) · [逐项记录](v02-user-acceptance.md) · [需求矩阵](requirements-traceability.md)

- **已有评审**　马祥珲[复核 #179](https://github.com/MXH814/DressWell/pull/179#pullrequestreview-6499067164)时确认详设引用、报价维护契约及上轮回归范围。同步主分支后，两份受审文档内容未变，[#179 已合入](https://github.com/MXH814/DressWell/commit/84d2cffc5ebece943bf760616db0c4b1021522d6)。本次另据 [#113 的后续记录](https://github.com/MXH814/DressWell/issues/113#issuecomment-8059777738)将共享环境双账号私图隔离改为已验证，保留真机待验。
- **AI 参与**　Codex 对照 SRS v1.0、需求矩阵、页面测试和 PR 记录整理 11 条故事，编写本地查价计时脚本，运行客户端单测、双视口回归和领域函数抽查。报告初稿、脚本及检查由 Codex 完成，未修改产品需求或业务实现。
- **校正与验证**　原有比价记录只计本机 HTTP 耗时。本次从页面点击计到新列表可见，逐项核对价格与来源，在临时副本改错一个链接、增加一分钱均触发断言。登录、商品目录和优惠资格仍为样例。断网恢复数据来自 #204 作者的分支记录，未计为本次主分支实测。
- **待人工复核**　请独立评审者复算有效报价、核对 20 次请求与页面结果，并确认待购重开、维护者权限、真机恢复的验证范围。评审结果和放行决定以本次 PR 与后续验收记录为准。
