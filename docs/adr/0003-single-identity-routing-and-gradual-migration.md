# ADR 0003：单一身份源、单一路由归属与可回退迁移

- **状态**：已采纳（已落地，PR [#78](https://github.com/MXH814/DressWell/pull/78)、[#108](https://github.com/MXH814/DressWell/pull/108)、[#148](https://github.com/MXH814/DressWell/pull/148)）
- **日期**：2026-12-16（初次评审）；2026-12-21（同步全量切换至 `/api/v1` 统一网关与 RLS 复核结果）
- **负责人**：唐正浩（架构／后端）
- **关联文档**：[服务端概要设计](../server-architecture.md) · [数据库设计与第三范式](../design/database-design.md) · [OpenAPI 契约](../api/openapi.yaml)

---

## 1　背景与风险

1. **认证与业务身份一致性**：系统采用 Supabase Auth（GoTrue）处理邮箱注册、登录与 JWT 令牌签发，但衣橱、搭配、候选、优惠资格、作废历史均需要稳定的业务主键与可信角色（`member` / `quote_maintainer`），不能信任客户端自行声明的角色或 `userId`。
2. **数据隐私与三角色隔离（UC-20 / UC-21 / UC-17）**：匿名访客只能查看公开示例，普通成员只能访问本人衣橱与私有图片，`quote_maintainer` 只能维护报价且禁止读取任何私人衣橱；同时必须防止绕过业务 API 直接通过 PostgREST 或 Storage 端点越权读取。
3. **平滑演进与可回退性**：项目从基线 SQL、商品池导入逐步演进到完整 35 接口客户端 API，且未来可能按需将在线流量切回独立 NestJS 上游，迁移期间不得丢失既有数据或造成双写冲突。

---

## 2　最终选型

确立**“单一身份源 + 单一路由归属 + 单一迁移序列 + 防御纵深”**四项原则：

1. **单一身份源与角色隔离**：
   - 登录凭证统一由 Supabase Auth 签发与校验，业务主体通过 `User.authUserId`（唯一索引）映射到持久化 `User.id`；
   - 角色（`member` / `quote_maintainer`）与账号可用状态（`status = 'active'`、`isAnonymous = false`）只从可信业务表 `public."User"` 读取，注册接口硬编码拒绝客户端传入 `role` 字段；
   - 私有图片按 `users/{auth.uid()}/...` 路径隔离在私有 Storage 桶 `dresswell-user-photos`（上限 15 MiB，支持 JPEG/PNG/WebP/HEIC/HEIF），先申请签名直传，再经 `complete` 校验归属、大小与真实魔数类型；批量重签任一越权整批返回 `404`。
2. **单一路由归属与无损切换**：
   - 客户端与维护端全部统一收敛在 AIDAP 自定义路由 `/api/v1/*`（Edge Function `api-proxy`）；
   - [网关分派顺序](../../supabase/functions/api-proxy/index.ts#L143-L187)是先匹配 `poolPath` 并交给 [`handlePool`](../../supabase/functions/api-proxy/product-pool.ts#L124-L145)，再读取 `UPSTREAM_API_BASE_URL`。三个商品池路由始终由 Edge 处理。其余业务请求在未配置上游时由 Edge 原生处理，配置后由网关转发给上游。以 `/api/v1` 为前缀：

     | 请求 | 未配置上游 | 已配置 NestJS 上游 |
     | --- | --- | --- |
     | `GET /product-pool/stats`（公开统计） | Edge | Edge |
     | `POST /product-pool/import`（维护令牌） | Edge | Edge |
     | `GET /product-pool/batches/{batchId}`（维护令牌） | Edge | Edge |
     | `POST /price-comparisons`（成员查价） | Edge + PostgreSQL RPC | NestJS |

   - 上游连接失败时，查价等业务请求返回 `503`，网关不在本地重放。回退时清空该变量并使配置生效，再分别检查商品池统计和查价，避免把商品池可读误判为业务上游可用。
3. **单一数据库迁移序列与纵深安全**：
   - 所有表结构变更纳入 [`services/api-server/prisma/migrations/`](../../services/api-server/prisma/migrations/) 单一迁移序列，空库与已有基线库均可幂等升级；
   - 线上 37/37 张 `public` 业务表全部开启 PostgreSQL RLS，4 条 Storage RLS 策略生效；SQL 事务函数全部采用 `SECURITY INVOKER SET search_path = ''` 且仅授权 `service_role`，并在业务 SQL 中显式叠加 `WHERE "userId" = v_user_id` 双重防线；
   - 所有私有响应、会话和签名地址统一附加 `Cache-Control: private, no-store`，日志不记录令牌、原图或用户敏感明文。

---

## 3　备选方案对比

| 方案 | 优点 | 放弃的原因 |
| --- | --- | --- |
| **方案 A（最终选型）：Supabase Auth 映射 `User.authUserId` + 统一 `/api/v1` 路由 + 单一 Prisma 迁移 + RLS 与显式 `userId` 双重校验** | 身份与角色边界清晰，天然防客户端篡改；37/37 表 RLS + 私有桶策略杜绝直连泄露；单路由归属避免双写与分叉，支持配置级回退 | 登录与续签需经网关多一次与 Auth/User 表的同步校验，需做好 503 `USER_SYNC_FAILED` 降级提示 |
| **方案 B（放弃）：在自研后端重新实现密码哈希、JWT 签发与刷新令牌存储** | 不依赖 Supabase Auth | 重复造轮子且失去与 AIDAP Storage RLS（`auth.uid()`）的原生打通，增加安全漏洞与维护负担 |
| **方案 C（放弃）：客户端直连 PostgREST 与 Storage SDK，仅靠数据库 RLS 控制全部业务逻辑** | 无需编写中间 API 层 | 无法在数据库表级 RLS 中干净表达 35 个 OpenAPI 契约、幂等键回执、复杂只换鞋规则、9 类比价排除原因及多表事务错误码，且容易泄露内部字段 |
| **方案 D（放弃）：拆分多个网关前缀分别指向 Edge 与 NestJS（如 `/api/v1` 与 `/api/v2` 并存）** | 迁移初期看似无需修改既有代码 | 导致客户端维护多套基址与认证状态，写请求跨实现分流后难以保证事务与幂等一致性 |

---

## 4　影响、代价与验证证据

- **正面影响**：前端始终只对接唯一的 `/api/v1` 契约，三类角色（访客、成员、报价维护员）在网关、数据库函数与 Storage 策略三层均实现强隔离。
- **验证证据**：
  - 线上 `GET /functions/v1/aidap-health` 实时检查确认 `37/37` 张 `public` 表已开启 RLS（`unprotectedPublicTables: []`）、4 条 Storage RLS 策略生效、2 个私有存储桶均为 `public: false`；
  - 线上 PostgreSQL 核验 15 个 `dresswell_*` 函数全部为 `SECURITY INVOKER`（`prosecdef = false`），`dresswell_api_read` 为 `STABLE`、`dresswell_api_call` 为 `VOLATILE`；
  - [`services/api-server/test/api.test.mjs`](../../services/api-server/test/api.test.mjs) 验证了跨账号直连 Storage `authenticated` 路径被拒绝（400/403/404）、跨账号批量签图整批 404、`quote_maintainer` 禁止读衣橱/搭配、匿名访客禁止访问任何私人资源。
