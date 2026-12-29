import html
import re
from typing import Annotated, Literal
from urllib.parse import quote, unquote, urlsplit

from pydantic import (
    AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, TypeAdapter, ValidationInfo,
    field_validator, model_validator,
)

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

    @field_validator("nickname", "mood", mode="before", check_fields=False)
    @classmethod
    def single_line(cls, value):
        if isinstance(value, str) and re.search(r"[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]", value):
            raise ValueError("昵称与心情请使用单行文字")
        return value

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


class SiteForm(Form):
    model_config = ConfigDict(strict=True)

    @field_validator("*", mode="before")
    @classmethod
    def empty_optional_text(cls, value, info: ValidationInfo):
        # 表单清空可选项时允许 null，对外始终提供与静态模板一致的字符串。
        if value is None and cls.model_fields[info.field_name].default == "":
            return ""
        return value


class SiteUpdate(SiteForm):
    expected_updated_at: str | None = Field(default=None, max_length=64, exclude=True)


def _check_link(value: str) -> str:
    if re.search(r"\s", value):
        raise ValueError("链接中不能含空白字符")
    return safe_url(value) or ""


def _direct_file(value: str, roots: tuple[str, ...], extensions: tuple[str, ...]) -> bool:
    # Link 已检查协议、主机、凭据与端口。在浏览器归一化前检查路径，保留原始查询串。
    url = urlsplit(value)
    if not (value.startswith(roots) or url.scheme == "https") or not url.path.lower().endswith(extensions):
        return False
    if "%" in url.netloc or re.search(r"%(?![0-9a-fA-F]{2})", value):
        return False
    try:
        decoded = unquote(url.path, errors="strict")
        if re.search(r"[\x00-\x1f\x7f\\]", unquote(value, errors="strict")):
            return False
    except UnicodeDecodeError:
        return False
    return (not re.search(r"[\s\\\x00-\x1f\x7f]", decoded)
            and all(part not in ("", ".", "..") for part in decoded[1:].split("/")))


def _work_slug(value: str) -> str:
    if value == "view":
        raise ValueError("view 是在线作品阅读页的保留路径")
    return value


Link = Annotated[str, StringConstraints(max_length=2048, strip_whitespace=False), AfterValidator(_check_link)]
RequiredLink = Annotated[Link, Field(min_length=1)]
WorkSlug = Annotated[Slug, AfterValidator(_work_slug)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=80)]
Description = Annotated[str, StringConstraints(min_length=1, max_length=1000)]
TechList = Annotated[list[Tag], Field(max_length=30)]


class ResumeMeta(SiteForm):
    location: str = Field(default="", max_length=100)
    status: str = Field(default="", max_length=100)
    email: str = Field(default="", max_length=254, pattern=r"^(?:[^@\s<>?&#/:,;]+@[^@\s<>?&#/:,;]+\.[^@\s<>?&#/:,;]+)?$")
    github: Link = ""


class Education(SiteForm):
    school: str = Field(min_length=1, max_length=120)
    degree: str = Field(default="", max_length=120)
    period: str = Field(default="", max_length=60)
    focus: str = Field(default="", max_length=500)


class Award(SiteForm):
    title: str = Field(min_length=1, max_length=120)
    result: str = Field(default="", max_length=120)
    year: str = Field(default="", max_length=32)
    tone: Literal["gold", "sage"] = "gold"
    emblem: Literal["trophy", "medal", "game"] | None = None
    certificate_image: Link = ""


class Skill(SiteForm):
    name: Name
    level: Literal["了解", "熟悉", "熟练", "深入"]


class SkillGroup(SiteForm):
    title: Name
    skills: list[Skill] = Field(default_factory=list, max_length=30)


class Experience(SiteForm):
    title: str = Field(min_length=1, max_length=120)
    role: str = Field(default="", max_length=80)
    period: str = Field(default="", max_length=60)
    stack: TechList = Field(default_factory=list)
    summary: str = Field(default="", max_length=1000)
    highlights: list[Description] = Field(default_factory=list, max_length=30)
    project_slug: WorkSlug | Literal[""] = ""
    demo_url: Link = ""
    source_url: Link = ""


class TimelineEntry(SiteForm):
    year: Tag
    event: str = Field(min_length=1, max_length=500)


class ResumeUpdate(SiteUpdate):
    name: Name
    headline: str = Field(default="", max_length=160)
    intro: str = Field(default="", max_length=2000)
    meta: ResumeMeta = Field(default_factory=ResumeMeta)
    pdf_url: Link = ""
    education: list[Education] = Field(default_factory=list, max_length=15)
    awards: list[Award] = Field(default_factory=list, max_length=40)
    skill_groups: list[SkillGroup] = Field(default_factory=list, max_length=20)
    experiences: list[Experience] = Field(default_factory=list, max_length=20)
    timeline: list[TimelineEntry] = Field(default_factory=list, max_length=40)
    sample: Literal[False] = False

    @field_validator("pdf_url")
    @classmethod
    def pdf_link(cls, value: str) -> str:
        if value and not _direct_file(value, ("/",), (".pdf",)):
            raise ValueError("简历请使用站内或 HTTPS 的 PDF 直链")
        return value

    @field_validator("sample", mode="before")
    @classmethod
    def live_only(cls, value):
        if value is not False:
            raise ValueError("在线简历的 sample 必须为 false")
        return value


