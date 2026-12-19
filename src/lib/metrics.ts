export function recordView(path: string, kind: 'blog' | 'work' | 'page', title: string) {
  // 路由来自静态模板或经过校验的文章标识，不传查询串、来源页或登录信息。
  void fetch('/api/metrics/view', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    keepalive: true,
    body: JSON.stringify({ path, kind, title }),
  }).catch(() => {})
}
