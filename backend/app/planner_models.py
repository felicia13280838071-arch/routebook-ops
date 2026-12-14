from datetime import date
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, model_validator

MAX_FILE_MB = 10
MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024
MAX_BASE64_LENGTH = 4 * ((MAX_FILE_BYTES + 2) // 3)
# Allow room for the JSON envelope, prompt, and conversation history.
MAX_PLANNER_REQUEST_BYTES = MAX_BASE64_LENGTH + 600_000
MAX_DOCUMENT_CHARS = 80_000

Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=400)]


class Attachment(BaseModel):
    name: Annotated[str, StringConstraints(min_length=1, max_length=255)]
    data: str = Field(min_length=1, max_length=MAX_BASE64_LENGTH)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(min_length=1, max_length=4_000)


class PlannerInput(BaseModel):
    prompt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=12_000)] = ""
    attachment: Attachment | None = None
    document: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_DOCUMENT_CHARS)] = ""
    web_search: bool = True
    history: list[Turn] = Field(default_factory=list, max_length=8)
    example: bool = False

    @model_validator(mode="after")
    def require_input(self):
        if self.document and self.attachment:
            raise ValueError("请只发送原始附件或编辑后的正文。")
        if not self.prompt and self.attachment is None and not self.document:
            raise ValueError("请输入需求或上传一份立项文档。")
        return self


class StopIntent(BaseModel):
    name: Short
    region: str = Field(default="", max_length=60)
    kind: Literal["poi", "area", "address"] = "poi"
    activity: str = Field(default="", max_length=160)
    stay_minutes: int | None = Field(default=None, ge=0, le=720)


class LineIntent(BaseModel):
    name: Short
    stops: list[StopIntent] = Field(min_length=2, max_length=8)
    mode: Literal["drive", "walk"] = "drive"
    depart_date: date | None = None
    depart_at: AwareDatetime | None = None
    avoid_highways: bool = False
    max_travel_minutes: int | None = Field(default=None, ge=1, le=2880)


class TripIntent(BaseModel):
    title: Short
    requirements: list[Note] = Field(default_factory=list, max_length=10)
    lines: list[LineIntent] = Field(default_factory=list, max_length=6)
    transfers: list[Note] = Field(default_factory=list, max_length=10)
    questions: list[Note] = Field(default_factory=list, max_length=3)
    verify: list[Note] = Field(default_factory=list, max_length=8)
    search_terms: list[Short] = Field(default_factory=list, max_length=3)
    open_ended: bool = False
    swap_network: Literal["nio", "all"] = "all"


class Decision(BaseModel):
    route: int = Field(ge=1, le=6)
    advice: Note
    source_ids: list[int] = Field(default_factory=list, max_length=8)


class DecisionSet(BaseModel):
    decisions: list[Decision] = Field(max_length=6)
