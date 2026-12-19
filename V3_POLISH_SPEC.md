# 「云隙 / KUMOMA」v3.0 上线实用强化方案（V3_POLISH_SPEC）

> **定位**：面向真实公网部署（2 核 4G 小带宽云服务器）与长期日常创作的收官强化版——消除浏览器兼容瑕疵、大幅压缩图片带宽、补全数据备份/统计/通知/防刷闭环，并加入更具灵魂的二次元交互与求职简历视图。

---

## 一、 现代 RSS 体验重构（彻底解决 Chrome 移除 XSLT 的警告）

### 1.1 问题背景
新版 Chrome 已正式移除浏览器内置 XSLT 渲染引擎，直接为 `/rss.xml` 挂 `<?xml-stylesheet href="/rss.xsl"?>` 会弹出黑底不兼容警告；同时静态构建的 `/rss.xml` 也不包含在 `/studio` 在线发布的新文章。

### 1.2 优化设计
1. **净化静态 `/rss.xml`**：移除 `src/pages/rss.xml.ts` 的 `stylesheet` 参数并删除 `public/rss.xsl`，确保 `/rss.xml` 是纯净、零警告的标准 RSS 2.0 XML。
2. **新增动态全量 RSS 接口 `GET /api/rss.xml`**：
   - FastAPI 合并 `static_posts` 登记表与 SQLite `posts` 表中所有 `published` 文章，按发布时间倒序生成标准 RSS 2.0 XML；
   - 站点根地址优先读取环境变量 `KUMOMA_SITE_URL`，未设置时根据请求头安全推导（不再硬编码 `https://example.com`）；
   - 更新 `deploy/nginx.conf.example` 与 `deploy/Caddyfile.example`：线上可将 `/rss.xml` 优先代理至 `/api/rss.xml`（后端不可用时回退静态文件）。
3. **新增「RSS 订阅引导页」`/rss/`（或精致弹窗）**：
   - 全站「RSS 订阅」入口（首页传送门、博客页、页脚）统一指向美观的普通页面 `/rss/`（暖茶风排版，所有现代浏览器 100% 兼容）；
   - 页面提供：一键复制真实订阅地址（`/api/rss.xml` 或上线域名 `/rss.xml`）、主流阅读器（Follow / Feedly / NetNewsWire）订阅简明指引、最新全量文章预览列表，以及「查看原始 XML 源」直达链接。

---

## 二、 2 核 4G 小带宽救星：图床自动压缩转 WebP + 去隐私 EXIF

在 `backend/app/media.py` 复用已安装的 `Pillow`（零新增依赖）：
- 对上传的静态 PNG / JPEG：
  1. 执行 `ImageOps.exif_transpose` 纠正手机拍照旋转方向；
  2. 重新编码输出，自动剥离 GPS 坐标与设备型号等敏感 EXIF 信息；
  3. 若长边超过 `2048px`，等比缩放至最大 `2048px`；
  4. 以高质量（`quality=84, method=6`）转为 `.webp`；仅当压缩后体积小于原图时采用 `.webp`（动态多帧 GIF 原样保留不破坏动画，小图标若原图更小则保留原格式）。
- `/api/studio/upload` 返回增加 `original_size_bytes` 与 `saved_percent`，写作台上传成功后 Toast 提示节省流量比例（如「已优化为 WebP，节省 76% 流量」）。

---

## 三、 `/studio` 升级为「云隙个人中枢」

在现有 3 个 Tab（写文章 / 微动态发布 / 纸笺 & 图床管理）基础上新增第 4 个 Tab **「看板 & 备份」**，并在编辑器增加一键导入能力：

### 3.1 隐私友好阅读量统计（`page_views` 表）
- **新增数据表 `page_views`**：`path` (PK), `day` (PK, `YYYY-MM-DD`), `kind` (`'blog' | 'work' | 'page'`), `title`, `views` INTEGER。
- **公开打点接口 `POST /api/metrics/view`**：接收 `{ path, kind, title }`，结合内存短时去重表（`ip_hash + path` 10 分钟内只计一次，**不存明文 IP、不设追踪 Cookie**），静默累加阅读量。
- **站长看板接口 `GET /api/studio/stats`**：返回总访问量、近 7 天每日趋势（前端用纯 SVG 暖琥珀折线/柱状图绘制）、热门文章 TOP 5 与热门作品 TOP 5。

