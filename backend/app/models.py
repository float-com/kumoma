import html
import re
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Slug = Annotated[str, StringConstraints(pattern=r"^[a-z0-9\p{Han}][a-z0-9\p{Han}_-]{0,95}$")]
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
    if url.scheme in {"https", "http"} and url.hostname and not url.username:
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
    tags: list[Tag] = Field(default_factory=list, max_length=18)
    style_preset: Preset = "paper"
    cover: str | None = Field(default=None, max_length=2048)
    series: str | None = Field(default=None, max_length=80)
    series_order: int | None = Field(default=None, ge=1, le=100000)
    related_projects: list[Slug] = Field(default_factory=list, max_length=40)
    status: Literal["draft", "published"] = "draft"
    migrated_from: str | None = Field(default=None, max_length=80)
    original_url: str | None = Field(default=None, max_length=2048)

    _links = field_validator("cover", "original_url")(safe_url)

    @field_validator("tags", "related_projects")
    @classmethod
    def deduplicate(cls, items: list[str]) -> list[str]:
        return list(dict.fromkeys(items))

    @model_validator(mode="after")
    def check_content(self):
        if self.status == "published" and not self.content_md.strip():
            raise ValueError("发布前请填写正文")
        return self


class Note(Form):
    content: str = Field(min_length=1, max_length=800)
    tag: Tag = "日常"
    mood: Tag = "晴朗"
    image: str | None = Field(default=None, max_length=2048)
    link: str | None = Field(default=None, max_length=2048)

    _links = field_validator("image", "link")(safe_url)


class Comment(Form):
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
