# dresswell 第七课详细设计与迭代计划

**第 11 组**　从挑衣比价到日常搭配，你的 AI 衣橱管家

## 课堂展示

| 顺序 | 展示材料 | 汇报重点 |
| :---: | --- | --- |
| 01 | [业务模块关系图](server-architecture.md#逻辑业务模块划分edge-领域层与-nestjs-参考实现共用同一契约边界) | 穿搭、商品目录、比价与个人衣橱的职责和数据依赖 |
| 02 | [穿搭推荐流程图](design/detailed-styling.md#3处理流程) | 可穿筛选、按条件排序、整套生成与局部替换 |
| 03 | [跨平台比价流程图](design/detailed-pricing.md#3处理流程) | 同款同色同码核验、到手价计算与有效平台计数 |
| 04 | [三轮迭代计划](iteration-plan.md) | 21 个用例在三个里程碑中的分配、交付范围与验收标准 |
| 05 | [第一轮用户验收表](lesson-7-acceptance.md#v01-衣橱与第一套搭配) | 首轮 6 个用例的操作步骤、预期结果和访问权限 |
| 06 | [测试策略与通过标准](test-plan.md#范围与执行顺序) | 分层测试，以及查价性能、照片权限和断网恢复的验收标准 |

## 第一轮验证进展

截至 2026 年 12 月 25 日，**客户端自动化回归和云端权限复验已通过，真机连续操作仍待验收。**

| 验证记录 | 结果与范围 |
| --- | --- |
| [客户端回归](verification.md#整合后的最终回归) | 10 项单元测试通过。35 个场景在两种浏览器窗口尺寸下各执行一次，70 项均通过。 |
| [云端部署](https://github.com/MXH814/DressWell/actions/runs/51577838141/attempts/2) · [双账号复验](https://github.com/MXH814/DressWell/issues/113#issuecomment-8059777738) | 公开示例可访问，访客无法读取私人衣橱。6 次跨账号请求均被拒绝，照片所有者仍能下载原图。 |
| [真机验收任务](https://github.com/MXH814/DressWell/issues/113) | 从托管页登录，连续完成登记、条件推荐、锁定与局部替换、断网重试，重开后核对衣物、照片和可穿状态。 |

**[首轮发布条件](test-plan.md#验收记录)**　核心流程和照片权限检查全部通过，阻塞缺陷全部关闭。

## 设计与验收依据

| 主题 | 原始材料 |
| --- | --- |
| 技术方案 | [客户端构件](client-design.md#第七课客户端构件设计) · [接口契约](api/openapi.yaml) · [部署架构图](server-architecture.md#1服务边界与实际部署架构) · [架构决策记录](adr/README.md) |
| 穿搭推荐 | [输入与输出](design/detailed-styling.md#2输入与输出契约) · [选件和排序规则](design/detailed-styling.md#4核心算法规则) · [异常处理](design/detailed-styling.md#5异常分支与边界处理) · [推荐技术取舍](design/detailed-styling.md#6关键技术取舍) · [推荐测试用例](test-cases.md#穿搭推荐) |
| 跨平台比价 | [商品数据与报价核验](adr/0002-verifiable-price-facts-and-catalog-separation.md#1背景与数据证据) · [报价筛选](design/detailed-pricing.md#42-九类排除原因判定规则可多选累加) · [到手价与平台计数](design/detailed-pricing.md#43-到手价核算排序与平台模式降级) · [比价技术取舍](design/detailed-pricing.md#6关键技术取舍) · [比价测试用例](test-cases.md#跨平台比价) |
| 迭代与测试 | [GitHub 里程碑](https://github.com/MXH814/DressWell/milestones) · [用例与接口追溯](design-traceability.md) · [第二轮验收](lesson-7-acceptance.md#v02-买前搭配与比价) · [第三轮验收](lesson-7-acceptance.md#v03-从购入到日常穿着) · [非功能验收](test-plan.md#非功能验收) · [风险预案](project-risks.md#建议的跟进方式) |

[返回课堂展示](#课堂展示)
