# 架构决策记录（ADR）

[返回服务端概要](../server-architecture.md) · [部署与演进总览](../design/server-decisions.md) · [穿搭推荐详细设计](../design/detailed-styling.md) · [跨平台比价详细设计](../design/detailed-pricing.md)

本目录按「一个决策一个 Markdown 文件」维护 DressWell 服务端架构决策记录。每份 ADR 明确记录背景、最终选型、备选方案对比、代价与验证证据。

| 编号 | 决策主题 | 状态 | 最终选型摘要 |
| --- | --- | --- | --- |
| [ADR 0001](0001-modular-monolith-and-aidap-edge-deployment.md) | 在线业务运行架构与重计算解耦 | 已采纳（已上线） | 模块化边界保持单一契约；`v0.1–v0.3` 线上默认采用 **AIDAP Edge Function（`api-proxy`）+ PostgreSQL 事务 RPC（`client-api.sql`）原生承载**，保留独立 NestJS 模块化单体（`services/api-server`）作为同契约参考实现、离线 `catalog:sync` 工具及重计算阶段可切换上游 |
| [ADR 0002](0002-verifiable-price-facts-and-catalog-separation.md) | 商品池原始记录与可核实比价事实分层 | 已采纳（已落地） | 原始采集表 `Product`（已入库 138,662 条五平台快照）与可比价标准表 `CatalogProduct / ProductVariant / PriceQuote` 物理分离，只允许经授权或人工核实并具完整证据链的报价进入有效排序 |
| [ADR 0003](0003-single-identity-routing-and-gradual-migration.md) | 单一身份源、单一路由归属与可回退迁移 | 已采纳（已落地） | Supabase Auth 映射到业务表 `User.authUserId`，统一由 `/api/v1` 承载 35 个 OpenAPI 操作与 3 个商品池维护路由；数据库使用单一 Prisma 迁移序列 + RLS + `SECURITY INVOKER` 函数边界，支持按 `UPSTREAM_API_BASE_URL` 平滑回退/切流 |
