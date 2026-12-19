<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html lang="zh-CN">
      <head>
        <meta charset="UTF-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="/rss/channel/title"/> · RSS 订阅源</title>
        <style>
          :root {
            color-scheme: light dark;
            --bg: #faf4e8;
            --card: #fffdf8;
            --subtle: #f2e8d7;
            --text: #2b201b;
            --body: #473830;
            --muted: #877366;
            --amber: #d4652a;
            --gold: #e39e46;
            --border: #dfd1bd;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #1a1512;
              --card: #241d18;
              --subtle: #2f2620;
              --text: #f5ede2;
              --body: #d6c9b9;
              --muted: #9c8b7e;
              --amber: #e8874a;
              --gold: #ecb35e;
              --border: #3b2f27;
            }
          }
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 36px 20px 64px;
            background: var(--bg);
            color: var(--body);
            font: 15px/1.7 "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
          }
          .wrap { max-width: 820px; margin: 0 auto; }
          .notice {
            padding: 20px 24px;
            border: 1px solid var(--border);
            border-left: 4px solid var(--amber);
            border-radius: 12px;
            background: var(--card);
            margin-bottom: 24px;
          }
          .tag {
            display: inline-block;
            font: 700 11px/1 ui-monospace, Consolas, monospace;
            letter-spacing: 0.08em;
            color: var(--amber);
            background: var(--subtle);
            padding: 5px 9px;
            border-radius: 5px;
          }
          h1 {
            margin: 12px 0 6px;
            color: var(--text);
            font-size: 26px;
            line-height: 1.3;
          }
          p { margin: 8px 0; }
          .actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-top: 16px;
          }
          .btn {
            display: inline-flex;
            align-items: center;
            padding: 9px 16px;
            border-radius: 7px;
            font-size: 13px;
            font-weight: 700;
            text-decoration: none;
            cursor: pointer;
            border: 1px solid var(--border);
            background: var(--subtle);
            color: var(--text);
          }
          .btn.primary {
            border-color: var(--amber);
            background: var(--amber);
            color: #fffdf8;
          }
          .list { display: grid; gap: 14px; }
          .item {
            display: block;
            padding: 18px 22px;
            border: 1px solid var(--border);
            border-radius: 12px;
            background: var(--card);
            text-decoration: none;
            color: inherit;
          }
          .item:hover { border-color: var(--amber); }
          .item h2 {
            margin: 0 0 6px;
            color: var(--text);
            font-size: 18px;
          }
          .meta {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            font: 500 12px ui-monospace, Consolas, monospace;
            color: var(--muted);
            margin-bottom: 8px;
          }
          .pill {
            background: var(--subtle);
            padding: 2px 7px;
            border-radius: 4px;
          }
        </style>
      </head>
      <body>
        <main class="wrap">
          <section class="notice">
            <span class="tag">RSS 2.0 // FEED PREVIEW</span>
            <h1><xsl:value-of select="/rss/channel/title"/></h1>
            <p><xsl:value-of select="/rss/channel/description"/></p>
            <p>
              <strong>这不是网页报错：</strong>RSS 是一种给阅读器（如 Follow、Feedly、NetNewsWire）自动抓取文章更新的标准 XML 订阅格式。你可以复制当前浏览器地址栏链接，粘贴到任意 RSS 阅读器中订阅本站。
            </p>
            <div class="actions">
              <button class="btn primary" type="button" id="copy-feed">复制订阅地址</button>
              <a class="btn" href="/blog/">返回技术博客</a>
              <a class="btn" href="/">回到首页</a>
            </div>
          </section>
          <section class="list">
            <xsl:for-each select="/rss/channel/item">
              <article class="item">
                <div class="meta">
                  <span><xsl:value-of select="pubDate"/></span>
                  <xsl:for-each select="category">
                    <span class="pill"><xsl:value-of select="."/></span>
                  </xsl:for-each>
                </div>
                <h2>
                  <a>
                    <xsl:attribute name="href">
                      <xsl:choose>
                        <xsl:when test="contains(link, '://')">
                          <xsl:value-of select="concat('/', substring-after(substring-after(link, '://'), '/'))"/>
                        </xsl:when>
                        <xsl:otherwise>
                          <xsl:value-of select="link"/>
                        </xsl:otherwise>
                      </xsl:choose>
                    </xsl:attribute>
                    <xsl:attribute name="style">color:inherit;text-decoration:none;</xsl:attribute>
                    <xsl:value-of select="title"/>
                  </a>
                </h2>
                <p><xsl:value-of select="description"/></p>
              </article>
            </xsl:for-each>
          </section>
        </main>
        <script>
          const btn = document.getElementById('copy-feed');
          if (btn) {
            btn.addEventListener('click', async () => {
              try {
                await navigator.clipboard.writeText(location.href);
                btn.textContent = '已复制 RSS 地址';
              } catch {
                btn.textContent = '请复制浏览器地址栏链接';
              }
            });
          }
        </script>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