### 3.2 在线编辑首页「当前补给站」近况（`site_settings` 表）
- **新增数据表 `site_settings`**：`key` (PK), `value_json`, `updated_at`。
- **接口**：公开 `GET /api/site-now`、站长 `PUT /api/studio/site-now`，管理 `focus`（当前在做）、`progress`（0-100 进度）、`game`、`gameProgress`、`anime`、`stars`（1-5）。
- **首页联动**：首页 `SupplyCard` 客户端静默拉取 `/api/site-now` 覆盖展示最新近况，后端未启动时平滑回退 `src/config/site.ts` 默认值。

### 3.3 一键全站数据安全备份（`GET /api/studio/backup.zip`）
- 使用 `sqlite3.Connection.backup()` 创建一致性临时数据库快照（确保 WAL 模式下绝不损坏库文件），并将 `posts` 表中全部文章导出为带完整 YAML Frontmatter 的 `posts/<slug>.md`，同快照文件打包成 `kumoma-backup-YYYYMMDD.zip` 流式下载给站长（不打包敏感 `.env`）。

### 3.4 写作台网页直接导入 CSDN `.md`
- 在 `ArticleEditor` 侧栏新增「导入 Markdown 文件」按钮/拖放区域，拖入本地 `.md` 自动解析标题、正文、Frontmatter 摘要与标签填入编辑器，无需反复切回命令行。

---

## 四、 留言防垃圾加固 & 异步手机 Webhook 通知

1. **无感蜜罐防刷（Honeypot）**：
   - 在纸笺留言墙（`POST /api/guestbook`）与文章评论（`POST /api/posts/{slug}/comments`）请求体增加可选隐形字段 `website: str = ""`；前端使用视觉隐藏 + `tabIndex={-1}` + `autoComplete="off"` 渲染；
   - 后端一旦检测到 `website` 非空，判定为自动灌水脚本，不入库且直接返回平静提示或 400。
2. **可选新留言异步推送**：
   - 在 `backend/.env.example` 与 `config.py` 新增可选环境变量 `KUMOMA_WEBHOOK_URL`（留空则关闭）；
   - 新纸笺或新评论入库后，通过 FastAPI `BackgroundTasks` 异步向该 URL 发送轻量 JSON 通知（标题、昵称、摘要与时间，硬超时 `3s`，仅允许 `http/https` 且失败仅记日志绝不阻塞访客请求）。

---

## 五、 二次元灵魂彩蛋 & 作品/简历展示增强

1. **Kumo 看板娘「分时段问候 + 隐藏连点彩蛋」**：
   - `AvgDialogueBox.tsx` 根据访客当前本地小时段（凌晨 0–5 点 / 清晨 5–9 点 / 上午中午 / 午后 / 黄昏 / 夜晚）动态生成贴合时段的第 1 句问候；
   - 连续点击 Kumo 圆形头像 5 次触发专属隐藏俏皮台词，并解锁第 6 枚成就 **`「轻叩云扉」`**（同步更新 `src/config/achievements.ts` 与关于页徽章柜）。
2. **作品详情页支持演示视频（`video` / `bilibili`）**：
   - `src/config/projects.ts` 新增可选字段 `videoUrl?: string`（本地 `.mp4`/`.webm`）与 `bilibiliBvid?: string`（安全校验 `^BV[0-9A-Za-z]+$` 后按需点击加载 B站外链播放器，避免首屏拖慢加载）。
3. **简洁可打印简历视图 `/resume/`**：
   - 新增 `src/pages/resume.astro`（从「关于我」页右上角低调入口进入，不占主导航），采用暖纸极简排版聚合个人介绍、技能与代表作品，自带「打印 / 导出 PDF」按钮及干净的 `@media print` 样式（打印时自动隐藏顶栏、悬浮音乐条、两侧标尺与粒子）。
