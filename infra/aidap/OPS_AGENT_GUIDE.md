# DressWell 群聊专属运维 Agent（`蓝色大肥鱼`）能力与架构手册

飞书群「`DressWell Lab`」中的 **`@大肥鱼`**（运行于开发机 `feishu-dresswell-bot.service`，Isolated DeepSeek Harness）已装配完整的火山引擎 AIDAP 专属电闸管控、答疑、真机排障与 24×7 巡检能力。

---

## 1. 权限隔离与防注入双保险

1. **云端 IAM 硬隔离（子账号 `dresswell-ops-bot` / 策略 `DressWellOpsSwitchOnlyPolicy`）**：
   - **唯一拥有电闸权**：全团队仅 `大肥鱼` 持有 `aidap:StartWorkspace`、`aidap:StopWorkspace`、`aidap:SuspendWorkspace` 权限；GitHub Actions CI（`dresswell-ci`）及其他成员均已被 `Explicit Deny` 剥夺启停与删除权限。
   - **只读可观测性授权**：已授权只读查询实例/分支/算力/操作审计（`aidap:Describe*`）、AI Gateway 额度与今日消耗（`DescribeBaasAIGlobalQuota`、`DescribeBaasAIUserSummaries`）及火山引擎账户余额（`billing:QueryBalanceAcct`）。
   - **密钥与破坏性操作硬拦截（`Explicit Deny`）**：云端直接 `403 AccessDenied` 拦截读取任何业务密钥或数据库密码（`DescribeAPIKeys`、`DescribeSupabaseDeployEnvVars`、`DescribeDBAccountConnection`）以及删库/删实例/重置分支/改规格操作。
2. **开发机进程沙箱隔离**：
   - `大肥鱼` 禁用任意 `bash` / `fs` 工具，所有运维能力均通过受控只读/电闸 MCP 服务（`dresswell-aidap-ops-mcp.mjs`，工具命名空间 `mcp__aidap_ops__*`）暴露；云端 AK/SK 仅保存在 `0600` 权限的 `config/secrets.env` 中，不进入模型 Prompt。

---

## 2. 群内直接可用的 9 项运维能力（怎么 `@大肥鱼`）

| 场景 | 群内触发示例 | 底层执行机制 |
| --- | --- | --- |
| **1. 开启 / 硬关停 / 浅休眠** | `@大肥鱼 开启AIDAP` / `@大肥鱼 关闭AIDAP` / `@大肥鱼 让AIDAP休眠` | 调用 `aidap_power_switch`（`Stopped` 状态下外部任何流量与 CI 均无法唤醒，0 算力费；开启后 Supabase 与 PostgreSQL 均设 **5 分钟空闲自动休眠**） |
| **2. 定时开启自动拉闸** | `@大肥鱼 把AIDAP开2小时` / `@大肥鱼 取消定时关机` | 持久化 `autoOffAt` 倒计时，到点由 `gateway.mjs` 后台守护自动切回 `Stopped` 并群内播报 |
| **3. 夜间 02:00 防忘关兜底** | 自动运行（如需熬夜可说 `@大肥鱼 今晚通宵联调别关`） | 每日北京时间 `02:00` 检查，若未登记通宵豁免且实例未 `Stopped`，自动拉闸锁死防半夜脚本跑费 |
| **4. 群友使用答疑** | `@大肥鱼 本地.env怎么连AIDAP？` / `怎么往库里导商品？` / `iOS怎么传HEIC照片？` | 调用 `aidap_knowledge_guide` 检索官方配置、Prisma/导数命令、iOS 15MB 私有桶直传协议与 CI 规范 |
| **5. 联调报错真机排障** | `@大肥鱼 接口报503怎么回事？` / `为什么搜不到商品？` / `帮我排查一下AIDAP` | 调用 `aidap_diagnose(probe_http="force")` 真机探测控制面、网关延迟、数据库连通性、RLS 与日志审计 |
| **6. 每日 10:00 定期巡检 & 手动巡检** | 每日 `10:00` 自动发卡 / 随时发 `@大肥鱼 巡检一下` 或 `@大肥鱼 /aidap` | 休眠态下零成本只读巡检（不唤醒实例）；运行态下同步采集全栈健康度 |
| **7. 火山账户余额与防删库预警** | `@大肥鱼 火山账号还剩多少钱？`（巡检自动包含） | 实时读取账号 `2131329250` 可用余额：`< ¥5` 黄色提醒，`<= ¥1` 或欠费 `Closed` 触发紧急告警（防欠费超 7 天销毁数据库） |
| **8. 豆包 AI Gateway 配额排查** | `@大肥鱼 查一下今日AI额度` | 查询 `bytedance/doubao-seed-2.0-mini` 今日已用 Token（上限 `500万/日`）与识图张数（上限 `200张/日`） |
| **9. 业务就绪度快照 & GitHub 部署联动** | `@大肥鱼 现在库里有几件商品？刚合入main部署成功了吗？` | 通过云端 `service_role` 内部脱敏 RPC `dresswell_ops_readiness()` 统计 26 张表 RLS、商品池/用户/会话计数，并联动检查 `MXH814/DressWell` 最新提交与 Actions 状态 |

---

## 3. 命令行备用入口（管理员本机）

管理员本机同样保留了独立开关脚本 [`ops-switch.sh`](./ops-switch.sh)（读取 `~/.volcengine/dresswell-ops-bot-credentials.env`）：

```bash
bash infra/aidap/ops-switch.sh status   # 查看状态
bash infra/aidap/ops-switch.sh on       # 开启实例
bash infra/aidap/ops-switch.sh off      # 硬关停锁死
bash infra/aidap/ops-switch.sh sleep    # 立即浅休眠
```
