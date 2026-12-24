# 穿好（DressWell）分析模型 · 顺序图草稿

- **文档状态**：第 4 课（第 12 周）分析模型互查修订稿，已对照 [SRS v1.0](https://github.com/MXH814/DressWell/releases/tag/v1.0)、[核心分析类图](class-diagram.md) 及 [第四课核对记录](../docs/week4-requirements-review.md) 补齐异常、超时与失败分支。
- **关联任务**：[#41](https://github.com/MXH814/DressWell/issues/41)
- **依据文档**：[软件需求规格说明书](../docs/requirements-srs.md) · [需求追溯矩阵 v1.0](../docs/requirements-traceability.md) · [核心分析类图](class-diagram.md) · [课程检查点](../docs/course.md)
- **协作分工**：臧真宇（`@yuyu-yu-yu`）起草交互顺序图并按客户端交互原型与组内评审修订；唐正浩（`@xieluyao60-coder`）已完成架构与分析类对齐（`6faf475`）；胡知鱼（`@Chloeee-fish`）核对用例对应与基线边界；方鹭洋（`@fangluyang7-debug`）复核异常路径、超时判据与状态转换。

---

## 参与者与分析对象命名对齐表

本文件与已合入的[核心分析类图](class-diagram.md)（PR #45）及待审的候选状态图（PR #46）保持同一套领域命名：

| 顺序图对象 | 职责说明 | 对应需求 / 用例 | 参考映射（与类图及 AIDAP 对齐） |
| --- | --- | --- | --- |
| `注册用户` / `访客` / `商品数据维护者` | SRS 定义的三类系统参与者 | UC-01 ~ UC-22 | `User` / 角色鉴权 |
| `客户端 (Client)` | 移动端主流程界面（试搭间、同款比价、衣橱、今日穿搭、搭配册），负责换装展示、最低到手价优先呈现与按需展开、本地状态与网络请求 | 全部客户端交互 | 移动端 Web / PWA（手机 App 形态） |
| `鉴权与权限服务 (AuthGuard)` | 校验会话、角色和资源归属，拦截访客、其他账号及维护者越权 | UC-17、UC-20、UC-21 | 登录标识对应 `User.authUserId`，本人资源关联业务 `User.id` |
| `衣橱与搭配服务 (WardrobeOutfitSvc)` | 管理自有衣物、可穿资格、搭配保存与恢复、试穿反馈 | UC-04、05、07、08、15、16、22 | `WardrobeItem`；`Outfit`、`OutfitSlot`、`StylingRequest`、`TryOnFeedback` 为分析类 |
| `候选与留用服务 (CandidateLifecycleSvc)` | 管理待购候选、已买待收、确认留用入橱、放弃留用及退货 | UC-06、07、12、13、14 | `PurchaseCandidate` 为分析类；AIDAP `CandidateItem` 是查询快照条目，可作为候选来源 |
| `比价与报价服务 (PriceCompareSvc)` | 按款号/规格检索报价快照、核对优惠与运费、按不同平台去重排序、维护失效状态 | UC-01、09、10、17、19 | `Product`、`ProductVariant`、`PriceQuote`、`ComparisonResult`、`QuoteStatusChange` |
| `私有图片存储 (PrivateStorage)` | 按本人权限签发访问地址，拒绝非本人及未登录请求 | UC-04、06、20 | `ImageAsset` 与 Storage 私有桶，签发前校验 `ownerUserId` |

---

## 图 1：购前试搭、私有图鉴权、保存确认与断网恢复

- [编辑图 1 的 Mermaid 源码](try-on-sequence.mmd) · **覆盖用例**：`UC-05`（排除不可穿衣物）、`UC-07`（用已有衣物试搭及正常重开）、`UC-08`（只换指定单品）、`UC-20`（保护私人衣物照片）、`UC-21`（访客权限边界）、`UC-22`（断网后恢复已保存搭配及失败判据）
- **关联故事卡**：[#18](https://github.com/MXH814/DressWell/issues/18) · [#20](https://github.com/MXH814/DressWell/issues/20) · [#21](https://github.com/MXH814/DressWell/issues/21) · [#32](https://github.com/MXH814/DressWell/issues/32) · [#33](https://github.com/MXH814/DressWell/issues/33) · [#35](https://github.com/MXH814/DressWell/issues/35)

```mermaid
sequenceDiagram
    autonumber
    actor G as 访客
    actor O as 其他账号
    actor U as 注册用户
    participant App as 客户端 (Client)
    participant Auth as 鉴权与权限服务
    participant CS as 候选与留用服务
    participant WS as 衣橱与搭配服务
    participant Stg as 私有图片存储

    opt 访客访问验证 (UC-21)
        G->>App: 打开公开示例
        App-->>G: 展示独立发布的公开内容 (PublicExample)
        G->>App: 直接请求私人衣橱、搭配或照片
        App->>Auth: 校验私人资源访问权限
        Auth-->>App: 拒绝访问
        App-->>G: 不返回私人内容
    end
    opt 其他账号使用同一私有照片标识 (UC-20)
        O->>App: 请求该照片
        App->>Auth: 校验登录身份与照片归属
        Auth-->>App: 拒绝访问
        App-->>O: 不返回图片或签发地址
    end

    Note over U,Stg: 阶段 A：打开待购候选并加载可用衣橱（含权限与可穿过滤）
    U->>App: 打开待购候选，进入试搭间 (UC-07)
    App->>Auth: 校验会话和候选归属
    break 会话无效或资源不属于当前用户
        Auth-->>App: 拒绝访问
        App-->>U: 无法打开私人内容
    end
    Auth-->>App: 返回本人授权上下文
    App->>CS: 读取本人的待购候选及规格
    CS-->>App: 返回候选及可用来源
    App->>WS: 查询本人的可穿衣橱单品 (UC-05)
    WS-->>App: 返回可穿单品列表
    App->>Auth: 校验同一私有照片归属 (UC-20)
    Auth-->>App: 本人授权通过
    App->>Stg: 以本人权限请求私有图访问地址，桶策略核对身份
    Stg-->>App: 返回限时访问地址
    App-->>U: 展示候选与可穿自有衣物（按上装/下装/鞋履切换）

    Note over U,Stg: 阶段 B：组合试搭、处理不可穿或单品替换 (UC-07 / UC-08)
    U->>App: 在试搭间选择待购款与自有裤子、鞋组成搭配
    App->>WS: 校验所选衣物当前可穿并生成组合
    alt 所选单品已标记不可穿 (UC-05 / UC-07 备选)
        WS-->>App: 返回可穿替代项或缺失品类
        App-->>U: 提示改选替代项，无替代项时显示缺项
    else 组合有效
        WS-->>App: 返回待购候选与自有单品组合
        App-->>U: 展示试搭结果并区分待购和自有单品
    end
    opt 组合可用，用户锁定裤子并要求只换鞋 (UC-08)
        U->>App: 锁定裤子，切换或请求「换一双鞋」
        App->>WS: 请求同场景替代鞋款 (保持已锁单品不变)
        alt 有可穿鞋款
            WS-->>App: 返回候选鞋款
            App-->>U: 仅更新鞋款，保留已锁定的裤子
        else 无可穿鞋款
            WS-->>App: 返回缺少鞋款
            App-->>U: 提示缺项，保留原搭配
        end
    end

    Note over U,Stg: 阶段 C：服务端确认保存、正常重开与断网恢复及失败分支 (UC-07 / UC-22)
    U->>App: 确认有效组合后点击「保存搭配方案」
    App->>WS: 提交组合 (候选规格 + 2 件自有单品 + 状态)
    break 保存未成功
        WS-->>App: 返回失败
        App-->>U: 提示保存失败，可重试
    end
    WS-->>App: 持久化成功，返回唯一 outfitId 与已保存回执
    App-->>U: 显示「已保存」(断网前状态锚点，正常重开按同 outfitId 读取)

    Note over U,App: 客户端断网 >=10s 并结束应用进程，随后恢复网络以原账号重开 (20Mb/5Mb/50ms)
    U->>App: 点击「已保存搭配」(UC-22 计时起点)
    App->>Auth: 恢复原账号会话校验
    alt 会话失效或网络异常导致无法进入「已保存搭配」列表
        Auth-->>App: 校验失败或连接中断
        App-->>U: 提示无法打开已保存搭配列表，本轮恢复失败
    else 会话有效，进入列表并校验恢复完整性
        Auth-->>App: 会话有效
        App->>WS: 拉取本人的已保存搭配列表
        alt 列表请求失败或超 30 秒未返回
            WS-->>App: 返回错误或超时
            App-->>U: 提示列表加载失败或超时，本轮恢复失败
        else 列表返回成功
            WS-->>App: 返回已保存搭配记录
            opt 列表未完整展示单品、状态或规格时打开原搭配详情 (此操作计入 30 秒总耗时)
                U->>App: 点击目标搭配查看详情
                App->>WS: 按原 outfitId 读取搭配详情
                WS-->>App: 返回三件单品、状态和待购规格 (或错误/超时)
            end
            alt 耗时 <=30s 且原 outfitId 唯一、三件单品与待购规格及状态均与断网前一致
                App-->>U: 完整展示唯一原搭配 (UC-22 计时终点，本轮通过)
            else 找不到原 outfitId、同标识重复、单品/规格缺项、状态不一致或总耗时 >30s
                App-->>U: 显示异常/缺项/重复/超时提示，判定本轮恢复失败
            end
        end
    end
    Note over U,App: UC-22 按同一初始数据独立测试 3 轮，3 轮均须在 30 秒内完整找回且无重复才通过
```

---

## 图 2：指定规格跨平台比价、降级展示与失效报价维护

- **覆盖用例**：`UC-01`（指定规格跨平台比价、待核实展示与降级）、`UC-09`（按款号找同款）、`UC-10`（识别过期与待核实报价）、`UC-17`（数据维护者撤下失效报价及权限边界）、`UC-19`（查价响应时间与 10 秒超时判据）
- **关联故事卡**：[#14](https://github.com/MXH814/DressWell/issues/14) · [#22](https://github.com/MXH814/DressWell/issues/22) · [#23](https://github.com/MXH814/DressWell/issues/23) · [#30](https://github.com/MXH814/DressWell/issues/30) · [#31](https://github.com/MXH814/DressWell/issues/31)
- **可编辑图源**：[指定规格比价顺序图](price-comparison-sequence.mmd)

```mermaid
sequenceDiagram
    autonumber
    actor U as 注册用户
    actor M as 商品数据维护者
    participant App as 客户端 (Client)
    participant Auth as 鉴权与权限服务
    participant PS as 比价与报价服务

    Note over U,PS: 阶段 A：按款号找同款、规格查价、降级展示与超时失败 (UC-09 / UC-01 / UC-10 / UC-19)
    U->>App: 输入款号或从试搭间进入比价，选定目标颜色与尺码 (如黑色 M 码)
    U->>App: 点击「查询比价」(UC-19 计时起点)
    App->>PS: 提交目标规格与会话凭证，请求已采集报价快照
    PS->>Auth: 校验登录会话
    break 会话无效
        Auth-->>PS: 拒绝查询
        PS-->>App: 返回登录要求
        App-->>U: 提示登录
    end
    Auth-->>PS: 返回当前用户的授权上下文

    alt 单次查询超过 10 秒未返回或服务异常 (UC-19 超时/错误失败)
        PS-->>App: 请求超时 (>10s) 或查询失败
        App-->>U: 提示查价超时或失败，记该次验收失败
    else 按款号未命中任何商品记录 (UC-09 备选)
        PS-->>App: 返回未找到匹配项 (保留原查询款号)
        App-->>U: 提示「未找到匹配款号」并保留输入款号供修改
    else 命中商品，执行资格筛选、待核实拆分与到手价核算
        PS->>PS: 排除错规格、缺货与「已失效」报价，保留来源及原因 (UC-10)
        PS->>PS: 核对用户优惠资格与运费；券资格或运费未知的标为「待核实」并退出有效排序 (UC-01 补充)
        PS->>PS: 计算有效报价到手价 (标价 - 可用券 + 运费) 并按 platform 去重计数

        alt 有效报价覆盖 >=2 个不同平台 (跨平台通过)
            PS-->>App: 返回跨平台有序列表 (如平台 B 159 元 -> 平台 A 167 元)、来源/核验时间及异常/待核实分区
            App-->>U: 标为「跨平台比较」，优先突出当前最低到手价并完整呈现有效排序与来源 (UC-19 计时终点)；已失效及待核实项另列，可折叠查看可核实标价与具体待确认项
        else 仅 1 个平台有有效报价 (含同平台多店)
            PS-->>App: 返回单平台有效列表 + 降级标记 (同平台多店标为「平台内比价」) + 异常/待核实项
            App-->>U: 展示该平台最低及有效报价、来源与待确认项，并提示「仅一个平台有有效报价，暂无跨平台比较」(UC-19 计时终点)
        else 0 个有效平台
            PS-->>App: 返回空有效列表 + 已知原因 (缺货/已失效/待核实及具体待确认项)
            App-->>U: 提示「暂无有效报价」，单列已失效或待核实记录（含可核实标价与缺失条件，补齐后可重新纳入排序）
        end
    end
    Note over U,App: UC-19 从点击「查询比价」至正确列表和来源完整可见止；100 条固定快照预热后 5 并发×4 轮共 20 次均正确、至少 19 次 <=2s，任一次 >10s 或结果错误即失败

    Note over M,PS: 阶段 B：商品数据维护者标记失效报价与权限边界 (UC-17)
    opt 商品数据维护者尝试越权访问私人衣橱或照片 (UC-17 边界)
        M->>App: 请求读取或修改用户私人衣橱/照片
        App->>Auth: 校验维护者角色权限
        Auth-->>App: 拒绝访问 (维护者仅具报价状态写权限)
        App-->>M: 拒绝返回或修改任何私人衣橱数据
    end
    M->>App: 提交报价失效变更 (quoteId, 原因：商家链接失效)
    App->>PS: 提交报价状态更新与会话凭证
    PS->>Auth: 校验维护者角色权限
    alt 无报价维护权限
        Auth-->>PS: 拒绝授权
        PS-->>App: 拒绝修改
        App-->>M: 显示无权操作
    else 有报价维护权限
        Auth-->>PS: 仅允许更新报价状态
        PS->>PS: 将 PriceQuote 标为「已失效」，记录原因和状态变更时间 (QuoteStatusChange)
        PS-->>App: 返回成功，保留原报价来源和状态历史
        App-->>M: 显示该报价已移出有效排序
    end
```

---

## 图 3：收货登记、留用复用原搭配、放弃留用、退货排除与试穿反馈

- **覆盖用例**：`UC-12`（登记已买待收）、`UC-13`（留用复用原搭配及放弃留用备选）、`UC-14`（路径 A/B 退货保留历史并排除后续推荐）、`UC-16`（保存并回看试穿反馈）
- **关联故事卡**：[#25](https://github.com/MXH814/DressWell/issues/25) · [#26](https://github.com/MXH814/DressWell/issues/26) · [#27](https://github.com/MXH814/DressWell/issues/27) · [#29](https://github.com/MXH814/DressWell/issues/29)
- **可编辑图源**：[留用、退货与试穿反馈顺序图](keep-return-sequence.mmd)
- **范围说明**：本图中的 `UC-15` 仅验证两条退货路径后的可穿单品过滤排除；日常搭配的手填场合与条件、推荐理由及缺项提示由 [SRS](../docs/requirements-srs.md) 与 [类图](class-diagram.md) 中的 `StylingRequest` 承接。

```mermaid
sequenceDiagram
    autonumber
    actor U as 注册用户
    participant App as 客户端 (Client)
    participant CS as 候选与留用服务
    participant WS as 衣橱与搭配服务

    Note over U,WS: 阶段 A：跳转商家下单后回填「已买待收」(UC-12)
    U->>App: 在候选或比价页点击「登记已买待收」
    App->>CS: 更新候选状态为 pending_delivery (保留买前搭配关联)
    CS-->>App: 状态更新成功 (候选尚未入橱，不进入可穿推荐池)
    App-->>U: 显示「已买待收」，买前搭配仍可查看

    Note over U,WS: 阶段 B：收货试穿后决定留用、放弃留用或直接退货 (UC-13 / UC-14 路径 A)
    alt 决定留用：确认留用并复用买前资料与搭配 (UC-13)
        U->>App: 点击「确认留用」
        App->>CS: 提交留用指令 (candidateId)
        CS->>CS: 开启留用事务
        CS->>WS: 在事务内复用原图片和已核实规格，登记可穿的 WardrobeItem
        WS-->>CS: 返回新单品标识或写入失败
        opt 单品写入成功
            CS->>CS: 候选置为 kept 并关联衣橱单品，保留原 candidateId 后提交
        end
        alt 留用事务提交成功
            CS-->>App: 返回留用成功
            U->>App: 打开原搭配
            App->>WS: 按原 outfitId 读取整套搭配
            WS->>CS: 按原 candidateId 查找已关联的衣橱单品
            CS-->>WS: 返回关联和原规格
            WS-->>App: 返回原搭配、同一图片及规格
            App-->>U: 展示原搭配及整套单品，无需重新录入
        else 写入或提交失败
            CS->>CS: 确认回滚，保留原 pending_delivery 和原搭配
            CS-->>App: 回滚完成后返回留用失败
            App-->>U: 提示留用保存失败，可重试
        end
    else 放弃留用且未登记退货 (UC-13 备选)
        U->>App: 试穿后暂不留用，取消确认或返回
        Note over App,CS: 取消时无留用或退货请求，保留候选、未入橱资格与原搭配
        App-->>U: 仍显示「已买待收」，候选不进入可穿推荐池
    else 路径 A：已买待收试穿后直接退货 (UC-14 路径 A)
        U->>App: 点击「登记退货」
        App->>CS: 已买待收的候选转为 returned，不新增衣橱单品
        CS-->>App: 退货状态已记录并保留历史
        App-->>U: 展示已退货状态
        U->>App: 请求日常可穿推荐 (UC-15)
        App->>WS: 查询当前可穿衣橱单品
        WS-->>App: 仅返回可穿衣物，路径 A 退货候选被排除
        App-->>U: 展示可穿搭配方案
    end

    Note over U,WS: 阶段 C：入橱后退货与日常试穿反馈记录 (UC-14 路径 B / UC-16)
    opt 路径 B：确认留用入橱后决定退货 (UC-14 路径 B)
        U->>App: 在衣橱详情中点击「登记退货」
        App->>CS: 登记留用后的退货，核对本人候选及关联单品
        CS->>CS: 开启退货事务
        CS->>WS: 在事务内将关联单品的 wearability 标为「已退货」
        WS-->>CS: 返回衣橱状态写入结果
        opt 衣橱状态写入成功
            CS->>CS: 候选置为 returned，保留历史关联后提交
        end
        alt 退货事务提交成功
            CS-->>App: 返回退货登记成功
            U->>App: 请求按场合生成日常搭配 (UC-15)
            App->>WS: 查询可穿单品生成方案
            WS-->>App: 返回由当前可穿衣物组成的搭配，退货单品被排除
            App-->>U: 展示可穿搭配方案
        else 写入或提交失败
            CS->>CS: 确认回滚，保留原 kept、衣橱状态、关联及原搭配
            CS-->>App: 回滚完成后返回退货登记失败
            App-->>U: 提示退货登记失败，可重试
        end
    end

    U->>App: 在搭配详情录入试穿反馈 (如「牛仔裤配帆布鞋裤脚蹭地」) (UC-16)
    App->>WS: 保存反馈文本并关联该搭配与涉及单品
    WS-->>App: 保存成功
    U->>App: 后续重新打开该搭配组合
    App->>WS: 查询搭配详情与历史反馈
    WS-->>App: 返回搭配及关联试穿反馈
    App-->>U: 清晰展示历史反馈与涉及单品，供下次换单品参考
```

---

## 客户端交互原型对齐与后续变更议题

1. **与当前移动端交互原型的一致性**：本稿三幅顺序图已与第 4 课前组内体验的移动端试搭间原型对齐——试搭页围绕「上装／下装／鞋履」切换、单品锁定替换与按需查看尺码对照，底部一键跳转比价；比价页优先呈现目标规格的当前最低到手价，其余有效报价、优惠券开关与已排除报价按需展开，并衔接「登记已买待收 → 留用入橱 / 退货」闭环。
2. **群内新讨论功能（待按变更流程评估，不越出 SRS v1.0 基线）**：2026-12-03 组内讨论提出后续可补充 **「个人中心（昵称与基础设置）」「身高／体重等身体参数录入」及「基于参数生成 2D 静态人物／卡通上身试穿效果」**。按已发布的 [SRS v1.0](https://github.com/MXH814/DressWell/releases/tag/v1.0)，身材档案选码与虚拟试衣当前属于后续延后项，本次第 4 课互查稿严格对齐 SRS v1.0 范围，不擅自扩写基线；后续如需纳入增量开发，将由团队通过 [需求变更入口 #47](https://github.com/MXH814/DressWell/issues/47) 提交变更申请，评审通过后再同步更新 SRS、类图与顺序图。
3. **独立图源**：[图 1 购前试搭与断网恢复](try-on-sequence.mmd)、[图 2 指定规格比价](price-comparison-sequence.mmd)、[图 3 留用、退货与试穿反馈](keep-return-sequence.mmd)。各用例对应的图号与阶段见[需求追溯矩阵 v1.0](../docs/requirements-traceability.md)。

---

## 组内评审与修订跟踪

- **架构与类图对齐（`@xieluyao60-coder`）**：已在提交 `6faf475` 完成模型实体与 AIDAP 映射对齐，与已合入的[类图](class-diagram.md)（PR #45）一致。
- **组长评审与异常路径复核（`@MXH814`、`@fangluyang7-debug`、`@Chloeee-fish`）**：本轮修订已逐项落实以下意见，请复审确认：
  1. 图 1 补齐 `UC-22` 计时起点、打开详情计入 30 秒耗时，以及无法进列表、找不到原标识、重复、缺项、状态不一致、超 30 秒等失败分支；明确 `UC-07` 正常重开复用同一 `outfitId`。
  2. 图 2 明确 `UC-19` 计时终点与单次 >10 秒超时/错误失败分支；补齐 `UC-01` 待核实报价展示可核实标价与具体待确认项，并补入 `UC-17` 商品数据维护者越权访问私人衣橱被拒的边界。
  3. 图 3 补齐 `UC-13` 放弃留用且未退货时保持 `pending_delivery` 与未入橱资格的分支、留用与路径 B 退货保存失败保护，以及路径 A 退货后核对 `UC-15` 推荐排除。

---

*AI 辅助说明：本修订稿由 AI 辅助依据 SRS v1.0、[第四课核对记录](../docs/week4-requirements-review.md)、PR #42 评审意见及组内讨论梳理异常分支与 Mermaid 源码，由臧真宇（`@yuyu-yu-yu`）核对交互流程、验收口径与文档检查结果后提交。*
