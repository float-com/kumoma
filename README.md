# 云隙 · KUMOMA

**雲間の光**　写几行代码，画一片会发光的云。

个人作品集、小游戏试玩台、素材库、技术博客、碎碎念时间轴和风铃留言墙。用 Astro 5 生成静态 HTML，用 React 19 实现搜索、弹窗、筛选和对话。配色、纸纹、徽章反光与 HUD 样式采用 CSS 变量和 Tailwind CSS 4。图标来自 Lucide，弹窗使用 Framer Motion，字体与示例媒体全部随站点托管。

[GitHub 主页](https://github.com/float-com) · [项目仓库](https://github.com/float-com/kumoma) · [设计文档](DESIGN_SPEC.md)

项目名为 `kumoma`，Git 远程地址为 `https://github.com/float-com/kumoma.git`。本地目录名可与项目名不同。

## 在本地打开

推荐使用与 CI 一致的 Node.js 24 和 npm。在仓库根目录运行以下命令。已经安装好依赖时，可直接运行 `npm run dev`。

```powershell
npm ci
npm run dev
```

浏览器打开 [http://localhost:4321](http://localhost:4321)。如果端口已被占用，使用终端实际输出的地址。停止服务按 `Ctrl+C`。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查 Astro 和 TypeScript |
| `npm run build` | 生成静态站、RSS 和站点地图至 `dist/` |
| `npm run verify` | 构建后检查站内引用和静态资源是否存在 |
| `npm test` | 测试文章系列、作品关联、纸笺解析、动态、徽章与 CSDN 迁移 |
| `npm run preview` | 在本地预览上一次构建的产物 |

推送到 `main` 时，[GitHub Actions](.github/workflows/ci.yml) 会执行干净安装、检查、构建、资源验证及自动化测试。工作流不向服务器发布文件。

## 换成自己的资料

GitHub 主页与仓库地址已填好。其余个人资料、项目、履历、能力值、文章和演示账号均为示例。**正式发布前，先在 `src/config/site.ts` 将 `url` 从 `https://example.com` 改成实际站点根地址**，否则 RSS、站点地图、规范链接和分享图片会指向占位域名。

| 文件 | 可修改内容 |
| --- | --- |
| [src/config/site.ts](src/config/site.ts) | 昵称、简介、标签、立绘与头像、台词、补给站、六维技能、经历、友链、GitHub/B 站/CSDN/邮箱、节点参数、RSS 和 Giscus |
| [src/config/projects.ts](src/config/projects.ts) | 游戏、Rust 系统、前后端分离项目和工具的介绍、分类、截图、亮点、复盘、下载与试玩地址 |
| [src/config/assets.ts](src/config/assets.ts) | 素材名称、分类、图片、音频、格式、尺寸、授权与下载 |
| [src/config/notes.ts](src/config/notes.ts) | 碎碎念正文、发布时间、标签和心情，可选配图与链接。请为每条动态设置唯一的 `id` |
| [src/config/achievements.ts](src/config/achievements.ts) | 徽章名称、提示和解锁文案。已有的 `id` 对应访客本地进度 |
| [src/content/blog/](src/content/blog/) | 每篇 Markdown 对应一篇文章，文件名作为文章路径。示例可以直接改写或设为草稿 |
| [src/styles/global.css](src/styles/global.css) | 日夜主题、纸张和机能元素的公共变量 |

- 静态媒体统一放在 `public/`，配置使用从 `/` 开始的路径。例如 `public/images/avatar/me.webp` 写成 `/images/avatar/me.webp`。
- 站点看板少女「云隙 · Kumo」的立绘和头像分别为 `public/images/avatar/kumo.webp`、`public/images/avatar/kumo-icon.webp`。清空 `site.character` 会切换到 `public/images/placeholders/kumo.svg` 矢量纸偶。更换图片时同步修改素材的格式与尺寸。`site.stage` 指向云光与银杏背景，印章为 `public/images/placeholders/seal.svg`。
- `site.now.audio` 指向一段 16 秒的本地示例旋律。音乐和风铃反馈默认都关闭，点击首页补给站的播放键或音效键开启。站内跳转时播放器移到顶栏并继续播放。顶栏可切换日夜和银杏落叶。开启系统的减少动态效果选项后，落叶、追光、卡片倾斜和入场动效会关闭。
- 目前首页取第一个 `game`、`rust` 和 `fullstack` 项目，替换时保留三类各至少一个。给每个作品设置唯一的 `slug`。只有配置 `url` 的项目才会显示外部体验入口。演示账号属于公开页面内容，只填写可公开的体验凭据，勿填真实账号密码或密钥。
- `rustHealthCheckUrl` 默认留空，此时显示 `STANDBY`。按下方模板部署后可填 `/rust-api/health`。浏览器每次加载页面探测一次，2xx 响应显示 `ONLINE` 与往返耗时，4 秒超时或失败时保持待机。容量参数是配置值。跨域接口需要在服务端允许相应来源。
- `Ctrl+K` 或 `Cmd+K` 打开全站搜索，用方向键选择，回车跳转，Esc 关闭。博客页支持分类、标签与关键词组合筛选。复制功能建议在 localhost 或 HTTPS 上使用。

## 纸笺、动态和徽章

- `/guestbook/` 默认展示四张示例纸笺和本地预览表单。昵称、心情和留言只保存在当前浏览器的 `localStorage`，可以逐条取下。清除站点数据也会清除这些纸笺和徽章进度。
- 如需公开留言，先为仓库配置 Discussions 和 Giscus，在 `src/config/site.ts` 填写 `giscus.repo`、`repoId`、`category` 和 `categoryId`，再将 `enabled` 改为 `true` 并重新构建。访客可在留言墙和每篇文章下方参与独立讨论，旧的本地纸笺不会上传。
- `/notes/` 按时间倒序列出动态，支持标签筛选。日期建议使用带时区的 ISO 字符串，首页的「最新碎碎念」会展示最新一条的摘要并链接到时间轴。
- `/about/#badges` 展示五枚探索徽章和获取提示。进度按浏览器保存，解锁时会出现一次通知。

## 游戏卡带与试玩

首页用副标题「秋日拾果记」展示精选试玩，游戏正式名称由 `src/config/projects.ts` 提供。看板角色和游戏角色各自独立。

从首页、作品集或 `/works/xiaohutao/` 点击「启动试玩控制台」。按方向键、A/D 或触屏拖动接住 12 颗胡桃。空格暂停，R 重开。也可以单独打开或下载 [public/demos/xiaohutao/index.html](public/demos/xiaohutao/index.html) 离线试玩。

替换为自己的 H5 或 WebGL 游戏时，将入口及资源放入 `public/demos/xiaohutao/`，游戏内资源使用相对路径。多文件版本请另放一个可下载的压缩包，并把项目的 `download` 指向压缩包，更新 `play`、`controls` 和 `screenshots`。

## 写文章和迁移 CSDN

内容字段定义在 [src/content/config.ts](src/content/config.ts)，[src/content.config.ts](src/content.config.ts) 是 Astro 5 的内容层入口。文章开头的 YAML 示例如下。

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
  proxy --> service[Axum 服务]
```

先从自己的 CSDN 导出原始 Markdown，并把原文地址写进 `originalUrl`。在仓库根目录执行以下命令。

```powershell
npm run migrate -- "D:\exports\csdn"
npm run check
npm run build
npm run verify
```

脚本读取输入目录第一层的 `.md`，保留原稿。标题、日期、分类、标签与摘要会从元数据或正文补齐，找不到日期时采用源文件修改时间。CSDN 图床的 Markdown、引用式图片、HTML `img src` 及封面会被下载至 `public/images/blog/<slug>/`，再改写成本地路径。脚本省略 Referer，跳过代码围栏，单图限制 16 MiB，非 CSDN 地址保持原样。

默认跳过已存在的文章。若图片无法转存，脚本报告错误、保留原链接并把该文设为草稿。处理问题后，确认不会覆盖需要保留的修改，再使用 `npm run migrate -- "D:\exports\csdn" --force`。发布前检查文章、图片使用权限和归档来源。

## 2 核 4 GB 服务器部署

1. 在本机或 CI 完成构建和资源检查。把 `dist/` **里面的文件**上传到服务器 `/var/www/kumoma/dist/`。该目录应直接包含 `index.html`、`_astro/`、`demos/`、`rss.xml` 等，服务器无需运行开发服务器或 Node.js。
2. 使用已有 Rust 服务的实际监听地址。示例为 `127.0.0.1:8080`，先确认在本机直连 `/health` 能返回预期响应。
3. 选择 [Nginx 模板](deploy/nginx.conf.example) 或 [Caddy 模板](deploy/Caddyfile.example)，替换域名、静态目录和后端端口，合并进现有配置。两个模板都会将 `/rust-api/health` 转到上游 `/health`。如果后端本身包含前缀，请相应修改转发规则。
4. 域名解析生效后，Caddy 模板可自动管理 HTTPS。Nginx 模板默认启用 HTTP，独立提供 HTTPS 时配置实际证书路径并启用 443。检查新配置成功后再重载对应服务。
5. 验证 `/`、`/works/`、`/assets/`、`/blog/`、`/notes/`、`/guestbook/`、`/about/`、`/rss.xml`、`/sitemap-index.xml`、`/demos/xiaohutao/` 和健康接口。后续更新静态资源时，注意清理不再公开的旧文章文件。

```sh
# Nginx
sudo nginx -t && sudo systemctl reload nginx

# 或 Caddy
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

默认按域名根路径构建，使用子目录托管时需要同步调整 Astro 的 base 与站内绝对路径。
