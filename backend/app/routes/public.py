from time import monotonic

from fastapi import APIRouter, Query, Request

from ..db import DB, as_post, public_entry, public_post, require, timestamp
from ..metrics import memory_mb
from ..models import Comment, Paper, Slug
from ..security import limit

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


@router.get("/posts")
def posts(conn: DB, category: str = Query("", max_length=32), tag: str = Query("", max_length=32),
          q: str = Query("", max_length=150)):
    rows = conn.execute("""
        SELECT id,slug,title,summary,category,tags_json,style_preset,cover,series,
               series_order,related_projects_json,status,migrated_from,original_url,
               likes,created_at,updated_at,length(content_md) AS word_count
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
    limit(request, "like", 1, slug)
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
def comment(slug: Slug, body: Comment, request: Request, conn: DB):
    visitor = limit(request, "comment", 5)
    with conn:
        row = conn.execute("""
            INSERT INTO post_comments(post_slug,nickname,content,ip_hash,created_at)
            SELECT slug,?,?,?,? FROM posts WHERE slug=? AND status='published' RETURNING *
        """, (body.nickname, body.content, visitor, timestamp(), slug)).fetchone()
        return public_entry(require(row))


@router.get("/notes")
def notes(conn: DB):
    return [dict(row) for row in conn.execute("SELECT * FROM notes ORDER BY id DESC")]


@router.get("/guestbook")
def guestbook(conn: DB):
    return [public_entry(row) for row in conn.execute(
        "SELECT * FROM guestbook ORDER BY is_pinned DESC, id DESC"
    )]


@router.post("/guestbook", status_code=201)
def write_paper(body: Paper, request: Request, conn: DB):
    visitor = limit(request, "paper", 5)
    with conn:
        row = conn.execute("""
            INSERT INTO guestbook(nickname,mood,paper_style,content,ip_hash,created_at)
            VALUES (?,?,?,?,?,?) RETURNING *
        """, (body.nickname, body.mood, body.paper_style, body.content, visitor, timestamp())).fetchone()
        return public_entry(row)
