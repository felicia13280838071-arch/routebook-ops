import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import ValidationError

from starlette.concurrency import run_in_threadpool

from . import along, amap, book, brief_reader, manuals, monitoring, operations, planner, workspace
from .config import get_settings
from .planner_models import MAX_FILE_MB, MAX_PLANNER_REQUEST_BYTES, PlannerInput
from .schemas import (
    ApplyAlternative, AssignSpare, EventUpdate, FieldUpdate, IncidentInput, ManualInput,
    MonitoringInput, PlanInput, ReplanInput, SceneryInput, VehicleIncident, VehicleInput,
)


@asynccontextmanager
async def lifespan(_app):
    workspace.initialize()
    task = asyncio.create_task(monitoring.poll())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="Routebook Ops · 路书助手", version="1.0.0", lifespan=lifespan)


@app.middleware("http")
async def local_api(request: Request, call_next):
    # An unrelated web page must not be able to start a paid query or change local data.
    if request.url.path.startswith("/api/"):
        if request.headers.get("sec-fetch-site") == "cross-site" and request.headers.get("sec-fetch-mode") != "navigate":
            return JSONResponse({"detail": "请从本机路书页面访问。"}, status_code=403)
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"}:
                return JSONResponse({"detail": "请在同一站点提交。"}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "private, no-store")
        response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.get("/api/health")
def health():
    settings = get_settings()
    return {
        "status": "ok",
        "service": "routebook-backend",
        "configured": {
            "amap_web_service": bool(settings.amap_web_service_key.get_secret_value().strip()),
            "deepseek": bool(settings.deepseek_api_key.get_secret_value().strip()),
            "kimi": bool(settings.kimi_api_key.get_secret_value().strip()),
            "amap_js": bool(settings.amap_js_key.get_secret_value().strip() and settings.amap_js_security_code.get_secret_value().strip()),
        },
    }


@app.get("/api/planner/settings")
def planner_settings():
    settings = get_settings()
    return JSONResponse(
        {"example": planner.EXAMPLE if settings.routebook_demo_mode else None,
         "provider": "Kimi" if settings.kimi_api_key.get_secret_value().strip() else (
             "DeepSeek" if settings.deepseek_api_key.get_secret_value().strip() else None),
         "amap": bool(settings.amap_web_service_key.get_secret_value().strip())},
        headers={"Cache-Control": "no-store"},
    )


async def planner_input(request: Request) -> PlannerInput:
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_PLANNER_REQUEST_BYTES:
            raise HTTPException(413, f"请求过大，请选择 {MAX_FILE_MB} MB 以内的文档。")
        raw.extend(chunk)
    try:
        return PlannerInput.model_validate_json(bytes(raw))
    except ValidationError:
        raise HTTPException(422, f"请输入需求或上传有效的文档。附件上限为 {MAX_FILE_MB} MB。") from None


@app.post("/api/planner/preview")
async def preview_brief(request: Request):
    body = await planner_input(request)
    if not body.attachment:
        raise HTTPException(422, "请选择一份文档。")
    try:
        document = await run_in_threadpool(brief_reader.extract, body.attachment)
    except brief_reader.BriefError as error:
        raise HTTPException(422, str(error)) from None
    return JSONResponse({"document": document}, headers={"Cache-Control": "private, no-store"})


@app.post("/api/planner")
async def plan_from_brief(request: Request):
    body = await planner_input(request)
    return StreamingResponse(
        planner.events(body), media_type="application/x-ndjson",
        headers={"Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no"},
    )


