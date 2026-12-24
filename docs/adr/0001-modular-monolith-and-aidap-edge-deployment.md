# ADR 0001：模块化业务边界与 AIDAP Edge 原生在线部署

- **状态**：已采纳（课程阶段 `v0.1–v0.3` 已部署上线，PR [#106](https://github.com/MXH814/DressWell/pull/106)、[#148](https://github.com/MXH814/DressWell/pull/148)、[#153](https://github.com/MXH814/DressWell/pull/153)、[#159](https://github.com/MXH814/DressWell/pull/159)）
- **日期**：2026-12-16（初次评审）；2026-12-21（补充纯 AIDAP Edge 原生部署实况）
- **负责人**：唐正浩（架构／后端）
- **关联文档**：[服务端概要设计](../server-architecture.md) · [穿搭推荐详细设计](../design/detailed-styling.md) · [跨平台比价详细设计](../design/detailed-pricing.md)

---

## 1　背景与约束

1. **团队规模与维护成本**：5 人课程团队共用单一代码仓，需要一套清晰、可快速联调、易跑全量自动回归的后端架构。
2. **业务一致性要求**：衣橱可穿性检查、搭配草稿生成、指定规格比价（含个人优惠资格）、购后留用与退货都依赖同一套 PostgreSQL 业务事实，且写操作要求强原子性与幂等回执。
3. **云端成本与部署约束**：项目实际部署在火山引擎 AIDAP（`cn-beijing`，工作区 `dandy-ivy-2dcdf546`）。在实测备选方案 `veFaaS + Serverless APIG` 时，发现外部 `Serverless APIG` 存在账号余额 ≥ ¥100 开通门槛，且独立网关不随 AIDAP 5 分钟闲置休眠同步降本；而 `v0.1–v0.3` 的 35 个在线客户端接口不含重视觉推理或离线批算任务。

---

## 2　最终选型

采用**“统一模块化契约 + 线上 AIDAP Edge 原生承载 + 离线批处理／独立 NestJS 备选上游解耦”**的双层落地架构：

1. **线上默认运行态（实际部署方案）**：
   - 由 AIDAP 自定义路由将统一入口 `/api/v1/*` 直接转发至原生 Deno Edge Function [`supabase/functions/api-proxy/`](../../supabase/functions/api-proxy/index.ts)，原生实现全部 35 个 OpenAPI 操作与 3 个 `/api/v1/product-pool/*` 维护路由；
   - 数据一致性由 PostgreSQL 事务 RPC [`infra/aidap/client-api.sql`](../../infra/aidap/client-api.sql) 保障：只读查询走 `STABLE` 函数 `public.dresswell_api_read`（单读快照 + 单 SQL CTE 分页），写操作走 `VOLATILE` 函数 `public.dresswell_api_call`（`User FOR UPDATE` 行锁 + `WriteReceipt` SHA-256 幂等回执），所有函数声明 `SECURITY INVOKER SET search_path = ''` 且仅授权 `service_role`；
   - 共享 AIDAP 统一网关 URL 与 5 分钟空闲自动休眠，无额外网关门槛或常驻服务器成本。
2. **参考实现与重计算／批处理解耦（备选与演进方案）**：
   - 保留独立 TypeScript / NestJS 模块化单体 [`services/api-server/`](../../services/api-server/)，按 `identity / assets / wardrobe / outfits / candidates / catalog / pricing` 划分模块；
   - 作为同契约参考实现、本地 `npm run api:selftest` 验证基线与离线批处理入口（`npm run api:catalog-sync`）；
   - 独立 NestJS 服务就绪后，可用 `UPSTREAM_API_BASE_URL` 切换客户端业务请求的处理方，客户端入口不变。三个商品池路由始终留在 Edge，详见 [ADR 0003](0003-single-identity-routing-and-gradual-migration.md)。

---

## 3　备选方案对比

| 方案 | 优点 | 放弃或降级为备选的原因 |
| --- | --- | --- |
| **方案 A（选用）：Edge 原生承载 + PostgreSQL 事务 RPC** | 复用 AIDAP 网关和数据库，用读快照与行锁分别约束查询和更新。客户端业务可切换至 NestJS，商品池路由仍由 Edge 处理 | 受单次请求时长限制，批量导入与图片特征计算需拆批或独立运行 |
| **方案 B（备选）：Edge 转发客户端业务 + 独立 NestJS 服务** | 可在 `veFaaS + Serverless APIG` 使用 Node.js 生态，承载重型 SDK。商品池仍由 Edge 处理 | 增加网关、函数冷启动和联调成本，当前阶段暂不采用 |
| **方案 C（放弃）：按衣橱、穿搭、目录、比价拆分为多个微服务** | 各服务可独立扩缩容与独立发布 | 5 人团队维护多套部署、分布式事务（留用/退货跨候选与衣橱）和跨服务鉴权成本远高于收益，拖慢迭代速度 |
| **方案 D（放弃）：将离线商品导入、批量识图与在线 API 塞入同一个函数** | 入口最少 | 批处理任务与在线低延迟请求（换鞋、查价 UC-19）耦合超时、内存和重试策略，容易互相拖垮 |

---

## 4　影响、代价与验证证据

- **正面影响**：
  - [历史部署记录](https://github.com/MXH814/DressWell/actions/runs/51226967816)显示 8 个部署步骤曾全部完成。各版本的 Pages 发布状态和共享网关的只读检查分别记录在[部署总览](../design/server-decisions.md)。
  - 两端以 [OpenAPI](../api/openapi.yaml) 为共同契约，CI 用 [生成脚本](../../supabase/functions/api-proxy/generate-contract.mjs) 检查 Edge 契约文件是否同步。
- **需要接受的代价与约束**：
  - Edge 与 NestJS 分别实现同一契约，需维护两份实现。以下证据覆盖的范围不同，不能据此推断所有请求的输出逐字段相同。
    - **契约主流程**。[2026 年 12 月 12 日的本地记录](../api/local-integration.md#L89-L93)中，[`api.test.mjs`](../../services/api-server/test/api.test.mjs) 发出 147 次 HTTP 请求，35 个操作均有成功响应。147 是该次运行的请求数。CI 另在 `acceptance_fixture` 模式下对原生 Edge 运行这套主流程。
    - **两端直接对照**。[`edge-parity.test.mjs`](../../services/api-server/test/edge-parity.test.mjs) 对照零元券、输入边界和并发写入时的读快照一致性（分页总数与列表、报价与历史）。
    - **默认模式**。CI 另起 `verified_snapshot` 环境，使用 [`evidence.test.mjs`](../../services/api-server/test/evidence.test.mjs) 检查未核实样本的排除。三组测试的启动方式及执行顺序见 [AIDAP 工作流](../../.github/workflows/check-aidap.yml#L169-L205)。
  - 离线商品目录同步、大批量图片特征提取与索引发布必须继续在独立脚本或后台任务进程执行，禁止塞入在线 Edge 函数。
