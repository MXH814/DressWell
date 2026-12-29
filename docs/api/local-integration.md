# DressWell 服务端自测与客户端联调

以 [OpenAPI 0.1.0-draft.2](openapi.yaml) 为准。服务端在 [services/api-server](../../services/api-server/) 中实现 42 个操作，构建时从契约生成 TypeScript 类型，运行时读取同一份契约注册路由、鉴权、校验参数并设置成功状态码。

## 先跑接口

在仓库根目录使用 Node.js 24、npm、Bash 和独立的本地 Docker 环境。脚本优先使用 `SUPABASE_BIN` 或 PATH 中的 Supabase CLI。没有安装时，它会在临时目录获取与仓库检查一致的 2.99.0 版 CLI。首次运行需要下载依赖和容器镜像。

```bash
npm run api:selftest
```

[自测脚本](../../services/api-server/test/run-local.sh) 将源码、锁文件和测试图片复制到新建的临时目录。它会安装依赖，编译 API，启动 PostgreSQL 17、GoTrue、PostgREST 和私有 Storage，应用迁移与行级权限策略，再经 HTTP 校验响应。结束时删除本次创建的容器、卷和临时目录。开发者工作区的 `.env` 和云端项目配置不会复制到测试目录。

## 和手机端一起跑

[客户端 #71](https://github.com/MXH814/DressWell/pull/71) 的个人试搭页使用同源 `/api/v1`。将 `CLIENT_DIR` 指向含有 `src/PersonalPreview.tsx` 的客户端目录。脚本会在临时副本中安装该版本锁定的前端依赖，使用 Vite 代理和 Playwright 操作页面。安装了 Deno 时，请求经过实际 Edge 转发逻辑，只有临时副本的监听地址会改为回环地址。

```bash
CLIENT_DIR=/path/to/DressWell/client BROWSER_CHANNEL=chrome npm run api:selftest -- --serve
```

已安装对应 Playwright Chromium 时可以省略 `BROWSER_CHANNEL`。复测自动刷新时，在命令前增加 `LOCAL_JWT_SECONDS=75`。测试会等实际登录令牌过期后点击换鞋。常规联调保留默认的 3600 秒有效期。

如果当前分支还没有个人试搭入口，可在临时目录取出 #71 的客户端。下面的命令不切换当前分支。运行期间让终端保持打开。

```bash
(
  set -e
  preview="$(mktemp -d)"
  trap 'rm -rf -- "$preview"' EXIT
  git fetch --no-tags origin refs/pull/71/head
  git archive FETCH_HEAD:client | tar -x -C "$preview"
  CLIENT_DIR="$preview" BROWSER_CHANNEL=chrome npm run api:selftest -- --serve
)
```

1. 等接口和浏览器检查全部通过，打开终端输出的 [本地试搭页](http://127.0.0.1:55231/)。
2. 点击「我的鞋柜」和「连接个人衣橱」，用终端提示的临时 `member.json` 中的邮箱和密码登录。此账号已通过真实上传接口放入白衬衫、牛仔裤、运动鞋和乐福鞋。
3. 点击「只换鞋」，核对上装、下装的来源和画面不变。只有一双可穿鞋时，应保留原组合并提示缺项。
4. 在终端按 Ctrl+C 结束。临时凭据和所有测试数据随环境销毁。

只需要后端时可直接运行 `npm run api:selftest -- --serve`。默认 API 地址为 `http://127.0.0.1:55230/api/v1`，启用 Deno 时通过 `http://127.0.0.1:55232/api/v1` 访问。以启动时打印的地址为准。Supabase 使用 55220–55222，预览页使用 55231。以上地址限同一台电脑使用。

联调 `v0.2` 候选尺码对照与跨平台比价页面（如 [#96](https://github.com/MXH814/DressWell/pull/96) 的 `DW-101` 通勤短夹克）时，可在启动本地服务时开启隔离模拟快照夹具：

```bash
PRICE_EVIDENCE_MODE=acceptance_fixture npm run api:selftest -- --serve
```

该模式仅在非生产环境生效，会自动为临时测试账号灌入旧通勤夹克成衣尺寸与 `DW-101`（`黑色 M` 跨平台有效报价、`黑色 L` 单平台有效报价、`灰色 M` 缺货无有效报价）。若需将商品池采集记录或人工复核后的跨平台同款清单同步至标准目录，可使用 `npm run api:catalog-sync`（`--project-pool` 投影未核实历史快照、`--bundle` 幂等同步已核实规格报价）。

### 核验清单的更新规则

`--bundle` 按报价 ID 更新，清单没有涉及的报价保持原样。整批在同一事务提交，任意一条校验失败会撤销本次款式、规格、报价、券资格和商品池标记的写入。

- 已作废 ID 的报价、作废记录和券资格保持不变，计入 `skippedInvalidQuotes`，重新上架使用新的报价 ID。
- 对本次写入的有效报价，`eligibleUserIds` 和 `ineligibleUserIds` 一起构成完整资格快照，不做增量追加。任一列表省略等价于该列表为空，同一用户不能同时出现于两边。未列出的用户资格未知。有券且资格未知时，默认排除该报价，用户可选无券模式重算。
- `requirePoolMatch: true` 要求每条报价给出 `poolRef.platform` 和非空的 `poolRef.externalId`，来源平台必须等于报价平台，且组合键能定位已有记录。关闭严格匹配允许独立核验来源，显式指定来源时仍禁止跨平台关联。
- 分类沿用 [OpenAPI 的 GarmentCategory](openapi.yaml)，连衣裙用 `dress`，其他品类用 `other`。
- `--project-pool` 仅登记缺失的款式与规格骨架（新规格尺寸固定为空数组 `[]`），不会覆盖已有款式信息或已有规格的成衣尺寸；只有 `--bundle` 显式传入 `measurements`（按 OpenAPI `Measurement` 校验）才会写入或更新规格尺寸，省略 `measurements` 时保留已有已核实尺寸。

## 成员模型和搜款

Edge 和 NestJS 默认使用规则。启用时，在目标分支的服务端设置 `DRESSWELL_MEMBER_MODELS=true`。使用 GitHub Actions 部署时可在仓库变量中设置同名开关。留空时部署脚本保留 Edge 已有的分支设置，显式设置 `false` 可关闭。模型名由 `CHAT_MODEL_NAME` 与 `VISION_MODEL_NAME` 指定，默认 `bytedance/doubao-seed-2.0-mini`。

服务端仅在鉴权通过后用本次成员令牌请求同分支 HTTPS 网关的 `/v1/chat/completions`，拒绝管理员密钥、匿名密钥、外部地址和重定向。模型只接收用户主动提交的内容。识图只读取本人已确认上传的衣橱照片，选搭只发送条件与候选单品摘要。上述对话和识图请求限时 12 秒。未启用或模型失败时，识别、对话和条件提取返回空建议，选搭回到规则。

设备端以图搜款和采集价比较独立于模型开关。参见[索引准备和联调方法](../../tools/advisor/README.md)。

### 四面试穿

云端构建用 `VITE_SUPABASE_URL` 绑定当前分支，`npm run team` 使用同一个团队网关。设置 `DRESSWELL_TRY_ON=true` 后部署 [try-on 云函数](../../supabase/functions/try-on/index.ts)，保留 JWT 验证。函数使用 `MINIMAX_IMAGE_API_KEY`，或只在 `VISION_MODEL_BASE_URL` 精确指向 `https://api.minimax.cn/v1` 时复用该分支已有的视觉服务密钥。密钥只在云函数读取。修改开关后重新部署函数，确认新的执行实例已载入配置。

1. 成员打开试穿时，`GET /functions/v1/try-on` 验证当前分支的登录令牌与有效成员身份，只返回配置状态、模型名和本分支地址。`ready` 不保证供应商当前有余额。
2. 用户确认后，客户端重新编码本人照片和服饰图片，向同一分支 `POST /functions/v1/try-on` 发送一次。云端固定使用 [MiniMax 图片编辑接口](https://platform.minimax.cn/docs/api-reference/image-generation-h3-edits) 和 `MiniMax-H3-Image`。模型不接收私有资源签名链接。只请求一张 `1664x2496` 的 JPEG 四宫格，尺寸不符时 UI 保留整图。
3. 函数在原有 `WriteReceipt` 表登记请求 UUID、分钟占位和模型名，不写入图片、链接或提示词。重复 UUID 或同一成员同一分钟内的第二次提交返回 409。按最近 24 小时的尝试数限流，每人 10 次，全分支 50 次。失败也可能占用一次尝试。函数等待供应商最长 285 秒，请求中断不自动重试。
4. 未配置 `VITE_SUPABASE_URL` 的环境使用业务接口 `GET /api/v1/outfits/try-on/capability`。该路径仅在成员模型开关开启、分支网关实际列出 H3 图片编辑模型、客户端能独立核对分支时可用。该模式需要网关直接支持 `/v1/images/edits`，与已部署的云函数路径互斥。

## 客户端需要处理的结果

| 操作 | 页面行为 |
| --- | --- |
| `POST /auth/login` | 检查 `confirmationRequired` 和 `user.role`，用本次返回的会话令牌读取私人衣橱。 |
| `POST /outfits/suggestions` | 首次提交场合和手填条件。只换鞋时提交完整 `slots`，锁住其他位置，指定 `replacePosition` 为 `shoes`。预览不会自动保存。 |
| `401 TOKEN_EXPIRED` | 合并并发刷新，调用 `POST /auth/refresh`，替换两个令牌并重发原请求一次。其他 401 回到登录。 |
| 换鞋无替代 | `missing` 包含鞋位和原因。保持原组合，所有位置使用本次响应里的图片地址。 |
| 私有图片 | 先申请上传地址，按 `uploadTarget` 的方法和头直传，再确认上传。应用 Bearer 只发给 API。缺图仍可展示文字。 |
| 断网重试 | 对契约标出幂等键的请求复用原 UUID 和请求体。版本冲突先读最新搭配。报错时附 `requestId`，不要发送令牌或签名 URL。 |

## 目前能验收的范围

- 搭配按本人可穿衣物、场合和手填条件匹配标签。明确选中的待购品可以试搭，退货后停止推荐，原方案仍保留保存时的快照。未启用成员模型时，旧客户端传入 `useAI` 仍按规则搭配。锁定单品或指定换鞋时始终使用规则。
- 选购通过 GET /catalog/discover 按关键词检索历史商品。GET /catalog/products 默认按款号精确匹配，match=keywords 时按品牌、商品标题、款号及颜色筛选。查价前需核对目录商品与规格。
- 比价以指定规格的快照为准。默认 `verified_snapshot` 会排除历史报价并过滤模拟样本。课程验收使用隔离进程中的 `acceptance_fixture`，生产环境禁止此模式。客户端请求不能切换数据模式。
- 账号、衣橱、候选、搭配、反馈和报价维护均经过归属或角色检查。报价维护者不能读取私人衣橱，普通用户不能维护报价。候选留用和退货会在同一个数据库事务里更新关联衣物。

本地验证覆盖接口和 #71 当前已有的个人预览流程。云端部署、真机网络、实时商家报价及尚未开发的客户端页面需要单独记录验收结果。

## 2026 年 12 月 12 日本地验证记录

契约基于 [#78](https://github.com/MXH814/DressWell/pull/78) 的 `98b47fe`。客户端取自 [#71](https://github.com/MXH814/DressWell/pull/71) 的 `a5b2823`，对照[任务 #70](https://github.com/MXH814/DressWell/issues/70) 检查。环境为 Node.js 24.24.0、PostgreSQL 17、Supabase CLI 2.99.0、Deno 2.5.6 和本机 Chrome。每次执行使用独立账号、新建数据库和真实 Storage 对象。

| 检查 | 实测结果 |
| --- | --- |
| [契约接口测试](../../services/api-server/test/api.test.mjs) | 主流程 147 次 HTTP 请求，35 个操作均有成功响应，校验成功和失败响应。中位数 26 ms，P95 为 71 ms。加上独立的历史样本检查共 10 项通过。 |
| [个人试搭](../../services/api-server/test/preview.mjs) | 390 × 844 视口，空衣橱 171 ms，登录至三件衣物及私图可见 286 ms，无替代鞋保留原组合 190 ms。实际令牌过期后收到 401，刷新一次、重发一次，243 ms 完成换鞋。 |
| 异常和重试 | 360 × 800 视口，另一会话把当前鞋改为不可穿，页面在 79 ms 内显示冲突。浏览器断网时 149 ms 提示失败。两次均保留原组合。恢复网络后双击仅发出一次请求，207 ms 换鞋成功。保存列表仍为空。 |
| [比价](../../services/api-server/test/pricing.mjs) | 100 条课程模拟快照，预热后 5 个会话并发跑 4 轮，20 次都得到平台 B 159 元、平台 A 167 元的顺序，P95 为 63 ms，最慢 64 ms。计时包含本机 HTTP 和响应校验。 |
| [历史商品](../../services/api-server/test/evidence.test.mjs) | 默认模式读取 500 条未核实样本并全部排除，耗时 48 ms，有效平台数为 0。 |
| 数据库升级 | 分别验证空库安装和旧基线升级。原账号、衣物和默认值保留。再次部署没有待应用项，Prisma 对比未产生新迁移。 |

上述耗时为单次本机运行记录。课程 NFR-01 要求的限速网络和完整比价页面、NFR-03 要求的断网后退出应用再找回已保存搭配，仍需在对应客户端功能具备后测量。模拟快照仅验证核价逻辑，实际跨平台同款和当期优惠仍待核实。

## 切到共享环境前

共享云端默认采用**纯 AIDAP 一键部署模式**（无需额外开通 `veFaaS` / `Serverless APIG` 或设置 `UPSTREAM_API_BASE_URL`）：

- [Edge 网关](../../supabase/functions/api-proxy/index.ts)直接承载全部 42 个 OpenAPI 客户端接口与 3 个 `/api/v1/product-pool/*` 维护接口；关键写操作与多表事务通过 [PostgreSQL 事务 RPC](../../infra/aidap/client-api.sql)（仅授予 `service_role`）在数据库单事务内完成 `User FOR UPDATE` 行锁与 `WriteReceipt` 幂等重放。
- 若后续需要切到已独立部署的 NestJS 上游，只需在 GitHub Actions 仓库密钥中配置 `UPSTREAM_API_BASE_URL`（不含 `/api/v1`，且与网关自身地址区分），`api-proxy` 会自动透明转发客户端接口并继续直连处理 `/api/v1/product-pool/*`，部署脚本默认不会调用 `ve vefaas`；仅当显式设置仓库变量 `DEPLOY_VEFAAS_API=true` 时才同步托管发布 `veFaaS`。
- 发布结束后，部署门禁必须经统一网关读取 `GET /api/v1/health/ready`、`GET /api/v1/public/examples`（确认返回带单品的 `everyday-denim`）与 `GET /api/v1/product-pool/stats`，任一项不通过即失败退出。
- `services/api-server` 保留为本地参考实现与离线目录同步工具。上表 147 次请求来自当时的 `api.test.mjs` 契约主流程。[CI](../../.github/workflows/check-aidap.yml#L162-L205)另用 `edge-parity.test.mjs` 直接对照 NestJS 和 Edge 的零元券、输入边界与快照一致性。默认模式下的历史样本排除由 `evidence.test.mjs` 检查，比价并发由 `pricing.mjs` 检查。

联调时先在目标环境用专用成员账号检查登录、个人预览、换鞋和私有图片读取。记录接口版本、客户端提交、时间、响应状态、耗时和必要的 `requestId`。另行验证网关对业务接口的转发与数据库迁移状态。
