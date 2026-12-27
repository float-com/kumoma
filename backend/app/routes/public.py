import re
from time import monotonic

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response

from ..db import DB, as_post, public_entry, public_post, require, timestamp
from ..feed import feed_xml
from ..metrics import memory_mb, record_view
from ..models import Comment, PageView, Paper, SiteNow, Slug
from ..security import limit
from ..webhook import schedule

router = APIRouter(prefix="/api", tags=["公开"])

# 与 src/lib/articles.ts 的 words 对齐。Python re 没有 Script=Han，使用
# Node 24 对应的 Han 区间，代码标识符、数字和 ASCII 单词各算一个阅读单位。
_WORDS = re.compile(
    r"[a-zA-Z0-9_]+|["
    r"\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5\u3005\u3007\u3021-\u3029\u3038-\u303b"
    r"\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufa6d\ufa70-\ufad9"
    r"\U00016fe2-\U00016fe3\U00016ff0-\U00016ff6\U00020000-\U0002a6df"
    r"\U0002a700-\U0002b81d\U0002b820-\U0002cead\U0002ceb0-\U0002ebe0"
    r"\U0002ebf0-\U0002ee5d\U0002f800-\U0002fa1d\U00030000-\U0003134a\U00031350-\U00033479]"
)


def reading_words(markdown: str) -> int:
    return sum(1 for _ in _WORDS.finditer(markdown))


@router.get("/health")
def health(request: Request, conn: DB):
    counts = conn.execute("""
        SELECT (SELECT count(*) FROM posts WHERE status='published') AS postCount,
               (SELECT count(*) FROM guestbook) AS guestbookCount
    """).fetchone()
    return {
        "status": "ok", "uptimeSeconds": int(monotonic() - request.app.state.started),
        "memoryMb": memory_mb(), **dict(counts),
    }


@router.get("/rss.xml")
def rss(request: Request, conn: DB):
    return Response(feed_xml(request, conn), media_type="application/rss+xml; charset=utf-8")


@router.post("/metrics/view")
def count_view(body: PageView, request: Request, conn: DB):
    return {"counted": record_view(request, conn, body)}


@router.get("/site-now")
def site_now(conn: DB):
    row = conn.execute("SELECT value_json FROM site_settings WHERE key='now'").fetchone()
    return SiteNow.model_validate_json(row[0]) if row else {}


@router.get("/posts")
def posts(conn: DB, category: str = Query("", max_length=32), tag: str = Query("", max_length=32),
          q: str = Query("", max_length=150)):
    conn.create_function("reading_words", 1, reading_words, deterministic=True)
    rows = conn.execute("""
        SELECT id,slug,title,summary,category,tags_json,style_preset,cover,series,
               series_order,related_projects_json,status,migrated_from,original_url,
               likes,created_at,updated_at,reading_words(content_md) AS word_count
        FROM posts WHERE status='published' AND content_md IS NOT NULL
          AND (:category='' OR category=:category)
          AND (:tag='' OR EXISTS (SELECT 1 FROM json_each(tags_json) WHERE value=:tag))
          AND (:q='' OR instr(lower(title||' '||summary||' '||category||' '||tags_json||' '||content_md),
                              lower(:q))>0)
        ORDER BY created_at DESC, id DESC
    """, {"category": category.strip(), "tag": tag.strip(), "q": q.strip()})
    return [as_post(row) for row in rows]


@router.get("/posts/{slug}")
def read(slug: Slug, conn: DB):
    return as_post(public_post(conn, slug))


@router.post("/posts/{slug}/like")
def like(slug: Slug, request: Request, conn: DB):
    visitor = limit(request, "likes", 30)
    require(conn.execute("SELECT 1 FROM posts WHERE slug=? AND status='published'", (slug,)).fetchone())
    request.app.state.limiter.take(("like", visitor, slug), 1)
    with conn:
        result = conn.execute("""
            UPDATE posts SET likes=likes+1 WHERE slug=? AND status='published' RETURNING likes
        """, (slug,)).fetchone()
        return dict(require(result))


@router.get("/posts/{slug}/comments")
def comments(slug: Slug, conn: DB):
    public_post(conn, slug)
    return [public_entry(row) for row in conn.execute(
        "SELECT * FROM post_comments WHERE post_slug=? ORDER BY id DESC", (slug,)
    )]


@router.post("/posts/{slug}/comments", status_code=201)
def comment(slug: Slug, body: Comment, request: Request, conn: DB, tasks: BackgroundTasks):
    if body.website:
        raise HTTPException(400, "请检查留言表单")
    visitor = limit(request, "comment", 5)
    with conn:
        row = conn.execute("""
            INSERT INTO post_comments(post_slug,nickname,content,ip_hash,created_at)
            SELECT slug,?,?,?,? FROM posts WHERE slug=? AND status='published' RETURNING *
        """, (body.nickname, body.content, visitor, timestamp(), slug)).fetchone()
        entry = public_entry(require(row))
    schedule(tasks, request.app.state.settings.webhook_url, entry, f"云隙 · 新文章评论 / {slug}")
    return entry


@router.get("/notes")
def notes(conn: DB):
    return [dict(row) for row in conn.execute("SELECT * FROM notes ORDER BY id DESC")]


@router.get("/guestbook")
def guestbook(conn: DB):
    return [public_entry(row) for row in conn.execute(
        "SELECT * FROM guestbook ORDER BY is_pinned DESC, id DESC"
    )]


@router.post("/guestbook", status_code=201)
def write_paper(body: Paper, request: Request, conn: DB, tasks: BackgroundTasks):
    if body.website:
        raise HTTPException(400, "请检查留言表单")
    visitor = limit(request, "paper", 5)
    with conn:
        row = conn.execute("""
            INSERT INTO guestbook(nickname,mood,paper_style,content,ip_hash,created_at)
            VALUES (?,?,?,?,?,?) RETURNING *
        """, (body.nickname, body.mood, body.paper_style, body.content, visitor, timestamp())).fetchone()
        entry = public_entry(row)
    schedule(tasks, request.app.state.settings.webhook_url, entry, "云隙 · 收到新纸笺")
    return entry
