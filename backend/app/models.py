import html
import re
from typing import Annotated, Literal
from urllib.parse import quote, unquote, urlsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter, field_validator, model_validator

# 与 Node 24 的 Unicode 17 Script=Han 保持一致。Pydantic 自带的 Han 表滞后于前端。
HAN = (
    "\u2e80-\u2e99\u2e9b-\u2ef3\u2f00-\u2fd5\u3005\u3007\u3021-\u3029\u3038-\u303b"
    "\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufa6d\ufa70-\ufad9"
    "\U00016fe2-\U00016fe3\U00016ff0-\U00016ff6\U00020000-\U0002a6df"
    "\U0002a700-\U0002b81d\U0002b820-\U0002cead\U0002ceb0-\U0002ebe0"
    "\U0002ebf0-\U0002ee5d\U0002f800-\U0002fa1d\U00030000-\U0003134a\U00031350-\U00033479"
)
Slug = Annotated[str, StringConstraints(pattern=f"^[a-z0-9{HAN}][a-z0-9{HAN}_-]{{0,95}}$")]
Tag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
Preset = Literal["paper", "night", "hud", "journal"]


def safe_url(value: str | None) -> str | None:
    if not value:
        return None
    if "\\" in value or re.search(r"[\x00-\x20\x7f]", value):
        raise ValueError("链接中含有非法字符")
    url = urlsplit(value)
    if value.startswith("/") and not value.startswith("//"):
        return value
    if (url.scheme in {"https", "http"} and url.hostname and url.username is None
            and url.password is None and not url.netloc.endswith(":") and url.port != 0):
        return value
    raise ValueError("仅接受站内绝对路径及 HTTP(S) 地址")


class Form(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=512, repr=False)


class Post(Form):
    slug: Slug
    title: str = Field(min_length=1, max_length=150)
    summary: str = Field(default="", max_length=500)
    content_md: Annotated[str, StringConstraints(strip_whitespace=False, max_length=500_000)] = ""
    category: Tag = "随笔"
    columns: list[Tag] = Field(default_factory=list, max_length=8)
    tags: list[Tag] = Field(default_factory=list, max_length=18)
    style_preset: Preset = "paper"
    cover: str | None = Field(default=None, max_length=2048)
    series: str | None = Field(default=None, max_length=80)
    series_order: int | None = Field(default=None, ge=1, le=100000)
    related_projects: list[Slug] = Field(default_factory=list, max_length=40)
    status: Literal["draft", "published", "private"] = "draft"
    migrated_from: str | None = Field(default=None, max_length=80)
    original_url: str | None = Field(default=None, max_length=2048)
    source_platform: str | None = Field(default=None, max_length=32)
    source_id: Annotated[str, StringConstraints(
        strip_whitespace=False, max_length=80, pattern=r"^[a-zA-Z0-9._-]+$",
    )] | None = None

    _links = field_validator("cover", "original_url")(safe_url)

    @model_validator(mode="before")
    @classmethod
    def primary_column(cls, data):
        # 客户端只要给出专栏，过时或留空的旧分类字段就不参与校验。
        if isinstance(data, dict) and isinstance(data.get("columns"), list) and data["columns"]:
            return {**data, "category": data["columns"][0]}
        return data

    @field_validator("series_order", mode="before")
    @classmethod
    def check_series_order(cls, value):
        if isinstance(value, bool) or (isinstance(value, str) and not re.fullmatch(r"[0-9]+", value.strip())):
            raise ValueError("系列篇序应为 1 到 100000 的整数")
        return value

    @field_validator("columns", "tags", "related_projects")
    @classmethod
    def deduplicate(cls, items: list[str]) -> list[str]:
        return list(dict.fromkeys(items))

    @model_validator(mode="after")
    def normalize_post(self):
        if self.status == "published" and not self.content_md.strip():
            raise ValueError("发布前请填写正文")
        if not self.columns and self.category != "未分类":
            self.columns = [self.category]
        return self


class PostUpdate(Post):
    expected_updated_at: str | None = Field(default=None, max_length=64)


class Note(Form):
    content: str = Field(min_length=1, max_length=800)
    tag: Tag = "日常"
    mood: Tag = "晴朗"
    image: str | None = Field(default=None, max_length=2048)
    link: str | None = Field(default=None, max_length=2048)

    _links = field_validator("image", "link")(safe_url)


class Comment(Form):
    website: Annotated[str, StringConstraints(strip_whitespace=False)] = ""
    nickname: str = Field(min_length=1, max_length=24)
    content: str = Field(min_length=1, max_length=600)

    @field_validator("nickname", "content", "mood", check_fields=False)
    @classmethod
    def plain(cls, value: str) -> str:
        text = re.sub(r"[\x00-\x09\x0b-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]", "", value).strip()
        if not text:
            raise ValueError("不能只填写空白字符")
        return html.escape(text, quote=False)


class Paper(Comment):
    content: str = Field(min_length=1, max_length=160)
    mood: str = Field(default="晴朗", min_length=1, max_length=16)
    paper_style: Literal["amber", "sage", "cream"] = "amber"


class Pin(Form):
    is_pinned: bool


class SiteNow(Form):
    focus: str = Field(min_length=1, max_length=64)
    progress: int = Field(strict=True, ge=0, le=100)
    game: str = Field(min_length=1, max_length=64)
    gameProgress: int = Field(strict=True, ge=0, le=100)
    anime: str = Field(min_length=1, max_length=64)
    stars: int = Field(strict=True, ge=1, le=5)


class SiteNowUpdate(SiteNow):
    expected_updated_at: str | None = Field(default=None, max_length=64)


_slug = TypeAdapter(Slug)


PAGE_TITLES = {
    "/": "云隙", "/blog/": "博客", "/works/": "作品", "/notes/": "碎碎念", "/assets/": "素材",
    "/about/": "关于", "/resume/": "在线简历", "/rss/": "RSS 订阅", "/guestbook/": "云隙纸笺",
}


class PageView(Form):
    path: str = Field(min_length=1, max_length=1280)
    kind: Literal["blog", "work", "page"]
    title: str = Field(min_length=1, max_length=180, pattern=r"^[^\x00-\x1f\x7f]+$")

    @model_validator(mode="after")
    def canonical_path(self):
        # 仅保留公开路由和在线文章标识，拒绝任意查询参数、外部链接与管理页。
        if self.kind == "page" and self.path in PAGE_TITLES:
            return self
        if self.kind == "blog" and self.path.startswith("/blog/read/?slug="):
            slug = unquote(self.path.removeprefix("/blog/read/?slug="))
            self.path = "/blog/read/?slug=" + quote(_slug.validate_python(slug))
            return self
        prefix = {"blog": "/blog/", "work": "/works/"}.get(self.kind)
        if prefix and self.path.startswith(prefix):
            slug = unquote(self.path.removeprefix(prefix).removesuffix("/"))
            if slug != "read" or self.kind != "blog":
                self.path = prefix + quote(_slug.validate_python(slug)) + "/"
                return self
        raise ValueError("请使用公开页面的站内路径")
