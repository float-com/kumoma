# 云隙（KUMOMA）v4.0 写作台编辑器升级 & 图床预留技术规格说明书

> **基线提交**：`main` 分支 `a218c7b`（基于当前真实代码库核对，绝不推倒重来，不回退既有 1.8 秒对开云幕、预渲染冻结、防暗黑扩展锁、日间古铜星盘与简历页静默策略）  
> **评审结论**：已整合用户需求、代码现状核对与 Muse 三项补充把关意见（本地快照 TTL 与清理、409 只读服务端版本预览、CodeMirror 6 打包体积预算汇报）。

---

## 1. 目标与边界

### 本次要交付的 4 大模块
1. **写作台 CSDN 级 Markdown 编辑器升级**（CodeMirror 6 懒加载内核 + 四态视图与全屏专注 + 双向滚动同步 + 完整工具栏与快捷键）。
2. **双态自动保存 + 本地快照（7 天 TTL / 显式恢复）+ 后端乐观锁 409 冲突弹窗（含服务端版本只读预览）**。
3. **后端图床存储适配层**（`KUMOMA_MEDIA_STORAGE=local|cos`，默认保持 `local` 存 `/uploads/`，为备案后无缝切换腾讯云 COS `yun-picture` + `https://img.kumoma.cn` 预留后端切换点，前端零改动）。
4. **CSDN 迁移脚本去水印增强与单篇试跑（`--dry-run`）**。

### 明确不做的红线
- **禁止**引入 ByteMD / Vditor / Milkdown 等重型整包编辑器，避免与现有 4 套排版主题（`paper / night / hud / journal`）、`DOMPurify` 白名单和 `Mermaid` 渲染管线冲突。
- **禁止**将任何 CodeMirror 6 字节打入公开页（`/`、`/blog/`、`/works/`、`/resume/`、`/about/` 等）。
- **禁止**在评论区或纸笺留言墙复用 Markdown 渲染（保持后端 `html.escape()` + 前端 `plain()` 纯文本隔离）。
- **禁止**在备案未通过前强行启用 COS 上传或强装额外重量级 SDK 到默认本地依赖；保持 `local` 为默认存储，COS 客户端延迟按需导入。
- **禁止**违反全站视觉红线（零粉色、零洋红、零霓虹紫，保持暖宣纸/胡桃木/琥珀金/古铜墨/朱砂红体系）。

---

## 2. 模块一：CodeMirror 6 编辑器内核与体积预算

### 2.1 最小依赖集与严格体积预算
仅安装最小模块化包（**严禁**安装 `@codemirror/basic-setup` 或包含百种语言的 `@codemirror/language-data`）：
- `@codemirror/state`
- `@codemirror/view`
- `@codemirror/commands`
- `@codemirror/language`
- `@codemirror/lang-markdown`
- `@lezer/highlight`

> **加载与体积硬指标**：
> - 编辑器封装为独立子组件（如 `src/components/studio/MarkdownEditor.tsx`），通过动态 `import()` 仅在 `/studio/` 页面按需加载。
> - `npm run build` 产出的公开页 chunk 中 **0 字节**包含 `@codemirror` 或 `@lezer`。
> - `/studio/` 懒加载的 CodeMirror 相关 chunk 合计 **目标 ≤ 160 KB gzipped**；构建完成后必须汇报新增 chunk 的原始大小与 gzip 大小，若超预算必须逐项说明原因。

