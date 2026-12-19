---
title: 2核4G服务器部署Rust服务实战
pubDate: 2026-11-28
category: Rust
series: 小服务器部署手记
seriesOrder: 2
relatedProjects: [rust-node]
tags: [Axum, Linux, Nginx]
summary: 让静态站与 Axum 在一台小服务器共存，从回环地址、代理路径到 systemd 的排查手记。
cover: /images/placeholders/architecture.svg
migratedFrom: CSDN
example: true
---

两颗核心、4 GB 内存，既想放一个个人站，又要留空间给 Rust 服务。我的切入点是把部署分成两个动作。前端构建只在开发机或 CI 上完成，服务器每次收到的只有静态目录和一个已经编译好的程序。

> 这是云隙的迁移演示文章。下面的路径、用户和程序名用于说明部署过程，使用前请按自己的机器调整。

## 先画一张请求路线图

浏览器只访问一个域名。入口代理根据路径做选择，命中 `/rust-api/` 的请求交给本机 8080 端口，其余路径查找静态文件。这样读博客时，Axum 连一次请求都收不到。

```mermaid
flowchart LR
  client["浏览器"] --> proxy{"Nginx / Caddy"}
  proxy -->|"页面与资源"| site["Astro 静态站"]
  proxy -->|"/rust-api/*"| api["Axum · 127.0.0.1:8080"]
```

约定后端只接收 `/health`。这个约定值得写进部署笔记，因为一个很不起眼的尾斜杠就能改变实际收到的路径。

## 单独确认程序能运行

先在与目标 Linux 架构和运行库兼容的环境里执行 `cargo build --release`。Windows 生成的 exe 不能直接当作 Linux 程序使用。把产物放进 `/opt/kumoma/bin/` 后，先在前台启动，确认应用监听的是 `127.0.0.1:8080`。

```bash
curl --fail --show-error --silent http://127.0.0.1:8080/health
```

此时如果收到连接拒绝，先查监听端口、启动日志和配置文件。直连还没成功时，改代理只会多引入一个变量。

### 交给 systemd 管理

假设服务用户 `kumoma` 已存在且能读取程序与配置，可以从下面的服务单元开始，把文件保存为 `/etc/systemd/system/kumoma.service`。

```ini
[Unit]
Description=KUMOMA API
After=network.target

[Service]
User=kumoma
WorkingDirectory=/opt/kumoma
ExecStart=/opt/kumoma/bin/kumoma-api
Restart=on-failure
RestartSec=4
Environment=RUST_LOG=info

[Install]
WantedBy=multi-user.target
```

重载单元后启动服务，再做一次直连验证。前台能运行、服务单元却启动失败时，优先核对工作目录和运行用户，两者会改变配置文件的查找位置与读取权限。

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now kumoma.service
journalctl -u kumoma.service -n 30 --no-pager
```

## 最后接上入口

把下面的片段放进已有的 Nginx 站点。这里的 `proxy_pass` 地址以斜杠结束，于是 `/rust-api/health` 到达上游时是 `/health`。如果应用本身就带着前缀，需要让两边约定一致。

```nginx
location /rust-api/ {
    proxy_pass http://127.0.0.1:8080/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

改完先用 `nginx -t` 检查配置。重新加载后，分别访问首页、一个不存在的静态路径和健康接口，预期结果依次是 HTML、404 和后端健康响应。

## 给后续优化留一条基线

我会把空闲时的常驻内存、一次典型请求期间的峰值和访问时延分别记下来。再用同一份请求样本逐步提高并发，观察内存能否回落。连接池大小和缓存容量都和业务相关，先保留基线，下一次改动才有可比的依据。

云隙顶栏实际探测的是本站 FastAPI 的 `/api/health`，毫秒数也包含访客到服务器之间的网络时间。定位后端性能问题时，把它和本机直连的结果并排看，通常比盯着单个数字更有用。