class ResumeReset(SiteUpdate):
    reset: Literal[True]

    @field_validator("reset", mode="before")
    @classmethod
    def confirm_reset(cls, value):
        if value is not True:
            raise ValueError("恢复示例时请明确传入 reset=true")
        return value


class WorkScreenshot(SiteForm):
    src: RequiredLink
    alt: str = Field(default="", max_length=160)


class DemoCredentials(SiteForm):
    username: str = Field(min_length=1, max_length=100)
    password: Annotated[str, StringConstraints(strip_whitespace=False, min_length=1, max_length=128)] = Field(repr=False)


# JSON 没有元组，允许 [名称, 内容] 数组，但两个元素仍须分别通过严格字符串校验。
Highlight = Annotated[tuple[Name, Description], Field(strict=False)]


class Work(SiteForm):
    id: Annotated[str, StringConstraints(pattern=r"^w_[0-9a-f]{16}$")] | None = None
    slug: WorkSlug
    kind: Literal["ai", "skill", "fullstack", "backend", "game", "rust", "tool", "custom"]
    kind_label: str = Field(default="", max_length=20)
    name: Name
    subtitle: str = Field(default="", max_length=90)
    summary: str = Field(default="", max_length=1000)
    cover: RequiredLink
    screenshots: list[WorkScreenshot] = Field(default_factory=list, max_length=30)
    tags: TechList = Field(default_factory=list)
    frontend: TechList = Field(default_factory=list)
    backend: TechList = Field(default_factory=list)
    highlights: list[Highlight] = Field(default_factory=list, max_length=30)
    review: str = Field(default="", max_length=5000)
    version: str = Field(default="", max_length=40)
    engine: str = Field(default="", max_length=80)
    url: Link = ""
    source_url: Link = ""
    download: Link = ""
    video_url: Link = ""
    bilibili_bvid: Annotated[str, StringConstraints(
        strip_whitespace=False, max_length=32, pattern=r"^(?:BV[0-9A-Za-z]+)?$",
    )] = ""
    demo_credentials: DemoCredentials | None = None

    @field_validator("video_url")
    @classmethod
    def video_link(cls, value: str) -> str:
        if value and not _direct_file(value, ("/videos/", "/uploads/"), (".mp4", ".webm")):
            raise ValueError("视频请使用 /videos/、/uploads/ 或 HTTPS 下的 MP4、WebM 直链")
        return value

    @model_validator(mode="after")
    def category_label(self):
        if self.kind == "custom" and not self.kind_label:
            raise ValueError("请填写自定义作品分类名称")
        return self

    @property
    def title(self) -> str:
        if self.kind == "game" and self.subtitle and self.subtitle != self.name:
            return f"{self.name} · {self.subtitle}"
        return self.name


class WorksUpdate(SiteUpdate):
    items: list[Work] = Field(max_length=60)
    featured_slug: WorkSlug | Literal[""] = ""
    secondary_slug: WorkSlug | Literal[""] = ""
    hidden_static_slugs: list[WorkSlug] = Field(default_factory=list, max_length=60)

    @model_validator(mode="after")
    def unique_works(self):
        if len({item.slug for item in self.items}) != len(self.items):
            raise ValueError("作品 Slug 不能重复")
        ids = [item.id for item in self.items if item.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("作品 ID 不能重复")
        if self.featured_slug and self.featured_slug == self.secondary_slug:
            raise ValueError("主推作品与第二推荐位不能相同")
        self.hidden_static_slugs = list(dict.fromkeys(self.hidden_static_slugs))
        return self


class Asset(SiteForm):
    id: Slug
    name: Name
    category: Tag
    image: RequiredLink
    format: str = Field(default="", max_length=40)
    size: str = Field(default="", max_length=80)
    license: Literal["仅展示", "免费下载"]
    file: Link = ""


class AssetsUpdate(SiteUpdate):
    items: list[Asset] = Field(max_length=200)
    hidden_static_ids: list[Slug] = Field(default_factory=list, max_length=200)

    @model_validator(mode="after")
    def unique_assets(self):
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError("素材 ID 不能重复")
        self.hidden_static_ids = list(dict.fromkeys(self.hidden_static_ids))
        return self


class Column(SiteForm):
    name: Tag
    summary: str = Field(default="", max_length=120)
    cover: Link = ""
    theme: Literal["tea", "sage", "walnut", "amber", "indigo"] = "tea"
    pinned: bool = False
    order: int = Field(default=0, ge=0, le=1_000_000)


class ColumnsUpdate(SiteUpdate):
    items: list[Column] = Field(max_length=60)

    @field_validator("items")
    @classmethod
    def unique_names(cls, items: list[Column]) -> list[Column]:
        if len({column.name for column in items}) != len(items):
            raise ValueError("专栏名称不能重复")
        return items


_slug = TypeAdapter(Slug)
_work = TypeAdapter(WorkSlug)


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
        if self.kind == "work" and self.path.startswith("/works/view/?slug="):
            slug = unquote(self.path.removeprefix("/works/view/?slug="))
            self.path = "/works/view/?slug=" + quote(_work.validate_python(slug))
            return self
        prefix = {"blog": "/blog/", "work": "/works/"}.get(self.kind)
        if prefix and self.path.startswith(prefix):
            slug = unquote(self.path.removeprefix(prefix).removesuffix("/"))
            if (self.kind, slug) not in {("blog", "read"), ("work", "view")}:
                self.path = prefix + quote(_slug.validate_python(slug)) + "/"
                return self
        raise ValueError("请使用公开页面的站内路径")