### 2.2 编辑体验与快捷键
- **语法高亮与主题**：编写轻量 `kumoma` CodeMirror 主题与 `HighlightStyle`，直接读取全站 CSS 变量（`--bg-surface`、`--bg-subtle`、`--text-primary`、`--text-body`、`--tea`、`--accent-amber`、`--accent-gold`、`--accent-sage`、`--mono`），自动响应 `[data-theme="dark"]` 与日间浅色模式。
- **原生撤销栈保护**：所有工具栏按钮与图片上传插入均通过 CodeMirror `view.dispatch({ changes, selection })` 事务执行，彻底解决原 `textarea.setRangeText` 破坏 `Ctrl+Z / Ctrl+Y` 撤销历史的问题。
- **常用排版辅助**：行号显示、自动换行（`EditorView.lineWrapping`）、`Tab / Shift+Tab` 缩进、列表项回车自动续行、选中文本时输入成对符号包裹（`**` / `*` / `` ` ``）。
- **快捷键**：
  - `Ctrl/Cmd + S`：阻止浏览器默认保存对话框，立刻触发保存草稿（草稿态）或更新/发布（已发布态）。
  - `Ctrl/Cmd + B`：粗体；`Ctrl/Cmd + I`：斜体；`Ctrl/Cmd + K`：插入链接。
  - `Esc`：退出全屏专注模式（有冲突弹窗打开时优先关闭弹窗）。
- **无缝兼容现有媒体与导入手势**：保留并接管编辑区 `Ctrl+V` 粘贴图片、拖拽图片上传至 `/api/studio/upload` 并在光标处插入 `![alt](url)`、以及拖拽 `.md` 文件导入草稿。

---

## 3. 模块二：CSDN 式工具栏、四态视图、全屏专注与双向滚动同步

### 3.1 工具栏补全
在现有 `ArticleEditor.tsx` 工具栏基础上补齐并分组：
- **格式组**：`H1`、`H2`、`H3`、粗体、斜体、删除线、引用、行内代码、代码块、表格模板、分割线、无序列表、有序列表、任务列表（`- [ ] `）、链接、Mermaid 图表、上传图片。
- **视图控制组**：
  - 三态布局切换：**`分栏`（默认） / `仅编辑` / `仅预览`**（移动端窄屏默认「编辑 / 预览」单栏切换）。
  - **`全屏专注`** 按钮：在 `document.documentElement` 上切换 `data-studio-focus="true"`，隐藏 `.topbar`、`.footer`、`.margin-hud` 和 `.audio-capsule`，编辑与预览区平滑撑满 `100dvh`，顶部保留紧凑操作条（标题预览、保存状态、视图切换、保存/发布、退出全屏）。
  - **`滚动同步`** 开关按钮（默认开启，`aria-pressed` 可读）。
  - **`大纲`** 按钮：展开轻量化实时标题目录浮层，点击任一标题平滑跳转到左侧对应行号与右侧预览对应标题位置。
- **底部状态栏**：显示 `字数 · 行数 · 预计阅读时长 · 自动保存状态与最后保存时间（HH:MM:SS）`。
- **写作台悬浮音乐胶囊防遮挡**：在 `src/lib/audioPolicy.ts` 中新增 `isStudioPath(pathname)`，进入 `/studio/` 时默认 `compact: true`（收起为左下/右下小唱片图标，不遮挡右侧实时预览区；**不得**改动 `/resume/` 既有的 `quiet: true` 静默策略，确保 `tests/resume.test.mjs` 全量通过）。

### 3.2 左右双向滚动同步（`src/lib/scrollSync.ts`）
- 纯函数化可单测的映射逻辑：
  - 解析左侧 Markdown 文本中的标题行（`#` ~ `######`，排除围栏代码块内部 `#` 注释），与右侧 `.preview-page` 中渲染出的 `h1..h6` 元素按序建立锚点表 `[(editorY, previewY), ...]`，首尾补 `(0, 0)` 与 `(maxEditorScroll, maxPreviewScroll)`。
  - 滚动任一侧时，在相邻锚点区间内做线性插值计算另一侧目标 `scrollTop`（无标题时平滑退化为全局比例同步）。
  - 使用短时间源侧锁（如 `sourceLock` + `80ms` / 双帧释放）防止左右互相触发抖动循环。
  - 当视图为 `仅编辑` / `仅预览` 或用户关闭「滚动同步」时完全停用监听。

