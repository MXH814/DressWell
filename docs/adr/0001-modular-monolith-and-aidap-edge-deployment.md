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
   - 当后续引入高耗时视觉模型推理、向量索引或独立扩容需求时，只需为 `api-proxy` 配置 `UPSTREAM_API_BASE_URL`（并按需开启 `DEPLOY_VEFAAS_API=true`），即可将在线请求平滑透传到独立 NestJS 服务，客户端零改动。

---

## 3　备选方案对比

| 方案 | 优点 | 放弃或降级为备选的原因 |
| --- | --- | --- |
| **方案 A（最终选型）：AIDAP Edge 原生承载 + PG 事务 RPC，保留独立 NestJS 备选上游** | 零额外网关门槛与常驻费，随 AIDAP 5 分钟休眠省电；单 SQL 快照与 `FOR UPDATE` 事务保证强一致性；通过 CI 双实现等价测试锁定与 NestJS 行为一致；未来配置 `UPSTREAM_API_BASE_URL` 即可平滑外迁 | Edge 函数受单次请求时长限制，因此严禁将离线批量导库、批量向量计算塞入 Edge，批处理必须独立运行 |
| **方案 B（降级为重计算备选）：`api-proxy` 仅做反代 + 独立 NestJS 部署在 `veFaaS + Serverless APIG`** | 具备完整 Node.js 常驻/容器生态，便于未来承载重型 SDK 或本地缓存 | 实测 `Serverless APIG` 存在 ≥ ¥100 余额门槛，且新增一层网关与函数冷启动链路，增加 5 人团队运维与联调复杂度；`v0.1–v0.3` 阶段性价比低 |
| **方案 C（放弃）：按衣橱、穿搭、目录、比价拆分为多个微服务** | 各服务可独立扩缩容与独立发布 | 5 人团队维护多套部署、分布式事务（留用/退货跨候选与衣橱）和跨服务鉴权成本远高于收益，拖慢迭代速度 |
| **方案 D（放弃）：将离线商品导入、批量识图与在线 API 塞入同一个函数** | 入口最少 | 批处理任务与在线低延迟请求（换鞋、查价 UC-19）耦合超时、内存和重试策略，容易互相拖垮 |

---

## 4　影响、代价与验证证据

- **正面影响**：
  - 全 8 步云端自动部署（`Deploy to Volcano Engine AIDAP` [run 51226967816](https://github.com/MXH814/DressWell/actions/runs/51226967816)）一次跑通，35 个 OpenAPI 接口与 138,662 条商品池在线可验。
  - 前端与后端共用一份生成的契约校验代码（[`supabase/functions/api-proxy/generate-contract.mjs`](../../supabase/functions/api-proxy/generate-contract.mjs)），CI 强制校验契约同步。
- **需要接受的代价与约束**：
  - 需同时维护 Edge（Deno + SQL RPC）与参考实现（NestJS + Prisma）两套代码的契约一致性；通过 [`services/api-server/test/edge-parity.test.mjs`](../../services/api-server/test/edge-parity.test.mjs) 在同一套实库 CI 中对两套运行时执行 147 请求契约与边界对照测试，防止行为漂移。
  - 离线商品目录同步、大批量图片特征提取与索引发布必须继续在独立脚本或后台任务进程执行，禁止塞入在线 Edge 函数。
