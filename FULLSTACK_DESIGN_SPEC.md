# 「云隙 / KUMOMA」前后端全栈升级方案（Astro + FastAPI + SQLite）

> **核心目标**：完整保留当前高质感暖胡桃二次元前端与纯静态性能优势，同时引入轻量级 **Python FastAPI + SQLite** 后端，一次性实现 **「类似轻量 CSDN 的在线 Markdown 写作台（含背景风格切换 + 粘贴直传私有图床）」**、**「全网真实共享的纸笺留言墙 & 文章评论」** 与 **「2 核 4G 服务器极低内存共存部署」**。

---

## 一、 架构选型与 2 核 4G 资源预算

### 1.1 为什么采用「Astro 静态产物 + FastAPI API」而非 Node SSR？

| 组件 | 运行进程 | 2C4G 预估内存 | 说明 |
| :--- | :--- | :--- | :--- |
| **Nginx** | 1 个网关进程 | ~15 MB | 托管 `dist/` 静态站、`/uploads/` 图床，并将 `/api/*` 反代给 FastAPI |
| **Astro 前端** | **0 个常驻进程** | **0 MB** | 本地 `npm run build` 编译为纯静态文件上传；动态页面通过浏览器 `fetch('/api/...')` 读写 |
| **FastAPI + Uvicorn** | 1 worker（单进程异步） | ~70–100 MB | 处理认证、文章增删改查、图片上传、留言板、限流、健康监测 |
| **SQLite (WAL 模式)** | **0 个独立进程** | 嵌于 FastAPI | 单文件数据库 `kumoma.db`，个人站点高并发读取极其轻快，零运维负担 |
| **总计占用（含系统）** | — | **~400–550 MB / 4096 MB** | **仅占 2C4G 约 13% 内存**，留出 3.4 GB+ 给其他项目 Demo |

### 1.2 请求路由与跨域零烦恼设计

- **本地开发**：Astro `vite.server.proxy` 将 `/api/*` 和 `/uploads/*` 转发到 `http://127.0.0.1:8000`。
- **线上生产**：Nginx 统一监听 80/443，`/` 走静态目录，`/uploads/` 走磁盘上传目录，`/api/` 反代至 `http://127.0.0.1:8000`。
- **静态文章与动态文章并存**：
  - `src/content/blog/*.md`（如批量导入的 CSDN 归档文章）依然编译为静态路由 `/blog/<slug>/`，首屏秒开；
  - 在 `/studio` 新建或在线编辑的文章存入 SQLite，前台 `/blog/` 列表自动拉取并合并展示，点击进入通用动态阅读器 **`/blog/read/?slug=<slug>`**（拥有与静态博客完全一致的排版、TOC、代码复制、Mermaid 与暖茶/机能风格预设）。

---

## 二、 数据库 Schema 设计（SQLite · WAL 模式）

数据文件默认位置：`backend/data/kumoma.db`（启动时自动建表与开启 `PRAGMA journal_mode=WAL;`）。

1. **`posts`（在线文章表）**
   - `id` (PK), `slug` (UNIQUE), `title`, `summary`, `content_md`, `category`, `tags_json`
   - `style_preset`：`paper`（暖茶宣纸）| `night`（深夜灯火）| `hud`（机能简报）| `journal`（手账便签）
   - `cover`, `series`, `series_order`, `related_projects_json`
   - `status`：`draft` | `published`
   - `migrated_from`, `original_url`, `likes`, `created_at`, `updated_at`
2. **`notes`（碎碎念时间流表）**
   - `id` (PK), `tag`, `mood`, `content`, `image`, `link`, `created_at`
3. **`guestbook`（云隙纸笺留言墙表）**
   - `id` (PK), `nickname`, `mood`, `paper_style` (`amber` | `sage` | `cream`), `content`, `ip_hash`, `is_pinned`, `created_at`
4. **`post_comments`（文章底部评论表）**
   - `id` (PK), `post_slug`, `nickname`, `content`, `ip_hash`, `created_at`
5. **`media_assets`（私有图床管理表）**
   - `id` (PK), `filename`, `url` (`/uploads/YYYYMM/uuid.ext`), `mime_type`, `size_bytes`, `created_at`

---

## 三、 后端 API 接口规范（FastAPI `/api/*`）

### 3.1 公开接口（访客可调，带防刷限流与输入清洗）

- `GET /api/health`：返回服务状态、连续运行时长 `uptimeSeconds`、当前进程内存占用 `memoryMb`、文章数与纸笺数（前端 `NodeStatus` 和首页 `SYS.01` 节点卡直接对接显示真实在线状态，将原演示用的「Rust 节点」更正为「云隙后端节点 · FastAPI」）。
- `GET /api/posts`：按 `category`、`tag`、`q` 筛选已发布文章列表。
- `GET /api/posts/{slug}`：获取单篇在线文章详情与 `likes`。
- `POST /api/posts/{slug}/like`：点赞数 +1（基于 `ip_hash` + `slug` 做冷却防连刷）。
- `GET /api/posts/{slug}/comments` & `POST /api/posts/{slug}/comments`：免登录文章评论。
- `GET /api/notes`：获取微动态流列表。
- `GET /api/guestbook` & `POST /api/guestbook`：读取与发表纸笺留言（纯文本转义防 XSS，单 IP 每分钟限流）。

