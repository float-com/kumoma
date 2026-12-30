import json
from pathlib import Path
import sqlite3
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, UploadFile
from fastapi import Path as PathParam
from fastapi.responses import FileResponse

from ..auth import require_admin
from ..backup import backup_dir, create_backup
from ..db import (
    DB, as_post, insert_post, next_revision, post_time, post_values, public_entry,
    remember_post_clock, require, timestamp, update_post,
)
from ..media import MediaStorage, check_media, media_record, note_media, post_media, save_upload
from ..metrics import stats, today
from ..models import (
    AssetsUpdate, ColumnsUpdate, Note, Pin, Post, PostUpdate, ResumeReset, ResumeUpdate,
    SiteNowUpdate, SiteUpdate, Slug, WorksUpdate,
)
from ..site_settings import SITE_LABELS, media_settings, prepare_works, read_setting, setting_media

router = APIRouter(prefix="/api/studio", dependencies=[Depends(require_admin)], tags=["写作台"])
RowId = Annotated[int, PathParam(ge=1, le=2**63 - 1)]


def online(conn: sqlite3.Connection, slug: str):
    return require(conn.execute(
        "SELECT * FROM posts WHERE slug=? AND content_md IS NOT NULL", (slug,)
    ).fetchone())


@router.get("/posts")
def list_posts(conn: DB, request: Request):
    rows = conn.execute("""
        SELECT id,slug,title,summary,category,columns_json,tags_json,style_preset,status,
               source_platform,source_id,created_at,published_at,updated_at FROM posts
        WHERE content_md IS NOT NULL ORDER BY updated_at DESC, id DESC
    """)
    return [{**as_post(row), "has_source": row["slug"] in request.app.state.static_posts} for row in rows]


@router.get("/posts/{slug}")
def get_post(slug: Slug, conn: DB):
    return as_post(online(conn, slug))


@router.post("/posts", status_code=201)
def create_post(body: Post, conn: DB, request: Request):
    data = post_values(body)
    try:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            check_media(conn, post_media(body.cover, body.content_md, request.app.state.media_storage, body.original_url))
            # 仅认领已经下架的静态占位行，保留原主键、评论及点赞。
            retired = conn.execute(
                "SELECT updated_at FROM posts WHERE slug=? AND status='draft' AND content_md IS NULL", (body.slug,)
            ).fetchone()
            now = post_time(conn, timestamp())
            data.update(created_at=now, published_at=now if body.status == "published" else None,
                        updated_at=next_revision(now, retired["updated_at"] if retired else None))
            if retired:
                update_post(conn, body.slug, data, placeholder_only=True)
            else:
                insert_post(conn, data)
            return as_post(online(conn, body.slug))
    except sqlite3.IntegrityError as error:
        if "posts.source_platform" in str(error):
            raise HTTPException(409, "该来源文章已导入，请打开已有文章进行编辑") from None
        raise HTTPException(409, "该 Slug 已被静态或在线文章使用") from None


def check_version(existing: sqlite3.Row, expected: str | None) -> None:
    if expected is not None and existing["updated_at"] != expected:
        raise HTTPException(409, detail={
            "code": "VERSION_CONFLICT",
            "message": "文章已在其他设备更新，请先核对服务端版本再决定拉取或覆盖。",
            "server_updated_at": existing["updated_at"],
            "server_post": as_post(existing),
        })


