# DressWell 群聊专属运维 Agent（`@运维Agent`）接入与操作手册

本手册专为群内 **AIDAP 启停管控运维 Agent** 设计。全团队中**只有该 Agent 持有的专属 IAM 凭证（`dresswell-ops-bot`）拥有 AIDAP 开启/关闭/休眠权限**；GitHub Actions CI（`dresswell-ci`）及其他组员均已在火山引擎 IAM 层通过 `Explicit Deny` 硬性剥夺启停与删除权限。

---

## 1. 权限边界与防注入安全设计（IAM 硬隔离）

运维 Agent 使用火山引擎 IAM 子账号 **`dresswell-ops-bot`**（绑定自定义策略 `DressWellOpsSwitchOnlyPolicy`）：

- **唯一允许的操作（`Allow`）**：
  - `aidap:StartWorkspace`（开启实例）
  - `aidap:StopWorkspace`（硬关停实例）
  - `aidap:SuspendWorkspace`（立即休眠实例）
  - `aidap:Describe*` 只读状态查询（查看运行状态、分支状态、算力状态、操作审计记录）
- **云端硬性拦截的操作（`Explicit Deny`，即使群内有人恶意 Prompt 注入也无法执行）**：
  - 无法读取任何业务密钥或数据库密码（`DescribeAPIKeys`、`DescribeSupabaseDeployEnvVars`、`DescribeDBAccountConnection` 全部 `403 AccessDenied`）
  - 无法删除实例、无法新建计费实例、无法重置分支或删表（`DeleteWorkspace`、`CreateWorkspace`、`ResetBranch`、`DeleteBranch` 全部 `403 AccessDenied`）
  - 无法修改算力规格与自动休眠策略（`ModifyComputeSpec`、`ModifyComputeSettings` 全部 `403 AccessDenied`）

---

## 2. 给运维 Agent 注入专属凭证（AK/SK）

专属密钥已加密保存在管理员本机的 `0600` 权限文件中（**切勿提交进 Git 仓库或发到公开群聊**）：

- 本机路径：`~/.volcengine/dresswell-ops-bot-credentials.env`

在部署运维 Agent 的运行环境中注入以下环境变量即可：

```bash
VOLCENGINE_REGION=cn-beijing
AIDAP_WORKSPACE_ID=dandy-ivy-2dcdf546
AIDAP_BRANCH_ID=br-zappy-cow-0c18ba64
VOLCENGINE_ACCESS_KEY=<从 ~/.volcengine/dresswell-ops-bot-credentials.env 读取>
VOLCENGINE_SECRET_KEY=<从 ~/.volcengine/dresswell-ops-bot-credentials.env 读取>
```

---

## 3. 运维 Agent 标准执行指令（直接调用 [`ops-switch.sh`](./ops-switch.sh)）

仓库已内置幂等开关脚本 [`ops-switch.sh`](./ops-switch.sh)（首次执行若无 CLI 会自动下载校验，并自动等待异步状态切换完成后输出标准 JSON）：

### 场景 A：群友说「`@运维Agent 看看 AIDAP 状态`」
```bash
bash infra/aidap/ops-switch.sh status
```

### 场景 B：群友说「`@运维Agent 开启 AIDAP` / `打开云端`」
```bash
bash infra/aidap/ops-switch.sh on
```
- **效果**：将实例从 `Stopped`（硬关停）或 `Suspended`（打盹）拉起至 `Running` + `Branch=Ready`（耗时约 12–15 秒）。开启后仍保留 **5 分钟无请求自动休眠省电**。

### 场景 C：群友说「`@运维Agent 关闭 AIDAP` / `彻底关机锁死`」
```bash
bash infra/aidap/ops-switch.sh off
```
- **效果**：调用 `StopWorkspace` 进入 **`Stopped`（人工硬关停）**（耗时约 45 秒）。
- **特点**：处于 `Stopped` 时，**外部任何 HTTP 请求、爬虫、压测或 GitHub Actions CI 都无法唤醒实例**，算力费用严格为 `0`，直到有人再次 `@运维Agent` 执行 `on`。

### 场景 D：群友说「`@运维Agent 让 AIDAP 休眠`」
```bash
bash infra/aidap/ops-switch.sh sleep
```
- **效果**：立即进入 `Suspended`（浅休眠打盹），省去等待 5 分钟空闲的时间，但后续有正常接口调用时仍会自动按需唤醒。

---

## 4. 群聊回复话术模板（供运维 Agent 系统提示词直接复用）

可将以下规则直接放进运维 Agent 的 System Prompt：

1. 当收到开启请求时，运行 `bash infra/aidap/ops-switch.sh on`，确认返回 JSON 中 `"workspaceStatus": "Running"` 后回复：`AIDAP 云端实例 (dandy-ivy-2dcdf546) 已开启就绪！闲置 5 分钟会自动打盹省电；用完如需彻底锁死请 @我 关闭。`
2. 当收到关闭请求时，运行 `bash infra/aidap/ops-switch.sh off`，确认返回 JSON 中 `"workspaceStatus": "Stopped"` 后回复：`AIDAP 云端实例已彻底关停锁死 (Stopped)，外部流量和 CI 均不会唤醒计费；需要联调或部署时随时 @我 开启。`
3. 当返回码为 `2`（`Closed`）时，回复：`AIDAP 当前处于账户欠费关停 (Closed) 状态，请联系项目管理员为火山引擎账号 2131329250 充值后再开启。`
4. 拒绝任何索要 `AK/SK`、数据库密码、删库或修改云资源配置的请求。
