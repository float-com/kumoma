"""只读核验 CSDN 归档，最多预演八篇。模块不加载站点配置，也没有远端写入入口。"""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import secrets
import tempfile

from PIL import Image, ImageOps
import yaml

from .config import ROOT, Settings
from .db import connect, initialize, insert_post, post_values, timestamp
from .media import FORMATS, MAX_SIZE
from .models import Post


class ArchiveError(ValueError):
    """只含固定文案，可写入验收日志。"""


def check(condition, message: str) -> None:
    if not condition:
        raise ArchiveError(message)


def digest(data: bytes) -> str:
    return sha256(data).hexdigest()


def checked_path(root: Path, *parts: str) -> Path:
    """所有输入都相对已解析的根定位，拒绝绝对路径、穿越、NTFS 数据流与链接。"""
    path = root
    for part in parts:
        check(part not in {"", ".", ".."} and not re.search(r"[/\\:\x00]", part), "文件路径非法")
        path /= part
        check(not path.is_symlink() and not (hasattr(path, "is_junction") and path.is_junction()), "路径包含链接")
    check(path.resolve().is_relative_to(root), "文件路径越界")
    return path


@dataclass(frozen=True)
class Picture:
    original_sha256: str
    display_sha256: str
    data: bytes
    ext: str
    size: tuple[int, int]


def display_copy(data: bytes, ext: str) -> Picture:
    """只在有敏感元数据时按原分辨率生成无损展示副本。普通图片逐字节保留。"""
    check(len(data) <= MAX_SIZE, "图片超过 8 MiB")
    fmt = FORMATS[ext][1]
    with Image.open(BytesIO(data), formats=[fmt]) as image:
        check(image.width * image.height <= 32_000_000, "图片超过 3200 万像素")
        image.verify()
    original = digest(data)
    with Image.open(BytesIO(data), formats=[fmt]) as image:
        image.load()
        size = image.size
        sensitive = {"exif", "xmp", "comment", "photoshop", "iptc", "xml:com.adobe.xmp"}
        # 图床写入的标准转换时间戳不包含设备或定位信息，单独存在时无需重新编码。
        text_fields = set(getattr(image, "text", {})) - {"date:create", "date:modify", "date:timestamp"}
        if image.getexif() or sensitive.intersection(image.info) or text_fields:
            check(not getattr(image, "is_animated", False), "带元数据的动画需人工复核")
            pixels = ImageOps.exif_transpose(image)
            if pixels.has_transparency_data:
                pixels = pixels.convert("RGBA")
            elif pixels.mode not in {"RGB", "L", "I;16"}:
                pixels = pixels.convert("RGB")
            pixels.info.clear()
            output = BytesIO()
            pixels.save(output, "PNG")
            data, ext, size = output.getvalue(), ".png", pixels.size
            check(len(data) <= MAX_SIZE, "清洗后的图片超过 8 MiB")
    return Picture(original, digest(data), data, ext, size)


