# v0.1 衣橱与搭配阶段验证记录

2026-12-24 更新。方鹭洋负责，Codex 本地执行。整合后的 \`main@9d0fad9\` 已包含手填条件、场合标签、访客示例、锁定照片和 #173 网关入口修复。客户端自动化回归通过，云端公开示例可读、私人衣橱未登录时拒绝访问。真实双账号照片隔离与真机连续操作仍待验收。

## 整合后的最终回归

依据群内 12 月 24 日任务，对 [统一主分支 9d0fad9](https://github.com/MXH814/DressWell/tree/9d0fad9/client/tests) 执行。环境为 Windows、Node.js 24.16.0、Google Chrome，浏览器视口 320×568 和 390×844。

\`\`\`powershell
cd client
npm ci
npm test
$env:CHROME_CHANNEL = "chrome"
npm run test:ui -- --workers=2 --reporter=list
\`\`\`

10 项单元测试与 70 项浏览器测试全部通过。浏览器测试共 35 个场景，各执行两个视口，构建由 Playwright 预览服务完成。样例与模拟接口用于确定客户端行为，未据此确认真实账号端到端通过。

| 核查项 | 证据与结果 | 适用边界 |
| --- | --- | --- |
| 锁定衣物照片 UC-08 | preview-api.spec.ts 对换鞋成功与无替代鞋两种返回保持照片 assetId 不变，刷新签名地址 signedUrl，studio.spec.ts 核对锁定层与可见鞋 | 客户端契约回归通过，关联 #144 / #149 |
| 手填条件和异常恢复 UC-15 | 通勤、下雨、步行提交与后续换鞋保持；失败保留输入；条件上限及重试；会话失效清理输入 | 已合入 #103，覆盖模拟响应 |
| 衣橱与场合标签 UC-04/05 | wardrobe.spec.ts 核对登记、分页、类别与可穿状态、场合保存和失败后从保留切换为清空 | 已合入 #112，真实存储回读待执行 |
| 访客隔离 UC-21 | public-examples.spec.ts 断言 GET 不带 Authorization 和 Cookie，覆盖切换、边界、失败重试、坏图与返回试搭 | 客户端隔离通过，私有数据不可见性仍需服务端双账号核验 |
| 身份和续签 UC-20 | session.test.ts 与相关浏览器用例覆盖成员资格、并发失效只续签一次、续签失败和第二次 401 停止 | 已合入 #157，测试不等同于照片访问授权 |

gateway.spec.ts 新增两个场景，分别在两个视口运行，核对配置带或不带 API 前缀时只拼接一次路径且保留查询参数，非法网关配置在发送凭证前被拒绝。客户端构建和 70 项浏览器测试全部通过。

### 云端只读探测

北京时间 2026-12-24 晚访问群内统一域名 \`br-zappy-cow-0c18ba64.supabase.aidap-global.cn-beijing.volces.com\`，未携带登录凭证。未创建或修改云端数据。

| 请求 | 实际响应 |
| --- | --- |
| GET /aidap-health | HTTP 200，status=ready，服务自报 latencyMs=133 |
| GET /api/v1/public/examples | HTTP 200，成功信封，1 套示例、3 个位置 |
| GET /functions/v1/api-proxy/api/v1/public/examples | HTTP 200，可访问同一公开示例接口 |
| GET /api/v1/wardrobe/items | HTTP 401，UNAUTHENTICATED |

探测证明公开入口和未登录拒绝路径可达。尚未验证错误账号持有私有 assetId 时的响应。当地 docker info 返回 dockerDesktopLinuxEngine 管道不存在，隔离 Auth、PostgreSQL 与私有 Storage 自测未启动，未把这项记为通过。

### 仍需完成的验收

用两个独立账号验证同一私有图片标识的访问，甲可读、乙拒绝。用实际部署版本执行从登记衣物、设置可穿、填写通勤条件到生成搭配和只换鞋的连续操作，记录请求 ID、单品 ID、图片标识与重开回读。当前探测只证明 API 入口响应，[#113](https://github.com/MXH814/DressWell/issues/113) 的共享客户端部署连通性仍需按真实页面核验。

## 12 月 23 日历史基线

以下为前一轮记录，功能当时的分支状态仅适用于该历史提交。

### 可复现结果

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
