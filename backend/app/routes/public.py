from time import monotonic

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Request, Response

from ..db import DB, as_post, public_entry, public_post, require, timestamp
from ..feed import feed_xml
from ..metrics import memory_mb, record_view
from ..models import Comment, PageView, Paper, SiteNow, Slug
from ..security import limit
from ..site_settings import online_work, read_setting
from ..webhook import schedule

router = APIRouter(prefix="/api", tags=["公开"])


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
    return {"counted": request.app.state.settings.metrics_enabled and record_view(request, conn, body)}


@router.get("/site-now")
def site_now(conn: DB):
    row = conn.execute("SELECT value_json,updated_at FROM site_settings WHERE key='now'").fetchone()
    if row is None:
        return {}
    return {**SiteNow.model_validate_json(row["value_json"]).model_dump(), "updated_at": row["updated_at"]}


@router.get("/resume")
def resume(conn: DB):
    return read_setting(conn, "resume")


@router.get("/works")
def works(conn: DB):
    return read_setting(conn, "works")


@router.get("/works/{slug}")
def work_detail(slug: Slug, conn: DB):
    item = online_work(conn, slug)
    if item is None:
        raise HTTPException(404, "作品不存在或已下架")
    return item


@router.get("/assets")
def assets(conn: DB):
    return read_setting(conn, "assets")


@router.get("/posts")
def posts(conn: DB, category: str = Query("", max_length=32), tag: str = Query("", max_length=32),
          q: str = Query("", max_length=150)):
    # 部分索引只含有正文的已发布文章。普通列表无需载入正文，显式 q 仍支持全文检索。
    query = """
        SELECT id,slug,title,summary,category,columns_json,tags_json,style_preset,cover,series,
               series_order,related_projects_json,status,migrated_from,original_url,source_platform,source_id,
               likes,created_at,published_at,updated_at,word_count
        FROM posts INDEXED BY published_online WHERE status='published' AND content_md IS NOT NULL
          AND (:category='' OR category=:category OR EXISTS (
              SELECT 1 FROM json_each(columns_json) WHERE value=:category
          ))
          AND (:tag='' OR EXISTS (SELECT 1 FROM json_each(tags_json) WHERE value=:tag))
    """
    if q.strip():
        query += """
          AND instr(lower(title||' '||summary||' '||category||' '||columns_json||' '||
                          tags_json||' '||content_md),lower(:q))>0
        """
    rows = conn.execute(query + " ORDER BY COALESCE(published_at,created_at) DESC, id DESC",
                        {"category": category.strip(), "tag": tag.strip(), "q": q.strip()})
    return [as_post(row) for row in rows]


@router.get("/posts/{slug}")
def read(slug: Slug, conn: DB):
    return as_post(public_post(conn, slug))


@router.post("/posts/{slug}/like")
def like(slug: Slug, request: Request, conn: DB):
    visitor = limit(request, "likes", 30)
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        post = require(conn.execute(
            "SELECT id,created_at FROM posts WHERE slug=? AND status='published'", (slug,)
        ).fetchone())
        request.app.state.limiter.take(("like", visitor, post["id"], post["created_at"]), 1)
        result = conn.execute("""
            UPDATE posts SET likes=likes+1 WHERE id=? RETURNING likes
        """, (post["id"],)).fetchone()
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
