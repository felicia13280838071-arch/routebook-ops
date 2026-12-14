from datetime import date, datetime, timezone
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field, HttpUrl, StringConstraints, model_validator


Label = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
OptionalLabel = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]
Direction = Literal["去程", "返程", "双向", "待核实"]
VehicleClass = Literal["小客车", "运输货车", "全部车辆", "待核实"]


class TimeWindow(BaseModel):
    starts_at: AwareDatetime
    ends_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_order(self):
        if self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("结束时间必须晚于开始时间。")
        return self


class Place(BaseModel):
    id: Label
    name: Label
    address: str = Field(default="", max_length=300)
    adcode: str = Field(default="", pattern=r"^(\d{6})?$")
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)
    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)


class PlanInput(BaseModel):
    name: Label
    group: Label
    depart_at: AwareDatetime
    points: list[Place] = Field(min_length=2, max_length=8)
    avoid_highways: bool = False
    transfer: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def validate_distinct_points(self):
        if any((a.lng, a.lat) == (b.lng, b.lat) for a, b in zip(self.points, self.points[1:])):
            raise ValueError("相邻地点不能相同。")
        return self


class ReplanInput(PlanInput):
    version: int = Field(ge=1)
    reason: Description
    stays: list[Annotated[int, Field(ge=0, le=720)] | None] | None = Field(default=None, max_length=7)
    activities: list[Annotated[str, StringConstraints(max_length=160)]] | None = Field(default=None, max_length=7)


class FieldTask(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    owner: Label
    done: bool = False


class Quote(BaseModel):
    route_version: int = Field(ge=1)
    category: Literal["住宿", "门票", "交通"]
    product: Label
    date_of_use: date
    terms: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    source: Label
    source_url: HttpUrl | None = None
    checked_at: AwareDatetime
    expires_at: AwareDatetime | None = None
    total_fen: int = Field(ge=0, le=100_000_000_000, strict=True)
    availability: Literal["可订", "待确认", "售罄"]

    @model_validator(mode="after")
    def validate_quote(self):
        if self.source_url and (self.source_url.username or self.source_url.password):
            raise ValueError("请使用不含账号信息的公开来源链接。")
        if self.checked_at > datetime.now(timezone.utc):
            raise ValueError("核价时间不能晚于现在。")
        if self.expires_at and self.expires_at <= self.checked_at:
            raise ValueError("失效时间必须晚于核价时间。")
        return self


class FieldUpdate(BaseModel):
    version: int = Field(ge=1)
    revision: int = Field(ge=0)
    scenario: Literal["drive", "film", "visit", "custom"]
    tasks: list[FieldTask] = Field(max_length=60)
    quotes: list[Quote] = Field(max_length=60)


class IncidentInput(TimeWindow):
    type: Literal["road", "weather", "venue", "transport", "other"]
    title: Label
    description: Description
    source: Literal["官方公告", "现场核实", "第三方线索"]
    source_url: HttpUrl | None = None
    reported_at: AwareDatetime
    owner: Label
    target: OptionalLabel = ""
    route_id: OptionalLabel = ""
    direction: Direction = "待核实"
    vehicle_class: VehicleClass = "待核实"

    @model_validator(mode="after")
    def validate_target(self):
        if self.type == "road" and not self.target:
            raise ValueError("道路管制需要选择涉及的路段。")
        if self.type != "road" and not self.route_id:
            raise ValueError("请指定需要核实的路线或车组。")
        if self.source == "官方公告" and self.source_url is None:
            raise ValueError("官方公告需要填写原文链接。")
        return self


class EventUpdate(BaseModel):
    status: Literal["处理中", "已关闭"]
    note: Description


class ApplyAlternative(BaseModel):
    route_id: Label
    version: int = Field(ge=1)
    note: Description


class VehicleInput(BaseModel):
    name: Label
    model: Label
    stage: Literal["可用", "备用", "待检查"]
    route_id: OptionalLabel = ""


class VehicleIncident(BaseModel):
    vehicle_id: Label
    symptom: Description
    location: Label
    owner: Label
    occurred_at: AwareDatetime
    manual_id: OptionalLabel = ""
    matched_sections: list[Label] = Field(default_factory=list, max_length=4)


class AssignSpare(BaseModel):
    spare_id: Label
    route_id: Label
    version: int = Field(ge=1)
    note: Description


class ManualInput(BaseModel):
    title: Label
    model: Label
    edition: Label
    source_url: HttpUrl | None = None
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=20, max_length=180_000)]


class MonitoringInput(BaseModel):
    enabled: bool


class SceneryInput(BaseModel):
    name: Label
    caption: Description
    season: Label
    image: HttpUrl
    source: HttpUrl
    credit: Label
    version: int = Field(ge=1)

    @model_validator(mode="after")
    def validate_image_url(self):
        if self.image.scheme != "https" or self.image.username or self.image.password:
            raise ValueError("风景图片请使用公开 HTTPS 链接。")
        return self