@router.put("/posts/{slug}")
def edit_post(slug: Slug, body: PostUpdate, request: Request, conn: DB):
    data = post_values(body)
    try:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            existing = online(conn, slug)
            check_version(existing, body.expected_updated_at)
            storage = request.app.state.media_storage
            check_media(conn, post_media(body.cover, body.content_md, storage, body.original_url),
                        post_media(existing["cover"], existing["content_md"], storage, existing["original_url"]))
            if slug in request.app.state.static_posts and (slug != body.slug or body.status != "published"):
                raise HTTPException(409, "静态源文件仍在发布，请先移除静态源并重建，再改名、转为草稿或设为私密")
            # 旧客户端没有来源标识字段，编辑正文时不能丢失迁移身份。
            for key in ("source_platform", "source_id"):
                if key not in body.model_fields_set:
                    data[key] = existing[key]
            now = timestamp()
            first = existing["published_at"]
            if first is None and body.status == "published":
                now = first = post_time(conn, now)
            data.update(created_at=existing["created_at"], published_at=first,
                        updated_at=next_revision(now, existing["updated_at"]))
            update_post(conn, slug, data)
            return as_post(online(conn, body.slug))
    except sqlite3.IntegrityError as error:
        if "posts.source_platform" in str(error):
            raise HTTPException(409, "该来源文章已导入，请打开已有文章进行编辑") from None
        raise HTTPException(409, "该 Slug 已被其他文章使用") from None


@router.delete("/posts/{slug}", status_code=204)
def delete_post(slug: Slug, request: Request, conn: DB, expected_updated_at: str | None = None):
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        existing = online(conn, slug)
        check_version(existing, expected_updated_at)
        source = request.app.state.static_posts.get(slug)
        if source:
            # 移除导入的在线副本，保留原静态页面的评论和赞。
            conn.execute("""
                UPDATE posts SET content_md=NULL, word_count=0, title=:title, summary='', category='', tags_json='[]',
                    columns_json='[]', source_platform=NULL, source_id=NULL,
                    style_preset='paper', cover=NULL, series=NULL, series_order=NULL, related_projects_json='[]',
                    status='published', migrated_from=NULL, original_url=NULL, created_at=:date,
                    published_at=:date, updated_at=:revision
                WHERE slug=:slug
            """, {**source, "revision": next_revision(timestamp(), existing["updated_at"])})
        else:
            remember_post_clock(conn, existing["updated_at"], existing["id"])
            conn.execute("DELETE FROM posts WHERE slug=?", (slug,))


@router.post("/notes", status_code=201)
def write_note(body: Note, conn: DB, request: Request):
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        check_media(conn, note_media(body.image, body.link, request.app.state.media_storage))
        return dict(conn.execute("""
            INSERT INTO notes(tag,mood,content,image,link,created_at)
            VALUES(:tag,:mood,:content,:image,:link,:created_at) RETURNING *
        """, {**body.model_dump(), "created_at": timestamp()}).fetchone())


def require_identity(row: sqlite3.Row | None, expected: str | None) -> sqlite3.Row:
    # 旧数据库可能复用最大行号。带身份的操作必须在同一条 SQL 中命中原记录。
    if row is None and expected is not None:
        raise HTTPException(409, "列表已过期，请刷新后重新确认。")
    return require(row)


@router.delete("/notes/{id}", status_code=204)
def remove_note(id: RowId, conn: DB, expected_created_at: str | None = None):
    with conn:
        row = conn.execute("""
            DELETE FROM notes WHERE id=? AND (? IS NULL OR created_at=?) RETURNING id
        """, (id, expected_created_at, expected_created_at)).fetchone()
        require_identity(row, expected_created_at)


@router.delete("/guestbook/{id}", status_code=204)
def remove_paper(id: RowId, conn: DB, expected_created_at: str | None = None):
    with conn:
        row = conn.execute("""
            DELETE FROM guestbook WHERE id=? AND (? IS NULL OR created_at=?) RETURNING id
        """, (id, expected_created_at, expected_created_at)).fetchone()
        require_identity(row, expected_created_at)


@router.patch("/guestbook/{id}/pin")
def pin(id: RowId, conn: DB, body: Pin | None = None, expected_created_at: str | None = None):
    with conn:
        row = conn.execute("""
            UPDATE guestbook SET is_pinned=COALESCE(?, 1-is_pinned)
            WHERE id=? AND (? IS NULL OR created_at=?) RETURNING *
        """, (body.is_pinned if body else None, id, expected_created_at, expected_created_at)).fetchone()
        return public_entry(require_identity(row, expected_created_at))


@router.get("/comments")
def all_comments(conn: DB):
    return [public_entry(row) for row in conn.execute("""
        SELECT c.*, p.title FROM post_comments c JOIN posts p ON p.slug=c.post_slug ORDER BY c.id DESC
    """)]


