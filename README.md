<div align="center">

<img src="public/images/placeholders/seal.svg" alt="云隙印章" width="76" height="76" />

# 云隙 · KUMOMA

**雲間の光 · 写几行代码，画一片会发光的云。**

一座为 2 核 4 GB 服务器精心打磨的「暖茶宣纸 × 暗夜焙茶」全栈个人主页与可视内容工坊<br />
融合 **日夜动态大厅 · 云隙银杏手账 · 作品集与 H5 试玩台 · 素材画廊 · KaTeX / Mermaid 技术博客 · 在线简历与原版 PDF · 五标签可视 CMS & CodeMirror 6 写作台**

<p>
  <a href="https://github.com/float-com/kumoma/releases/tag/v1.0.0"><img src="https://img.shields.io/badge/Release-v1.0.0-b8532a?style=flat-square" alt="Release v1.0.0" /></a>
  <img src="https://img.shields.io/badge/Astro-5-bc52ee?style=flat-square&logo=astro&logoColor=white" alt="Astro 5" />
  <img src="https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/FastAPI-Python_3.12-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/SQLite-WAL_7_Tables-003b57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL" />
  <img src="https://img.shields.io/badge/CodeMirror_6-公开页_0_B-c87d32?style=flat-square" alt="CodeMirror 6 公开页 0 B" />
  <img src="https://img.shields.io/badge/KaTeX-按需_0_B-8b6d3c?style=flat-square" alt="KaTeX 按需 0 B" />
  <img src="https://img.shields.io/badge/Tests-461_Passing-2e7d32?style=flat-square" alt="461 项自动化测试通过" />
</p>

<p>
  <a href="#-实机漫游演示">实机演示</a> ·
  <a href="#-界面实拍画廊">界面画廊</a> ·
  <a href="#-核心特性与架构">架构特性</a> ·
  <a href="#-本地运行与开发">本地启动</a> ·
  <a href="#-写作台与在线阅读">写作台</a> ·
  <a href="#-写静态文章与迁移-csdn">CSDN 迁移</a> ·
  <a href="#-后端配置与图床存储">COS 图床</a> ·
  <a href="#-2-核-4-gb-服务器部署">服务器部署</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/showcase/home-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/showcase/home-light.webp" />
  <img src="docs/showcase/home-dark.webp" alt="云隙 KUMOMA 首页实拍" width="100%" />
</picture>

</div>

---

## 🎬 实机漫游演示

> 35 秒完整实机录屏（1280×720 · 含站内原创氛围配乐《木漏れ日》）：依次展示 **1.8 秒双层云幕开场 → 日夜动态大厅与「问问 Kumo」七表情互动 → 页脚八帧漫步云隙与小胡桃松鼠互动剧场 → 秋日拾果记 H5 试玩台 → 在线博客（Mermaid × KaTeX 数学公式 × Java 语法高亮）→ 云隙银杏手账与银杏风铃留言墙 → 在线简历 → 五标签可视 CMS（作品集 / 在线简历）与 CodeMirror 6 分栏写作台**。

<div align="center">
  <a href="docs/showcase/kumoma-showcase.mp4" title="点击查看或下载 35 秒 720p 带配乐完整实机视频">
    <img src="docs/showcase/preview.webp" alt="云隙 KUMOMA v1.0.0 实机漫游动态预览" width="100%" />
  </a>
  <p>
    <strong>▶ <a href="docs/showcase/kumoma-showcase.mp4">观看 / 下载 35 秒 720p 带配乐完整实机视频（MP4 · 4.0 MB）</a></strong>
  </p>
</div>

---

## 🖼️ 界面实拍画廊

### 1. 日夜动态大厅（暗夜焙茶 × 日间宣纸）

- 首页支持日夜双轨无缝循环动态大厅（`窗边小灯` / `沐浴夕照`），按当前主题单轨按需加载，离屏自动暂停，省流/2G 弱网或关闭顶栏 ✨ 后自动降级为高清海报（0 B 视频流量）。
- 看板少女 **Kumo** 拥有 7 种表情与 4 支「问问 Kumo」情境对话分支，可联动推荐最新文章、主推作品与访客上次夹入的阅读书签。

