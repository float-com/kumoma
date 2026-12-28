# 云隙 · KUMOMA v3.0

**雲間の光**　写几行代码，画一片会发光的云。

在线简历、个人作品集、小游戏试玩台、素材库、技术博客、碎碎念时间轴和风铃留言墙。用 Astro 5 生成静态 HTML，用 React 19 实现搜索、弹窗、筛选和对话。FastAPI 单进程提供文章、纸笺、评论、动态、图床、RSS、访问统计与在线备份，SQLite 开启 WAL。线上只需静态文件服务器和一个 Python 进程。配色、纸纹、徽章反光与 HUD 样式采用 CSS 变量和 Tailwind CSS 4。图标来自 Lucide，弹窗使用 Framer Motion，字体与示例媒体全部随站点托管。

[GitHub 主页](https://github.com/float-com) · [项目仓库](https://github.com/float-com/kumoma) · [视觉设计](DESIGN_SPEC.md) · [全栈方案](FULLSTACK_DESIGN_SPEC.md)

项目名为 `kumoma`，Git 远程地址为 `https://github.com/float-com/kumoma.git`。本地目录名可与项目名不同。

## 在本地打开

前端推荐 Node.js 24 和 npm，后端使用 Python 3.12。此工作区已装好依赖时，在 PowerShell 执行以下命令即可联调。

```powershell
Set-Location -LiteralPath 'D:\code\hu-atelier'
npm run dev:full
```

打开 [首页](http://localhost:4321/)、[写作台](http://localhost:4321/studio/)、[订阅页](http://localhost:4321/rss/)、[简历](http://localhost:4321/resume/) 或 [健康探针](http://localhost:4321/api/health)。终端按 `Ctrl+C` 停止。默认使用前端 4321 和后端 8000，若端口已占用，先检查已有服务。开发服务器仅用于本机。生产页面由 Nginx 或 Caddy 提供。

[重温「晨雾微光 × 银杏掠镜」](http://localhost:4321/?replay=1)。双层云幕开场持续 1.8 秒，点击幕布或按 `Esc` 可跳过。首次进入首页、刷新首页都会播放，站内返回首页和直接打开内页时跳过。顶栏 ✨ 通过 `data-particles` 统一控制自动开场和氛围特效，关闭后仍可用 `?replay=1` 主动重温一次。参数用后会从地址栏移除。操作系统的 `prefers-reduced-motion: reduce` 不会覆盖这项站内偏好。

### 首次安装

在项目根目录执行，使用真实解释器路径，避开 WindowsApps 占位程序。

```powershell
npm ci
& 'C:\Users\24042\AppData\Local\Programs\Python\Python312\python.exe' -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
npm run dev:full
```

`dev:full` 会先执行 `backend/scripts/init_local.py`。首次启动生成随机管理密码和独立的 JWT 签名密钥。已有 `backend/.env` 会保留。**在本机打开这个文件，使用 `KUMOMA_ADMIN_PASSWORD` 的值登录**。密钥不会打印到终端。若手动从 [配置模板](backend/.env.example) 复制配置，须自行填写两项密钥。修改后重启后端。

也可以开两个终端分别运行。后端在项目根目录执行下列命令，另一个终端执行 `npm run dev`。FastAPI 开发接口文档位于 [127.0.0.1:8000/api/docs](http://127.0.0.1:8000/api/docs)。

```powershell
& .\backend\.venv\Scripts\python.exe backend\scripts\init_local.py
& .\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload --reload-dir backend/app
```

浏览器始终请求同源的 `/api/`、`/uploads/`。开发期由 Vite 代理到 `127.0.0.1:8000`。单独启动 Astro 时保留静态页面、示例动态与本地纸笺，在线内容会显示离线提示。

### 校验与测试

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查 Astro 和 TypeScript |
| `npm run build` | 生成静态站、RSS 和站点地图至 `dist/` |
| `npm run verify` | 构建后巡检导航、简历入口与首屏静默状态、站内链接和静态资源 |
| `npm test` | 测试简历配置、项目链接、音频策略、在线文章合并与筛选、系列、作品关联、纸笺解析、动态、徽章与 CSDN 迁移 |
| `npm run preview` | 查看上一次构建的纯静态产物，完整联调用 `dev:full` |

后端测试会在独立临时目录创建数据库和图床。项目根目录中执行以下命令。

```powershell
npm run check
npm run build
npm run verify
npm test
Push-Location backend
& .\.venv\Scripts\python.exe -m unittest discover -s tests -v
Pop-Location
```

推送到 `main` 时，[GitHub Actions](.github/workflows/ci.yml) 会执行干净安装、检查、构建、资源验证、前端单元测试及 Python 3.12 接口测试。工作流不向服务器发布文件。

## 换成自己的资料

GitHub 主页与仓库地址已填好。其余个人资料、项目、履历、能力值、文章和演示账号均为示例。**正式发布前，先在 `src/config/site.ts` 将 `url` 从 `https://example.com` 改成实际站点根地址**，否则 RSS、站点地图、规范链接和分享图片会指向占位域名。

| 文件 | 可修改内容 |
| --- | --- |
| [src/config/site.ts](src/config/site.ts) | 昵称、简介、标签、立绘与头像、台词、补给站、六维技能、经历、友链、GitHub/B 站/CSDN/邮箱、节点参数、RSS 和 Giscus |
| [src/config/resume.ts](src/config/resume.ts) | 网页简历的身份与联系方式、教育、荣誉、技能、项目经历、开发足迹和原版 PDF 路径 |
| [src/config/projects.ts](src/config/projects.ts) | 游戏、Rust 系统、前后端分离项目和工具的介绍、分类、截图、亮点、复盘、下载与试玩地址 |
| [src/config/assets.ts](src/config/assets.ts) | 素材名称、分类、图片、音频、格式、尺寸、授权与下载 |
| [src/config/notes.ts](src/config/notes.ts) | 碎碎念正文、发布时间、标签和心情，可选配图与链接。请为每条动态设置唯一的 `id` |
| [src/config/achievements.ts](src/config/achievements.ts) | 徽章名称、提示和解锁文案。已有的 `id` 对应访客本地进度 |
| [src/content/blog/](src/content/blog/) | 每篇 Markdown 对应一篇文章，文件名作为文章路径。示例可以直接改写或设为草稿 |
| [src/styles/global.css](src/styles/global.css) | 日夜主题、纸张和机能元素的公共变量 |

- 静态媒体统一放在 `public/`，配置使用从 `/` 开始的路径。例如 `public/images/avatar/me.webp` 写成 `/images/avatar/me.webp`。
- 站点看板少女「云隙 · Kumo」的立绘和头像分别为 `public/images/avatar/kumo.webp`、`public/images/avatar/kumo-icon.webp`。清空 `site.character` 会切换到 `public/images/placeholders/kumo.svg` 矢量纸偶。更换图片时同步修改素材的格式与尺寸。`site.stage` 指向云光与银杏背景，印章为 `public/images/placeholders/seal.svg`。
- `site.now.audio` 指向一段 32 秒的本地 M4A 循环音频。普通页面先尝试播放，仅当浏览器策略拒播时等待下一次有效点击、轻触或按键。音源缺失、断网或解码失败后，需手动点击「开启音乐」重试。起播后约 800 毫秒淡入。输入框和编辑器里的按键、触屏滑动、跳过开场、前往简历、使用搜索和开合导航或播放器都不会唤醒音乐。点击「关闭音乐」后，当前标签页的 `sessionStorage` 会记住选择，刷新和站内切页均保持关闭，直到手动开启。铃铛独立控制按键音效，默认关闭。
- 全站右下角的黑胶按钮能收起或展开播放器。宽度不超过 640px 时默认收起，主开关直接控制音乐，补给站同步显示播放状态。进入搜索、图片或试玩弹窗后也能快捷关闭。Kumo 说话时点击头像或台词按钮显示全句，再点切换。关闭顶栏 ✨ 后直接显示完整台词，页脚看板娘停在静止帧。
- 目前首页取第一个 `game` 和 `fullstack` 项目，替换时保留两类各至少一个。给每个作品设置唯一的 `slug`。只有配置 `url` 的项目才会显示外部体验入口。演示账号属于公开页面内容，只填写可公开的体验凭据，勿填真实账号密码或密钥。
- `site.healthCheckUrl` 默认为 `/api/health`。首页 SYS.01 与顶栏共享 FastAPI 探针，每次切页、重新联网或页面重新可见时探测，停留期间每分钟更新。在线状态只在得到正常响应后显示。延迟为浏览器往返耗时，内存为进程工作集，2C4G 是目标主机配置。Rust 作品保留为架构练习。
- `Ctrl+K` 或 `Cmd+K` 打开全站搜索，用方向键选择，回车跳转，Esc 关闭。博客页支持分类、标签与关键词组合筛选。复制功能建议在 localhost 或 HTTPS 上使用。

## 纸笺、动态和徽章

- `/guestbook/` 和 `/about/#guestbook` 共用留言墙。纸笺和评论允许免登录提交，服务端只保存匿名访客地址的带密钥摘要。页面可见时每 30 秒同步一次。离线时纸笺切到本机保存，恢复后点击「切回公开留言」，确认保留的草稿并手动投递。本地纸笺永远不会自动上传。
- 纸笺网页输入框的昵称和正文上限分别为 16 和 96，接口分别为 24 和 160。评论两端分别为 24 和 600。网页按浏览器 `maxlength` 的 UTF-16 单位计数，部分表情占两格。接口按 Unicode 码点计数，正文支持换行。
- 文章、纸笺、评论与动态按东八区展示日期。含时间的迁移稿保留 UTC 时间点，未标时区的日期时间按东八区解释，纯 `YYYY-MM-DD` 保留原日历日。RSS 按原始发布时间输出。列表和正文按每分钟 350 个阅读单位估算，汉字逐个计算，连续的英文字母、数字和下划线算一个词。
- 如需额外的 GitHub 讨论区，先为仓库配置 Discussions 和 Giscus，在 `src/config/site.ts` 填写 `giscus.repo`、`repoId`、`category` 和 `categoryId`，再将 `enabled` 改为 `true` 并重新构建。在纸笺页和静态文章下方可使用独立讨论区。
- `/notes/` 合并站长在线发布和本地配置的动态，按时间倒序列出，支持标签筛选。日期建议使用带时区的 ISO 字符串，首页的「最新碎碎念」会展示最新一条的摘要并链接到时间轴。
- `/about/#badges` 展示六枚探索徽章和获取提示。进度按浏览器保存，解锁时会出现一次通知。累计听到 3 句不同的 Kumo 普通台词即可解锁「倾听风声」。时段问候、触摸回应、主题切换和隐藏台词单独展示，不计入这 3 句。连续轻敲头像五次可解锁「轻叩云扉」和隐藏台词。

## 游戏卡带与试玩

首页用副标题「秋日拾果记」展示精选试玩，游戏正式名称由 `src/config/projects.ts` 提供。看板角色和游戏角色各自独立。

从首页、作品集或 `/works/xiaohutao/` 点击「启动试玩控制台」。按方向键、A/D 或触屏拖动接住 12 颗胡桃。空格暂停，R 重开。也可以单独打开或下载 [public/demos/xiaohutao/index.html](public/demos/xiaohutao/index.html) 离线试玩。

替换为自己的 H5 或 WebGL 游戏时，将入口及资源放入 `public/demos/xiaohutao/`，游戏内资源使用相对路径。多文件版本请另放一个可下载的压缩包，并把项目的 `download` 指向压缩包，更新 `play`、`controls` 和 `screenshots`。

在 `src/config/projects.ts` 为项目填写可选的 `videoUrl`，使用 `public/` 下的本地 MP4 或 WebM 路径。试玩示例的无声实录位于 `public/videos/xiaohutao.webm`。配置 `bilibiliBvid` 时只填以 BV 开头的字母数字编号，访客点击后才会加载 B 站播放器。不配置时隐藏对应区域。

## 简历和 RSS 订阅

### 维护在线简历

从顶栏「简历」、首页「在线简历」、关于页或 Ctrl+K 搜索「求职」「履历」「PDF」均可打开 [在线简历](http://localhost:4321/resume/)。**直达简历保持静默，站内已在播放的音乐切入简历时无缝续播**。两种情况都会收起唱片、关闭按键音效。未起播时任意点击简历都不会自动播放，需要主动展开并点击「开启音乐」。

- 编辑 [src/config/resume.ts](src/config/resume.ts)。将 PDF 的各项内容分别填入 `name`、`headline`、`intro`、`meta`、`education`、`awards`、`skillGroups`、`experiences` 和 `timeline`。邮箱为空时隐藏邮件与复制操作。关于页共用荣誉数据。核实学校、名次和日期后再将 `sample` 改为 `false`。
- `experiences[].projectSlug` 对应 [src/config/projects.ts](src/config/projects.ts) 里的 `slug`。关联后会生成详情入口，并复用作品的 `play` 试玩弹窗、`url` 或 `sourceUrl`。用经历自己的 `demoUrl` 和 `sourceUrl` 可以覆盖链接或展示独立项目。找不到对应作品时构建会报错。
- 「打印 / 保存 PDF」调用系统打印框，使用浅色 A4 样式，保留项目与联系方式，隐藏导航、动效和操作按钮。建议在打印对话框中关掉浏览器自带的页眉和页脚。增加经历后请检查分页。

### 提供原版 PDF 下载

1. 仅选用可以公开的简历。直接放入 `public/` 的文件都会被打包发布，即使下载按钮未开启。
2. 在项目根目录执行 `New-Item -ItemType Directory -Force -Path .\public\files`，将 PDF 复制到 `public/files/resume.pdf`。
3. 在 [src/config/resume.ts](src/config/resume.ts) 中将 `pdfUrl: ''` 改为 `pdfUrl: '/files/resume.pdf'`，地址不含 `public`。执行 `npm run build` 和 `npm run verify` 后，工具栏显示「下载原版 PDF」。这份文件独立于浏览器打印版。
4. 如需撤下，清空 `pdfUrl` 并移走 `public/files/resume.pdf`，然后重新构建和发布。首次配置前只显示打印按钮。

### 订阅博客

- 访客从首页、博客或页脚进入 [RSS 订阅引导页](http://localhost:4321/rss/)。订阅地址、复制和原始 XML 链接统一使用 `/rss.xml`。动态接口 `GET /api/rss.xml` 合并静态登记和已发布在线文章，按发布时间倒序排列，同一 Slug 优先在线版。用 `npm run build -- --site https://域名` 构建时，静态 RSS 频道和各条目一并采用指定的站点地址。
- Astro 构建的 `/rss.xml` 仅包含静态文章，输出纯 RSS 2.0，无 XSLT。阅读器通过页面头部发现 `/rss.xml`。使用下方任一生产代理模板时，该地址优先请求动态接口，后端离线时回退到静态文件。开发模式下直接访问 `/api/rss.xml` 测试合并结果。

## 写作台与在线阅读

从页脚钥匙进入 `/studio/`。登录令牌仅在当前标签页的 `sessionStorage` 中保留，有效期 8 小时。使用共享设备时请点击「退出」。

- **文章管理** 支持标题、Slug、摘要、分类、标签、专栏编号、封面与作品关联。Slug 使用汉字、小写英文字母或数字开头，可包含短横线、下划线，最长 96 字符。编辑器和阅读器共享清洗后的 Markdown、按需高亮和 Mermaid。可选暖茶宣纸、深夜灯火、机能简报、手账便签。保存草稿后从文章库继续编辑，发布后无需重建静态站。
- **导入本地 .md** 可选择一个 UTF-8 文件，或拖入导入区、正文区，也可以在正文区直接粘贴复制的文件。优先读取 YAML 中的标题、摘要、分类、标签、系列、作品及封面，缺失时尝试一级标题、文件名和首段。只填入新草稿，确认后再保存或发布。保留原有图片引用，需要批量迁移 CSDN 图片时使用下文的命令行工具。
- **微动态发布** 可写入标签、心情、内容、链接和配图。这里删除的仅是数据库中的动态。
- **纸笺 & 图床管理** 支持置顶、取消置顶、删除纸笺、删除评论、管理图片与复制 Markdown。把图片粘贴或拖入编辑区，也可用工具栏选文件。仅接受真实 PNG、JPEG、WebP 或 GIF，每张上限 8 MiB 和 3200 万像素。仅站长能上传、列举、删除图片。**知道图片 URL 的人能够查看已上传文件**，草稿图片同样适用。删除前检查引用。
- 静态 PNG、JPEG 经方向校正、元数据清理和等比缩放，长边上限为 2048 像素。WebP 使用质量 84、方法 6，仅在小于原图时采用，回退到原格式也会重新编码。多帧 GIF 保留原文件，上传动画前请自行检查隐私。上传返回 `original_size_bytes` 和 `saved_percent`，提示按实际保存体积计算。
- **看板 & 备份** 提供 7 天访问图、热门文章和作品各前 5 名、首页近况编辑与备份下载。首次启动由后端自动增加 `page_views` 和 `site_settings` 两张表，保留旧内容。
- `/blog/` 合并静态文章和已发布在线文章，按日期排序，支持分类、标签和关键词组合筛选。在线文章地址是 `/blog/read/?slug=文章标识`。分享时保留查询参数。站点地图随静态构建生成，在线文章可通过动态订阅发现。
- `/api/posts` 只返回已经发布的在线记录。API 启动时会为公开静态文章登记标题、日期、摘要、分类、标签与 Slug，使用空正文作为标志，供点赞和评论引用。开发时读取 `src/content/blog/`，部署时读取 `dist/static-posts.json`。**增删静态文章后重新构建并重启 API**，使两边清单一致。

### 编辑、保存与恢复

登录 `/studio/` 后默认打开「文章管理」。可按状态和关键词筛选文章，点击「+ 写文章」「编辑」或导入本地 `.md` 进入全屏画布。CodeMirror 6 只在打开写作画布时加载。点左上角「返回」回到文章库，未提交的修改会触发确认。

旧标签页遇到编辑器加载失败时，可先「导出 Markdown」，再点击「重试加载编辑器」。写作台会读取本次构建的 `/studio/editor-assets.json` 获取新地址。批量上传图片时，成功项先进入正文，失败项逐一显示文件名和原因。「重试失败项」只会重传失败的图片。

桌面默认左右「比对」，中缝底部的准星控制滚动同步。宽度不超过 910px 时可在 Markdown 和预览之间切换。右侧「文章」可直接换稿，「目录」跳到对应章节，「样式」切换四种背景，「导入」接收本地 Markdown，「语法」可在光标处插入示例。按 `Esc` 可关闭菜单、抽屉或弹窗。

标题和正文分开填写。直接粘贴正文会原样保留首行 `# 标题`。要解析文件中的标题与元数据，请使用导入功能。「更多操作」可复制或下载当前 Markdown 正文，完整元数据可从「看板 & 备份」导出。

- 「保存草稿」按标题自动生成网址。标题留空时使用 `draft-YYYYMMDD-HHmmss` 和临时标题，已发布文章转为草稿前会再次确认。
- 「发布文章 / 更新发布」打开发布设置，可核对 Slug、分类、标签、封面、背景、系列和关联作品。「自动提取首段」会提取至多 120 个字作为摘要。点击「取消」会放弃本次设置，已经上传的图片仍保留在图床中。

编辑器支持以下快捷键，macOS 可将 `Ctrl` 换成 `Cmd`。

- `Ctrl+B / I / K` 分别插入粗体、斜体与链接。按 `Tab` 或 `Shift+Tab` 调整缩进。工具栏和图片插入都能撤销和重做，撤销插图不会删除已上传的图床文件。
- `Ctrl+S` 会立即保存草稿，若文章已发布则会直接更新线上版本。已保存的草稿在标题和 Slug 有效时，停笔 3 秒自动保存到服务器。
- 新稿和已发布文章的未提交修改在停笔 1.5 秒后写入本机浏览器。每个编辑实例有独立快照。恢复后保存成功或写入新修订时，清理本次恢复的旧版本，保留其他标签页此后写入的新版。对于其他会话留下的快照，可选「暂不恢复」，也可选「删除快照」并确认。**快照 7 天后过期，共享设备上可能有其他标签或会话的快照**。空间不足时请及时导出 Markdown。
- 多处编辑发生冲突时，自动保存暂停。可查看两版原文、修改发布设置、切换草稿或发布，再按对照框中的目标状态确认覆盖。若对方再次修改，需重新核对。按 `Esc` 可暂时关闭弹窗。
- 登录过期时重新验证即可继续填写发布设置，关闭弹窗后才会为已入库且有修改的草稿恢复自动保存。遇到断网或服务端错误，请确认本机快照提示，联网后手动保存核对版本。若远端已经改名或删除，可导出正文或另存为独立新草稿。

构建时会在 `.astro/studio-chunks.json` 记录客户端模块依赖。紧接着执行 `npm run verify`，可核对编辑器原始与 gzip 体积、懒加载边界，以及公开页面的静态和动态依赖。CodeMirror 分块逐个压缩后的合计上限为 160,000 B，公开页和未登录写作台的预算为 0 B。超过任一上限会使校验失败。

保留静态和在线文章共存时，无需导入。要把公开 Markdown 的正文也转为可编辑版本，可在项目根目录运行以下命令。

```powershell
& .\backend\.venv\Scripts\python.exe backend\scripts\import_static_posts.py
```

脚本按同一事务导入正文，跳过草稿和已存在的在线正文，保留原日期、赞和评论。静态占位记录的日期会随源文件校正，转为在线文章后的首发时间保持不变。同一 Slug 在列表中优先链接到在线版本。原静态 URL 仍可打开，直到你移除相应源文件并更新静态站。保留静态源时，删除在线副本会恢复静态入口。改名或转草稿前先移除静态源并重建、重启 API。

### 看板、近况和备份

- `POST /api/metrics/view` 只上报公开页面的路径、类别与标题，写作台和未成功载入的在线文章不计入。按地址摘要与规范化路径在单进程内去重 10 分钟，重启会清空去重记录。访问表按路径与日期聚合，既不写入访客地址也不设置跟踪 Cookie。`GET /api/studio/stats` 需要站长身份，日期按北京时间划分，两个热门榜按累计访问量排序。
- `GET /api/site-now` 公开当前补给站，未配置时返回空对象。站长提交 `PUT /api/studio/site-now` 可改写 `focus`、`progress`、`game`、`gameProgress`、`anime`、`stars`。两项进度为 0–100 的整数，星级为 1–5。保存后通知同源标签页，其他访客再次打开首页或在可见页下一次刷新时看到新值。服务离线时显示 `site.now` 默认值。
- `GET /api/studio/backup.zip` 需要站长身份。点击下载会生成 `kumoma-backup-YYYYMMDD.zip`。`kumoma.db` 由 SQLite 原生备份接口创建，`posts/<slug>.md` 从同一快照中导出，包含草稿、原始正文以及带有日期、分类、标签、关联、来源、样式和状态的 YAML。仅登记在数据库中的静态文章正文仍由源码仓库管理。
- 备份含非公开数据，应私下保存。`.env`、上传目录及静态源码不在压缩包内，请另行保管。恢复前先停止服务，另存旧数据库及配套的 `-wal`、`-shm`，在空目录解压，运行 `sqlite3 kumoma.db "PRAGMA integrity_check;"` 确认返回 `ok`。将 `KUMOMA_DB_PATH` 指向通过校验的快照，恢复对应图床目录、密钥配置及文件权限，再启动服务检查文章和留言。

## 写静态文章和迁移 CSDN

Astro 5 集合与校验规则统一在 [src/content.config.ts](src/content.config.ts)。静态博客只接收 `src/content/blog/` 第一层的 `*.md`，文件名和可选的 `slug` 需为 1 到 96 个汉字、小写字母、数字、短横线或下划线，首字不能是符号。请将 `read` 留给在线阅读器，在线文章仍可使用 `/blog/read/?slug=read`。下方是文章开头的 YAML 示例。

```yaml
---
title: 我的第一篇云隙手记
pubDate: 2026-12-19
category: 游戏开发
tags: [Canvas, 交互]
summary: 记录一次收集动作的手感调整。
cover: /images/demos/forest.webp
series: 游戏手感笔记
seriesOrder: 1
relatedProjects: [xiaohutao]
draft: false
---
```

可增加 `updatedDate`、`migratedFrom`、`originalUrl`。迁移示例使用 `example: true`，真实文章可省略。草稿不会生成公开页面，也不进入搜索、RSS 或站点地图。使用二、三级标题生成目录，使用带语言的代码围栏启用高亮和复制。

`series`、`seriesOrder`、`relatedProjects` 均可省略。相同 `series` 的公开文章按正整数 `seriesOrder` 排序，未编号的篇目按发布日期接在末尾。`relatedProjects` 使用作品的 `slug`，文章底部和作品详情会自动建立双向链接。

在 Markdown 中用 `mermaid` 代码围栏写架构图。只有含图表的文章才会加载绘图库。图表跟随日夜主题，可以切换到源码和复制代码。完整示例见 [Rust 部署手记](src/content/blog/rust-2c4g.md)。

```mermaid
flowchart LR
  browser[浏览器] --> proxy[入口代理]
  proxy --> pages[静态站]
  proxy --> service[FastAPI 服务]
```

先从自己的 CSDN 导出原始 Markdown，并把原文地址写进 `originalUrl`。在仓库根目录执行以下命令。

```powershell
npm run migrate -- "D:\exports\csdn\手记.md" --dry-run
npm run migrate -- "D:\exports\csdn\手记.md"
npm run migrate -- "D:\exports\csdn"
npm run check
npm run build
npm run verify
```

可传单篇 `.md` 或整个目录。`--dry-run` 显示 Slug、标题、日期、分类、标签、图片数量与清理前后链接，全程不下载、不写文件。正式迁移优先尝试移除 `x-oss-process` 和水印参数的原图地址，遇到非 2xx 或非图片响应时回退至原带参链接。图片像素里已有的水印不会被修改。

脚本读取指定文件或输入目录第一层的 `.md`，保留原稿。标题、日期、分类、标签与摘要会从元数据或正文补齐，找不到日期时采用源文件修改时间。CSDN 图床的 Markdown、引用式图片、HTML `img src` 及封面会被下载至 `public/images/blog/<slug>/`，再改写成本地路径。脚本省略 Referer，跳过代码围栏，单图限制 16 MiB，非 CSDN 地址保持原样。

默认跳过已存在的文章。超长文件名会截短并加稳定后缀。源文件与目标文件相同时拒绝写入。若图片无法转存，首次迁移会保留原链接并写入草稿，已有目标即使指定 `--force` 也会保留原文。两种情况都会返回非零退出码。处理问题后，确认不会覆盖需要保留的修改，再使用 `npm run migrate -- "D:\exports\csdn" --force`。发布前检查文章、图片使用权限和归档来源。

## 后端配置

[backend/.env.example](backend/.env.example) 中的相对路径按 `backend/` 解析。环境变量优先于 `.env`。生产环境设置 `KUMOMA_ENV=production`，管理密码至少 12 位，JWT 密钥至少 32 字节，两者必须不同。更换 JWT 密钥会使现有令牌失效。管理密码支持独立随机值，或使用 `backend/scripts/hash_password.py` 生成的 scrypt 值。

| 配置项 | 本地默认行为 |
| --- | --- |
| `KUMOMA_DB_PATH` | `data/kumoma.db`，启动时创建七张表，开启 WAL 和外键约束 |
| `KUMOMA_UPLOAD_DIR` | `uploads/`，按年月和随机文件名保存图片 |
| `KUMOMA_STATIC_MANIFEST` | 留空时开发环境读取项目内 Markdown，服务器上填写静态清单绝对路径 |
| `KUMOMA_SITE_URL` | 建议填写生产站点根地址，须包含协议并与 `site.url` 一致。留空时动态 RSS 使用请求协议与 Host |
| `KUMOMA_WEBHOOK_URL` | 可选的外部留言提醒地址，默认关闭。建议使用 HTTPS 和专用接收端，保密 URL 中的令牌 |
| `KUMOMA_CORS_ORIGINS` | 同源代理时留空。跨域调试可填写用逗号分隔的明确来源，含协议和端口 |

纸笺和文章评论的隐藏字段 `website` 默认为空，填入内容会返回 400，拒绝写入和推送。启用提醒后，成功入库的留言通过后台任务发送 JSON，字段为 `title`、`nickname`、`summary`、`time`。仅向配置的公网 HTTP(S) 端点发送，不跟随重定向。解析、连接和读取响应的总时限为 3 秒，失败只记录错误类型。使用外部服务前请确认可以向其传递昵称和留言摘要。

公开留言按纯文本处理。单个地址每分钟分别最多投递 5 条评论、5 张纸笺。每篇文章每个地址 60 秒内可点赞一次。连续 5 次登录失败会触发一分钟内的冷却，429 响应带 `Retry-After`。限流窗口由单个进程维护，重启会清空。若架设额外前置代理，务必配置可信来源，避免所有访客共享同一个限流窗口。

### 图床存储选择

默认 `KUMOMA_MEDIA_STORAGE=local`，图片保存在本机 `uploads` 目录，前端统一使用 `POST /api/studio/upload`。备案和 CDN 私有回源配置完成后，如需改用腾讯云 COS，可按 [backend/.env.example](backend/.env.example) 在服务端配置私有桶、地域、凭证、无尾斜杠的 HTTPS 域名和对象前缀。首次启用 COS 时，先在后端虚拟环境中执行 `python -m pip install cos-python-sdk-v5`，再设置 `KUMOMA_MEDIA_STORAGE=cos` 并重启 API。生产环境启动时会按实际配置初始化 SDK，依赖不可用时停止启动。此检查不访问存储桶，首次配置后仍需实测上传。

新图使用 CDN URL，上传不设置公有读 ACL。历史 `/uploads/` 图片仍从本机读取和删除，请保留对应文件、备份及 Nginx 映射。切换存储不会自动搬运旧图。凭证仅放在服务器环境中。

## 2 核 4 GB 服务器部署

以下示例使用 Linux、Python 3.12、systemd 和 Nginx，Web 服务组为 `www-data`。使用其他服务组时同步调整文件权限和服务模板。先将站点域名填入 `src/config/site.ts`，在开发机执行 `npm ci` 和四项前端校验。只同步 `dist/` 内的构建文件、后端源文件及部署模板。排除本地虚拟环境、密钥、数据库、上传目录、缓存和内部提示词。

### 1. 建立目录和安装后端

服务器上首次创建专用账户，已有该账户时跳过创建。安装 Python 3.12 的 venv 支持与 Nginx。将本地 `dist/` 的内容放到 `/var/www/kumoma/dist/`，将 `backend/` 和 `deploy/` 放到 `/opt/kumoma/` 下。

```sh
sudo useradd --system --home-dir /var/lib/kumoma --shell /usr/sbin/nologin kumoma
sudo install -d -m 0755 /opt/kumoma /var/www/kumoma/dist
sudo install -d -o kumoma -g www-data -m 0700 /var/lib/kumoma
sudo install -d -o kumoma -g www-data -m 0750 /var/www/kumoma/uploads
cd /opt/kumoma/backend
sudo python3.12 -m venv .venv
sudo .venv/bin/python -m pip install -r requirements.txt
sudo .venv/bin/python scripts/init_local.py
sudo chown kumoma:www-data .env
sudo chmod 600 .env
sudoedit .env
```

在服务器上独立生成密钥，妥善保存管理密码，将 `KUMOMA_ENV` 改为 `production`。服务模板指定数据库 `/var/lib/kumoma/kumoma.db`、图床 `/var/www/kumoma/uploads` 与清单 `/var/www/kumoma/dist/static-posts.json`。如果要在服务器上执行导入脚本，须为脚本配置相同路径。后续更新保留 `.env`、数据库与图床。

### 2. 启动一个 Uvicorn worker

```sh
sudo install -m 0644 /opt/kumoma/deploy/kumoma-api.service.example /etc/systemd/system/kumoma-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now kumoma-api
sudo systemctl status kumoma-api --no-pager
curl -fsS http://127.0.0.1:8000/api/health
```

[systemd 模板](deploy/kumoma-api.service.example) 仅监听回环地址。生产环境关闭交互式 API 文档。排查时使用 `sudo journalctl -u kumoma-api -n 60 --no-pager`。

### 3. 配置 HTTPS 入口

先确认 DNS 和 TLS 证书已就绪。编辑 [Nginx 模板](deploy/nginx.conf.example) 中的域名与证书路径。模板把 `/api/` 原样转发到 `127.0.0.1:8000`，`/uploads/` 直接映射到上传目录，其他请求从静态站根目录读取。Nginx 请求上限为 10 MiB，图片本身仍受 API 的 8 MiB 上限约束。

```sh
sudo install -m 0644 /opt/kumoma/deploy/nginx.conf.example /etc/nginx/conf.d/kumoma.conf
sudoedit /etc/nginx/conf.d/kumoma.conf
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://example.com/api/health
curl -fsS https://example.com/rss.xml
```

已有 HTTPS 入口时合并相应 location 即可。使用 [Caddy 模板](deploy/Caddyfile.example) 时检查 caddy 用户对静态站和上传目录的读取权限。两种模板都按域名根目录部署。

### 4. 验收与更新

检查首页探针、静态文章互动、写作台上传、在线文章阅读、动态与纸笺。确认动态订阅含在线文章、看板可记录访问、备份可以解压并通过完整性检查。静态资源外的数据库、图床和密钥须独立备份。运行中备份 SQLite 使用 `sqlite3 /var/lib/kumoma/kumoma.db ".backup '/安全备份目录/kumoma.db'"`，避免仅复制 WAL 模式下的主文件。升级后端或更新静态清单后执行 `sudo systemctl restart kumoma-api`。未配置 HTTPS 时请勿通过公网提交管理密码。

### 5. 从 Windows 一键更新

[deploy/deploy.ps1](deploy/deploy.ps1) 适用于已按上文初始化的 Linux 主机。前端在 Windows 本地构建，2 核 4 GB 服务器无需安装 Node.js。第一次使用前请把占位域名和示例资料替换好，确认本地已执行 `npm ci` 并安装 Windows OpenSSH 客户端、`tar.exe`。

- 服务器需要 Bash、GNU tar、coreutils、flock、curl、Python 3（含 venv）、Nginx 和 systemd。Linux、libc 和目标文件系统需支持 `renameat2(RENAME_EXCHANGE)`，不支持时脚本会停止并尝试还原。`WebRoot`、`BackendRoot` 和 `BackendRoot/app` 使用真实目录，站点和后端的末级分别为 `dist` 和 `backend`。首次部署应已准备好 `BackendRoot/requirements.txt`、普通目录 `BackendRoot/.venv` 及服务。Nginx 与 systemd 模板中的目录、服务名和端口要与脚本一致。
- SSH 发布账号须可在 `dist` 的父目录和 `backend` 下创建和替换文件，并能更新虚拟环境。请为这个账号单独配置必要的非交互式 `sudo -n` 权限，覆盖 `nginx -t`、`systemctl is-active --quiet nginx`、`systemctl restart kumoma-api` 和 `systemctl is-active --quiet kumoma-api`。应用的 `.env`、数据库和上传目录继续由服务账号管理。
- 先手动用 SSH 核对服务器主机指纹并配置密钥或 ssh-agent。脚本要求已信任的主机和免交互认证。主机与用户名可用参数或本机环境变量传入，勿将真实密钥或密码写进仓库。

先只构建和检查压缩包。命令会输出临时文件路径，不发起 SSH 连接。

```powershell
.\deploy\deploy.ps1 -PackageOnly
```

准备好服务器后，在项目根目录执行下列命令。示例中的域名、用户和私钥路径须换成本机设置。使用 ssh-agent 时可省略 `-IdentityFile`。

```powershell
$env:KUMOMA_DEPLOY_HOST = 'your-host.example'
$env:KUMOMA_DEPLOY_USER = 'your-deploy-user'
.\deploy\deploy.ps1 -SshPort 22 -IdentityFile "$HOME\.ssh\id_ed25519"
```

也可以直接传 `-ServerHost`、`-ServerUser`，或覆盖默认参数 `-WebRoot /var/www/kumoma/dist`、`-BackendRoot /opt/kumoma/backend`、`-ApiService kumoma-api`、`-ApiPort 8000`。Windows PowerShell 限制脚本执行时，可在检查脚本后使用 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\deploy\deploy.ps1 -PackageOnly` 做本地演练。

脚本执行 `npm run build` 与 `npm run verify`，只传输 `dist/`、`backend/app/` 的 Python 文件、`backend/requirements.txt` 与临时发布助手 [deploy/release.sh](deploy/release.sh)。服务器核对 SHA256 并加锁，先检查 Nginx。依赖变更时，在 `backend/.venv-release.*` 单独创建环境，安装和 `pip check` 通过后才原子切换 `.venv` 入口。后续发布只接受脚本创建并标记的环境链接。依赖不变时对当前环境执行检查。

发布脚本在构建新环境时会为 COS 安装 `cos-python-sdk-v5`，并在切换前检查能否导入。若发布账号无权读取服务账号的 `.env`，脚本沿用旧环境的 SDK 安装状态，服务启动时再按最终配置检查。无需放宽密钥文件权限。

应用、依赖清单与站点目录各自原子交换。切换后重启 API，检查 `/api/health` 的状态、服务活动状态并复查 Nginx。成功后回收替换掉的环境。`dist/_astro/` 额外保留上一版的哈希资源一个发布周期，`app/.kumoma-astro-files.json` 记录本版文件，避免旧资源逐次累积。编辑器重试会重新读取禁止缓存的 `/studio/editor-assets.json`，仍无法加载时请先导出正文再刷新。可在 Linux 运行 `python3 -B tests/release-linux.py`，用临时目录和模拟服务离线演练换版及回滚。

安装或检查失败会返回非零退出码，并尝试恢复已切换的应用、依赖清单、虚拟环境和静态文件。回滚重启后会再次检查 `/api/health`，若旧版也未就绪，脚本会输出严重告警并保留诊断目录。此时按终端提示检查保留的临时目录及 `journalctl -u kumoma-api`。发布前为新旧文件和虚拟环境预留空间。文件回滚不撤销数据库写入，仍需单独备份 SQLite 和图床。
