<div align="center">

<img src="public/images/placeholders/seal.svg" alt="云隙印章" width="76" height="76" />

# 云隙 · KUMOMA

**雲間の光 · 写几行代码，画一片会发光的云。**

一座为 **2 核 4 GB** 服务器精心打磨的「暖茶宣纸 × 暗夜焙茶」全栈个人主页与可视内容工坊<br />
集 **日夜动态大厅 · 云隙银杏手账 · 作品集与 H5 试玩台 · 素材画廊 · KaTeX / Mermaid 博客 · 在线简历 · 五标签可视 CMS** 于一体

<p>
  <a href="https://github.com/float-com/kumoma/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/Release-v1.0.0-b8532a?style=flat-square" alt="Release v1.0.0" /></a>
  <img src="https://img.shields.io/badge/Astro-5-bc52ee?style=flat-square&logo=astro&logoColor=white" alt="Astro 5" />
  <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/FastAPI-Python_3.12-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/SQLite-WAL_8_Tables-003b57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL" />
  <img src="https://img.shields.io/badge/CodeMirror_6-公开页_0_B-c87d32?style=flat-square" alt="CodeMirror 6 公开页 0 B" />
  <img src="https://img.shields.io/badge/KaTeX-按需_0_B-8b6d3c?style=flat-square" alt="KaTeX 按需 0 B" />
  <img src="https://img.shields.io/badge/Tests-537_Passing-2e7d32?style=flat-square" alt="537 项自动化测试通过" />
</p>

<p>
  <a href="#-为什么选择云隙">核心亮点</a> ·
  <a href="#-实机漫游演示">35 秒演示</a> ·
  <a href="#-界面实拍画廊">界面画廊</a> ·
  <a href="#-系统架构与工程指标">系统架构</a> ·
  <a href="#-5-分钟本地启动">快速启动</a> ·
  <a href="#-改造成你的个人主页">定制指南</a> ·
  <a href="#-进阶运维与使用手册">运维与部署</a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/showcase/home-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/showcase/home-light.webp" />
  <img src="docs/showcase/home-dark.webp" alt="云隙 KUMOMA 日夜动态大厅首页实拍" width="100%" />
</picture>

</div>

---

## ✨ 为什么选择云隙

> 推开一扇窗，阳光穿过云隙，银杏叶缓缓飘落。既保留独立游戏官网般的二次元温度与精致细节，又坚持现代全栈工程的克制与可靠。

| 维度 | 核心能力 |
| --- | --- |
| **🎨 暖茶零粉美学 × 沉浸式互动** | 日间暖茶宣纸 × 暗夜深焙茶双主题；单轨无缝循环日夜动态大厅；7 表情交互看板少女 **Kumo**；页脚 8 帧漫步云隙 × **小胡桃松鼠 5 组小剧场**；**云隙银杏手账**（6 枚木版套色纪念笺 + 跨标签阅读书签）；银杏风铃三色留言墙。 |
| **🎛️ 五标签零代码可视 CMS** | 登录 `/studio/` 即可在线可视化管理 **技术博客 · 作品集与演示视频 · 素材画廊 · 在线简历与原版 PDF · 留言图床与备份**，保存即生效，无需改代码重建；未配置或后端离线时无缝回退默认静态模板。 |
| **⚡ 2 核 4 GB 极致轻量化** | Astro 5 静态公开层 + React 19 Islands，**20 个公开入口**初始引入 CodeMirror 6 **0 B**、KaTeX **0 B**、CMS 管理面板 **0 B**；静态中文字体减重约 40%；后端单 Uvicorn + SQLite WAL（8 张业务表），常驻内存仅约 **35–60 MB**。 |
| **🛡️ 工业级内容与数据安全** | ASGI 网关前置 JWT 鉴权（未授权零正文消费）；文章/配置修订号乐观锁 + 409 字段级差异对照；跨标签活跃心跳本地草稿快照；图床两阶段并发防断链删图；一键导出 SQLite 原生快照 + Markdown + 站点配置 ZIP。 |
| **☁️ 双引擎图床 × 30 MiB 视频直传** | 默认本机 WebP 自动转码与动图隐私校验（`/uploads/`），环境变量一键切换 **腾讯云 COS 私有桶 + CDN 回源**，支持 30 MiB MP4/WebM 浏览器预签名直传与 B 站 BV 号懒加载。 |
| **✅ 537 项自动化测试护航** | `343` 项前端测试 + `194` 项后端测试 + `654` 个站内路径与分块体积硬门槛巡检；配合 GitHub Actions CI 与 Windows 一键原子发布脚本（支持失败自动回滚）。 |

