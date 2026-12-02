# 穿好（DressWell）分析模型 · 顺序图草稿

- **文档状态**：第 4 课（第 12 周）分析模型草稿，供课堂组间互查及与类图、状态图实体对齐。
- **关联任务**：[#41](https://github.com/MXH814/DressWell/issues/41)
- **依据文档**：[软件需求规格说明书](../docs/requirements-srs.md) · [需求追溯矩阵 v0](../docs/requirements-traceability.md) · [课程检查点](../docs/course.md)
- **协作分工**：臧真宇（`@yuyu-yu-yu`）起草交互顺序图；唐正浩（`@xieluyao60-coder`）核对核心类与服务边界；胡知鱼（`@Chloeee-fish`）核对用例对应关系；方鹭洋（`@fangluyang7-debug`）复核异常路径与状态转换。

---

## 参与者与分析对象命名对齐表

为便于与同期**类图**、**状态图**及后续概要设计对齐，本文件统一采用下表中的分析对象名称（并在右列标出与现有后端数据模型及云端组件的大致对应关系，供架构负责人复核）：

| 顺序图对象 | 职责说明 | 对应需求 / 用例 | 参考映射（待类图定稿对齐） |
| --- | --- | --- | --- |
| `注册用户` / `访客` / `商品数据维护者` | SRS 定义的三类系统参与者 | UC-01 ~ UC-22 | `User` / 角色鉴权 |
| `客户端 (Client)` | 移动端界面、试搭画布、本地状态展示与网络请求 | 全部客户端交互 | Mobile-first Web / PWA |
| `鉴权与权限服务 (AuthGuard)` | 识别登录态、拦截访客越权与校验私有图片归属 | UC-20、UC-21、UC-17 | Supabase Auth + RLS |
| `衣橱与搭配服务 (WardrobeOutfitSvc)` | 管理自有衣物、可穿状态、搭配组合、保存确认与断网重拉 | UC-04、05、07、08、15、22 | `WardrobeItem`、搭配实体 |
| `候选与留用服务 (CandidateLifecycleSvc)` | 管理待购候选、已买待收、确认留用入橱、退货排除与试穿反馈 | UC-06、12、13、14、16 | `CandidateItem`、状态流转 |
| `比价与报价服务 (PriceCompareSvc)` | 凭款号/规格检索报价快照、过滤失效与缺货、按不同平台计数排序、维护失效状态 | UC-01、09、10、17、19 | `Product`、`ExternalSnapshot` |
| `私有图片存储 (PrivateStorage)` | 私有桶保存/签发本人衣物与候选图片，拒绝非本人访问 | UC-04、06、20 | `ImageAsset` / Storage 私有桶 |

---

## 图 1：购前试搭、私有图鉴权、保存确认与断网恢复

- **覆盖用例**：`UC-05`（排除不可穿衣物）、`UC-07`（用已有衣物试搭）、`UC-08`（只换指定单品）、`UC-20`（保护私人衣物照片）、`UC-21`（访客权限边界）、`UC-22`（断网后恢复已保存搭配）
- **关联故事卡**：[#18](https://github.com/MXH814/DressWell/issues/18) · [#20](https://github.com/MXH814/DressWell/issues/20) · [#21](https://github.com/MXH814/DressWell/issues/21) · [#32](https://github.com/MXH814/DressWell/issues/32) · [#33](https://github.com/MXH814/DressWell/issues/33) · [#35](https://github.com/MXH814/DressWell/issues/35)

```mermaid
sequenceDiagram
    autonumber
    actor U as 注册用户
    participant App as 客户端 (Client)
    participant Auth as 鉴权与权限服务
    participant WS as 衣橱与搭配服务
    participant Stg as 私有图片存储

    Note over U,Stg: 阶段 A：打开待购候选并加载可用衣橱（含权限与可穿过滤）
    U->>App: 打开待购候选，进入购前试搭 (UC-07)
    App->>Auth: 校验会话令牌与用户身份
    alt 未登录访客或非本人访问私有资源 (UC-20 / UC-21)
        Auth-->>App: 401/403 拒绝访问私有衣橱与照片
        App-->>U: 拦截私有内容，仅引导查看公开示例
    else 注册用户本人已认证
        Auth-->>App: 返回本人 uid 与授权上下文
        App->>WS: 查询本人衣橱单品列表 (排除不可穿过滤)
        WS-->>App: 返回可穿单品列表与不可穿标记 (UC-05)
        App->>Stg: 请求本人私有衣物图片签发 URL (校验 owner == uid)
        Stg-->>App: 返回限时私有访问地址 (UC-20)
        App-->>U: 展示候选单品 + 可穿自有衣物列表
    end

    Note over U,Stg: 阶段 B：组合试搭、处理不可穿或单品替换 (UC-07 / UC-08)
    U->>App: 选择待购款与自有裤子、鞋组成搭配
    alt 所选单品已标记不可穿 (UC-05 / UC-07 备选)
        App->>WS: 请求同类可穿替代单品
        alt 存在可穿替代项
            WS-->>App: 返回替代单品列表
            App-->>U: 提示原单品不可穿并推荐替代项
        else 无可用替代项
            WS-->>App: 返回空替代结果与缺失品类
            App-->>U: 提示当前衣橱缺少对应品类单品
        end
    else 锁定裤子并要求只换鞋 (UC-08)
        U->>App: 锁定裤子，点击「换一双鞋」
        App->>WS: 请求同场景替代鞋款 (保持已锁单品不变)
        WS-->>App: 返回候选可穿鞋款
        App-->>U: 裤子保持原样，仅更新鞋款展示
    end

    Note over U,Stg: 阶段 C：服务端确认保存与断网重开恢复 (UC-22)
    U->>App: 点击「保存搭配方案」
    App->>WS: 提交组合 (候选规格 + 2 件自有单品 + 状态)
    WS-->>App: 持久化成功，返回唯一 outfitId 与已保存回执
    App-->>U: 显示「已保存」(断网前状态锚点)

    Note over U,App: 客户端断网 >=10s 并结束应用进程，随后恢复网络重开
    U->>App: 联网后以原账号重开，点击「已保存搭配」
    App->>Auth: 恢复原账号会话校验
    Auth-->>App: 会话有效
    App->>WS: 拉取已保存搭配列表及详情 (含单品状态与待购规格)
    WS-->>App: 返回持久化记录 (按 outfitId 去重)
    App-->>U: 30s 内完整呈现原搭配，无重复、无缺项、状态一致
```

---

## 图 2：指定规格跨平台比价、降级展示与失效报价维护

- **覆盖用例**：`UC-01`（指定规格跨平台比价与降级）、`UC-09`（按款号找同款）、`UC-10`（识别过期与待核实报价）、`UC-17`（数据维护者撤下失效报价）、`UC-19`（查价响应时间）
- **关联故事卡**：[#14](https://github.com/MXH814/DressWell/issues/14) · [#22](https://github.com/MXH814/DressWell/issues/22) · [#23](https://github.com/MXH814/DressWell/issues/23) · [#30](https://github.com/MXH814/DressWell/issues/30) · [#31](https://github.com/MXH814/DressWell/issues/31)

```mermaid
sequenceDiagram
    autonumber
    actor U as 注册用户
    actor M as 商品数据维护者
    participant App as 客户端 (Client)
    participant Auth as 鉴权与权限服务
    participant PS as 比价与报价服务

    Note over U,PS: 阶段 A：按款号找同款并提交目标规格查价 (UC-09 / UC-01 / UC-19)
    U->>App: 输入款号或从候选进入，选定目标颜色与尺码 (如黑色 M 码)
    U->>App: 点击「查询比价」(UC-19 计时起点)
    App->>PS: GET 查询报价快照 (款号, 颜色, 尺码, 用户可用优惠资格)

    alt 按款号未命中任何商品记录 (UC-09 备选)
        PS-->>App: 返回未找到匹配项 (保留原查询款号)
        App-->>U: 提示「未找到匹配款号」并保留输入款号供修改
    else 命中商品，执行资格筛选与到手价核算
        PS->>PS: 过滤错规格、缺货及「已失效」报价 (归入异常分区 UC-10)
        PS->>PS: 检查券资格与运费完整性，缺项标为「待核实」且退出排序 (UC-01 补充)
        PS->>PS: 计算有效报价到手价 (标价 - 可用券 + 运费) 并按 platform 去重计数

        alt 有效报价覆盖 >=2 个不同平台 (跨平台通过)
            PS-->>App: 返回跨平台有序列表 (如平台 B 159 元 -> 平台 A 167 元) + 来源/核验时间 + 异常分区
            App-->>U: 标为「跨平台比较」，展示排序结果及来源，单列已失效/待核实项 (<=2s 目标)
        else 仅 1 个平台有有效报价 (含同平台多店)
            PS-->>App: 返回单平台有效列表 + 降级标记 (同平台多店标为「平台内比价」)
            App-->>U: 展示该平台报价，并提示「仅一个平台有有效报价，暂无跨平台比较」
        else 0 个有效平台
            PS-->>App: 返回空有效列表 + 已知原因 (缺货/已失效/待核实)
            App-->>U: 提示「暂无有效报价」并展示失效或待核实记录说明原因
        end
    end

    Note over M,PS: 阶段 B：商品数据维护者标记失效报价 (UC-17)
    M->>App: 提交报价失效变更 (quoteId, 原因：商家链接失效)
    App->>Auth: 校验维护者角色权限 (禁止读写私人衣橱)
    Auth-->>App: 权限通过 (仅限报价状态写权限)
    App->>PS: 更新报价状态为「已失效」并记录核验时间与来源
    PS-->>App: 返回状态更新成功 (后续查价自动移出有效排序)
    App-->>M: 显示报价已下线有效排序，保留历史来源可查
```

---

## 图 3：收货登记、留用复用原搭配、退货排除与试穿反馈

- **覆盖用例**：`UC-12`（登记已买待收）、`UC-13`（留用后复用原搭配）、`UC-14`（路径 A/B 退货并排除推荐）、`UC-16`（保存并回看试穿反馈）
- **关联故事卡**：[#25](https://github.com/MXH814/DressWell/issues/25) · [#26](https://github.com/MXH814/DressWell/issues/26) · [#27](https://github.com/MXH814/DressWell/issues/27) · [#29](https://github.com/MXH814/DressWell/issues/29)

```mermaid
sequenceDiagram
    autonumber
    actor U as 注册用户
    participant App as 客户端 (Client)
    participant CS as 候选与留用服务
    participant WS as 衣橱与搭配服务

    Note over U,WS: 阶段 A：跳转商家下单后回填「已买待收」(UC-12)
    U->>App: 在候选详情页点击「标记已买待收」
    App->>CS: 更新候选状态为 pending_delivery (保留买前搭配关联)
    CS-->>App: 状态更新成功 (不进入可穿推荐池)
    App-->>U: 显示「已买待收」，买前搭配仍可查看

    Note over U,WS: 阶段 B：收货试穿后决定留用或退货 (UC-13 / UC-14)
    alt 决定留用：确认留用并复用买前资料与搭配 (UC-13)
        U->>App: 点击「确认留用」
        App->>CS: 提交留用指令 (candidateId)
        CS->>WS: 复用原图片、已核实款号/色码转为可穿单品 (wearable=true)
        WS->>WS: 将原买前搭配中的候选引用无缝绑定为自有可穿单品
        WS-->>CS: 返回新衣橱单品 ID 与复用后的原搭配
        CS-->>App: 留用完成
        App-->>U: 打开原搭配直接显示同款图片、规格与整套单品，无需重新录入
    else 路径 A：已买待收试穿后直接退货 (UC-14 路径 A)
        U->>App: 点击「办理退货」
        App->>CS: 更新候选状态为 returned，并标记排除推荐
        CS-->>App: 退货状态已记录
        App-->>U: 保留已退货记录，后续可穿推荐不再包含该单品
    end

    Note over U,WS: 阶段 C：入橱后退货与日常试穿反馈记录 (UC-14 路径 B / UC-16)
    opt 路径 B：确认留用入橱后决定退货 (UC-14 路径 B)
        U->>App: 在衣橱详情中点击「登记退货」
        App->>WS: 更新该衣物状态为 returned (wearable=false)
        WS-->>App: 状态更新成功
        U->>App: 请求按场合生成日常搭配 (UC-15)
        App->>WS: 查询可穿单品生成方案
        WS-->>App: 仅返回 wearable=true 单品 (已退货衣物被排除)
        App-->>U: 展示可穿搭配方案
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

## 待组内互查与对齐清单

1. **架构与类图对齐（请 `@xieluyao60-coder` 复核）**：确认上述 5 个逻辑服务（`AuthGuard`、`WardrobeOutfitSvc`、`CandidateLifecycleSvc`、`PriceCompareSvc`、`PrivateStorage`）与类图中的核心分析类及 AIDAP 现有表结构命名一致。
2. **用例与追溯核对（请 `@Chloeee-fish` 复核）**：确认三张图已覆盖 SRS「三个细化场景」（UC-07、UC-01、UC-13）及三类非功能需求（UC-19、UC-20、UC-22）。
3. **异常路径与状态转换复核（请 `@fangluyang7-debug` 复核）**：核对单平台/零有效报价降级、退货路径 A/B、断网恢复去重与状态图中单品生命周期状态名（如 `pending_delivery` / `wearable` / `returned`）是否一致。

---

*AI 辅助说明：本草稿由 AI 辅助依据 `docs/requirements-srs.md` 与 `docs/requirements-traceability.md` 梳理交互链路并生成 Mermaid 源码，由臧真宇（`@yuyu-yu-yu`）核对业务场景、权限边界及验收口径后提交，待组内评审与第 4 课互查定稿。*