| 暗夜焙茶（Dark · 窗边小灯） | 日间宣纸（Light · 沐浴夕照） |
| :---: | :---: |
| <img src="docs/showcase/home-dark.webp" alt="暗夜焙茶动态大厅首页" width="100%" /> | <img src="docs/showcase/home-light.webp" alt="日间宣纸动态大厅首页" width="100%" /> |

### 2. 页脚漫步看板娘 × 小胡桃松鼠剧场 × 云隙银杏手账

- 左侧栏五相古铜金月相（`朔 → 眉 → 弦 → 盈 → 望`）随滚动逐相点亮；页脚为 Canvas 双层起伏金秋银杏叶堆、8 帧连续步态 Q 版云隙与伴行小松鼠 **小胡桃**，内置 5 组互动小剧场（含抱起小胡桃、转圈、拾叶等）；关闭顶栏 ✨ 后停帧零空转。
- 「关于我」内嵌 **云隙银杏手账**，集成 6 枚木版套色探索纪念笺与跨标签同步的 **银杏阅读书签**，可记住访客上次读到的文章与章节。

<div align="center">
  <img src="docs/showcase/footer-chibi.webp" alt="页脚八帧漫步看板娘、小胡桃互动剧场与金秋落叶堆" width="100%" />
</div>

<div align="center">
  <img src="docs/showcase/ginkgo-album.webp" alt="云隙银杏手账与银杏阅读书签" width="100%" />
</div>

### 3. 五标签可视 CMS × CodeMirror 6 沉浸式写作台

- 写作台已升级为五标签可视后台（`文章管理 · 作品与素材 · 在线简历 · 互动与图床 · 看板 & 备份`），可直接在浏览器零代码维护作品集、短视频、素材画廊与原版 PDF 简历。
- **20 个公开 HTML 入口**严格保持 CodeMirror 6（gzip `107,002 B`）、KaTeX（JS gzip `78,261 B`）及新增管理面板初始 **0 B** 引入；写作台支持三态文章（草稿 / 仅自己可见 / 已发布）、多专栏归属、双向锚点滚动同步、409 版本差异对照与多标签活跃心跳快照。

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
| <img src="docs/showcase/guestbook-chime.webp" alt="风铃留言墙" width="100%" /> | <img src="docs/showcase/resume-dark.webp" alt="在线简历与金属荣誉徽章" width="100%" /> |

### 5. 移动端自适应（390px 零横向溢出）

<div align="center">
  <img src="docs/showcase/mobile-trio.webp" alt="移动端首页、技术博客与写作台三联实拍" width="100%" />
</div>

---

## ✨ 核心特性与架构

### 系统架构

```mermaid
flowchart LR
  Browser["访客 / 站长浏览器"] --> Proxy["Nginx / Caddy 入口代理<br/>HTTPS · 10 MiB 上限 · /rss.xml 兜底"]
  Proxy -->|静态页面 & 搜索索引| Dist["Astro 5 静态产物 dist/<br/>20 个公开入口 · 编辑器与公式首屏 0 B"]
  Proxy -->|/api/* & /rss.xml| API["FastAPI 单进程 API<br/>ASGI 鉴权前置 · 流式限流 · 并发删图保护"]
  API --> DB[("SQLite WAL · 7 张业务表<br/>修订乐观锁 · 站点可视配置 · 在线备份")]
  API -->|local 模式| Local["本机 /uploads/"]
  API -->|cos 模式 & 30 MiB 预签名直传| COS["腾讯云 COS 私有桶 + CDN 回源"]
  Proxy -->|/uploads/*| Local
```

### 技术栈与工程指标

