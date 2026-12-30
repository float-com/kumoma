import re
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Request, Response

from ..auth import verify_bearer
from ..db import DB, as_post, public_entry, require, timestamp
from ..feed import feed_xml
from ..metrics import memory_mb, record_view
from ..models import Comment, PageView, Paper, SiteNow, Slug
from ..security import like_visitor, limit, make_delete_token, verify_delete_token
from ..site_settings import online_work, read_setting
from ..webhook import schedule

router = APIRouter(prefix="/api", tags=["公开"])
RowId = Annotated[int, Path(ge=1, le=2**63 - 1)]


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


@router.get("/columns")
def columns(conn: DB):
    # 只读取站长显式发布的书架配置。绝不从私密文章或草稿推断公开专栏。
    return read_setting(conn, "columns")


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
def read(slug: Slug, request: Request, conn: DB):
    # 总数与本人的点赞标记来自同一个读快照。列表接口不带任何访客信息。
    post = as_post(require(conn.execute("""
        SELECT p.*, EXISTS (
            SELECT 1 FROM post_likes WHERE post_id=p.id
                AND post_created_at=p.created_at AND visitor_hash=?
        ) AS liked FROM posts p WHERE p.slug=? AND p.status='published'
    """, (like_visitor(request), slug)).fetchone()))
    post["liked"] = bool(post["liked"])
    return post


@router.post("/posts/{slug}/like")
@router.delete("/posts/{slug}/like")
def like(slug: Slug, request: Request, conn: DB):
    limit(request, "likes", 30)
    visitor = like_visitor(request)
    liked = request.method == "POST"
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        post = require(conn.execute(
            "SELECT id,created_at,likes FROM posts WHERE slug=? AND status='published'", (slug,)
        ).fetchone())
        key = (post["id"], post["created_at"], visitor)
        if liked:
            changed = conn.execute("""
                INSERT INTO post_likes(post_id,post_created_at,visitor_hash,created_at)
                VALUES(?,?,?,?) ON CONFLICT(post_id,post_created_at,visitor_hash) DO NOTHING
            """, (*key, timestamp())).rowcount
        else:
            changed = conn.execute("""
                DELETE FROM post_likes WHERE post_id=? AND post_created_at=? AND visitor_hash=?
            """, key).rowcount
        # 升级前只存了总数，保留旧值。只有成功写入或移除本人的记录才改变计数。
        count = post["likes"]
        if changed == 1:
            count = conn.execute("""
                UPDATE posts SET likes=MAX(0,likes+?) WHERE id=? RETURNING likes
            """, (1 if liked else -1, post["id"])).fetchone()[0]
        return {"likes": count, "liked": liked}


def _receipt(request: Request, kind: str, entry: dict) -> dict:
    # 只给创建者的响应添加撤回凭证，不能改变已交给通知任务的公开数据。
    token = make_delete_token(kind, entry["id"], entry["created_at"], request.app.state.settings.visitor_key)
    return {**entry, "delete_token": token}


def _removal_gate(request: Request) -> None:
    # 路由依赖先于 DB 依赖运行。两种删除共用独立的撤回额度。
    limit(request, "delete", 20)
    if not (re.fullmatch(r"[0-9a-fA-F]{64}", request.headers.get("x-delete-token", ""))
            or re.fullmatch(r"Bearer \S+", request.headers.get("authorization", ""), re.IGNORECASE)):
        raise HTTPException(403, "仅发布者或站长可以删除")


def _authorize_removal(request: Request, kind: str, row_id: int, created_at: str) -> None:
    settings = request.app.state.settings
    if verify_delete_token(request.headers.get("x-delete-token", ""), kind, row_id, created_at, settings.visitor_key):
        return
    try:
        verify_bearer(request.headers.get("authorization"), settings.secret)
    except HTTPException:
        raise HTTPException(403, "仅发布者或站长可以删除") from None


@router.get("/posts/{slug}/comments")
def comments(slug: Slug, conn: DB):
    # 单次查询共用同一快照。公开空文章会产生一行空评论，未公开文章没有行。
    rows = conn.execute("""
        SELECT c.* FROM posts p LEFT JOIN post_comments c ON c.post_slug=p.slug
        WHERE p.slug=? AND p.status='published' ORDER BY c.id DESC
    """, (slug,)).fetchall()
    if not rows:
        raise HTTPException(404, "内容不存在或尚未公开")
    return [public_entry(row) for row in rows if row["id"] is not None]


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
    return _receipt(request, "comment", entry)


@router.delete("/posts/{slug}/comments/{comment_id}", status_code=204, dependencies=[Depends(_removal_gate)])
def delete_comment(slug: Slug, comment_id: RowId, request: Request, conn: DB):
    row = require(conn.execute("""
        SELECT c.created_at, p.id AS post_id FROM post_comments c JOIN posts p ON p.slug=c.post_slug
        WHERE c.id=? AND c.post_slug=? AND p.status='published'
    """, (comment_id, slug)).fetchone())
    _authorize_removal(request, "comment", comment_id, row["created_at"])
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        # 鉴权期间可能改名、转私密或复用行号。条件删除同时完成最终核验。
        require(conn.execute("""
            DELETE FROM post_comments WHERE id=? AND created_at=? AND post_slug=?
            AND EXISTS (SELECT 1 FROM posts WHERE id=? AND slug=? AND status='published')
            RETURNING id
        """, (comment_id, row["created_at"], slug, row["post_id"], slug)).fetchone())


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
    return _receipt(request, "guestbook", entry)


@router.delete("/guestbook/{paper_id}", status_code=204, dependencies=[Depends(_removal_gate)])
def delete_paper(paper_id: RowId, request: Request, conn: DB):
    row = require(conn.execute("SELECT created_at FROM guestbook WHERE id=?", (paper_id,)).fetchone())
    _authorize_removal(request, "guestbook", paper_id, row["created_at"])
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        require(conn.execute("DELETE FROM guestbook WHERE id=? AND created_at=? RETURNING id",
                             (paper_id, row["created_at"])).fetchone())