@router.delete("/comments/{id}", status_code=204)
def remove_comment(id: RowId, conn: DB, expected_created_at: str | None = None):
    with conn:
        row = conn.execute("""
            DELETE FROM post_comments WHERE id=? AND (? IS NULL OR created_at=?) RETURNING id
        """, (id, expected_created_at, expected_created_at)).fetchone()
        require_identity(row, expected_created_at)


@router.post("/upload", status_code=201)
def upload(file: UploadFile, request: Request, conn: DB):
    return save_upload(file, request.app.state.media_storage, conn)


@router.get("/media")
def media(conn: DB, response: Response, limit: int | None = Query(None, ge=1, le=200),
          offset: int = Query(0, ge=0, le=2**63 - 1), q: str = "",
          before_id: int | None = Query(None, ge=1, le=2**63 - 1)):
    where = " WHERE (instr(lower(filename),lower(:q))>0 OR instr(lower(url),lower(:q))>0)" if q.strip() else ""
    params = {"q": q.strip(), "limit": limit if limit is not None else -1, "offset": offset, "before": before_id}
    # 总量与当前页来自同一读快照。未指定 limit 的旧客户端仍得到完整数组。
    with conn:
        conn.execute("BEGIN")
        total = conn.execute("SELECT COUNT(*) FROM media_assets" + where, params).fetchone()[0]
        response.headers["X-Total-Count"] = str(total)
        if before_id is not None:
            where += (" AND" if where else " WHERE") + " id < :before"
        rows = conn.execute("SELECT * FROM media_assets" + where +
                            " ORDER BY id DESC LIMIT :limit OFFSET :offset", params)
        return [media_record(row) for row in rows]


def check_references(conn: sqlite3.Connection, url: str, storage: MediaStorage) -> None:
    # 先在 SQLite 过滤无关的大篇幅正文，再使用和保存时相同的对象边界规则。
    # 主机大小写、默认端口与对象本身无关。路径有百分号编码时交给同一个解析器复核。
    params = {"key": "/".join(url.rsplit("/", 2)[-2:]).lower()}
    candidates = conn.execute("""
        SELECT slug,title,status,cover,content_md,original_url FROM posts
        WHERE instr(lower(cover),:key)>0 OR instr(lower(content_md),:key)>0
           OR instr(lower(original_url),:key)>0 OR instr(original_url,'%')>0
           OR instr(cover,'%')>0 OR instr(content_md,'%')>0 ORDER BY id
    """, params)
    posts = [{key: row[key] for key in ("slug", "title", "status")} for row in candidates
             if url in post_media(row["cover"], row["content_md"], storage, row["original_url"])]
    notes = [row["id"] for row in conn.execute("""
        SELECT id,image,link FROM notes
        WHERE instr(lower(image),:key)>0 OR instr(lower(link),:key)>0
           OR instr(image,'%')>0 OR instr(link,'%')>0 ORDER BY id
    """, params) if url in note_media(row["image"], row["link"], storage)]
    settings = media_settings(conn, url, storage)
    if posts or notes or settings:
        raise HTTPException(409, detail={
            "code": "MEDIA_IN_USE",
            "message": ("该文件仍被站点内容引用，删除后将导致文件无法加载。" if settings else
                        "该图片仍被文章或微动态引用，删除后将导致图片无法加载。"),
            "posts": posts, "notes": notes, "settings": settings,
        })


