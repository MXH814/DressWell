# 服务端架构决策与部署演进总览

[返回概要](../server-architecture.md) · [ADR 独立目录](../adr/README.md) · [穿搭推荐详细设计](detailed-styling.md) · [跨平台比价详细设计](detailed-pricing.md) · [能力与模块交互](styling-search-pricing.md)　｜　2026-12-23，口径已与当前云端实测部署及 [`docs/adr/`](../adr/README.md) 同步。

> **ADR 规范目录**：原有 3 条架构决策已按「一决策一文件」拆分归档至 [`docs/adr/`](../adr/README.md)（含完整备选方案对比、最终选型依据与实测证据）。本页保留总览导航、部署拓扑对比与验收口径，确保仓库既有链接继续有效。

| 决策 | 独立 ADR 文档 | 当前落地状态 |
| --- | --- | --- |
| ADR 01 | [0001：模块化业务边界与 AIDAP Edge 原生在线部署](../adr/0001-modular-monolith-and-aidap-edge-deployment.md) | 已采纳并上线（默认纯 AIDAP Edge 原生；独立 NestJS 保留为备选上游与离线批处理入口） |
| ADR 02 | [0002：商品池原始记录与可核实比价事实分层](../adr/0002-verifiable-price-facts-and-catalog-separation.md) | 已采纳并落地（138,662 条五平台快照留存商品池，核实目录经 `catalog:sync` 桥接） |
| ADR 03 | [0003：单一身份源、单一路由归属与可回退迁移](../adr/0003-single-identity-routing-and-gradual-migration.md) | 已采纳并落地（统一 `/api/v1` 路由、37/37 表 RLS、4 条 Storage 策略与单迁移序列） |

---

## ADR 01　在线业务集中部署，重计算独立执行

完整选型论证与 4 组备选方案对比见 [ADR 0001](../adr/0001-modular-monolith-and-aidap-edge-deployment.md)。

**实际部署方案 vs 备选方案**：

- **线上实际采用（默认）**：AIDAP 自定义路由 `/api/v1` → 原生 Deno Edge Function [`supabase/functions/api-proxy/`](../../supabase/functions/api-proxy/index.ts) + PostgreSQL 事务 RPC [`infra/aidap/client-api.sql`](../../infra/aidap/client-api.sql)（`STABLE dresswell_api_read` + `VOLATILE dresswell_api_call`）。原生承载全部 35 个 OpenAPI 操作与 3 个 `/api/v1/product-pool/*` 维护路由，共享 5 分钟空闲自动休眠，无 `Serverless APIG` ≥ ¥100 余额门槛。
- **备选上游**。独立 [NestJS 服务](../../services/api-server/) 是本地联调和离线目录同步的入口。配置 `UPSTREAM_API_BASE_URL` 后，Edge 将客户端业务请求转到该服务。商品池的统计、导入和批次查询始终由 Edge 直接处理。

```mermaid
flowchart TB
    UI["Web / 移动端（IGA Pages 或本地代理）"] -->|统一 /api/v1| Edge["AIDAP 自定义路由 + Edge api-proxy（实际线上主实现）"]
    UI -->|签名直传与读取| Storage["私有 Storage（dresswell-user-photos / catalog-assets）"]
    Edge --> Auth["Supabase Auth"]
    Edge --> Storage
    Edge --> RPC["PostgreSQL 事务 RPC（client-api.sql）"]
    RPC --> DB[("AIDAP PostgreSQL · 业务事实与 138,662 条商品池")]
    Edge -->|商品池三个路由始终本地处理| Pool["Edge handlePool"]
    Pool --> DB
    Edge -.->|仅业务请求配置 UPSTREAM_API_BASE_URL 后转发| API["备选方案：独立 NestJS API（services/api-server）"]
    API -.-> Auth
    API -.-> Storage
    API -.-> DB
    Ops["维护端 · 商品批量导入"] -->|x-maintenance-token| Edge
    Worker["离线批处理 · catalog:sync 与规划任务"] -.-> DB
    Worker -.-> Provider["授权商品源或人工核验清单"]
    Worker -.-> Index["规划：商品检索索引 / 模型批量提取"]
```

### 代码放在哪里

```text
supabase/functions/api-proxy/   线上实际运行：Deno Edge 原生 35 接口 + 商品池 + 可选上游透传
infra/aidap/client-api.sql      线上实际运行：PG STABLE 只读 RPC + VOLATILE 事务写 RPC（幂等与行锁）
services/api-server/            同契约 NestJS 参考实现、本地 selftest 与离线 catalog:sync 工具
  src/main.ts                   独立 HTTP 上游入口（备选部署模式）
  src/catalog-sync.ts           离线商品池投影与核验清单同步入口
  src/identity/ assets/ wardrobe/ outfits/ candidates/ catalog/ pricing/
  prisma/migrations/            单一数据库迁移序列（云端与本地共用）
```

### 旧项目复用边界

| 旧智能比价助手中的能力 | DressWell 的处理 |
| --- | --- |
| 图像与标签两路检索，主体纠正及上下文筛选 | 复用思路和经过核对的纯函数，泛化鞋类专用输入，保持用户纠正优先 |
| `ModelAdapter`、`TrendOutfit` | 按意图解析、标签提取、向量生成、组合排序拆小接口。趋势商品只能补充灵感，私人穿搭先用本人衣橱 |
| `AnnSearchService` | 旧实现分批读取向量后在应用侧算余弦。保留为小规模离线对照，在线只取索引返回的前若干命中 |
| `SessionTurn`、`CandidateItem` 和导入脚本 | 复用消息、结果快照和批次查询的语义。收藏、规格核实、到手价和衣橱生命周期由新模块管理 |

