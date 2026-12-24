# ADR 0002：商品池原始记录与可核实比价事实分层

- **状态**：已采纳（已落地，PR [#104](https://github.com/MXH814/DressWell/pull/104)、[#110](https://github.com/MXH814/DressWell/pull/110)，关联 Issue [#75](https://github.com/MXH814/DressWell/issues/75)、[#109](https://github.com/MXH814/DressWell/issues/109)）
- **日期**：2026-12-16（初次评审）；2026-12-21（纳入 138,662 条入库复核与桥接落地实况）
- **负责人**：唐正浩（架构／后端）
- **关联文档**：[数据库设计与第三范式](../design/database-design.md) · [跨平台比价详细设计](../design/detailed-pricing.md) · [商品数据质量规范](../../data/product-quality.md)

---

## 1　背景与数据证据

对仓库[五平台样本](../../data/README.md)（500 条）执行只读统计（单次本地统计耗时 5.77 ms）发现：

- `rawPayload.attributes.category` 存在显著噪声与粗粒度归类（鞋类 398 条、服装 39 条、通用 58 条、食品 4 条、电子产品 1 条）；
- 289 条含 `modelLine`，其中 82 条超过 40 个字符，实为卖家营销标题而非标准款号；
- 原始层缺少可直接用于同款核对的非空 `styleCode`、`color`、`size`，500 条均标记有货，仅 200 条有非空 `rawPayload.capturedAt`。

在 [#75](https://github.com/MXH814/DressWell/issues/75) 全量导入后，线上 `public."Product"` 表已落库五平台共 **138,662 条**记录（闲鱼 48,447、唯品会 44,501、苏宁 40,197、天猫 2,842、淘宝 2,675），`0` 重复 `(platform, externalId)`、`0` 失败批次，且全部保留 `tagStatus = 'pending'`、`searchableProducts = 0`。如果直接用原始商品表参与比价，必然出现跨款错比、起售价误导、过期快照混入有效排序等严重失真。

---

## 2　最终选型

严格执行**“原始采集记录 → 可检索记录 → 可比价标准规格报价”三层物理分离**，并配合独立维护入口与桥接同步：

1. **原始商品池层（`ProductImportBatch` / `Product`）**：
   - 保留独立维护路由 `GET /api/v1/product-pool/stats`、`POST /api/v1/product-pool/import`、`GET /api/v1/product-pool/batches/{batchId}`，校验独立 `x-maintenance-token`（与成员/`quote_maintainer` 会话完全隔离）；
   - 按 `(platform, externalId)` 建唯一约束，分片幂等写入，保留原始 `rawPayload`、价格文本与采集时间，禁止直接从浮点 `priceValue` 核价。
2. **标准款与可比价事实层（`CatalogProduct` / `ProductVariant` / `PriceQuote` / `CouponEligibility` / `QuoteStatusChange`）**：
   - 仅允许经授权商品源或人工复核的同款、同色、同码报价，通过离线桥接工具 [`services/api-server/src/catalog/bridge.ts`](../../services/api-server/src/catalog/bridge.ts)（`npm run api:catalog-sync -- --bundle`）写入 `evidence = 'verified'` 的正式报价；
   - 通过 `--project-pool` 从商品池投影的记录只能生成 `evidence = 'historical'` 的未核实历史快照，绝不进入有效排序，也不覆盖已存在的正式核实记录或规格成衣尺寸；
   - 课程模拟验收数据固定标注 `evidence = 'simulated'`，仅在非生产环境显式开启 `PRICE_EVIDENCE_MODE=acceptance_fixture` 时可见。
3. **检索与索引演进边界**：
   - 款号查询优先走标准款与品牌索引；未来向量检索先在独立索引版本验证召回与延迟后再切流，禁止在线请求扫描全量商品池。

---

## 3　备选方案对比

| 方案 | 优点 | 放弃的原因 |
| --- | --- | --- |
| **方案 A（最终选型）：商品池 `Product` 与标准目录/报价表物理分离 + 显式证据级别（`verified / historical / simulated`）** | 原始 138,662 条数据可安全留存与反复清洗，绝不污染在线比价；每笔有效到手价均有完整来源、规格、运费、优惠与核验时间依据；支持已作废报价防重放覆写 | 增加了商品清洗与核验清单同步环节；在未同步核验清单前，线上标准目录表默认为空 |
| **方案 B（放弃）：直接用原始 `Product` 表按标题相似度或爬虫标价排序比价** | 省去人工核验与桥接同步，上线立即可显示大量价格 | 标题“起售价”常对应缺货或不同色码（如访谈 A03 灰色 139 元冒充黑色 M 码），运费与个人券无法核实，违背 SRS UC-01 / UC-10 核心验收标准 |
| **方案 C（放弃）：在线查价时调用大模型解析标题并实时估算同款到手价** | 看似覆盖面广、无需维护标准款表 | 大模型延迟不可控（违反 UC-19 2 秒 P95 目标），且容易把相似款误判为同款、捏造优惠资格，无法提供可复算的事实证据 |

---

## 4　影响、代价与验证证据

- **正面影响**：彻底杜绝了“历史抓取价、标题起售价、跨色码低价”污染比价榜单的问题，满足第三范式与可审计追溯要求。
- **验证证据**：
  - 138,662 条五平台原始记录已通过分片幂等入库与线上 `verify-product-pool.py` 验活；
  - [`services/api-server/test/bridge.test.mjs`](../../services/api-server/test/bridge.test.mjs) 验证了并发投影防竞态、`--bundle` 整批事务回滚、已作废报价防覆写（`skippedInvalidQuotes`）及严禁跨平台关联；
  - [`evidence.test.mjs`](../../services/api-server/test/evidence.test.mjs) 验证默认模式下未核实的历史报价不会进入有效排序，模拟报价不会作为正式证据展示。
  - [`pricing.mjs`](../../services/api-server/test/pricing.mjs#L59-L137) 使用 100 条模拟报价，检查 5 个会话并发执行 4 轮时的排序，以及券资格、平台去重和作废幂等。样本和耗时见[本地记录](../api/local-integration.md#L92-L93)。