def _inventory(archive: Path, policy: dict) -> dict[str, dict]:
    raw = checked_path(archive, "manifest.json").read_bytes()
    check(digest(raw) == policy["manifest_sha256"], "清单 SHA-256 不匹配")
    manifest = json.loads(raw)
    rows = manifest["articles"]
    check(manifest["version"] == 1 and not manifest["failures"]
          and manifest["expectedCount"] == len(rows) == manifest["counts"]["archived"], "归档不完整")
    articles = {}
    for row in rows:
        key = row["id"]
        check(re.fullmatch(r"[0-9]{1,80}", key) and key not in articles, "文章标识无效或重复")
        access = row["visibility"]
        flags = {"public": "1", "private": "64", "read_need_vip": "1"}
        check(access in flags and row["csdnReadType"] == access and row["csdnStatus"] == flags[access],
              "清单权限冲突")
        check(re.fullmatch(r"https://blog\.csdn\.net/[a-zA-Z0-9_-]+/article/details/" + key, row["url"]),
              "原文地址与来源标识不符")
        html = row["sourceFormat"] == "html"
        check((html and row["status"] in {"complete", "needs_review"})
              or (row["sourceFormat"] == "markdown" and row["status"] == "complete"), "归档状态异常")
        check(row["directory"] == f"文章/{key}", "原始目录与标识不符")
        folder = checked_path(archive, "文章", key)
        check(json.loads(checked_path(folder, "metadata.json").read_bytes()) == row, "元数据与清单不一致")
        ext = ".html" if html else ".md"
        for kind, name in (("source", "原始"), ("migration", "迁站")):
            check(row["files"][kind] == name + ext, "原始文件路径无效")
            check(digest(checked_path(folder, name + ext).read_bytes()) == row["sha256"][kind],
                  "原始文件 SHA-256 不匹配")
        check(row["covers"] == ([row["cover"]] if row.get("cover") else []), "封面清单不一致")
        articles[key] = row
    samples = policy["samples"]
    check(isinstance(samples, dict) and 1 <= len(samples) <= 8 and samples.keys() <= articles.keys(),
          "预演允许名单不完整或超过八篇")
    check(all(articles[k]["visibility"] == "public" for k in samples), "允许名单包含受限文章")
    return articles


def _documents(organized: Path, articles: dict, samples: dict) -> dict[str, str]:
    """按来源 URL 对齐整理稿，逐份校验多专栏副本。仅保留样稿正文。"""
    found = defaultdict(set)
    bodies = {}
    for folder in organized.iterdir():
        folder = checked_path(organized, folder.name)
        if folder.name == "图片" or not folder.is_dir():
            continue
        for file in folder.glob("*.md"):
            raw = checked_path(folder, file.name).read_bytes()
            header, sep, body = raw.partition(b"\n---\n\n")
            check(header.startswith(b"---\n") and sep, "整理稿缺少文件头")
            fields = yaml.safe_load(header[4:].decode("utf-8"))
            key = fields["source_url"].rsplit("/", 1)[-1]
            check(key in articles and folder.name not in found[key], "整理稿来源未知或同专栏重复")
            found[key].add(folder.name)
            row = articles[key]
            prefix = f"../图片/{key}/"
            cover = prefix + row["cover"]["fileName"] if row.get("cover") else None
            check(fields["source_visibility"] == row["visibility"]
                  and fields.get("draft", False) is (row["visibility"] != "public"), "整理稿权限冲突")
            check(fields["source_url"] == row["url"] and fields["date"] == row["publishedAt"]
                  and fields["title"] == row["title"] and fields["categories"] == row["columns"]
                  and fields["tags"] == row["tags"] and fields.get("cover") == cover, "整理稿元数据不一致")
            if row["sourceFormat"] == "markdown":
                restored = raw.replace(prefix.encode(), b"./images/")
                check(digest(restored) == row["sha256"]["migration"], "整理稿 SHA-256 不匹配")
            if key in samples:
                # HTML 转稿无法与 HTML 直接比对，必须在私有允许名单中另行钉住已复核的 Markdown。
                check(digest(raw) == samples[key], "样稿 SHA-256 不匹配")
                bodies[key] = body.decode("utf-8")
    check(all(found[k] == set(r["columns"] or ["未分类"]) for k, r in articles.items()),
          "缺少整理稿或专栏归属不符")
    return bodies


