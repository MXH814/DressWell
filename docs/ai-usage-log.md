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

### 本次检查与待复核项

Codex 在主分支 [c39902d](https://github.com/MXH814/DressWell/commit/c39902d35db968b63b0e334dbaaac815fdc3adaa) 的[推荐和比价函数](../supabase/functions/api-proxy/domain.ts)上用 Node.js 24.16.0 做了本地抽查。构造已筛选衣物和模拟报价，核对手填条件、空衣橱、连衣裙互斥、锁定与缺项、两种券资格的排序、同平台多店、到期与零有效报价、运费和券资格同时未知，结果符合表中对应预期。未执行数据库筛选、维护写入、页面联调或非功能实测。

上述评审针对各自原稿。[本次任务](https://github.com/MXH814/DressWell/issues/170)的独立人工复核待完成，重点核对详设修订后的对应条款、三轮验收范围与证据。复核后按实际评审人、日期、提交和采纳或退回理由补记。