### 3.2 站长管理接口（需 `Authorization: Bearer <JWT>` 鉴权）

- `POST /api/auth/login` & `GET /api/auth/me`：核验 `KUMOMA_ADMIN_PASSWORD`（支持 `scrypt`/bcrypt 或明文配置校验，登录错误带防爆破冷却），签发含过期时间的签名 Token。
- `GET /api/studio/posts` / `POST /api/studio/posts` / `PUT /api/studio/posts/{slug}` / `DELETE /api/studio/posts/{slug}`：发布、编辑、存草稿或删除在线文章。
- `POST /api/studio/notes` / `DELETE /api/studio/notes/{id}`：发布或删除微动态。
- `DELETE /api/studio/guestbook/{id}` / `PATCH /api/studio/guestbook/{id}/pin`：删帖与置顶纸笺。
- `DELETE /api/studio/comments/{id}`：删除文章评论。
- `POST /api/studio/upload`：校验上传图片魔数/MIME 白名单（`png`, `jpg`, `webp`, `gif`，单文件 `<= 8 MB`），保存到 `backend/uploads/YYYYMM/<uuid>.<ext>` 并入库记录，返回可直接插进 Markdown 的 `/uploads/...` 地址。
- `GET /api/studio/media` & `DELETE /api/studio/media/{id}`：私有图床文件列表与清理。

---

## 四、 前端改造重点

### 4.1 `/studio` 在线写作与管理工作室（轻量 CSDN 体验）

- **隐蔽入口**：页脚角落放一枚低调钥匙图标进入 `/studio/`（不挤占主导航栏）。
- **分栏 Markdown 编辑器**：
  - 左侧编辑、右侧实时暖茶风渲染预览（含代码高亮、统计字数与预计耗时）；
  - 工具栏支持一键插入标题、代码块、引用、Mermaid 图、上传图片；
  - **支持 `Ctrl+V` 直接粘贴剪贴板截图 & 拖拽图片上传**，上传成功自动插入 `![描述](/uploads/...)`；
  - **4 套文章视觉风格一键切换**：`暖茶宣纸 (paper)` / `深夜灯火 (night)` / `机能简报 (hud)` / `手账便签 (journal)`，读者点开 `/blog/read/?slug=...` 时立即呈现对应背景与框体氛围；
  - 支持「保存草稿」「发布/更新」、以及在工作台内管理微动态、清理留言板与查看图床图片。

### 4.2 同步完成的前端视觉质感精修

1. **大屏两侧「克制级炫酷」取景框与光影系统**：`--width` 增至 `1380px`；`>=1480px` 左右两侧呈现极低透明度（`0.16~0.36`、`pointer-events: none`）的机能取景标尺（左标尺随滚动切换当前章节编号与游标、右侧竖排坐标线与背景深处极慢速旋转的 SVG 几何星轨环），叠加强弱克制的斜向「云隙」丁达尔光束薄雾带，丰富而不喧宾夺主。
2. **全站一致的酷炫黑胶悬浮音乐控制 + 点击即响**：修复首页无显眼关闭按钮的问题——全站右下角常驻可折叠悬浮黑胶胶囊（跨页不断音），首次任意点击自动 800ms 淡入播放 `/audio/komorebi.wav`（主动关闭后会话内记住不再重开）；配有旋转暖金唱片、频谱跳动条及高对比文字化 **`关闭音乐` / `开启音乐`** 斜切主开关，彻底区分「按键音效」图标。
3. **细节打磨**：夜间模式提亮印章边框与卡带顶部机械纹；Kumo 对话框加入逐字打字机弹出；`SYS.01` 卡片更新为实时对接 `/api/health` 的「FastAPI 服务节点」。

---

## 五、 2 核 4G 上线架构图

```mermaid
flowchart LR
    Browser["访客浏览器 (HTTP 80 / HTTPS 443)"] --> Nginx["Nginx 统一入口"]
    Nginx -->|"/"| Static["Astro 静态页面 (/var/www/kumoma/dist)"]
    Nginx -->|"/uploads/*"| Media["私有图床磁盘目录 (/var/www/kumoma/uploads)"]
    Nginx -->|"/api/*"| FastAPI["FastAPI Uvicorn 1 worker (127.0.0.1:8000)"]
    FastAPI --> SQLite["SQLite WAL 数据库 (kumoma.db)"]
```