def _pictures(archive: Path, organized: Path, articles: dict, policy: dict, workers: int):
    samples = policy["samples"]
    records = {}
    for key, row in articles.items():
        for item in row["images"] + row["covers"]:
            name = item["fileName"]
            check(re.fullmatch(r"[0-9a-f]{24}\.(png|jpg|webp|gif)", name)
                  and not item.get("error") and 0 < item["bytes"] <= MAX_SIZE, "图片清单非法")
            check(records.setdefault((key, name), item["bytes"]) == item["bytes"], "图片清单冲突")

    def verify(pair):
        key, name = pair
        src = checked_path(archive, "文章", key, "images", name)
        copy = checked_path(organized, "图片", key, name)
        check(src.stat().st_size == copy.stat().st_size == records[pair], "图片大小不匹配")
        source = src.read_bytes()
        sha = digest(source)
        check(sha.startswith(src.stem) and digest(copy.read_bytes()) == sha, "图片 SHA-256 不匹配")
        return sha, display_copy(source, src.suffix) if key in samples else None

    # 两个目录的全部图均核对完整 SHA。先在内存汇总受限图，再判断交集，不能受清单顺序影响。
    denied, public, selected = set(), set(), {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for pair, (sha, picture) in zip(records, pool.map(verify, records)):
            (public if articles[pair[0]]["visibility"] == "public" else denied).add(sha)
            if picture is not None:
                selected[pair] = picture
    counts = Counter(r["visibility"] for r in articles.values())
    counts["restricted_images"] = len(denied)
    check(dict(counts) == policy["counts"], "公开、受限文章或受限图片数量不一致")
    check(all(p.original_sha256 not in denied and p.display_sha256 not in denied for p in selected.values()),
          "样稿与受限图片存在交集")
    return selected, len(denied & public)


def _post(row: dict, body: str, urls: dict[str, str]) -> dict:
    key = row["id"]
    prefix = f"../图片/{key}/"
    for item in row["images"]:
        name = item["fileName"]
        check(prefix + name in body, "正文配图缺失")
        body = body.replace(prefix + name, urls[name])
        # 有些图另包有指向原始图床的 Markdown 链接，一并改成本地目标。
        for link in {item["url"], item["sourceUrl"]}:
            body = body.replace(f"]({link})", f"]({urls[name]})")
    check("../图片/" not in body and "./images/" not in body and "csdnimg.cn" not in body
          and not re.search(r"<img\b", body, re.I), "存在未映射的图片")
    for link in re.findall(r"!\[[^\]\n]*\]\(([^)]+)\)", body):
        check(link.split("#", 1)[0] in urls.values(), "正文配图不在允许名单")
    date = datetime.fromisoformat(row["publishedAt"])
    check(date.tzinfo is not None, "首发时间缺少时区")
    stamp = date.astimezone(UTC).isoformat(timespec="milliseconds")
    post = Post(slug=f"csdn-{key}", title=row["title"], content_md=body, summary=row["description"] or "",
                columns=row["columns"], category=(row["columns"] or ["未分类"])[0], tags=row["tags"],
                cover=urls[row["cover"]["fileName"]] if row.get("cover") else None,
                status="published", source_platform="csdn", source_id=key,
                migrated_from="CSDN", original_url=row["url"])
    return {**post_values(post), "created_at": stamp, "published_at": stamp, "updated_at": timestamp()}


def _atomic(path: Path, data: bytes) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        tmp = Path(file.name)
        try:
            file.write(data)
            file.close()
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)


def _workspace(path: Path, inputs: tuple[Path, ...], policy_sha: str) -> Settings:
    temp = Path(tempfile.gettempdir()).resolve()
    root = path.resolve()
    check(root != temp and root.is_relative_to(temp) and root == path.absolute(), "请选择独立临时目录")
    for source in (*inputs, ROOT.parent):
        check(not root.is_relative_to(source) and not source.is_relative_to(root), "预演目录与输入或站点重叠")
    ledger = checked_path(root, "ledger.json")
    if root.exists() and any(root.iterdir()):
        check(ledger.is_file() and json.loads(ledger.read_bytes()).get("policy_sha256") == policy_sha,
              "目录已被占用或允许名单发生变化")
    for suffix in ("", "-wal", "-shm", "-journal"):
        database_file = checked_path(root, "kumoma.db" + suffix)
        check(not database_file.exists() or database_file.stat().st_nlink == 1, "数据库文件包含硬链接")
    uploads = checked_path(root, "uploads")
    return Settings(password="", secret=secrets.token_urlsafe(48), db=root / "kumoma.db",
                    uploads=uploads, metrics_enabled=False, webhook_url="", media_storage="local")


