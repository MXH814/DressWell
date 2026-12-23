# DressWell 协作与交付

[创建 Issue](https://github.com/MXH814/DressWell/issues/new/choose) · [里程碑](https://github.com/MXH814/DressWell/milestones) · [团队看板](https://github.com/users/MXH814/projects/1) · [进度与版本说明](https://github.com/MXH814/DressWell/actions/workflows/report.yml)

## 交付日期

以下是小组按 2027 年 1 月 10 日答辩倒排的内部截止日。每次交付要留出联调时间，建议提前两天开 PR。

| 截止日 | 交付范围 | 验收时实际操作 |
| --- | --- | --- |
| [12 月 23 日 · v0.1](https://github.com/MXH814/DressWell/milestone/1) | 衣橱与第一套搭配 | 登记衣物，排除不可穿单品，按场合搭配并局部替换。 |
| [12 月 31 日 · v0.2](https://github.com/MXH814/DressWell/milestone/2) | 买前搭配与比价 | 将待购衣物与已有衣物试搭。按同款同色同码比价，核对来源和更新时间。只有一个有效平台时明确提示。 |
| [1 月 6 日 · v0.3](https://github.com/MXH814/DressWell/milestone/3) | 从购入到日常穿着 | 走通收货、留用入橱、复用搭配和反馈，再演示退货后排除推荐。 |

1 月 7 日至 9 日集中做整体验收、部署核验、缺陷回归、答辩彩排和演示备份。出现延期时在原 Issue 记录原因、受影响场景和调整方案。

## 从接任务到合并

1. **先建 Issue。** 选用户故事、缺陷、工程任务、文档或需求变更表单，填验收条件，设置负责人、类型标签和所属里程碑。已有合适的开放任务就直接使用。缺信息会标记 `needs-info`，按提示补齐。需求变更须先记录评审结论，再同步需求、故事、模型和测试。
2. **从最新 main 开分支。** 例如任务号为 123，分支可取 `feat/123-add-wardrobe`。类型可选 `feat`、`fix`、`docs`、`test`、`ci`、`chore`、`refactor`、`perf`、`build`、`codex`。后半段用小写英文、数字和短横线。检查会比较 Issue 创建时间、PR 创建时间和非合并提交的作者时间。若要复用早期工作，请先说明来源，保留真实时间。GitHub 无法据此证明本地何时创建分支。
3. **填写 PR 模板。** 正文独立一行写 `Closes #123`，只关闭一个能在本次完成的任务。相关故事另写 `Refs #14`。正文中其他关闭语句也会计入，代码示例和 HTML 注释不算关联。合入 main 前，检查会核对 GitHub 实际识别的待关闭任务。写清改动、验证方法和实际结果、AI 参与及人工复核情况。PR 未选里程碑时自动沿用任务的里程碑，已选错时手动修正。
4. **检查并评审。** 在 Checks 查看 `repository-checks`，按失败日志修正。修改 Issue 后，若关联 PR 的检查仍在运行，系统会等它结束，再核对最新提交和任务关联，确认未变才重跑。若等待约 30 分钟后仍未结束，元数据工作流会报错。等原检查结束后，在 Actions 重跑最新的 PR 检查。同步最新 main 后，至少一位其他协作者批准，由作者自行合并。未启用自动合并。合并后核对主任务关闭情况，留好验收记录。

## 自动检查覆盖范围

- 每个 PR 检查协作信息、脚本测试、文档链接、Mermaid 语法、SRS 与矩阵的编号、故事链接格式、领域类及顺序图定位。存在 `docs/api/openapi.yaml` 时校验 OpenAPI。自动检查不能代替对场景和需求语义的评审。
- 改动 `client/` 时运行客户端测试、构建和 Chrome 移动端回归。改动 AIDAP、Supabase 或 API 服务时运行就绪检查和临时环境登录回归。修改公共检查逻辑时两组都运行。应跑的任务失败、取消或跳过都会拦住合并。分支推送对应的 `push-checks` 仅用于提前排错。
- [云端部署](https://github.com/MXH814/DressWell/actions/workflows/deploy-aidap.yml)单独核实实际运行结果和健康检查。[部署修复 #69](https://github.com/MXH814/DressWell/pull/69) 跟踪在 [#68](https://github.com/MXH814/DressWell/issues/68)。测试通过不代表线上已部署。
- 每周日北京时间 20:17 计划生成进度报告，关闭里程碑或手动运行也可生成。在 Actions 的 Summary 看进度，从 `dresswell-progress` 下载统计和版本说明草稿。验收后再由负责人发布版本。
- 个人 Projects 看板由有项目权限的维护者同步。在可信工作区用已授权的 GitHub CLI 运行 `python .github/scripts/sync_board.py` 预览，追加 `--apply` 写入。草稿对应 In Progress，待审或已批准待合并对应 In Review，退修对应 Changes Requested。Done 包含已关闭的条目，实际合入数以报告为准。不要把个人令牌放进仓库。

## PR 元数据检查无法启动时

如果 [Issue and PR metadata](https://github.com/MXH814/DressWell/actions/workflows/metadata.yml) 显示 `Startup failure`，先看运行页面的 **Annotations**。当提示公开仓库限制 `pull_request_target` 时，即使 `repository-checks` 已通过，PR 也可能没有自动继承里程碑。

1. 仓库所有者在 **Settings → Actions → Policies** 核对[元数据工作流策略](https://github.com/MXH814/DressWell/settings/actions/rules/31766)。路径仅匹配 `.github/workflows/metadata.yml`，启用的事件仅为 `issues` 和 `pull_request_target`。策略保存在仓库设置中，迁移仓库或改名时要重新核对路径。
2. 放行前核对[工作流](../.github/workflows/metadata.yml)只从受保护的默认分支加载脚本。保留 PR 代码的独立只读检查，勿在有写权限的任务中执行 PR 分支代码。详见 [GitHub 安全说明](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)。
3. 验收时，选择已有负责人、类型标签和里程碑的真实任务。开一个指向 main 的关联 PR，暂不手填里程碑，确认新运行成功且 PR 继承了任务里程碑。再核对一次正常的 Issue 更新也成功。历史启动失败记录会保留，逐一核对受影响的在途 PR 是否缺少里程碑。

## 过渡记录

启用时在途的 PR #69、#71、#78、#91、#95、#96、#97 保留原分支和原说明，仍须核对原任务、负责人、类型和里程碑。新 PR 使用上面的完整规则。

早期 PR #12、#39、#40 分别与后续的 Issue #13、#47、#56 有关，不能据此认定当时已先建任务。#83 和 #89 当时没有单独的先行任务。统一在 [#98](https://github.com/MXH814/DressWell/issues/98) 记录流程改进，保留历史时间和原始评审记录。