---

## 🎬 实机漫游演示

<div align="center">
  <a href="docs/showcase/kumoma-showcase.mp4" title="点击观看或下载 35 秒 720p 带配乐完整实机视频">
    <img src="docs/showcase/preview.webp" alt="云隙 KUMOMA v1.0.0 实机漫游动态预览" width="100%" />
  </a>
  <p>
    <strong>▶ <a href="docs/showcase/kumoma-showcase.mp4">观看 / 下载 35 秒 720p 完整实机视频（MP4 · 4.0 MB · 含站内原创配乐《木漏れ日》）</a></strong>
  </p>
</div>

| 片段 | 演示内容 |
| :---: | --- |
| `00:00 – 00:09` | 1.8 秒「晨雾微光 × 银杏掠镜」双层云幕开场 → 日夜动态大厅无缝切换 →「问问 Kumo」情境对话 |
| `00:09 – 00:18` | 首页丝滑下卷 → 左侧五相古铜金月相进度轨 → 页脚 8 帧漫步云隙 × 小胡桃松鼠互动剧场 |
| `00:18 – 00:28` | 「秋日拾果记」H5 试玩台 → 在线博客（Mermaid × KaTeX 公式 × Java 高亮）→ 云隙银杏手账与风铃留言墙 |
| `00:28 – 00:35` | 暗夜在线简历与金属荣誉徽章 → 五标签可视 CMS（作品集 / 在线简历）→ CodeMirror 6 日夜分栏写作台 |

---

## 🖼️ 界面实拍画廊

### 1. 日夜动态大厅（暗夜焙茶 × 日间宣纸）

> 动态背景按当前主题单轨按需加载，离屏自动暂停；省流、2G 弱网或关闭顶栏 ✨ 后自动降级为高清海报（0 B 视频流量）。

| 暗夜焙茶（Dark · 窗边小灯） | 日间宣纸（Light · 沐浴夕照） |
| :---: | :---: |
| <img src="docs/showcase/home-dark.webp" alt="暗夜焙茶动态大厅首页" width="100%" /> | <img src="docs/showcase/home-light.webp" alt="日间宣纸动态大厅首页" width="100%" /> |

### 2. 页脚互动剧场 × 云隙银杏手账

> Canvas 双层起伏金秋银杏叶堆上，8 帧步态 Q 版云隙与伴行小松鼠 **小胡桃** 内置 5 组互动小剧场（抱起转圈、踩叶追逐、拾叶回顶）；「关于我」内嵌木版套色 **云隙银杏手账** 与跨标签同步的 **银杏阅读书签**。

<div align="center">
  <img src="docs/showcase/footer-chibi.webp" alt="页脚八帧漫步看板娘、抱起小胡桃互动剧场与金秋落叶堆" width="100%" />
</div>

<div align="center">
  <img src="docs/showcase/ginkgo-album.webp" alt="云隙银杏手账与银杏阅读书签" width="100%" />
</div>

### 3. 五标签可视 CMS × CodeMirror 6 沉浸式写作台

> 公开页面与未登录写作台对编辑器、公式引擎与管理面板均保持 **0 B** 初始引入。写作台支持三态文章（草稿 / 仅自己可见 / 已发布）、多专栏、双向源行锚点滚动同步、409 版本差异对照与多标签活跃快照。

<div align="center">
  <img src="docs/showcase/studio-cms.webp" alt="五标签可视 CMS 作品与素材管理面板" width="100%" />
</div>

| 写作台 · 日间宣纸分栏画布 | 写作台 · 暗夜灯火分栏画布 |
| :---: | :---: |
| <img src="docs/showcase/studio-day.webp" alt="云隙写作台日间模式" width="100%" /> | <img src="docs/showcase/studio-night.webp" alt="云隙写作台夜间模式" width="100%" /> |

### 4. 核心功能全景