| 维度 | 实现细节 |
| --- | --- |
| **前端静态层** | Astro 5（`output: 'static'`）+ React 19 Islands + Tailwind CSS 4 + Lucide + Framer Motion（20 个公开入口，中文字体静载减重约 40%） |
| **编辑器与公式** | CodeMirror 6（20 个公开入口 **0 B**、gzip **107,002 B** ≤ 160,000 B）；KaTeX 按需懒加载（公开首屏 **0 B**、JS gzip **78,261 B**）；代码高亮内置 TypeScript / Java / C++ / C / Go / Python / Rust 等 |
| **可视 CMS 面板** | 作品集、素材库与在线简历管理面板按需拆包，公开页与未登录写作台初始引入均为 **0 B** |
| **后端与数据** | Python 3.12 + FastAPI + Uvicorn 单 Worker + SQLite WAL（7 张业务表、外键约束、两阶段 `deleting` 并发防断链、原生在线备份） |
| **图床与直传** | 默认本机 WebP 优化转码存储（`/uploads/`），一键切换 **腾讯云 COS 私有桶 + CDN**，支持 30 MiB MP4/WebM 浏览器预签名直传 |
| **全站搜索与性能** | 独立静态索引 `/search-index.json` 按需缓存；200+ 篇文章仍保持极轻量 HTML；动态大厅按主题单轨加载，弱网自动降级海报 |
| **自动化与代码量** | 前端 `287` + 后端 `174` = **461 项自动化测试**；巡检 **640 个站内地址** 0 缺失；纯手写工程与测试代码约 **4.88 万行** |
| **发布与设计文档** | [`v1.0.0` 开源封版](https://github.com/float-com/kumoma/releases/tag/v1.0.0) · [GitHub 主页](https://github.com/float-com) · [项目仓库](https://github.com/float-com/kumoma) · [视觉设计](DESIGN_SPEC.md) · [全栈方案](FULLSTACK_DESIGN_SPEC.md) |

---

## 🚀 本地运行与开发

前端推荐 Node.js 24 和 npm，后端使用 Python 3.12。项目名为 `kumoma`，Git 远程地址为 `https://github.com/float-com/kumoma.git`，本地目录名可自由命名。

### 首次安装与一键联调

在项目根目录（PowerShell）执行，使用真实 Python 解释器路径避开 WindowsApps 占位程序：

```powershell
npm ci
& 'C:\Users\24042\AppData\Local\Programs\Python\Python312\python.exe' -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
npm run dev:full
```

启动后即可访问：[首页](http://localhost:4321/)、[写作台](http://localhost:4321/studio/)、[订阅页](http://localhost:4321/rss/)、[简历](http://localhost:4321/resume/)、[健康探针](http://localhost:4321/api/health) 或 [FastAPI 接口文档](http://127.0.0.1:8000/api/docs)。终端按 `Ctrl+C` 自动清理整棵前后端进程树并释放 4321 / 8000 端口。

- `dev:full` 会先运行 `backend/scripts/init_local.py`，首次启动在 `backend/.env` 中生成随机管理密码和独立 JWT 签名密钥（已有 `.env` 会保留）。**打开本机 `backend/.env`，使用 `KUMOMA_ADMIN_PASSWORD` 登录写作台**。
- 开发期浏览器统一请求同源 `/api/` 与 `/uploads/`，由 Vite 自动代理到 `127.0.0.1:8000`；单独运行 `npm run dev` 时自动退回纯静态模式与本机纸笺。
- [重温「晨雾微光 × 银杏掠镜」](http://localhost:4321/?replay=1)：双层云幕开场持续 1.8 秒，点击或按 `Esc` 可跳过；首次与刷新首页自动播放，站内返回与直达内页跳过；由顶栏 ✨（`data-particles`）统一控制，不受操作系统 `prefers-reduced-motion: reduce` 强制锁死。

### 全量校验与测试

```powershell
npm run check                                                        # Astro 与 TypeScript 类型检查
npm run build                                                        # 构建静态站、搜索索引、RSS 与站点地图至 dist/
npm run verify                                                       # 产物巡检：链接/动态分块/srcset/大小写/CodeMirror 体积硬门槛
npm test                                                             # 287 项前端测试
Push-Location backend
& .\.venv\Scripts\python.exe -B -m unittest discover -s tests -v     # 174 项后端接口与安全测试（独立临时目录）
Pop-Location
```

推送到 `main` 时，[GitHub Actions](.github/workflows/ci.yml) 会自动执行完整前端构建、巡检与全部前后端测试。

---

## 🎨 换成自己的资料

仓库中个人资料、项目、履历、文章与演示账号均为示例。**正式发布前，请先在 [src/config/site.ts](src/config/site.ts) 将 `url` 从 `https://example.com` 改为实际域名**，否则 RSS、站点地图、规范链接和分享元信息会指向占位域名。

| 配置文件 | 可定制内容 |
| --- | --- |
| [src/config/site.ts](src/config/site.ts) | 昵称、简介、标签、立绘与头像、32 句诗意台词、补给站默认值、六维能力、经历、友链、社交链接、节点探针、RSS 与 Giscus |
| [src/config/resume.ts](src/config/resume.ts) | 网页简历的身份与联系方式、教育、荣誉、技能、项目经历（支持关联作品 `projectSlug`）、足迹与原版 PDF 路径 |
| [src/config/projects.ts](src/config/projects.ts) | 游戏、系统、全栈与工具作品的简介、截图、试玩路径、下载包、本地演示视频（`videoUrl`）或 B 站 `bilibiliBvid` |
| [src/config/assets.ts](src/config/assets.ts) | 素材画廊条目（支持图片与 32 秒循环音频 `M4A` 试听/下载） |
| [src/config/notes.ts](src/config/notes.ts) | 静态碎碎念时间轴条目（与后端在线动态合并按时间倒序展示） |
| [src/config/achievements.ts](src/config/achievements.ts) | 六枚探索徽章文案（含累计 3 句不重复普通台词解锁「倾听风声」、连敲头像 5 次解锁「轻叩云扉」） |
| [src/content/blog/](src/content/blog/) | 单层 `*.md` 静态技术文章（文件名为 Slug，最多 96 字符；保留 `read` 给在线阅读器） |
| [src/styles/global.css](src/styles/global.css) | 暖茶宣纸 / 暗夜焙茶公共色彩变量与全局排版 |

<details>
<summary><strong>展开查看：音频播放策略、游戏试玩替换、在线简历 PDF、纸笺与 RSS 详细说明</strong></summary>

### 背景音乐与交互策略
- `site.now.audio` 默认指向 32 秒原创 M4A 循环音频 `public/audio/komorebi.m4a`。普通页面首帧尝试起播，若浏览器策略拒播则等待下一次有效点击、轻触或按键后约 800 ms 柔滑淡入。
- 输入框与编辑器按键、触屏滑动、跳过开场、前往简历、搜索及开合菜单不会误唤醒音乐；音频断网或 404 失败后自动停止手势重试，仅保留右下角「开启音乐」手动重载。
- 点击「关闭音乐」会在当前标签页 `sessionStorage` 记忆选择；点击黑胶按钮可丝滑折叠/展开，小屏默认收起；铃铛按钮独立控制按键音效。

### 游戏卡带与 H5 试玩
- 首页精选试玩「秋日拾果记」对应 [public/demos/xiaohutao/index.html](public/demos/xiaohutao/index.html)（支持方向键 / A·D / 触屏拖动、空格暂停、R 重开，亦可独立离线打开）。
- 替换为自己的 H5 / WebGL Demo 时，将入口与相对路径资源放入 `public/demos/<slug>/`，并更新 `src/config/projects.ts` 中的 `play`、`download`、`controls`、`screenshots` 与可选 `videoUrl` / `bilibiliBvid`。

### 从写作台更新作品、素材和简历

进入 [本地写作台](http://localhost:4321/studio/) 并登录。首次使用仍显示静态示例。保存后，重新打开对应页面就能看到最新版本，无需改配置文件或重新部署。未保存的修改不对外展示。

* **作品与素材 → 作品集管理**　新建作品，上传封面、截图或短视频，填写公开演示账号和链接。只填演示专用账号，访客能读取所有展示字段。可同时放 MP4 / WebM 和 BV 号。保存作品集后，可将作品设为首页主推或第二推荐位，也可以隐藏或恢复示例，调整后记得再次保存。在线作品使用 `/works/view/?slug=…`。隐藏只影响展示列表，原有静态页面仍可由直链访问。
* **作品与素材 → 素材库管理**　可自定义分类，选「仅展示」或「免费下载」。预览图会优化，下载原图与音频保留原始字节。请先移除不想公开的定位、作者等元数据。仅展示会隐藏下载按钮，仍允许直接访问公开文件。
* **在线简历**　填写名片、教育、荣誉、技能、项目与时间线。填写项目时可选择在线或内置作品。上传前检查证书已脱敏、PDF 可以公开。恢复默认示例后仍保留历史媒体，需要彻底移除文件时，请到「互动与图床 → 图床管理」核对引用再删除。
* **作品改名**　修改在线作品的标识会同步更新推荐位、在线简历和在线文章中的作品关联，访问量随作品保留。已分享的旧网址会失效。删除作品会解除关联，重新创建同名作品时访问量从零开始。
* **搜索与分批显示**　文章库每批显示 30 篇，作品集与素材库每批显示 24 项。搜索覆盖全部内容，保存作品集与素材库时会保留未显示的项目及其顺序。
* **图床清理**　可按上传文件名或地址查找，新文件的公开地址只使用随机对象键。旧文件仍可按存储名或地址查找。出现「待重试清理」时，请在图床重试。清理完成前无法保存引用该文件的内容，请移除引用或重新上传。强制删除会让仍在使用的链接失效。
* **并发与备份**　保存时比对上次读取的版本。遇到冲突，请先复制本机未保存的内容，再读取最新版合并。三个配置使用同一张 `site_settings` 表。已保存的配置和补给站近况随备份导出到 `site/*.json`。请另备份本地上传目录和 COS 对象。

单个 PDF、音频和素材原图上限为 10 MiB，支持 PDF、MP3、M4A、WAV、OGG、PNG、JPEG、WebP、GIF。封面、截图与证书仍走原有 8 MiB 优化通道。禁止上传 SVG。

本地视频上限为 10 MiB。启用 COS 后，浏览器使用 5 分钟有效的签名直接 PUT 最多 30 MiB 的 MP4 或 WebM。存储桶 CORS 仅放行所需站点来源和 PUT，允许头须包含 `Content-Type,x-cos-forbid-overwrite`。后端在签名中要求禁止覆盖，核对对象大小、类型并用 Range 读取前 12 字节验证视频格式。请确认服务账号对指定前缀具备 `GetObject` 读取权限，以及原有的上传、元信息查询和删除权限。请确保 CDN 保留下载附件的 Content-Disposition。

签发记录保存在当前 API 进程内，使用单 worker 或保证签发和确认请求落在相同进程。上传签名过期后另留 120 秒确认，不延长 PUT 权限。重启或确认过期后需重新选择文件，定期核对未确认的孤立对象。长视频建议使用 B 站 BV 号。

### 在线简历与原版 PDF
- 入口覆盖顶栏「简历」、首页按钮、关于页及 `Ctrl+K` 搜索。**直达 `/resume/` 保持静默，站内已播放音乐切入简历时自动收起唱片并无缝续播**。
- 未上传原件时使用「打印 / 另存为 PDF」。在打印弹窗中将目标改为「另存为 PDF」即可保存矢量版。A4 打印自动隐藏导航与交互按钮，实际页数取决于内容长度。
- 写作台上传并保存原件后显示「下载 PDF 简历」与「打印本页」。只使用静态模板时仍可将文件放在 `public/files/resume.pdf`，在 [src/config/resume.ts](src/config/resume.ts) 设置 `pdfUrl: '/files/resume.pdf'` 后重建。

### 纸笺留言、微动态与 RSS 订阅
- `/guestbook/` 与 `/about/#guestbook` 共用留言墙，支持免登录公开投递与琥珀/青瓷/米纸三色纸笺（页面可见时每 30 秒同步）；离线时自动切回本机 `localStorage`，恢复联网后由用户显式确认切回公开，绝不自动上传本机私密内容。
- 全站日期统一按 **东八区（UTC+8）** 展示，接口与数据库保持 UTC 时间点；阅读时长统一按每分钟 350 个阅读单位（汉字逐字 + 连续 ASCII 词）计算并在入库时持久化。
- [RSS 订阅引导页](http://localhost:4321/rss/) 统一暴露规范地址 `/rss.xml`；生产反代优先走动态合并接口 `/api/rss.xml`（合并静态与在线已发布文章），后端离线时自动无缝回退到静态 `dist/rss.xml`。使用 `npm run build -- --site https://域名` 时静态订阅同步采用该域名。

</details>

---

## ✍️ 写作台与在线阅读

点击页脚钥匙图标进入 `/studio/`。登录令牌仅保存在当前标签页 `sessionStorage`（有效期 8 小时），管理接口在 ASGI 网关层即前置校验 JWT，未授权请求零字节消费、零 `/tmp` 落盘。

- **文章管理与全屏画布**：支持草稿/已发布筛选、搜索、快切文章、导入本地 `.md`、4 种阅读主题（暖茶宣纸 / 深夜灯火 / 机能简报 / 手账便签）、系列专栏与作品双向关联。
- **CodeMirror 6 专业编辑**：快捷键 `Ctrl+B / I / K / S`、原生撤销重做、`Tab / Shift+Tab` 缩进、17 项工具栏操作、15 条可插入语法速查、左右「比对 / 仅编辑 / 仅预览 / 全屏专注」、顶层标题源行双向滚动同步、粘贴/拖拽批量上传并支持对失败项单独重试。
- **防误发、防丢稿与并发保护**：
  - 发布弹窗内按普通回车或输入法回车绝不会意外公开，仅显式点击「确认发布」提交，发送中锁定取消与遮罩。
  - 已保存草稿在标题有效时停笔 3 秒自动同步服务端。标题为空或过长时，和新稿、已发布稿一样，停笔 1.5 秒写入本机快照。快照按实例隔离，有活跃心跳，保留 7 天。补齐标题并成功保存后清理对应快照。
  - 更新与删除均在数据库写事务内校验单调递增修订版本（与内容首发日期解耦）；发生 409 版本冲突时支持拉取实时最新版、查看正文与元数据字段差异、切换覆盖为草稿或发布。
  - 浏览器后退/慢网换页准备期间保护编辑器不丢新字；旧会话迟到的 401 或保存回包自动忽略；懒加载分块 404 时可导出正文并读取 `/studio/editor-assets.json` 重试恢复。
- **微动态、审核、图床与在线备份**：支持发布碎碎念、置顶/删除留言与评论、图床清单管理（删除操作按资源身份校验并在写事务外执行存储删除，不阻塞 SQLite）、7 天访问趋势与热门榜、首页补给站实时同步，以及一键导出含独立 SQLite 快照与所有在线 Markdown（文件名按 255 字节安全截短）的 `kumoma-backup-YYYYMMDD.zip`。

### 整库恢复（SQLite + 上传目录或 COS 配套备份）

恢复在线站点时使用备份包中的 `kumoma.db`。它保留文章身份、首次发布时间、草稿、评论、设置和历史统计，也支持网址名为 `read` 的在线稿。图床原文件需另行备份本地上传目录或 COS 对象，并保留对应路径及存储配置。

先在隔离目录用快照副本验证 `PRAGMA integrity_check`、启动迁移、文章与图片。正式切换前停止写入，另存现库和媒体，使用独立目录中的已验证快照并配套恢复媒体，避免混用旧库的 `-wal` 或 `-shm` 文件。重启后核对阅读、登录与图床。备份包含私有内容，请勿放进静态站点目录。

### 静态 Markdown 迁移

仅在把静态稿转为在线可编辑文章时使用下方脚本。默认读取 `src/content/blog/`，可用 `--source` 指向已整理的静态稿目录。导入时沿用源稿的 `pubDate`，跳过已有在线正文。导出的 Markdown 只适合取回内容，不能还原原库的文章身份、首次发布时间和互动记录。

```powershell
& .\backend\.venv\Scripts\python.exe backend\scripts\import_static_posts.py
```

预检会汇总保留名与文件头冲突，整批通过后才写入。静态路径 `/blog/read/` 已由在线阅读器使用，文件名和文件头的 `slug` 都不能为 `read`。请在待迁移副本中移除冲突文件或同步改名并修正文件头，再重试。要原样保留在线 `read` 稿，请按上节整库恢复。

---

## 📝 写静态文章与迁移 CSDN

### 本地归档预演

已整理的归档使用独立的 Python 命令。旧的静态导入命令仍供普通单篇或静态目录使用。**请勿把含私密文章的归档放到仓库、站点静态目录、日常图床或云端。**

1. 准备含 `manifest.json`、`文章/<ID>/metadata.json`、原始文件和图像的只读归档，以及按专栏整理的目录。仅将已审核的公开稿加入仓库外的允许名单。
2. 允许名单使用 JSON。字段 `manifest_sha256` 填可信清单的完整 SHA-256，`counts` 按归档填写 `public`、`private`、`read_need_vip` 和 `restricted_images`（受限图按内容去重，未出现的权限类型省略）。`samples` 是文章数字 ID 到人工核准的整理稿完整 SHA-256 的对象，最多八项。用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 核实后填入小写摘要。不要把未核对的现有文件直接当作可信基准。
3. 以下变量分别指向仓库外的原始目录、整理目录和允许名单文件。预演工作目录必须位于系统临时目录下。先确认核对结果，再运行第二条命令。

```powershell
$cli = 'backend\scripts\migrate_csdn_archive.py'
$inputs = @('--archive', $archive, '--organized', $organized, '--allowlist', $allowlist)
backend\.venv\Scripts\python.exe -B $cli @inputs --dry-run
backend\.venv\Scripts\python.exe -B $cli @inputs --stage-a-preview --workspace "$env:TEMP\kumoma-preview" --serve 8765
```

预演只在临时目录生成独立库、图片和私有台账。`--serve` 仅在回环地址提供台账内的图片，按 Ctrl+C 退出。默认两个并发任务，复跑同一清单时核对已有文件、补齐缺图并保留人工编辑。预演内容只供本机使用，禁止将其替换到正式库。表结构升级会在普通服务下次启动时执行，连接任何已有正式库前请先按上节验证备份。

### 写作台与图片权限

在线文章支持草稿、仅自己可见和已发布三种状态。首个专栏同步为主分类，最多八个专栏。在同一标签页登录后，可从博客筛选栏查看私密稿。**文章可见性不控制图片 URL 的访问权限。** 上传到公开图床的文件可能被直接读取，后台备份也包含非公开稿，请单独保管。动态 RSS 只输出最近 50 篇公开文章。

构建前可配置 `PUBLIC_MEDIA_CDN_ORIGIN` 为自家图片域名的 HTTPS 源。未配置时取 `PUBLIC_HERO_MEDIA_BASE` 的源。自家跨域图片只发送来源站点，其他外链不发送来源。两个变量都会用于浏览器，禁止填写密钥。

### 原有静态导入

静态博客集合与校验规则统一定义在 [src/content.config.ts](src/content.config.ts)，仅读取 `src/content/blog/` 第一层 `*.md`（Slug 1–96 字符，保留 `read` 给在线阅读器）。正文支持代码高亮、折叠复制与按需加载的 Mermaid 架构图。

将 CSDN 导出的单篇 `.md` 或整个目录一键迁移（内置 `--dry-run` 预检、去水印参数优先拉取原图、本地化落盘至 `public/images/blog/<slug>/`、YAML 1.1 歧义标量自动加引号、防同源覆盖与下载失败保护）：

```powershell
npm run migrate -- "D:\exports\csdn\手记.md" --dry-run
npm run migrate -- "D:\exports\csdn\手记.md"
npm run migrate -- "D:\exports\csdn"
npm run check && npm run build && npm run verify
```

---

## ⚙️ 后端配置与图床存储

[backend/.env.example](backend/.env.example) 中的相对路径相对 `backend/` 解析，系统环境变量优先于 `.env`。生产环境设置 `KUMOMA_ENV=production`，要求独立管理密码（≥ 12 位，支持 `backend/scripts/hash_password.py` 生成 scrypt 哈希）和 JWT 密钥（≥ 32 字节）。

| 配置项 | 说明 |
| --- | --- |
| `KUMOMA_DB_PATH` | SQLite 路径（默认 `data/kumoma.db`，启动自动建表、WAL 与一次性词数迁移） |
| `KUMOMA_UPLOAD_DIR` | 本机图床目录（默认 `uploads/`，按 `YYYYMM/<uuid>` 存放） |
| `KUMOMA_STATIC_MANIFEST` | 生产环境指向 `dist/static-posts.json` 绝对路径，开发环境自动读取源码目录 |
| `KUMOMA_SITE_URL` | 生产站点根地址（含协议），与 `src/config/site.ts` 保持一致 |
| `KUMOMA_WEBHOOK_URL` | 可选公网 HTTPS 留言提醒（含私网/隧道 SSRF 拦截、禁重定向、候选地址回退与 3 秒总预算） |
| `KUMOMA_MEDIA_STORAGE` | `local`（默认本机图床）或 `cos`（腾讯云 COS 私有桶 + CDN 回源） |

### 切换腾讯云 COS 图床

默认 `KUMOMA_MEDIA_STORAGE=local`。图床预览图单张上限 8 MiB、3200 万像素。静态图片按需校正方向、映射 16 位灰度、清除元数据并将长边缩至 2048 px 以内，优先使用更小的 WebP。图床预览和素材库「下载原图」均会拒绝含 EXIF、XMP 或注释等敏感信息的 GIF 和 WebP 动图，清除元数据后即可上传。通过检查的动图和静态下载原图均保留文件原始字节，请在上传静态原图前自行脱敏。

域名备案与 CDN 私有回源完成后，按 [backend/.env.example](backend/.env.example) 配置 `KUMOMA_COS_BUCKET`、`KUMOMA_COS_REGION`、`KUMOMA_COS_SECRET_ID`、`KUMOMA_COS_SECRET_KEY`、`KUMOMA_COS_CDN_BASE` 与 `KUMOMA_COS_PREFIX`：

```sh
python -m pip install cos-python-sdk-v5
# 在服务端 .env 中设置 KUMOMA_MEDIA_STORAGE=cos 后重启 API
```

- 前端上传接口与体验 **零改动**；新图自动返回 CDN URL（不设公有读 ACL），历史 `/uploads/` 本机旧图依然无缝访问与删除。
- 生产环境启用 `cos` 时启动即校验 SDK 可导入性，缺失直接阻断启动；`deploy/release.sh` 在重建虚拟环境时也会自动保障 COS SDK。

---

## ☁️ 2 核 4 GB 服务器部署

前端在本地构建，云服务器无需安装 Node.js，仅需 Nginx / Caddy + Python 3.12 + 单个 Uvicorn 进程（常驻内存约 35–60 MB）。

<details>
<summary><strong>展开查看：Linux 首次初始化、Nginx / Caddy 模板与 Windows 一键原子发布步骤</strong></summary>

### 1. 服务器首次初始化（Linux · systemd · Nginx）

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

### 3. 从 Windows 一键打包与原子发布

先在本地演练打包（不连接服务器）：

```powershell
.\deploy\deploy.ps1 -PackageOnly
```

配置好服务器 SSH 密钥后一键构建、校验、上传并原子切换（含异地构建 `.venv`、保留上一版 `_astro/` 静态哈希防旧标签 404、健康探针检查及失败自动回滚复查）：

```powershell
$env:KUMOMA_DEPLOY_HOST = 'your-host.example'
$env:KUMOMA_DEPLOY_USER = 'your-deploy-user'
.\deploy\deploy.ps1 -SshPort 22 -IdentityFile "$HOME\.ssh\id_ed25519"
```

在 Linux 环境可运行 `python3 -B tests/release-linux.py` 离线演练换版与回滚路径。生产数据库运行中备份推荐使用 `sqlite3 /var/lib/kumoma/kumoma.db ".backup '/safe-backup/kumoma.db'"`。

</details>