---

## ADR 02　只让可核实的事实进入比价

完整样本统计、备选方案对比与证据隔离规则见 [ADR 0002](../adr/0002-verifiable-price-facts-and-catalog-separation.md)，详细算价规则见[跨平台比价详细设计](detailed-pricing.md)。

- 线上 `public."Product"` 已按分片幂等方式入库五平台共 **138,662 条**原始记录（闲鱼 48,447、唯品会 44,501、苏宁 40,197、天猫 2,842、淘宝 2,675），`0` 重复 `(platform, externalId)`、`0` 失败批次，保持 `tagStatus = 'pending'`，与可比价表 `CatalogProduct / ProductVariant / PriceQuote` 严格物理隔离。
- 仅经授权或人工核验并通过 `npm run api:catalog-sync -- --bundle` 写入的 `evidence = 'verified'` 报价可参与线上有效排序；`historical` 历史快照与未核实字段统一进入 `excludedQuotes`。

---

## ADR 03　单一身份、单一路由归属、可回退迁移

完整身份模型、三角色隔离、备选方案对比与 RLS 实测证据见 [ADR 0003](../adr/0003-single-identity-routing-and-gradual-migration.md)。

| 迁移阶段 | 已完成落地内容 | 回退策略 |
| --- | --- | --- |
| 1. 基线与单迁移序列 | Prisma 迁移与基线 SQL 合一，37/37 张 `public` 表全部开启 RLS，4 条 Storage 策略与 2 个私有桶生效 | 仅向前修复迁移，不回滚用户数据 |
| 2. 统一 `/api/v1` 契约 | 35 个 OpenAPI 操作与 3 个商品池维护路由全部收敛在 `api-proxy`，CORS 预检放行 `Authorization`、`Content-Type`、`Idempotency-Key` | 按 git 版本回滚 Edge Function 部署 |
| 3. 客户端业务切换 | 对照测试覆盖零元券、输入边界及快照一致性。商品池始终在 Edge | 上游无法连接时业务请求失败，不重放写请求。清空 `UPSTREAM_API_BASE_URL` 并使配置生效后复核统计和查价 |

---

## 部署流水线与验收口径

- **部署记录（北京时间 2026 年 12 月 24 日）**。[自动部署流程](../../.github/workflows/deploy-aidap.yml)调用[部署脚本](../../infra/aidap/bootstrap-cloud.sh)。[19:42 的运行](https://github.com/MXH814/DressWell/actions/runs/51577078216)成功。[19:47 的运行](https://github.com/MXH814/DressWell/actions/runs/51577838141)在第 7 步发布前端时失败。Pages 数据面不可用，CLI 改用管理 API，`dcdn:CreatePagesDeploy` 返回 403。资源上传和环境变量同步成功不能证明该版本已发布。
- **共享环境核验**。当晚只读检查中，`/functions/v1/aidap-health` 显示 `upstreamApi.configured=false`。`/api/v1/health/ready`、`/api/v1/public/examples`、`/api/v1/product-pool/stats` 均返回 200，商品池共 138,662 条。访客请求 `/api/v1/wardrobe/items` 返回 `401 UNAUTHENTICATED`。
- **托管前端核验（当晚 23:33）**。Pages 当前部署 `znamjex3x6` 对应 [#112](https://github.com/MXH814/DressWell/pull/112)。使用有效预览链接读取页面与脚本，脚本仍用同源路径请求公开示例。该地址虽然返回 200，内容却是页面 HTML。同路径直接请求共享网关得到 JSON，含 1 套搭配、3 件单品。[#173](https://github.com/MXH814/DressWell/pull/173) 已在主分支加入可配置网关地址，需发布包含该改动且配置了 `VITE_API_BASE_URL` 的前端，再从托管页复核请求域名、响应类型和三件单品的展示。登录态和真机连续操作另行验收。
- **分阶段真实验收顺序**：

| 交付顺序 | 用真实数据验证什么 | 记录什么 |
| --- | --- | --- |
| ① 穿搭（`v0.1`） | 本人衣橱登录、换鞋、无替代、不可穿与锁定冲突；两账号与访客复核私图隔离 | 从点击到完整预览的耗时、锁定位置改变数、不可穿推荐数、缺项理由和私图拒绝结果 |
| ② 搜款与比价（`v0.2`） | 核验清单导入后按款号查规格、旧衣尺寸对照、两平台同规格有效报价与降级展示 | 首屏耗时、有效平台覆盖、误纳入排序数、单平台/无有效报价降级展示 |
| ③ 收货与反馈（`v0.3`） | 重复留用（同键与并发竞争）、入橱前后两种退货、原搭配断网恢复与试穿反馈回看 | 重复实物数、错误引用数、断网恢复耗时与逐项核对结果 |

课程非功能验收沿用 [SRS v1.0](../requirements-srs.md) 口径：UC-19（100 条报价，5 会话 × 4 轮，20 次全对且至少 19 次 ≤ 2000 ms、单次 ≤ 10 s）与 UC-22（10 套搭配断网 ≥ 10 秒重启后 3 轮均 ≤ 30 s 找回唯一原搭配）。