| 秋日拾果记 · H5 试玩控制台 | 技术博客 · Mermaid × KaTeX 公式 × Java 高亮 |
| :---: | :---: |
| <img src="docs/showcase/works-console.webp" alt="小胡桃 H5 试玩控制台" width="100%" /> | <img src="docs/showcase/blog-mermaid.webp" alt="技术博客 Mermaid 与 KaTeX 数学公式渲染" width="100%" /> |
| **银杏风铃 · 暖茶三色留言墙** | **在线简历 · 金属徽章、A4 打印与原版 PDF** |
| <img src="docs/showcase/guestbook-chime.webp" alt="银杏风铃留言墙" width="100%" /> | <img src="docs/showcase/resume-dark.webp" alt="在线简历与金属荣誉徽章" width="100%" /> |

### 5. 移动端自适应（390px 零横向溢出）

<div align="center">
  <img src="docs/showcase/mobile-trio.webp" alt="移动端首页、技术博客与写作台三联实拍" width="100%" />
</div>

---

## 🏗️ 系统架构与工程指标

```mermaid
flowchart LR
  Browser["访客 / 站长浏览器"] --> Proxy["Nginx / Caddy 入口代理<br/>HTTPS · 10 MiB 上限 · /rss.xml 兜底"]
  Proxy -->|静态页面 & 搜索索引| Dist["Astro 5 静态产物 dist/<br/>20 个公开入口 · 编辑器与公式首屏 0 B"]
  Proxy -->|/api/* & /rss.xml| API["FastAPI 单进程 API<br/>ASGI 鉴权前置 · 流式限流 · 两阶段删图锁"]
  API --> DB[("SQLite WAL · 8 张业务表<br/>修订乐观锁 · 站点可视配置 · 原生备份")]
  API -->|local 模式| Local["本机 /uploads/"]
  API -->|cos 模式 & 30 MiB 预签名直传| COS["腾讯云 COS 私有桶 + CDN 回源"]
  Proxy -->|/uploads/*| Local
```

### 工程硬指标（`v1.0.0` 实测）

| 指标项 | 实测结果 |
| --- | --- |
| **前端架构** | Astro 5（`output: 'static'`）+ React 19 Islands + Tailwind CSS 4 + Lucide + Framer Motion，共 **20 个公开 HTML 入口** |
| **CodeMirror 6 体积** | 原始 `327,653 B` / gzip **`108,048 B`**（≤ `160,000 B` 硬预算），**20 个公开页与未登录写作台初始引入 0 B** |
| **KaTeX 与语法高亮** | KaTeX JS 原始 `262,574 B` / gzip **`78,261 B`**，CSS 原始 `30,254 B` / gzip `8,095 B`，**公开页与未登录写作台初始引入 0 B**。高亮支持 TypeScript / Java / C++ / C / Go / Python / Rust 等 |
| **可视 CMS 面板** | 专栏书架、作品集、素材库、在线简历与观测台管理模块按需拆包，公开页及未登录写作台初始引入 **0 B** |
| **后端与数据库** | Python 3.12 + FastAPI + 单 Worker Uvicorn + SQLite WAL（8 张业务表，外键约束，常驻内存 35–60 MB） |
| **自动化测试与巡检** | 前端 `343` + 后端 `194` = **537 项自动化测试全通过**；产物巡检 **654 个站内地址** 0 缺失 |

<details>
<summary><strong>展开查看：仓库目录结构总览</strong></summary>

```text
kumoma/
├── src/
│   ├── config/          # 站点资料、简历、作品集、素材、碎碎念与成就默认模板
│   ├── content/blog/    # 静态 Markdown 技术文章（文件名即 Slug）
│   ├── components/
│   │   ├── bento/       # 首页动态大厅、Kumo 对话框、银杏手账、服务节点、补给站
│   │   ├── blog/        # 在线阅读器、KaTeX/Mermaid 渲染、目录、评论与 RSS
│   │   ├── studio/      # 五标签可视 CMS 与 CodeMirror 6 分栏写作台
│   │   ├── works/       # 作品集网格、在线详情、短视频/B 站懒加载与 H5 试玩台
│   │   └── layout/      # 顶栏、搜索弹窗、音乐胶囊、云幕开场、月相轨与页脚剧场
│   ├── pages/           # 20 个 Astro 页面路由
│   └── styles/          # 暖茶宣纸 / 暗夜焙茶样式体系
├── backend/
│   ├── app/             # FastAPI 路由、SQLite WAL、媒体双引擎、鉴权与在线备份
│   ├── scripts/         # 本地初始化、静态迁移、CSDN 归档安全预演、密码哈希
│   └── tests/           # 194 项隔离后端与安全回归测试
├── public/              # 静态图片、原创配乐 komorebi.m4a、动态大厅视频、H5 Demo
├── deploy/              # Linux systemd、Nginx/Caddy 模板与 Windows 原子发布脚本
├── scripts/             # dev:full 联动启动、产物硬校验 verify-dist、CSDN 迁移脚本
└── tests/               # 343 项前端单测与 Linux 发布演练脚本
```

