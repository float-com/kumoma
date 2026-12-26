from datetime import datetime, timedelta
from pathlib import Path
import sqlite3

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse

from ..auth import require_admin
from ..backup import backup_dir, create_backup
from ..db import DB, as_post, insert_post, post_values, public_entry, require, timestamp, update_post
from ..media import save_upload
from ..metrics import stats, today
from ..models import Note, Pin, Post, PostUpdate, SiteNow, Slug

router = APIRouter(prefix="/api/studio", dependencies=[Depends(require_admin)], tags=["写作台"])


def online(conn: sqlite3.Connection, slug: str):
    return require(conn.execute(
        "SELECT * FROM posts WHERE slug=? AND content_md IS NOT NULL", (slug,)
    ).fetchone())


@router.get("/posts")
def list_posts(conn: DB, request: Request):
    rows = conn.execute("""
        SELECT id,slug,title,style_preset,status,created_at,updated_at FROM posts
        WHERE content_md IS NOT NULL ORDER BY updated_at DESC, id DESC
    """)
    return [{**dict(row), "has_source": row["slug"] in request.app.state.static_posts} for row in rows]


@router.get("/posts/{slug}")
def get_post(slug: Slug, conn: DB):
    return as_post(online(conn, slug))


@router.post("/posts", status_code=201)
def create_post(body: Post, conn: DB):
    now = timestamp()
    try:
        with conn:
            insert_post(conn, {**post_values(body), "created_at": now, "updated_at": now})
            return as_post(online(conn, body.slug))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "该 Slug 已被静态或在线文章使用") from None


@router.put("/posts/{slug}")
def edit_post(slug: Slug, body: PostUpdate, request: Request, conn: DB):
    try:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            existing = online(conn, slug)
            previous = existing["updated_at"]
            if body.expected_updated_at is not None and previous != body.expected_updated_at:
                raise HTTPException(409, detail={
                    "code": "VERSION_CONFLICT",
                    "message": "文章已在其他设备更新，请先核对服务端版本再决定拉取或覆盖。",
                    "server_updated_at": previous,
                    "server_post": as_post(existing),
                })
            if slug in request.app.state.static_posts and (slug != body.slug or body.status == "draft"):
                raise HTTPException(409, "静态源文件仍在发布，请先移除静态源并重建，再改名或转为草稿")
            # 版本与正文在同一把写锁内更新。同毫秒多次写入和时钟回拨也不能复用版本。
            next_ts = timestamp()
            if next_ts <= previous:
                next_ts = (datetime.fromisoformat(previous) + timedelta(milliseconds=1)).isoformat(
                    timespec="milliseconds"
                )
            update_post(conn, slug, {**post_values(body), "updated_at": next_ts})
            return as_post(online(conn, body.slug))
    except sqlite3.IntegrityError:
        raise HTTPException(409, "该 Slug 已被其他文章使用") from None


@router.delete("/posts/{slug}", status_code=204)
def delete_post(slug: Slug, request: Request, conn: DB):
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        online(conn, slug)
        source = request.app.state.static_posts.get(slug)
        if source:
            # 移除导入的在线副本，保留原静态页面的评论和赞。
            conn.execute("""
                UPDATE posts SET content_md=NULL, title=:title, summary='', category='', tags_json='[]',
                    style_preset='paper', cover=NULL, series=NULL, series_order=NULL, related_projects_json='[]',
                    status='published', migrated_from=NULL, original_url=NULL, created_at=:date, updated_at=:date
                WHERE slug=:slug
            """, source)
        else:
            conn.execute("DELETE FROM posts WHERE slug=?", (slug,))


@router.post("/notes", status_code=201)
def write_note(body: Note, conn: DB):
    with conn:
        return dict(conn.execute("""
            INSERT INTO notes(tag,mood,content,image,link,created_at)
            VALUES(:tag,:mood,:content,:image,:link,:created_at) RETURNING *
        """, {**body.model_dump(), "created_at": timestamp()}).fetchone())


@router.delete("/notes/{id}", status_code=204)
def remove_note(id: int, conn: DB):
    with conn:
        require(conn.execute("DELETE FROM notes WHERE id=? RETURNING id", (id,)).fetchone())


@router.delete("/guestbook/{id}", status_code=204)
def remove_paper(id: int, conn: DB):
    with conn:
        require(conn.execute("DELETE FROM guestbook WHERE id=? RETURNING id", (id,)).fetchone())


@router.patch("/guestbook/{id}/pin")
def pin(id: int, conn: DB, body: Pin | None = None):
    with conn:
        row = conn.execute("""
            UPDATE guestbook SET is_pinned=COALESCE(?, 1-is_pinned) WHERE id=? RETURNING *
        """, (body.is_pinned if body else None, id)).fetchone()
        return public_entry(require(row))


@router.get("/comments")
def all_comments(conn: DB):
    return [public_entry(row) for row in conn.execute("""
        SELECT c.*, p.title FROM post_comments c JOIN posts p ON p.slug=c.post_slug ORDER BY c.id DESC
    """)]


@router.delete("/comments/{id}", status_code=204)
def remove_comment(id: int, conn: DB):
    with conn:
        require(conn.execute("DELETE FROM post_comments WHERE id=? RETURNING id", (id,)).fetchone())


@router.post("/upload", status_code=201)
def upload(file: UploadFile, request: Request, conn: DB):
    return save_upload(file, request.app.state.media_storage, conn)


@router.get("/media")
def media(conn: DB):
    return [dict(row) for row in conn.execute("SELECT * FROM media_assets ORDER BY id DESC")]


@router.delete("/media/{id}", status_code=204)
def remove_media(id: int, request: Request, conn: DB):
    with conn:
        row = require(conn.execute("DELETE FROM media_assets WHERE id=? RETURNING url", (id,)).fetchone())
        request.app.state.media_storage.delete(row["url"])


@router.get("/stats")
def dashboard(conn: DB):
    return stats(conn)


@router.put("/site-now")
def set_now(body: SiteNow, conn: DB):
    with conn:
        conn.execute("""
            INSERT INTO site_settings(key,value_json,updated_at) VALUES('now',?,?)
            ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at
        """, (body.model_dump_json(), timestamp()))
    return body


@router.get("/backup.zip")
def backup(conn: DB, folder: Path = Depends(backup_dir, scope="request")):
    archive = create_backup(conn, folder)
    return FileResponse(
        archive, media_type="application/zip", filename=f"kumoma-backup-{today():%Y%m%d}.zip",
        headers={"Cache-Control": "no-store"},
    )
