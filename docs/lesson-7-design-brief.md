# dresswell 第七课详细设计与迭代计划

**第 11 组**　从挑衣比价到日常搭配，你的 AI 衣橱管家

[01 穿搭推荐构件](#01-穿搭推荐构件)　·　[02 迭代计划与首轮验收](#02-迭代计划与首轮验收)　·　[03 测试策略与风险](#03-测试策略与风险)

## 01 穿搭推荐构件

**构件职责**　根据用户的穿着条件和个人衣橱生成搭配草稿，支持只替换指定单品，并说明推荐依据。

| 设计要点 | 处理规则 |
| --- | --- |
| [输入](design/detailed-styling.md#21-suggestoutfit-输入参数) | 场合、手填条件。局部替换还需当前搭配、锁定状态和目标位置。 |
| [筛选与排序](design/detailed-styling.md#4核心算法规则) | 排除不可穿和已选衣物。优先匹配手填条件，其次看场合，是否有主图仅作辅助。 |
| [整套推荐](design/detailed-styling.md#43-选位策略) | 在连衣裙和上下装之间二选一，再补齐鞋履。缺少必需单品时给出提示。 |
| [局部替换](design/detailed-styling.md#5异常分支与边界处理) | 只重选指定位置，保留其余单品、照片和锁定状态。没有备选时保留原搭配。 |
| [输出](design/detailed-styling.md#22-suggestoutfit-输出结构http-200) | 返回搭配草稿、推荐理由和缺项提示。没有标签依据的条件单独提示用户确认。 |

[穿搭推荐流程图](design/detailed-styling.md#3处理流程)　·　[标签评分依据](design/detailed-styling.md#42-标签证据打分公式)　·　**[进入迭代计划](#02-迭代计划与首轮验收)**

## 02 迭代计划与首轮验收

每轮一周，21 条用户故事均已关联到里程碑。　[GitHub 里程碑](https://github.com/MXH814/DressWell/milestones) · [迭代计划原文](iteration-plan.md)

| 版本 | 计划周期 | 故事数 | 交付内容 | 验收标准 |
| --- | --- | :---: | --- | --- |
| [v0.1](https://github.com/MXH814/DressWell/milestone/1) | 12 月 18–24 日 | 6 | [衣橱与搭配](lesson-7-acceptance.md#v01-衣橱与第一套搭配) | 可生成搭配，换鞋保留锁定项，照片仅本人可读。 |
| [v0.2](https://github.com/MXH814/DressWell/milestone/2) | 12 月 25–31 日 | 11 | [试搭与比价](lesson-7-acceptance.md#v02-买前搭配与比价) | 可试搭、复算到手价，重连后能找回搭配。 |
| [v0.3](https://github.com/MXH814/DressWell/milestone/3) | 1 月 1–7 日 | 4 | [复用与反馈](lesson-7-acceptance.md#v03-从购入到日常穿着) | 留用只入橱一次，退货后不再推荐，反馈可追溯。 |

### 首轮验收画面

由登录成员在手机端从空衣橱开始，连续完成[登记衣物](https://github.com/MXH814/DressWell/issues/17)、[按条件推荐](https://github.com/MXH814/DressWell/issues/28)和[只换指定单品](https://github.com/MXH814/DressWell/issues/21)。

| 操作 | 屏幕上的预期结果 |
| --- | --- |
| 在「管理衣物」附图登记后重开衣橱 | 衣物和照片可找回。「暂不可穿」的单品保留在衣橱，推荐时排除。 |
| 填写场合与条件，点「生成搭配」 | 显示整套预览和选衣理由。缺少的单品、缺乏依据的条件都有提示。 |
| 点「只换鞋」，分别测试有无备选 | 有备选时只更换鞋，其他单品和照片不变。无备选时保留原搭配并提示原因。 |

访客只能看公开示例，其他成员无法获取私有照片。核心流程与权限检查全部通过、阻塞缺陷关闭后才发布。

[首轮验收表](lesson-7-acceptance.md#v01-衣橱与第一套搭配)　·　[首轮验证记录](https://github.com/MXH814/DressWell/issues/113)　·　**[进入测试与风险](#03-测试策略与风险)**

## 03 测试策略与风险

| 版本 | 演示前的测试 | 主要风险与应对 |
| --- | --- | --- |
| v0.1 | [登记、筛选、换鞋](test-cases.md#穿搭推荐)、[照片权限](test-plan.md#非功能验收) | 锁定项或照片意外改变时，拒绝替换，保留原搭配。 |
| v0.2 | 尺寸、[核价](test-cases.md#跨平台比价)、[计时与断网恢复](test-plan.md#非功能验收) | 报价不足时按有效平台数展示，模拟数据仅用于验证规则。 |
| v0.3 | [重复留用、退货、反馈回读](lesson-7-acceptance.md#v03-从购入到日常穿着) | 重试时复用原结果，防止重复入橱。退货同步更新衣物状态。 |

**[测试分工计划](test-plan.md#范围与执行顺序)**

- 唐正浩、臧真宇分别编写并运行服务端和客户端测试。
- 方鹭洋设计验收用例，组织集成测试和缺陷复测。胡知鱼对照用户故事核验结果。

[评审分工与风险预案](iteration-plan.md#分工与评审)　·　[返回页首](#dresswell-第七课详细设计与迭代计划)

---

**评审备查**　[设计文档合并记录](https://github.com/MXH814/DressWell/pull/169) · [架构决策 ADR](adr/README.md) · [架构图](server-architecture.md#逻辑业务模块划分edge-领域层与-nestjs-参考实现共用同一契约边界) · [数据库 ER 图](design/database-design.md) · [接口契约](api/openapi.yaml) · [部署图](server-architecture.md#1服务边界与实际部署架构)