</details>

---

## 🚀 5 分钟本地启动

前置环境：**Node.js 24+** 与 **Python 3.12+**。

### Windows（PowerShell）

```powershell
git clone https://github.com/float-com/kumoma.git
cd kumoma
npm ci
py -3.12 -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
npm run dev:full
```

### macOS / Linux

```bash
git clone https://github.com/float-com/kumoma.git
cd kumoma
npm ci
python3.12 -m venv backend/.venv
./backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm run dev:full
```

> **首次启动说明**
> - `dev:full` 会自动运行 `backend/scripts/init_local.py`，首次启动在 `backend/.env` 中生成随机管理密码和独立 JWT 密钥（已有 `.env` 保持不变）。**打开本机 `backend/.env`，用 `KUMOMA_ADMIN_PASSWORD` 登录写作台**。
> - 浏览器开发期统一访问同源 `/api/` 与 `/uploads/`（Vite 自动代理到 `127.0.0.1:8000`）；仅运行 `npm run dev` 时自动退回纯静态展示与本机留言预览。终端按 `Ctrl+C` 会自动回收整棵前后端进程树。

| 本地入口 | 地址 | 说明 |
| --- | --- | --- |
| **云隙首页** | [http://localhost:4321/](http://localhost:4321/) | 追加 `?replay=1` 可随时重温 1.8 秒双层云幕开场 |
| **五标签写作台** | [http://localhost:4321/studio/](http://localhost:4321/studio/) | 管理文章与专栏书架、作品集、素材库、在线简历、图床和备份 |
| **在线简历 / RSS** | [http://localhost:4321/resume/](http://localhost:4321/resume/) · [/rss/](http://localhost:4321/rss/) | 支持原版 PDF 下载、A4 打印与动态合并 RSS |
| **健康探针 / API 文档** | [http://localhost:4321/api/health](http://localhost:4321/api/health) · [Swagger Docs](http://127.0.0.1:8000/api/docs) | 实时监控节点耗时、内存与后端接口 |

### 全量工程校验与测试

```powershell
npm run check                                                        # Astro 与 TypeScript 类型检查（0 错误/警告）
npm run build                                                        # 构建静态产物、独立搜索索引、RSS 与站点地图
npm run verify                                                       # 产物硬巡检 654 个地址、大小写、CodeMirror/KaTeX 体积门槛
npm test                                                             # 343 项前端自动化测试
Push-Location backend
& .\.venv\Scripts\python.exe -B -m unittest discover -s tests -v     # 194 项隔离后端与并发安全测试
Pop-Location
```

推送至 `main` 时，[GitHub Actions](.github/workflows/ci.yml) 会自动执行完整构建、产物巡检与全部 537 项前后端测试。

---

## 🎨 改造成你的个人主页

仓库内置个人资料、作品、履历与演示账号均为示例数据。**正式部署前，请务必先在 [src/config/site.ts](src/config/site.ts) 中将 `url` 从 `https://example.com` 改为你的实际域名**，确保 RSS、站点地图与规范链接指向正确地址。

### 方式一：通过 `/studio/` 零代码可视化维护（推荐）

登录 [写作台](http://localhost:4321/studio/) 后，可直接在网页端增删改查并实时生效，无需重新构建前端：

- **文章管理 → 文章库** 支持 Markdown、公式、Mermaid、代码高亮和配图。暖茶宣纸、典藏书笺、机能简报、手账便签都跟随日夜主题。旧稿的 `night` 键对应典藏书笺，无需迁移。
- **发布设置** 可搜索已有专栏和标签，点选或用逗号、顿号添加新词。每篇最多 8 个专栏、18 个标签，首个专栏为主分类。标签忽略大小写去重。回车只操作候选，发布需点击确认按钮。
- 已发布的文章改为私密或草稿时，写作台会先说明影响并请你确认。保存后可继续编辑或返回文章库。公开稿支持查看和复制链接，私密稿在当前已登录标签页预览。
- 阅读时点 **夹入书签** 即可记住当前章节。下次从首页「问问 Kumo」或关于页的「银杏手账」继续阅读，点 **已夹书签** 可取消。
- **文章管理 → 专栏书架** 汇总静态与在线文章的专栏。可预设专栏、编辑导语、选用五款和纸封面或上传图片、置顶和调整顺序。最多保存 60 项自定义配置，每个名称最多 32 字，导语最多 120 字。已配置的名称与封面等信息可通过 `/api/columns` 公开读取。仅含私密稿或草稿的名称需要主动创建公开配置，预备专栏有公开文章后才会出现在访客书架。
- **博客筛选** 选中专栏后会按该范围统计标签热度。多个标签取交集，可分享 `/blog/?tags=Java,Axum`，旧的 `?tag=Java` 仍可用。私密视图不会把所选标签或专栏写进地址栏。
- **看板与备份** 观测台按北京时间展示今天、最近 7 天和 30 天的访问量、内容与互动概况。当前台看板可见时每 15 秒同步，可暂停或手动刷新。切回可见标签页会立即补刷。
- **作品与素材**：创建作品卡带、上传封面/截图/短视频或关联 B 站 BV 号、指定首页双推荐位、隐藏内置示例、维护素材库及许可方式。
- **在线简历**：六组折叠表单编辑教育、荣誉、技能、项目与足迹，直接关联在线作品、上传脱敏证书图与原版 PDF 简历。

### 方式二：修改静态配置文件（适合深度定制或纯静态部署）

| 配置文件 | 可定制内容 |
| --- | --- |
| [src/config/site.ts](src/config/site.ts) | 昵称、域名、简介、标签、立绘与动态大厅配置、32 句 Kumo 台词、补给站默认值、友链、社交链接与 Giscus |
| [src/config/resume.ts](src/config/resume.ts) | 网页简历默认名片、教育、荣誉、技能、项目（支持关联 `projectSlug`）、足迹与静态 `pdfUrl` |
| [src/config/projects.ts](src/config/projects.ts) | 默认作品卡带、截图、H5 试玩入口、下载包、演示视频（`videoUrl`）或 B 站 `bilibiliBvid` |
| [src/config/assets.ts](src/config/assets.ts) | 默认素材画廊条目（支持图片与循环音频试听/下载） |
| [src/config/notes.ts](src/config/notes.ts) | 静态碎碎念时间轴（自动与后端在线动态按时间合并倒序展示） |
| [src/config/achievements.ts](src/config/achievements.ts) | 云隙银杏手账 6 枚探索徽章与纪念笺文案 |
| [src/content/blog/](src/content/blog/) | 单层 `*.md` 静态文章（文件名即 Slug，最长 96 字符；保留 `read` 给在线阅读器） |
| [src/styles/global.css](src/styles/global.css) | 暖茶宣纸 / 暗夜焙茶全局色彩令牌与排版变量 |

---

## 📚 进阶运维与使用手册

> 为保持首页简洁，以下完整技术规格、安全策略与运维命令按主题收纳，点击即可展开查阅。

<details>
<summary><strong>1. 五标签写作台、内容安全策略与 SQLite 整库恢复</strong></summary>

### 登录安全与编辑器能力
- 管理令牌仅保存在当前标签页 `sessionStorage`（8 小时有效），管理接口在 ASGI 网关层即前置校验 JWT，未授权请求零字节消费、零临时文件落盘。
- **CodeMirror 6 分栏画布**：支持 `Ctrl+B / I / K / S`、`Tab / Shift+Tab`、17 项工具栏、15 条可插入语法速查、比对 / 仅编辑 / 仅预览 / 全屏专注、顶层标题双向源行同步、拖拽/粘贴批量传图（失败项保序重试）及本地 `.md` 导入。
- **导入和粘贴**时，本地封面、超长摘要和标签会触发提示，正文仍可编辑。无法直接显示的配图会在原处保留提示卡，拖入或粘贴图片后再保存。
- **文章互动**支持再次点击取消点赞。首次启动自动创建 `post_likes`，升级前的点赞总数原样保留，旧点赞缺少归属记录，无法逐笔撤销。
- **公开评论和纸笺**发表后可在原浏览器撤回，每类最多保留最近 100 条凭证。清除站点数据、更换设备或轮换服务端签名密钥后，访客无法凭原记录撤回。升级前发表的内容和遗失凭证的内容仍可由站长登录后在前台或写作台删除。
- **防误发与防丢稿**：发布弹窗内普通回车与输入法回车绝不误触公开，发送中锁定取消；草稿停笔 3 秒自动同步服务端，无有效标题或新稿停笔 1.5 秒写入本机活跃心跳快照（按实例隔离，保留 7 天）；浏览器后退/慢网换页保护不丢新字。
- **并发与引用保护**：文章、配置更新与删除均在事务内校验修订号，409 冲突支持完整正文与元数据字段差异对照；删除被引用的媒体返回 `409 MEDIA_IN_USE`，并通过两阶段 `deleting` 状态彻底杜绝「删除与保存并发导致断链」。

### 作品、素材与简历管理细节
- **作品改名级联**：修改在线作品标识会自动同步更新首页推荐位、在线简历与在线文章关联并保留访问量；删除作品会解除关联，重建同名作品时访问量归零。在线作品使用 `/works/view/?slug=…`。
- **分批加载与搜索**：文章库每批 30 篇，作品与素材库每批 24 项；搜索覆盖全量数据，保存时完整保留未展开项及其顺序。
- **媒体规格上限**：
  - 封面、截图、文章插图与证书：单张上限 **8 MiB** / 3200 万像素，静态图自动转方向、去元数据并优先转码更小 WebP；含 EXIF/XMP/注释的 GIF/WebP 动图会被安全拒绝。
  - 原版 PDF、音频与素材下载原图：单个上限 **10 MiB**（支持 PDF / MP3 / M4A / WAV / OGG / PNG / JPEG / WebP / GIF；禁止 SVG），保留原始字节，上传前请自行脱敏。
  - 短视频：本机模式上限 **10 MiB**；COS 模式支持 5 分钟有效预签名浏览器直传最多 **30 MiB** MP4 / WebM（长视频推荐使用 B 站 BV 号懒加载）。

### 一键备份、整库恢复与静态导入
- 写作台「看板 & 备份」可一键导出 `kumoma-backup-YYYYMMDD.zip`（含 `kumoma.db` 原生快照、所有在线 Markdown 与 `site/*.json` 站点配置，含已保存的 `site/columns.json`）。请另行备份本机上传目录或 COS 对象，且切勿将备份包放入公开静态目录。
- **整库恢复**：先在隔离目录用快照副本执行 `PRAGMA integrity_check` 与启动核验；正式切换前停止写入、备份现库，使用已验证快照替换并配套恢复媒体（避免混用旧库 `-wal` / `-shm` 文件）。
- **静态转在线迁移**（将 `src/content/blog/` 转为在线可编辑稿，跳过已有在线稿并预检 `read` 保留名冲突）：

```powershell
& .\backend\.venv\Scripts\python.exe backend\scripts\import_static_posts.py
```

</details>

<details>
<summary><strong>2. 静态写文与 CSDN 批量迁移（单篇 / 本地归档安全预演）</strong></summary>

### 常规静态单篇 / 目录迁移
静态博客校验规则定义在 [src/content.config.ts](src/content.config.ts)。可将 CSDN 导出的单篇 `.md` 或整个目录本地化迁移至 `src/content/blog/`（支持 `--dry-run` 预检、去水印优先拉原图、落盘至 `public/images/blog/<slug>/`、YAML 标量转义与防覆盖）：

```powershell
npm run migrate -- "D:\exports\csdn\手记.md" --dry-run
npm run migrate -- "D:\exports\csdn\手记.md"
npm run migrate -- "D:\exports\csdn"
npm run check && npm run build && npm run verify
```

### 大批量本地归档安全预演（隔离私密稿与原分辨率长图）
已整理的归档使用独立 Python 迁移工具。**切勿将含私密文章的归档放入仓库、静态目录或公开图床**。

1. 准备含 `manifest.json`、`文章/<ID>/metadata.json` 与图片的只读归档、按专栏整理的目录，以及仓库外的 JSON 允许名单（含可信 `manifest_sha256`、`counts` 统计与最多 8 篇核准 `samples` 的小写 SHA-256）。
2. 在系统临时目录下先执行只读预检，再启动隔离预演（仅回环提供图片，`Ctrl+C` 退出）：

```powershell
$cli = 'backend\scripts\migrate_csdn_archive.py'
$inputs = @('--archive', $archive, '--organized', $organized, '--allowlist', $allowlist)
backend\.venv\Scripts\python.exe -B $cli @inputs --dry-run
backend\.venv\Scripts\python.exe -B $cli @inputs --stage-a-preview --workspace "$env:TEMP\kumoma-preview" --serve 8765
```

> **隐私提示**：文章的三态可见性（`draft` / `private` / `published`）仅控制文章接口访问，不控制公开图床 URL 的匿名直链访问；动态 RSS 仅输出最近 50 篇公开文章。构建前可设置公开变量 `PUBLIC_MEDIA_CDN_ORIGIN`（严禁填写密钥）以启用自家图床防盗链 Referer 策略。

</details>

<details>
<summary><strong>3. 后端环境变量与腾讯云 COS 私有桶 / 30 MiB 视频直传</strong></summary>

所有变量说明见 [backend/.env.example](backend/.env.example)（相对路径相对 `backend/` 解析，系统环境变量优先）。生产环境设置 `KUMOMA_ENV=production` 时强制要求强管理密码（≥ 12 位，支持 `backend/scripts/hash_password.py` 生成 scrypt 哈希）与 ≥ 32 字节 JWT 密钥。

| 配置项 | 说明 |
| --- | --- |
| `KUMOMA_DB_PATH` | SQLite 路径（默认 `data/kumoma.db`，启动自动建表、WAL 与版本升级） |
| `KUMOMA_UPLOAD_DIR` | 本机图床目录（默认 `uploads/`，按 `YYYYMM/<uuid>` 归档） |
| `KUMOMA_STATIC_MANIFEST` | 生产环境指向 `dist/static-posts.json` 绝对路径 |
| `KUMOMA_SITE_URL` | 生产站点根地址（含协议），需与 `src/config/site.ts` 一致 |
| `KUMOMA_WEBHOOK_URL` | 可选公网 HTTPS 留言通知（内置 SSRF 防护、禁重定向与 3 秒总预算） |
| `KUMOMA_MEDIA_STORAGE` | `local`（默认）或 `cos`（腾讯云 COS 私有桶 + CDN 回源） |

### 启用腾讯云 COS 与视频预签名直传
完成域名备案与 CDN 私有回源后，配置 `KUMOMA_COS_BUCKET`、`KUMOMA_COS_REGION`、`KUMOMA_COS_SECRET_ID`、`KUMOMA_COS_SECRET_KEY`、`KUMOMA_COS_CDN_BASE` 与 `KUMOMA_COS_PREFIX`，并安装 SDK：

```sh
python -m pip install cos-python-sdk-v5
# 在 .env 中设置 KUMOMA_MEDIA_STORAGE=cos 后重启 API
```

- 前端上传零改动，历史本机 `/uploads/` 图片与新上传 COS 图片可无缝共存、统一管理与防误删校验。
- 启用 30 MiB 浏览器视频直传时：COS 桶 CORS 需放行站点来源与 `PUT` 方法，允许头包含 `Content-Type,x-cos-forbid-overwrite`；服务账号对目标前缀需具备 `GetObject`（供后端 Range 校验前 12 字节视频魔数）、上传、Head 与删除权限；CDN 建议保留附件下载的 `Content-Disposition`。签发记录驻留于当前单 Worker 进程，签名过期后留有 120 秒确认宽限期。

</details>

<details>
<summary><strong>4. 交互细节：背景音乐策略、H5 游戏替换、在线简历 PDF 与动态 RSS</strong></summary>

- **背景音乐（《木漏れ日》）**：默认指向 32 秒原创循环音频 `public/audio/komorebi.m4a`。普通页面首帧尝试起播，遇浏览器限制则在下次有效点击/按键后 800 ms 柔滑淡入；输入框、密码框、菜单箭头、跳过开场与直达 `/resume/` 绝不误播；站内播放中切入 `/resume/` 自动收起黑胶并无缝续播；断网/404 失败后自动静默，仅保留右下角手动重载按钮。
- **H5 试玩台替换**：默认试玩位于 [public/demos/xiaohutao/index.html](public/demos/xiaohutao/index.html)（支持方向键 / A·D / 触屏拖动、空格暂停、R 重开，亦可独立离线打开）。替换为自己的 H5 / WebGL 作品时，将文件放入 `public/demos/<slug>/` 并在写作台或 `src/config/projects.ts` 中配置路径即可。
- **保存 PDF** 直接保存文件，优先使用写作台已保存的 PDF，其次使用 `src/config/resume.ts` 的 `pdfUrl`，未配置时提供 [A4 示例 PDF](public/files/resume.pdf)。纯静态站可将脱敏文件放到 `public/files/my-resume.pdf`，把 `pdfUrl` 设为 `/files/my-resume.pdf` 后重新构建。使用跨域 PDF 时，请允许站点来源通过 CORS 读取文件。
- **打印简历** 使用当前网页内容，打印时展开项目并隐藏交互控件。在线修改简历不会重写下载文件，发布前请核实写作台显示的附件来源并同步更新 PDF。
- **留言墙与动态 RSS**：`/guestbook/` 与 `/about/#guestbook` 共用留言墙，离线自动切回本机预览且恢复联网需显式确认，绝不私自上传；全站时间统一东八区（UTC+8）展示，阅读时长按 350 阅读单位/分钟持久化；`/rss.xml` 生产反代优先走 `/api/rss.xml` 动态合并（最近 50 篇），后端离线无缝回退静态 `dist/rss.xml`。

</details>

<details>
<summary><strong>5. 2 核 4 GB 服务器部署（Linux systemd · Nginx / Caddy · Windows 一键原子发布）</strong></summary>

前端在本地构建，云服务器无需安装 Node.js，仅需 Nginx / Caddy + Python 3.12 + 单个 Uvicorn 进程。

### 1. 服务器首次初始化（Linux · systemd）

```sh
sudo useradd --system --home-dir /var/lib/kumoma --shell /usr/sbin/nologin kumoma
sudo install -d -m 0755 /opt/kumoma /var/www/kumoma/dist
sudo install -d -o kumoma -g www-data -m 0700 /var/lib/kumoma
sudo install -d -o kumoma -g www-data -m 0750 /var/www/kumoma/uploads
cd /opt/kumoma/backend
sudo python3.12 -m venv .venv
sudo .venv/bin/python -m pip install -r requirements.txt
sudo .venv/bin/python scripts/init_local.py
sudo chown kumoma:www-data .env && sudo chmod 600 .env
sudoedit .env   # 设置 KUMOMA_ENV=production 与独立强密码/密钥
```

### 2. 启动 Uvicorn 服务与配置 HTTPS 反向代理

```sh
sudo install -m 0644 /opt/kumoma/deploy/kumoma-api.service.example /etc/systemd/system/kumoma-api.service
sudo systemctl daemon-reload && sudo systemctl enable --now kumoma-api
curl -fsS http://127.0.0.1:8000/api/health

# Nginx（或选用 deploy/Caddyfile.example）
sudo install -m 0644 /opt/kumoma/deploy/nginx.conf.example /etc/nginx/conf.d/kumoma.conf
sudoedit /etc/nginx/conf.d/kumoma.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://your-domain.example/api/health
curl -fsS https://your-domain.example/rss.xml
```

### 3. 从 Windows 本地一键打包与原子发布

```powershell
# 仅本地打包演练（不连接服务器）
.\deploy\deploy.ps1 -PackageOnly

# 配置 SSH 密钥后一键构建、校验、上传并原子切换（保留上一版 _astro/ 哈希 + 健康检查 + 失败自动回滚）
$env:KUMOMA_DEPLOY_HOST = 'your-host.example'
$env:KUMOMA_DEPLOY_USER = 'your-deploy-user'
.\deploy\deploy.ps1 -SshPort 22 -IdentityFile "$HOME\.ssh\id_ed25519"
```

在 Linux 环境可运行 `python3 -B tests/release-linux.py` 离线演练换版与回滚路径；线上运行中备份 SQLite 推荐使用 `sqlite3 /var/lib/kumoma/kumoma.db ".backup '/safe-backup/kumoma.db'"`。

</details>

---

## 📄 设计文档与相关链接

- **版本发布**：[`v1.0.0` 开源封版](https://github.com/float-com/kumoma/releases/tag/v1.0.0)
- **架构与视觉规范**：[视觉设计规范 (DESIGN_SPEC.md)](DESIGN_SPEC.md) · [全栈架构方案 (FULLSTACK_DESIGN_SPEC.md)](FULLSTACK_DESIGN_SPEC.md)
- **作者主页**：[github.com/float-com](https://github.com/float-com) · [云隙仓库](https://github.com/float-com/kumoma)

<div align="center">
  <br />
  <sub>雲間の光 · 愿你写代码时，常有窗边清风与暖茶相伴。</sub>
</div>