@router.delete("/media/{id}", status_code=204)
def remove_media(id: RowId, request: Request, conn: DB, expected_url: str | None = None, force: bool = False):
    storage = request.app.state.media_storage
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        row = require_identity(conn.execute(
            "SELECT url,deleting FROM media_assets WHERE id=?", (id,)
        ).fetchone(), expected_url)
        url = row["url"]
        if expected_url is not None and url != expected_url:
            raise HTTPException(409, "图片列表已过期，请刷新后重新确认。")
        if not force and not row["deleting"]:
            check_references(conn, url, storage)
        conn.execute("UPDATE media_assets SET deleting=1 WHERE id=? AND url=?", (id, url))
    # 占位已提交，存储 I/O 不持锁。超时也可能已经删除，保留占位供原地址幂等重试。
    try:
        storage.delete(url)
    except Exception as error:
        if isinstance(error, HTTPException) and error.status_code == 400:
            if not row["deleting"]:
                with conn:
                    conn.execute("BEGIN IMMEDIATE")
                    conn.execute("UPDATE media_assets SET deleting=0 WHERE id=? AND url=?", (id, url))
            raise
        raise HTTPException(502, "文件删除未确认，已保留清单，请在图床重试清理") from None
    try:
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            deleted = conn.execute("DELETE FROM media_assets WHERE id=? AND url=?", (id, url))
            if not deleted.rowcount and (
                expected_url is not None or conn.execute("SELECT 1 FROM media_assets WHERE id=?", (id,)).fetchone()
            ):
                raise HTTPException(409, "图片列表已过期，请刷新后重新确认。")
    except sqlite3.Error:
        raise HTTPException(503, "存储已清理，清单更新失败，请重试删除") from None


@router.get("/stats")
def dashboard(request: Request, conn: DB):
    return stats(conn, request.app.state.static_posts, request.app.state.work_titles)


def save_setting(conn: sqlite3.Connection, key: str, body: SiteNowUpdate | SiteUpdate, storage: MediaStorage):
    reset = isinstance(body, ResumeReset)
    synced = {}
    with conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT value_json,updated_at FROM site_settings WHERE key=?", (key,)).fetchone()
        previous = row["updated_at"] if row else None
        # 显式 null 只允许首次写入。旧客户端省略字段时兼容无条件更新。
        if (key == "columns" or "expected_updated_at" in body.model_fields_set) and body.expected_updated_at != previous:
            raise HTTPException(409, f"{SITE_LABELS[key]}已在其他页面更新，请先复制未保存的内容，再刷新核对。")
        revision = next_revision(timestamp(), previous)
        old = json.loads(row["value_json"]) if row and key != "now" else None
        if isinstance(body, WorksUpdate):
            synced = prepare_works(conn, body, old, revision)
        payload = {} if reset else body.model_dump(mode="json", exclude={"expected_updated_at"})
        check_media(conn, setting_media(key, payload, storage), setting_media(key, old, storage))
        fields = json.dumps(None if reset else payload, ensure_ascii=False, separators=(",", ":"))
        conn.execute("""
            INSERT INTO site_settings(key,value_json,updated_at) VALUES(?,?,?)
            ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at
        """, (key, fields, revision))
    if any(synced.values()):
        payload["synced"] = synced
    if key != "now":
        payload["configured"] = not reset
    return {**payload, "updated_at": revision}


@router.put("/site-now")
def set_now(body: SiteNowUpdate, conn: DB, request: Request):
    return save_setting(conn, "now", body, request.app.state.media_storage)


@router.put("/resume")
def set_resume(body: ResumeUpdate | ResumeReset, conn: DB, request: Request):
    return save_setting(conn, "resume", body, request.app.state.media_storage)


@router.put("/works")
def set_works(body: WorksUpdate, conn: DB, request: Request):
    return save_setting(conn, "works", body, request.app.state.media_storage)


@router.put("/assets")
def set_assets(body: AssetsUpdate, conn: DB, request: Request):
    return save_setting(conn, "assets", body, request.app.state.media_storage)


@router.get("/columns")
def columns(conn: DB):
    return read_setting(conn, "columns")


@router.put("/columns")
def set_columns(body: ColumnsUpdate, conn: DB, request: Request):
    return save_setting(conn, "columns", body, request.app.state.media_storage)


@router.get("/backup.zip")
def backup(conn: DB, folder: Path = Depends(backup_dir, scope="request")):
    archive = create_backup(conn, folder)
    return FileResponse(
        archive, media_type="application/zip", filename=f"kumoma-backup-{today():%Y%m%d}.zip",
        headers={"Cache-Control": "no-store"},
    )
