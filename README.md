<div align="center">

# 字景 · Glyphscape

面向 [Komari Monitor](https://github.com/komari-monitor/komari) 的字符场景公开状态页主题 —— 页首可随心切换**锦鲤池塘**与**幽灵鬼域**，联动明暗配色、点阵地球仪、链路延迟色块与双币种成本折算。

[![Release](https://img.shields.io/github/v/release/Ethan2258/monitor-theme-Glyphscape?style=flat-square&color=c8623f)](https://github.com/Ethan2258/monitor-theme-Glyphscape/releases/latest)
[![License](https://img.shields.io/github/license/Ethan2258/monitor-theme-Glyphscape?style=flat-square&color=5f8a52)](LICENSE)
[![Komari](https://img.shields.io/badge/Komari-%E4%B8%BB%E9%A2%98-a370f7?style=flat-square)](https://github.com/komari-monitor/komari)
[![Size](https://img.shields.io/badge/%E5%AE%89%E8%A3%85%E5%8C%85-~0.8%20MiB-6d6861?style=flat-square)](https://github.com/Ethan2258/monitor-theme-Glyphscape/releases/latest)

[快速安装](#快速安装) · [界面预览](#界面预览) · [核心亮点](#核心亮点) · [交互与快捷键](#交互与快捷键) · [Ping 延迟配置](#ping-延迟配置) · [主题设置](#主题设置) · [本地开发](#本地开发)

</div>

![字景 · Glyphscape 主题封面](screenshots/cover.png)

> [!NOTE]
> 本主题从 Monitor 主题移植为 Komari 主题，主题标识仍为 `inkpond`。需要较新的 Komari 版本：使用 `common:getNodes`、`common:getNodesLatestStatus`、`common:getRecords` 公共 RPC 与托管主题设置（`theme_settings`）。界面与截图取自改造前，数值口径已改为 Komari 的计费周期与流量类型。

---

## 快速安装

### 方式一：在 Komari 后台安装主题包（推荐）

前往 [Releases](https://github.com/Ethan2258/monitor-theme-Glyphscape/releases/latest) 下载 `theme.zip`（**不要**下载 `Source code` 压缩包），在 Komari 后台的**主题**页面上传安装，安装完成后设为当前主题。

主题包根目录包含 `komari-theme.json`、`dist/` 与预览图；也可以自行构建后执行 `npm run pack` 生成同样的 `theme.zip`。

### 方式二：发布到主题市场

Komari 主题市场读取主题仓库 GitHub Release 中可直接安装的 ZIP 与 SHA-256 校验值。发布 `v*` 标签时，本仓库的 Release 工作流会自动构建并上传 `theme.zip` 和 `theme.zip.sha256`。

---

## 界面预览

### 双字符场景对比

| | 锦鲤池塘（`pond`） | 幽灵鬼域（`wraith`） |
|---|---|---|
| **互动彩蛋** | 字符锦鲤在页首游弋，点击空白水面可撒鱼食吸引鱼群 | 字符幽灵在坟地上空飘荡，鼠标悬停时围拢、点击即惊散 |
| **浅色主题** | 暖纸 | 雾白灰绿阴天 |
| **深色主题** | 暖墨 | 无月长夜 |
| **字符引擎** | [ascii-pond](https://github.com/stqfdyr/ascii-pond) | [ascii-ghost](https://github.com/Ethan2258/ascii-ghost) |

### 页面截图

| 锦鲤池塘 · 暖纸（浅色） | 幽灵鬼域 · 阴天（浅色） |
|---|---|
| ![锦鲤池塘浅色](screenshots/scene-pond.png) | ![幽灵鬼域浅色](screenshots/scene-wraith.png) |
| **幽灵鬼域 · 长夜（深色）** | **节点详情与资源监控** |
| ![幽灵鬼域深色](screenshots/scene-wraith-dark.png) | ![节点详情与资源监控](screenshots/node-detail.png) |
| **卡片三网延迟与多维筛选** | **多线延迟图表（削峰与区间缩放）** |
| ![卡片三网延迟与多维筛选](screenshots/latency.png) | ![多线延迟图表](screenshots/latency-chart.png) |

---

## 核心亮点

- **双字符场景与零闪烁联动配色**：锦鲤池塘配暖纸/暖墨，幽灵鬼域配灰绿阴天/无月长夜，访客可在页头随时切换或收起。字符自动避让文字与卡片，滚离视野或切到后台自动停帧省电；切换场景、明暗或进出详情页全程平滑无闪烁，标签页与顶栏图标随场景自动联动。
- **Komari 节点与实时状态**：每 2 秒轮询 `common:getNodesLatestStatus` 绘制 CPU、内存、硬盘、实时网速、连接数、进程数与运行时间；每 30 秒刷新节点基础信息。隐藏节点与私有站点遵循 Komari 自身的访客权限，已登录管理员还能看到私有备注。
- **点阵地球仪与地区胶囊筛选**：细密墨点勾勒全球陆地，彩色脉动珠子标记节点所在国家/地区（`region` 支持两字母代码、国旗 Emoji 或国家名称），支持拖拽惯性旋转与静止自动休眠；点击珠子或地区标签即可按地区筛选，列表栏同步呈现带国旗的可关闭筛选胶囊。
- **Ping 任务延迟色块与多线图表**：卡片底部、列表视图与详情页展示电信/联通/移动（或自定义名称）Ping 任务的当前延迟、丢包率与绿/黄/红时段色块条（按偏离常态分深浅，划过逐格查看毫秒值）；详情页内置支持**削峰**、**拖拽区间缩放**与单探测点显隐的多线延迟曲线。`-1` 样本按超时处理。
- **双币种成本折算与计费周期**：总览统计月均支出与剩余价值（支持人民币 / 美元主副双币展示与跨币种价格排序，每日自动同步多源公开汇率，亦可一键关闭外网请求）；按 Komari 的 `billing_cycle`（天数）折算月费，自动识别 `¥`、`$`、`HK$`、`€` 等货币写法。
- **流量计费口径与周期重置**：按节点的 `traffic_limit_type`（`sum` / `max` / `min` / `up` / `down`）计算本期已用流量并与配额比较；今日流量由当日网络历史中累计上下行计数器的差值估算；从 Komari 流量账本给出的周期起止时间展示下次重置日期、时刻与剩余天数。
- **约 `0.8 MiB` 零图表库依赖与瞬时切页**：详情页采用零依赖自绘 SVG 图表（在线率条、CPU、内存与 Swap、网络速率、硬盘、TCP/UDP 与进程数），历史数据通过 `common:getRecords` 按像素预算请求降采样，支持意图预取与共享缓存；点击「后台」直接进入 Komari 管理端 `/admin`。
- **卡片 / 列表双视图与高效检索**：支持分组标签、状态筛选（离线 / 流量预警 / 即将到期）、实时关键词检索、10 种排序及**列表视图点击列头快捷排序**；1280px 宽表格完整展示免横滚，卡片与列表切换顺滑自然。

---

## 交互与快捷键

| 操作 / 快捷键 | 效果 |
|---|---|
| `/` | 任意位置快速聚焦搜索框 |
| `Esc` | 清空并退出搜索框，或关闭已打开的下拉菜单 |
| 点击卡片 / 表格 / 详情「延迟」区 | 直达该节点详情页「网络延迟」图表 |
| 点击列表视图列头 | 按当前列升/降序排列；再次点击恢复默认排序 |
| 点击地球仪珠子或地区标签 | 按国家/地区筛选节点；点击列表栏地区胶囊一键清除 |
| 点击池塘空白水面 / 悬停并点击鬼域 | 锦鲤池塘撒鱼食引鱼；幽灵鬼域悬停聚拢、点击惊散 |
| 聚焦详情图表后按 `←` `→` | 键盘逐点移动时间游标，支持读屏播报 |

---

## Ping 延迟配置

主题默认开启「显示延迟」；当 Komari 后台尚未创建 Ping 任务时，卡片底部的延迟区会自动隐藏。配置步骤：

1. **添加 Ping 任务**：打开 Komari 后台的 **Ping 任务** → **添加**，按需创建电信、联通、移动三个任务。名称建议包含 `电信` / `联通` / `移动`（或 `CT` / `CU` / `CM`），主题会自动识别并按 **电信 → 联通 → 移动** 排序展示。
2. **选择探测目标与节点**：在任务中选择要探测的节点（`clients`）以及探测目标与类型（`icmp` / `tcp` / `http`）。延迟值按毫秒展示，丢包或超时记为 `-1`。
3. **自定义顺序或探测点**：如需指定其他任务或自定义顺序，可在主题设置的「显示的探测点」中用逗号分隔填写任务名称（例如 `电信,联通,移动`）；留空时自动匹配三网名称，没有匹配则取前三个任务。
4. **等待首批数据**：保存后等待一个探测周期，刷新公开页即可在卡片底部、列表视图与详情页看到延迟与丢包。

> [!TIP]
> 公开页的延迟历史来自 `common:getRecords`（`type: "ping"`）；卡片色块与详情页曲线共用同一份规范化数据，因此详情页的曲线、丢包统计与卡片摘要保持一致。

---

## 主题设置

在 Komari 后台 **主题 → 字景主题设置** 中修改（读取自 `komari-theme.json` 的 `configuration` 托管配置，保存后通过 `/api/public` 的 `theme_settings` 公开；设置项公开可读，仅控制展示，不影响节点权限）。

### 基础与版式

| 设置项（key） | 类型 | 默认值 | 说明 |
|---|---|---|---|
| 公告（`notice`） | 文本 | 空 | 显示在首页顶部，纯文本，留空不显示 |
| 显示总览（`show_summary`） | 开关 | 开 | 页首在线数、实时网速、本期流量、月均支出、剩余价值与最近到期概览 |
| 显示地球仪（`show_globe`） | 开关 | 开 | 页首点阵地球仪与地区筛选标签 |
| 显示搜索与排序（`show_toolbar`） | 开关 | 开 | 节点列表栏右侧的搜索框与排序选择器 |
| 默认配色（`color_mode`） | 选择 | `auto` | `auto` 跟随系统；`light` 浅色（暖纸 · 阴天）；`dark` 深色（暖墨 · 长夜）。访客自选优先，保存在 `appearance` |
| 页脚文字（`footer`） | 文本 | 空 | 显示在页面底部，留空不显示 |

### 价格与汇率

| 设置项（key） | 类型 | 默认值 | 说明 |
|---|---|---|---|
| 显示价格（`show_price`） | 开关 | 开 | 卡片与详情页的续费价格、计费周期与剩余价值 |
| 显示月均支出（`show_cost`） | 开关 | 开 | 总览区的月均支出与剩余价值合计 |
| 主要货币（`primary_currency`） | 选择 | `CNY` | `CNY` 人民币 / `USD` 美元；另一币种并行显示 |
| 实时汇率（`live_rates`） | 开关 | 开 | 浏览器每日从 Cloudflare、jsDelivr、欧洲央行取最新汇率；关闭则用内置汇率且零外网请求 |

### 延迟

| 设置项（key） | 类型 | 默认值 | 说明 |
|---|---|---|---|
| 显示延迟（`show_ping`） | 开关 | 开 | 卡片底部、列表视图与详情页显示 Ping 任务延迟色块（绿 `<100 ms`、黄 `100–250 ms`、红 `≥250 ms` 或超时）与丢包率 |
| 显示的探测点（`ping_probes`） | 文本 | 空 | 逗号分隔的任务名称（如 `电信,联通,移动`）；留空自动选三网，否则取前三个 |
| 色块时间范围（`ping_hours`） | 选择 | `1` | 卡片色块条覆盖窗口：`1` / `6` / `24` 小时 |

### 背景场景

| 设置项（key） | 类型 | 默认值 | 说明 |
|---|---|---|---|
| 显示背景场景（`pond`） | 开关 | 开 | 关闭后隐藏页首字符场景；开启时访客可在页头切换「锦鲤 / 幽灵 / 收起」 |
| 默认场景（`scene`） | 选择 | `pond` | `pond` 锦鲤池塘 / `wraith` 幽灵鬼域，各自联动明暗配色，访客自选优先 |
| 允许投喂（`pond_feed`） | 开关 | 开 | 仅对锦鲤池塘生效，允许点击空白水面撒鱼食 |
| 锦鲤数量（`pond_fish`） | 选择 | `auto` | 仅对锦鲤池塘生效：`auto` 按窗口大小 / `few` 少 / `many` 多 |

---

## 路由与反代说明

- `/` 为节点列表页；`/node/{uuid}`（可带 `?tab=latency`）为节点详情页。
- `/admin` 与 `/terminal` 始终由 Komari 内置界面接管，主题不会替换它们。
- 主题自身只读取 Komari 公开接口：`/api/public`、`/api/me` 与 `/api/rpc2`（`common:getNodes`、`common:getNodesLatestStatus`、`common:getRecords`）。
- 若 Komari 前置了按路径白名单放行的反向代理或 WAF，除 `/` 与 `/assets/` 外，还需放行 `/node/`、`/flags/`、`/favicon.svg`、`/boot.js` 与 `/api/`。

---

## 本地开发

```bash
npm ci
npm run demo                                        # 本地演示：使用 mock/ 模拟服务，内置 30 个模拟节点，无需 Komari 后端
KOMARI_ORIGIN=https://monitor.example.com npm run dev   # 连接真实 Komari 服务作为数据源
npm run build && npm run lint && npm test           # 构建、静态检查与单元测试
npm run pack                                        # 构建并生成可安装的 theme.zip 与校验值
```

演示模式支持通过 URL 参数快速调试：`?theme=dark`、`?config={"notice":"…"}`、`?reset`。模拟服务独立放在 `mock/` 目录（见 `mock/README.md`），只用于本地 `npm run demo`，不参与主题构建，也不会打进 `theme.zip`。陆地位图由 `npm run land` 基于 Natural Earth 数据生成并已提交至仓库，日常构建无需重新生成。

构建与打包产物统一放在项目的 `output/` 目录：`output/dist/` 是编译生成的代码，`output/theme/` 中是可安装的 `theme.zip` 与校验文件 `theme.zip.sha256`。`output/` 已被 `.gitignore` 忽略，`npm run dev` 与 `npm run demo` 只读取源码，不会生成该目录。

---

## 许可与致谢

本项目采用 MIT 协议开源，详见 [LICENSE](LICENSE)。

- Komari 服务器与主题开发规范来自 [komari-monitor/komari](https://github.com/komari-monitor/komari) 与 [komari-document](https://github.com/komari-monitor/komari-document)
- 早期版式与基础框架基于 [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- 锦鲤池塘字符引擎来自 [ascii-pond](https://github.com/stqfdyr/ascii-pond)
- 幽灵鬼域字符引擎来自 [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
- 国家/地区解析与货币归一化思路参考了 [komari-web](https://github.com/komari-monitor/komari-web)
- 其他第三方开源声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
