---
title: 前后端分离项目部署与跨域踩坑
pubDate: 2026-11-04
category: 全栈
series: 小服务器部署手记
seriesOrder: 1
relatedProjects: [tea-ledger, rust-node]
tags: [Nginx, HTTP, React]
summary: 从开发代理到生产环境，沿着请求 URL、预检和上游路由定位联调中的空白页与 404。
cover: /images/placeholders/ledger.svg
---

茶笺手账在开发环境里能读到列表，打包部署之后却只剩一个空白页。浏览器控制台报错，说 JSON 里出现了意料之外的 `<`。打开网络面板看响应正文，第一行恰好是 `<!doctype html>`。请求绕回了前端首页。

## 把请求拆成三段

我给每次联调都写三行小抄。第一行写浏览器实际发出的 URL，第二行写代理匹配的路径，最后一行写后端看到的地址。

```text
GET https://example.com/rust-api/notes?limit=10
location /rust-api/
GET /notes?limit=10
```

前端入口使用根相对路径。即便当前页面在 `/notes/42/`，也能从站点根部找到接口。开发服务器上的代理规则只对开发期间的请求有效，静态构建不会把它们一起带到生产服务器。

![手账列表的界面草图](/images/placeholders/ledger.svg)

## 在解析前检查响应类型

遇到这种问题，光看状态码很容易被误导。一段正常的首页 HTML 完全可以返回 200。给请求封装加一层轻量检查，就能把问题停在服务边界。

```ts
async function listNotes() {
  const response = await fetch('/rust-api/notes?limit=10')
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) {
    throw new Error(`接口返回了 ${type || '未知类型'}，请检查代理路径`)
  }
  return response.json()
}
```

这段示例针对约定返回 JSON 的列表接口。下载文件、空响应和流式接口应该使用自己的处理逻辑。

## 什么时候才需要看跨域

浏览器判断同源会比较协议、主机和端口。页面和接口走同一个 HTTPS 域名时，可以先排查路径转发。若接口单独使用另一个域名，就在网络面板里找一下 `OPTIONS` 请求。

### 预检与实际请求

以跨域发送 JSON 为例，浏览器可能会先询问服务器是否允许当前来源、方法和请求头。预检失败时，业务处理函数里不会出现那次 POST 的日志。此时我会依次确认入口是否接收了 OPTIONS、是否发生重定向、响应头是否和浏览器发来的来源及请求头匹配。

### 排除路径回退

某些单页应用会把找不到的路径交给 `index.html`。如果 API 前缀也落入这个分支，调试时看到的就是那段熟悉的 HTML。云隙使用按页输出的静态文件，缺失页面直接返回 404，接口则交给独立的反向代理规则。

## 上线前的小检查

- 在列表和详情页分别刷新一次，检查资源与接口地址。
- 请求一个不存在的接口，确认响应确实来自后端。
- 在全新浏览器会话中打开，确认空数据、加载中、失败三种状态都能读懂。

修好后，我把三行请求路线写在部署模板旁边。下一次改域名时，先核对这三行，比逐个修改组件里的地址省事得多。