### 3.3 XSS 安全边界维持
- 预览区继续复用 [MarkdownView.tsx](file:///D:/code/hu-atelier/src/components/blog/MarkdownView.tsx) 与 [markdown.ts](file:///D:/code/hu-atelier/src/lib/markdown.ts)（`marked` + `DOMPurify` 白名单 + `safeLink` + `highlight.js` + `Mermaid`）。
- 评论区与纸笺留言严禁复用 `renderMarkdown`。

---

## 4. 模块三：双态自动保存、本地快照 TTL 与乐观锁 409 冲突预览

### 4.1 后端乐观锁升级（[models.py](file:///D:/code/hu-atelier/backend/app/models.py)、[db.py](file:///D:/code/hu-atelier/backend/app/db.py)、[studio.py](file:///D:/code/hu-atelier/backend/app/routes/studio.py)）
- 新增 `PostUpdate(Post)` 模型（用于 `PUT /api/studio/posts/{slug}`），包含可选字段：
  ```python
  expected_updated_at: str | None = Field(default=None, max_length=64)
  ```
- `post_values(item)` 使用 `item.model_dump(exclude={"expected_updated_at"})`，确保不污染 SQL 参数。
- `PUT /api/studio/posts/{slug}` 在 `BEGIN IMMEDIATE` 事务内：
  1. 先查出当前数据库记录 `existing = online(conn, slug)`；
  2. 若 `body.expected_updated_at is not None` 且 `existing["updated_at"] != body.expected_updated_at`：
     直接抛出 `HTTPException(409, detail={ "code": "VERSION_CONFLICT", "message": "文章已在其他设备更新，请先核对服务端版本再决定拉取或覆盖。", "server_updated_at": existing["updated_at"], "server_post": as_post(existing) })`；
  3. 计算新时间戳 `next_ts = timestamp()`，若与 `existing["updated_at"]` 相同（同毫秒连续写入/单测场景），顺延 `+1ms` 保证严格单调递增；
  4. 写入更新并返回 `as_post(online(conn, body.slug))`。
- 兼容约定：`expected_updated_at` 省略或为 `None` 时保持旧客户端兼容。

### 4.2 前端 `ApiError` 结构化透传（[api.ts](file:///D:/code/hu-atelier/src/lib/api.ts)）
- 为 `ApiError` 增加 `readonly data?: unknown`。
- 解析非 2xx JSON 响应时：
  - 若 `typeof data?.detail === 'string'`：保持原行为；
  - 若 `data?.detail && typeof data.detail === 'object'`：提取 `detail.message` 作为 `error.message`，并将 `data.detail` 完整挂到 `error.data`（供编辑器识别 `code === 'VERSION_CONFLICT'` 及 `server_post`）。

### 4.3 双态自动保存策略（严防半成品覆盖线上）
1. **状态 A：已在后端存在的草稿**（`original` 非空、`current?.status === 'draft'`、标题非空且 `validSlug(draft.slug)` 通过）：
   - 编辑后 **3 秒防抖** 自动 `PUT /api/studio/posts/{original}`（携带 `expected_updated_at: serverUpdatedAt` 和 `status: 'draft'`），**不弹窗打扰**。
   - 成功后静默更新 `serverUpdatedAt`、清除 `dirty`、清除对应本地快照，并在状态栏显示 `已自动保存 · HH:MM:SS`。
   - 若正在手动保存/上传图片/冲突弹窗打开中，暂停自动保存，不并发发 `PUT`。
2. **状态 B：尚未落库的新文章（`!original`）或「已发布」文章的编辑中修改（`current?.status === 'published'`）**：
   - **绝不**自动 `PUT` 覆写线上已发布正文，也不自动将已发布文章降为草稿。
   - 改为 **1.5 秒防抖** 写入 `localStorage` 本地恢复快照（工具模块 `src/lib/studioSnapshots.ts`），键名：`kumoma-studio-snapshot:<slug|__new__>`。

### 4.4 本地快照过期、清理与显式恢复（Muse 补充 #1）
- 快照结构：`{ version: 1, savedAt: number, baseUpdatedAt: string | null, draft: Article, tags: string }`。
- **7 天自动过期清理**：每次写作台挂载时扫描所有 `kumoma-studio-snapshot:*`，删除超过 7 天或 JSON 损坏的条目；写入超 `QuotaExceededError` 时优雅降级并先清最旧快照，不抛未捕获异常。
- **及时清理**：文章保存成功、发布成功、删除成功、或用户点击「丢弃快照」时，**立即删除**对应 `localStorage` 键。
- **非破坏性显式提示**：打开新建编辑器或载入某篇文章时，若检测到未过期快照且内容与当前载入内容确实不同，在编辑器上方展示清晰提示条（附快照保存时间），提供 **`恢复本地快照`** 与 **`丢弃快照`** 两个显式按钮——**严禁未经确认自动覆盖服务端内容**。

### 4.5 409 冲突弹窗与服务端只读预览（Muse 补充 #2）
- 无论自动保存还是手动点击「存草稿 / 发布 / 更新」，只要收到 `409` 且 `error.data?.code === 'VERSION_CONFLICT'`：
  - 立刻暂停自动保存，弹出无障碍模态弹窗（复用或对齐 `Dialog.tsx` 风格），展示本机最后保存时间 vs 服务端 `server_updated_at`，并提供 **3 项操作**：
    1. **`查看服务端版本`**（默认可展开或在弹窗内切换「服务端只读预览 / 原文对照」视图，展示 `server_post.title`、`updated_at`、`summary` 与经过 `MarkdownView` 清洗渲染的正文 / 纯文本源码，且显示两版字数与行级差异概览，避免盲选）；
    2. **`拉取服务端最新版`**（用 `server_post` 重置编辑器、`serverUpdatedAt` 并清理本地快照，刷新文章列表）；
    3. **`确认以当前版本覆盖`**（使用 `server_post.updated_at` 作为新的 `expected_updated_at` 重新提交 `PUT`——若查看期间又有第 3 次并发修改，仍会安全拦下）。

---

## 5. 模块四：图床后端存储适配层 & CSDN 迁移去水印

### 5.1 图床存储适配层（[config.py](file:///D:/code/hu-atelier/backend/app/config.py)、[media.py](file:///D:/code/hu-atelier/backend/app/media.py)、[studio.py](file:///D:/code/hu-atelier/backend/app/routes/studio.py)、[backend/.env.example](file:///D:/code/hu-atelier/backend/.env.example)）
- **前端零改动**：`src/lib/api.ts` 的 `upload()` 依然只请求 `POST /api/studio/upload`，直接消费返回的 `url`。
- **环境变量设计**（写入 `backend/.env.example` 注释说明）：
  ```env
  # 图床存储后端：local（默认，写入本机 uploads 目录）| cos（备案后切腾讯云 COS 私有桶 + CDN）
  KUMOMA_MEDIA_STORAGE=local
  # 以下仅在 KUMOMA_MEDIA_STORAGE=cos 时需要填写：
  # KUMOMA_COS_BUCKET=yun-picture-1234567890
  # KUMOMA_COS_REGION=ap-shanghai
  # KUMOMA_COS_SECRET_ID=
  # KUMOMA_COS_SECRET_KEY=
  # KUMOMA_COS_CDN_BASE=https://img.kumoma.cn
  # KUMOMA_COS_PREFIX=blog
  ```
- **存储抽象 (`MediaStorage`)**：
  - `LocalMediaStorage(root: Path)`：保持当前 `/uploads/{YYYYMM}/{uuid}.{ext}` 行为完全一致（防目录穿越、异常回滚删文件）。
  - `CosMediaStorage(...)`：
    - 配置校验：启用 `cos` 时必须校验 `bucket / region / secret_id / secret_key / cdn_base`（`cdn_base` 必须为 `https://` 且无尾斜杠，禁止路径穿越前缀）。
    - 延迟按需导入 `qcloud_cos`（未安装时给出清晰中文安装提示 `pip install cos-python-sdk-v5`），支持通过依赖注入传入 mock client 供单测覆盖。
    - 上传 Pillow 压完去 EXIF 的字节到私有桶对象键 `{prefix}/{YYYYMM}/{uuid}.{ext}`（**不设置** `public-read` ACL，配合 CDN 私有回源与防盗链），返回 `{cdn_base}/{key}`。
    - 删除兼容：删除图床记录时，若 URL 以 `/uploads/` 开头则走本地安全删除，若以 `{cdn_base}/` 开头则走 COS `delete_object`；不匹配当前配置且非合法路径时抛出 400。
  - `save_upload()` 统一先经 `_processing` 信号量 + `validate()` + Pillow `optimize()` 压成干净 WebP/原图，再交给 `storage.save(...)` 落盘/上云并写 SQLite `media_assets`，DB 失败时自动回滚调用 `storage.delete(url)`。

### 5.2 CSDN 迁移脚本去水印与单篇试跑（[migrate-csdn.mjs](file:///D:/code/hu-atelier/scripts/migrate-csdn.mjs)）
- **剥离水印参数**：
  - 在 `csdnURL(raw)` 旁增加 `stripWatermark(url)`：针对 CSDN 图片链接，清除 `x-oss-process`、以及含 `watermark` 的查询参数（同时继续清 `#pic_center` 等 hash）。
  - 下载策略：若原 URL 含水印参数，**优先请求剥离水印后的干净 URL** 获取无水印原图；仅当无水印地址返回非 2xx（或非图片）时，记录一条提示并自动回退下载原带参 URL，最大化成功率与画质。
- **支持单篇文件 + `--dry-run` 试跑验证**：
  - 支持 `npm run migrate -- <单篇.md文件路径 或 目录路径> [--dry-run] [--force]`。
  - `--dry-run` 模式下**不下载图片、不写任何文件**，清晰输出：目标 `slug`、解析出的标题/分类/标签/日期、检测到的图片总数、每张图片的原始链接与去水印后链接对比，方便批量迁移前单篇验证。

---

## 6. 自动化测试与交付验收清单

### 必须补齐的单元测试
1. **前端测试**（新增 `tests/studio-editor.test.mjs` + 扩充 `tests/migrate.test.mjs` + 保持既有 32 项全绿）：
   - `scrollSync`：多标题锚点映射、围栏代码块内 `#` 注释不被误判为标题、无标题比例同步、单栏/关闭不触发。
   - `studioSnapshots`：写入、读取、7 天 TTL 过期自动清理、损坏 JSON 清理、保存/丢弃后立即删除、差异检测（与当前内容一致时不弹恢复条）。
   - `ApiError`：纯文本 `detail` 兼容 + 结构化 `VERSION_CONFLICT` 409 对象解析保留 `server_post`。
   - `audioPolicy`：`/studio/` 默认 `compact: true` 且不破坏 `/resume/` 的 `quiet: true`。
   - `migrate-csdn.mjs`：剥离 `?x-oss-process=image/watermark,...` 优先下无水印图、去水印 404 时回退原链接、单篇文件 + `--dry-run` 不写盘且退出码为 0。
2. **后端测试**（扩充 `backend/tests/test_api.py`）：
   - `PUT /api/studio/posts/{slug}` 携带正确 `expected_updated_at` 成功更新且 `updated_at` 严格递增；
   - 携带过期 `expected_updated_at` 返回 `409` 且 `detail.code == "VERSION_CONFLICT"`、`detail.server_post` 字段完整、数据库原记录未被覆盖；
   - `MediaStorage` 适配层：`local` 模式回归通过；`cos` 模式使用 mock COS 客户端验证对象键、CDN URL 返回、不带公有读 ACL、DB 异常回滚删除、以及删除接口按前缀正确分发。

### 必跑全量校验命令（全部 0 错才算完成）
1. `npm test`
2. `npx astro check`
3. `npm run build`（**并列出所有新增 CodeMirror chunk 的原始与 gzip 体积，确认公开页 0 引入**）
4. `node scripts/verify-dist.mjs`
5. `backend\.venv\Scripts\python.exe -m unittest discover -s tests -v`
