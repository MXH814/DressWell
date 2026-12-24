# v0.1 衣橱与搭配阶段验证记录

2026-12-23，方鹭洋负责，Codex 本地执行。**主分支可演示衣橱登记、状态切换与只换鞋。手填场合和条件在 #103 验证通过，尚待合入。完整线上验收仍待联调。**

## 可复现结果

在 Windows、Node.js 24.16.0 和本机 Chrome 上分别取以下两份代码的 client 目录。每份先执行 npm ci 和 npm test，再在 PowerShell 设置 `$env:CHROME_CHANNEL="chrome"`，运行 `npm run test:ui -- --workers=2 --reporter=list`。浏览器测试会构建并启动本地预览，视口为 320×568 和 390×844。

| 基线 | 单元测试 | 浏览器测试 | 范围 |
| --- | ---: | ---: | --- |
| [main c39902d](https://github.com/MXH814/DressWell/tree/c39902d/client/tests) | 6/6 | 30/30 | 15 个场景，各运行两个视口 |
| [PR #103 6f49e3f](https://github.com/MXH814/DressWell/tree/6f49e3f/client/tests) | 6/6 | 38/38 | 19 个场景，各运行两个视口 |

两轮使用客户端样例及模拟接口。测试范围重叠，不能相加作为独立场景数。

## 对照用户操作

| 需求 | 已验证行为 | 仍需核对 |
| --- | --- | --- |
| UC-04、05 | wardrobe.spec.ts 覆盖附图登记、失败后重试、类别编辑、不可穿衣物保留与建议刷新 | 真机登录后保存、重开并回读同一件衣物 |
| UC-15 | 主分支个人预览使用默认条件。[#103](https://github.com/MXH814/DressWell/pull/103) 验证通勤、下雨、需要步行的提交，换鞋后保留条件，失败保留草稿 | 需求入口待合入，检查真实返回理由与三项条件是否对应 |
| UC-08 | studio.spec.ts 和 preview-api.spec.ts 验证换鞋保留锁定层、无备选或服务失败时保留原搭配 | [#144](https://github.com/MXH814/DressWell/issues/144) 仍需以同一衣物不同照片标识回归，跟踪 [#149](https://github.com/MXH814/DressWell/pull/149) |
| UC-20、21 | 本次未验证跨账号照片访问或访客隔离 | 用两个隔离账号核对私有图片，另测访客只读公开示例，跟踪 [#143](https://github.com/MXH814/DressWell/pull/143) |

## 联调与缺陷处理

本轮自动化未出现新失败。关联风险来自现有任务。先核实 [#113](https://github.com/MXH814/DressWell/issues/113) 的网关与业务接口连通性，再记录部署版本、测试账号代号和原始单品 ID。核对 [#112](https://github.com/MXH814/DressWell/pull/112) 的场合标签持久化及 [#157](https://github.com/MXH814/DressWell/pull/157) 的成员身份与续签。

从空衣橱登记上衣、裤子和两双鞋，将一双设为不可穿。提交通勤、下雨、需要步行，核对理由和入选 ID。锁定裤子并只换鞋，确认缺项提示与原组合保留。恢复第二双鞋后再次换鞋，检查裤子 ID、照片和条件均保留。任一步偏差记录版本、输入、期望、实际、脱敏截图及复测结果。上述操作在同一真实会话通过后再确认整条链路。