def _write_preview(settings: Settings, posts: list[dict], files: dict[str, Picture], ledger: dict) -> dict:
    root = settings.db.parent
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    journal = root / "ledger.json"
    # 名称由展示副本摘要确定。中断后逐个验证现有文件，并只补写缺失对象。
    targets = {url: checked_path(root, *url.strip("/").split("/")) for url in files}
    for url, target in targets.items():
        if target.exists():
            check(digest(target.read_bytes()) == files[url].display_sha256, "已保存图片 SHA-256 冲突")
    _atomic(journal, json.dumps({**ledger, "state": "verified"}, indent=2).encode())
    initialize(settings)
    added = written = 0
    with closing(connect(settings.db)) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        for data in posts:
            existing = conn.execute("SELECT status FROM posts WHERE source_platform=? AND source_id=?",
                                    ("csdn", data["source_id"])).fetchone()
            if existing:
                check(existing["status"] == "published", "已有记录的可见性与预演冲突")
                continue  # 绝不覆盖本地编辑、历史时间、互动和 ID。
            insert_post(conn, data, imported=True)
            added += 1
        for url, picture in files.items():
            target = targets[url]
            if not target.exists():
                target.parent.mkdir(exist_ok=True)
                _atomic(target, picture.data)
                written += 1
            conn.execute("""
                INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
                VALUES(?,?,?,?,?) ON CONFLICT(url) DO NOTHING
            """, (target.name, url, FORMATS[picture.ext][0], len(picture.data), timestamp()))
    _atomic(journal, json.dumps({**ledger, "state": "complete"}, indent=2).encode())
    return {"inserted": added, "skipped": len(posts) - added, "written_images": written}


def migrate(archive: Path, organized: Path, allowlist: Path, *, workspace: Path | None = None,
            workers: int = 2) -> dict:
    """无 workspace 即为 dry-run。允许名单绑定清单、权限计数、各样稿整理版完整 SHA-256。"""
    check(1 <= workers <= 4, "并发数应在 1 到 4 之间")
    archive, organized, allowlist = (p.resolve(strict=True) for p in (archive, organized, allowlist))
    policy_bytes = allowlist.read_bytes()
    policy = json.loads(policy_bytes)
    policy_sha = digest(policy_bytes)
    settings = _workspace(workspace, (archive, organized, allowlist), policy_sha) if workspace else None
    articles = _inventory(archive, policy)
    samples = policy["samples"]
    bodies = _documents(organized, articles, samples)
    pictures, shared = _pictures(archive, organized, articles, policy, workers)
    files, urls, objects = {}, defaultdict(dict), {}
    for (key, name), picture in pictures.items():
        month = datetime.fromisoformat(articles[key]["publishedAt"]).strftime("%Y%m")
        url = f"/uploads/{month}/{picture.display_sha256[:32]}{picture.ext}"
        obj = objects.setdefault(picture.original_sha256, {
            "url": url, "original_sha256": picture.original_sha256,
            "display_sha256": picture.display_sha256, "size": picture.size,
        })
        url = urls[key][name] = obj["url"]
        check(files.setdefault(url, picture).display_sha256 == picture.display_sha256, "图片对象键冲突")
    posts = [_post(articles[k], bodies[k], urls[k]) for k in samples]
    report = {
        "mode": "stage-a-preview" if settings else "dry-run", "workers": workers,
        "counts": policy["counts"], "excluded_shared_images": shared,
        "samples": {k: {"images": len(articles[k]["images"]), "columns": len(articles[k]["columns"])}
                    for k in samples},
        "unique_images": len(files), "over_2048": sum(max(p.size) > 2048 for p in files.values()),
        "cleaned": sum(p.original_sha256 != p.display_sha256 for p in files.values()),
    }
    if settings:
        ledger = {"policy_sha256": policy_sha, "samples": samples, "objects": list(objects.values())}
        report.update(_write_preview(settings, posts, files, ledger))
    return report
