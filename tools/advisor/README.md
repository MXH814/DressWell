# 商品搜款联调

会员可以从「我的衣橱 → 拍照搜款」进入，或从新版首页进入「拍照比价」，选图后点「用这张图搜相似款」。登录后可按图、按文字或组合搜索，勾选多件比较采集价，预览搭配，确认后保存待购和搭配。入口为 `/?advisor=1`。单独的联调站构建时可设 `VITE_ADVISOR_ENABLED=true`，即使预览服务重定向时清空查询参数也能直接进入。

## 本地复现

1. 在客户端执行 `npm ci` 和 `npm run advisor:prepare`。脚本校验 [MediaPipe MobileNet V3 Small](https://developers.google.com/edge/mediapipe/solutions/vision/image_embedder) 的固定版本和 SHA-256，把模型和随 npm 包安装的 WASM 放到同源静态目录。离线时可用 `npm run advisor:prepare -- /path/to/mobilenet_v3_small.tflite`。请使用 HTTPS 或本机 localhost，浏览器需支持 WebAssembly、Web Crypto 和 DecompressionStream。脚本把模型和运行文件压缩并切成至多 96 KiB 的分块，选图后按需加载，失败时只重试未取全的分块，在本机核对完整文件的摘要后再运行。开发与构建会自动准备和校验模型，已有本机缓存时直接复用。建库需单独执行，不随构建下载商品图片。
2. 在仓库根目录运行 `npm ci` 及 `bash services/api-server/test/run-local.sh --serve`。独立实例准备好后，脚本会打印一次性账号文件路径。同级 `local.env` 中的 `DB_URL` 是本次本机测试库连接。不要使用云端或开发者环境文件。
3. 在根目录另开终端，用 Python 3.11 在仓库外安装工具。只处理获准使用的公开商品图。工具不接受任意站点，不带 Cookie、不跟随跳转，不写原图，除非显式指定 `--example` 保存首张原图供召回测试。

   ```bash
   work="$(mktemp -d)"
   uv venv --python 3.11 "$work/venv"
   uv pip install --python "$work/venv/bin/python" mediapipe==0.10.21 pillow 'psycopg[binary]'
   "$work/venv/bin/python" tools/advisor/index.py "$work/products.ndjson" --per-platform 12 --example "$work/query.webp"
   # DW_LOCAL_TEST_URL 只取自第 2 步隔离实例中的 DB_URL
   "$work/venv/bin/python" tools/advisor/load.py "$work/products.ndjson" --seed-sample
   cd client
   VITE_API_BASE_URL=http://127.0.0.1:55232 VITE_ADVISOR_ENABLED=true npm run dev -- --host 127.0.0.1
   ```

   本机没有 Deno 时将上面端口换成脚本实际打印的 Nest 端口。加载程序仅允许回环地址和指定的隔离测试库端口。示例图片保留原始编码，测试前按实际类型命名。可用 `--catalog` 传入与 [商品样本](../../data/products.sample.json) 相同结构的合规批次。验收后用 Ctrl+C 关闭实例，清理工作目录。

## 检索与比价边界

- 客户端选框沿用旧版 QueryImagePreprocessService 的归一化坐标与最小尺寸。原图、裁剪图均留在设备。服务器保存 1024 维归一化特征、选框、对话和结果，将这些信息视为成员隐私。静态托管时把模型目录和构建产物同时发布。
- 旧版购物条件提取和序号引用逻辑迁入 [advisor.ts](../../supabase/functions/api-proxy/advisor.ts)。输入只接受文本、可选特征或上轮快照标识。Nest 和 Edge 共用解析器和 [数据库事务](../../infra/aidap/client-api.sql)。用户锁、写回执、上轮可见顺序与版本检查保证重试和并发可验证。图片向量只在首轮保存。支持“前两双”“第二款”“不用券”“最多三百元”“不限颜色”“换一批”和“重置筛选”。本版用规则解析，可用具体的品类词或款号重新找。
- 图片检索仅使用同模型、同维度、同来源图片地址的视觉向量。归一化点积用于小批量精确检索，价格排序先保留相似度最高的 60 条，页面最多显示 12 件。文字检索可以查未打标的商品。建索引不会提升商品审核状态。大批量扩库前需要重新压测或启用向量索引。
- 采集价格按人民币分比较。尺码属于用户需求，不能由标题推断库存。有效且有核验时间的报价须匹配来源链接、平台、货品和规格，才显示规格选项。选定规格后调用既有核价接口，重新校验库存、资格、优惠和运费。原始 SKU、图片相似或历史标价都不能支撑同款到手价。
- 选中商品保留上轮价格，调整预算后可能超出预算。仅预览不写入待购，收藏并试搭会先创建待购项，再复用衣橱推荐。试搭是人台示意，不生成真人图片。

## 隔离部署与回退

先确认 AIDAP 非默认分支、独立 Pages 项目以及构建时的 `VITE_API_BASE_URL` 指向同一联调网关。检查继承的转发地址和模型配置。只在目标分支应用客户接口 SQL、发布原生 Edge 函数，并通过独立静态项目分发前端。不要把工作区默认部署脚本直接用于预览。联调站采用独立测试账号，测试结束移除一次性数据。回退时可停用预览入口，恢复该分支的上一版本，保留主站绑定与原商品表不变。


## AIDAP 模型接入

原生 Edge 和 NestJS 可在运行环境显式设置 `DRESSWELL_MEMBER_MODELS=true`，重新部署后生效。只在成员身份验证通过后使用本次访问令牌调用当前分支的 `/v1/chat/completions`。此模式固定使用分支自身的 HTTPS 地址，不接受自定义模型地址。模型名分别读 `CHAT_MODEL_NAME` 和 `VISION_MODEL_NAME`，默认使用豆包 Seed 2.0 mini。模型调用消耗分支配额。未启用时照常支持手填、规则选搭、设备端搜图和采集价比较。旧的外部模型地址和密钥不再生效。

「用这张图搜相似款」在设备端提取特征。「发送给 AI 识别」需要把图片上传到衣橱存储并交给视觉模型，两种操作分开触发。选中商品后可从当前衣橱试搭、收藏并保存，之后回到衣橱的待购清单或已保存搭配查看。历史采集价和已核验的同规格报价分开展示。