def snapshot_response(state: dict, route_id: str, version: int | None) -> Response:
    route = workspace.get_route(state, route_id)
    plan = (operations.current(route) if version is None else
            next((item for item in route["versions"] if item["number"] == version), None))
    if state["demo"] or not plan or len(plan.get("shape") or []) < 2:
        raise HTTPException(404, "该版本暂无高德路线快照。")
    try:
        image, media_type = amap.static_snapshot(plan["shape"], plan.get("points") or [])
    except amap.AmapError as error:
        operations.amap_failure(error)
    return Response(
        image, media_type=media_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/api/planner/drafts/{draft_id}/routes/{route_id}/snapshot", response_class=Response)
def draft_snapshot(draft_id: str, route_id: str, version: int | None = Query(None, ge=1)):
    return snapshot_response(workspace.read_draft(draft_id), route_id, version)


@app.post("/api/planner/drafts/{draft_id}/routes/{route_id}/conditions")
def refresh_draft(draft_id: str, route_id: str):
    plan = operations.current(workspace.get_route(workspace.read_draft(draft_id), route_id))
    data = along.observe([plan])[0]
    workspace.update_draft_conditions(draft_id, route_id, data)
    return data


@app.post("/api/planner/drafts/{draft_id}/book")
def draft_book(draft_id: str):
    return book.package(workspace.read_draft(draft_id))


@app.post("/api/projects/{project_id}/book")
def project_book(project_id: str):
    return book.package(workspace.read(project_id))


@app.post("/api/planner/drafts/{draft_id}/save")
def save_planner_draft(draft_id: str):
    return workspace.view(workspace.save_draft(draft_id))


@app.get("/api/projects")
def projects():
    return JSONResponse(
        [{"id": project["id"], "name": project["name"], "region": project["region"],
          "demo": project["demo"]} for project in workspace.projects()],
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/projects/{project_id}")
def project(project_id: str):
    return JSONResponse(
        workspace.view(workspace.read(project_id)), headers={"Cache-Control": "no-store"},
    )


@app.get("/api/projects/{project_id}/routes/{route_id}/snapshot", response_class=Response)
def project_snapshot(project_id: str, route_id: str, version: int | None = Query(None, ge=1)):
    return snapshot_response(workspace.read(project_id), route_id, version)


@app.get("/api/places")
def places(q: str = Query(min_length=1, max_length=80), region: str = Query("", max_length=30)):
    try:
        return amap.search_places(q.strip(), region.strip())
    except amap.AmapError as error:
        operations.amap_failure(error)


@app.post("/api/projects")
def plan_new(body: PlanInput):
    return operations.create_plan(body)


@app.put("/api/projects/{project_id}/routes/{route_id}")
def plan_update(project_id: str, route_id: str, body: ReplanInput):
    return operations.replace_plan(project_id, route_id, body)


@app.put("/api/projects/{project_id}/routes/{route_id}/field")
def update_field(project_id: str, route_id: str, body: FieldUpdate):
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, route_id)
        operations.check_revision(route, body.version)
        previous = route.get("field", {})
        if body.revision != previous.get("revision", 0):
            raise HTTPException(409, "执行单已在别处更新，请刷新后再操作。")
        if any(item.route_version > body.version for item in body.quotes):
            raise HTTPException(422, "报价引用了不存在的路书版本。")
        route["field"] = {
            **body.model_dump(mode="json", exclude={"version"}),
            "revision": body.revision + 1, "updated_at": amap.timestamp(),
        }
    return workspace.view(state)


@app.post("/api/projects/{project_id}/routes/{route_id}/scenery")
def add_scenery(project_id: str, route_id: str, body: SceneryInput):
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, route_id)
        operations.check_revision(route, body.version)
        operations.current(route)["scenery"].append(body.model_dump(mode="json", exclude={"version"}))
    return workspace.view(state)


@app.post("/api/projects/{project_id}/events")
def add_event(project_id: str, body: IncidentInput):
    return operations.add_incident(project_id, body)


@app.post("/api/projects/{project_id}/replay")
def demo_notice(project_id: str):
    return operations.replay(project_id)


@app.patch("/api/projects/{project_id}/events/{event_id}")
def resolve_event(project_id: str, event_id: str, body: EventUpdate):
    return operations.update_event(project_id, event_id, body)


@app.post("/api/projects/{project_id}/events/{event_id}/alternative")
def use_alternative(project_id: str, event_id: str, body: ApplyAlternative):
    return operations.apply_alternative(project_id, event_id, body)


@app.post("/api/projects/{project_id}/events/{event_id}/spare")
def use_spare(project_id: str, event_id: str, body: AssignSpare):
    return operations.replace_vehicle(project_id, event_id, body)


@app.post("/api/projects/{project_id}/vehicles")
def add_vehicle(project_id: str, body: VehicleInput):
    return operations.add_vehicle(project_id, body)


@app.post("/api/projects/{project_id}/vehicle-incidents")
def vehicle_incident(project_id: str, body: VehicleIncident):
    return operations.add_vehicle_incident(project_id, body)


@app.post("/api/projects/{project_id}/manuals")
def add_manual(project_id: str, body: ManualInput):
    return manuals.add(project_id, body)


@app.get("/api/projects/{project_id}/manuals/{manual_id}/lookup")
def lookup_manual(project_id: str, manual_id: str, q: str = Query(min_length=2, max_length=200)):
    return manuals.lookup(workspace.read(project_id), manual_id, q)


@app.put("/api/projects/{project_id}/monitor")
def set_monitor(project_id: str, body: MonitoringInput):
    return monitoring.toggle(project_id, body.enabled)


@app.post("/api/projects/{project_id}/scan")
def scan(project_id: str):
    return monitoring.scan(project_id)
