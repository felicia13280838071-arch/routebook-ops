from copy import deepcopy
from datetime import datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException

from . import along, amap, manuals, workspace
from .itinerary import geo_legs, route_revision
from .planner_models import LineIntent, StopIntent
from .schemas import (
    ApplyAlternative, AssignSpare, EventUpdate, IncidentInput, PlanInput,
    ReplanInput, VehicleIncident, VehicleInput,
)


def uid() -> str:
    return uuid4().hex


def current(route: dict) -> dict:
    return route["versions"][-1]


def dated(value: str) -> datetime:
    return datetime.fromisoformat(value)


def amap_failure(error: amap.AmapError):
    status = 503 if "AMAP_WEB_SERVICE_KEY" in str(error) else 502
    raise HTTPException(status, str(error)) from None


def calculate_plan(body: PlanInput) -> dict:
    points = [point.model_dump() for point in body.points]
    try:
        result = amap.driving(points, body.avoid_highways)
    except amap.AmapError as error:
        amap_failure(error)
    if not result["distance_m"] or not result["duration_s"] or len(result["shape"]) < 2:
        raise HTTPException(502, "高德缺少里程、耗时或道路坐标，暂时无法保存路线。")
    depart = body.depart_at.astimezone(amap.CHINA_TIME)
    arrive = depart + timedelta(seconds=result["duration_s"])
    names = [point["name"] for point in points]
    return {
        "number": 1,
        "title": f"{names[0]} → {names[-1]}",
        "window": f"{depart:%Y-%m-%d %H:%M} 出发",
        "destination": names[-1],
        "created_at": result["queried_at"],
        "reason": "高德驾车算路",
        "distance_m": result["distance_m"],
        "duration_s": result["duration_s"],
        "tolls": result["tolls"],
        "shape": result["shape"],
        "waypoints": names,
        "points": points,
        "avoid_highways": body.avoid_highways,
        "transfer": body.transfer.strip(),
        "segments": [{
            "kind": "试驾",
            "name": f"{names[0]} → {names[-1]}",
            "detail": "按所选途经点规划，小客车预计驾驶时间。",
            "starts_at": depart.isoformat(timespec="seconds"),
            "ends_at": arrive.isoformat(timespec="seconds"),
            "roads": result["roads"],
            "direction": "去程",
            "vehicle_class": "小客车",
        }],
        "scenery": [],
        "data_source": "高德路径规划 · GCJ-02",
    }


def create_plan(body: PlanInput) -> dict:
    plan = calculate_plan(body)
    plan["conditions"] = along.observe([plan])[0]
    state = project_state(
        body.name, body.points[-1].address or body.points[-1].name,
        [project_route("A线", body.group, plan)],
    )
    workspace.create(state)
    return workspace.view(state)


def project_route(label: str, group: str, plan: dict) -> dict:
    return {
        "id": uid(), "label": label, "group": group, "vehicle_id": None,
        "versions": [plan], "alternative": None,
    }


def project_state(name: str, region: str, routes: list[dict]) -> dict:
    return {
        "id": uid(),
        "name": name,
        "region": region,
        "demo": False,
        "routes": routes,
        "vehicles": [], "events": [], "manuals": [],
        "monitor": {"enabled": False, "last_scan_at": None, "next_at": None, "observations": []},
    }


def replace_plan(project_id: str, route_id: str, body: ReplanInput):
    before = workspace.read(project_id)
    if before["demo"]:
        raise HTTPException(422, "请在正式项目中保存真实路线。")
    original = workspace.get_route(before, route_id)
    check_revision(original, body.version)
    mode = current(original).get("travel_mode", "drive")
    if mode == "walk" and body.avoid_highways:
        raise HTTPException(422, "步行路线无需设置避开高速。")
    count = len(body.points) - 1
    if any(items is not None and len(items) != count for items in (body.stays, body.activities)):
        raise HTTPException(422, "停留时间和活动需与每个到达点对应。")
    stops = [StopIntent(name=p.name[:80]) for p in body.points]
    for index, stop in enumerate(stops[1:]):
        stop.activity = body.activities[index] if body.activities else ""
        stop.stay_minutes = body.stays[index] if body.stays else None
    line = LineIntent(name=original["group"][:80], stops=stops, mode=mode,
                      depart_at=body.depart_at, avoid_highways=body.avoid_highways)
    places = [p.model_dump() for p in body.points]
    try:
        plan = route_revision(line, places, geo_legs(line, places))
    except amap.AmapError as error:
        amap_failure(error)
    plan["transfer"] = body.transfer.strip()
    plan["swap_network"] = current(original).get("swap_network", "all")
    plan["conditions"] = along.observe([plan])[0]
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, route_id)
        check_revision(route, body.version)
        if plan["points"] == current(route)["points"]:
            plan["scenery"] = current(route)["scenery"]
        plan.update(number=body.version + 1, reason=body.reason)
        route["versions"].append(plan)
        reopen_tasks(route)
        for event in state["events"]:
            if event["status"] != "已关闭":
                event["affected"] = affected_routes(state, event)
    return workspace.view(state)


def check_revision(route: dict, expected: int):
    if current(route)["number"] != expected:
        raise HTTPException(409, "路书已有新版本，请刷新后确认。")


def reopen_tasks(route: dict):
    board = route.get("field")
    if board:
        for task in board["tasks"]:
            task["done"] = False
        board["revision"] += 1
        board["updated_at"] = amap.timestamp()


def overlap(record: dict, segment: dict) -> bool:
    if not segment.get("starts_at") or not segment.get("ends_at"):
        return False
    return (
        dated(record["starts_at"]) < dated(segment["ends_at"])
        and (not record.get("ends_at") or dated(segment["starts_at"]) < dated(record["ends_at"]))
    )


def affected_routes(state: dict, event: dict) -> list[dict]:
    hits = []
    for route in state["routes"]:
        if event["type"] == "vehicle":
            if route["vehicle_id"] == event["vehicle_id"]:
                hits.append({"route_id": route["id"], "segment": route["group"], "possible": False})
            continue
        if event.get("route_id") and route["id"] != event["route_id"]:
            continue
        plan = current(route)
        if event.get("plan_version") and event["plan_version"] != plan["number"]:
            continue
        if event["type"] == "transport" and not any(
            leg["kind"] in {"抵达", "车辆运输", "返程"} for leg in plan["segments"]
        ):
            hits.append({"route_id": route["id"], "segment": "转场时间待核实", "possible": True})
            continue
        for segment in plan["segments"]:
            unknown_time = not segment.get("starts_at") or not segment.get("ends_at")
            if unknown_time and plan.get("depart_date") and event.get("ends_at"):
                # An unconfirmed dwell time can shift a later leg into the next day.
                midnight = datetime.fromisoformat(plan["depart_date"]).replace(tzinfo=amap.CHINA_TIME)
                if dated(event["ends_at"]) <= midnight:
                    continue
            if not unknown_time and not overlap(event, segment):
                continue
            if event["type"] == "transport" and segment["kind"] not in {"抵达", "车辆运输", "返程"}:
                continue
            possible = unknown_time or event["source"] in {"第三方线索", "高德行政区预报"}
            if event["type"] == "road":
                direction = event["direction"]
                vehicle_class = event["vehicle_class"]
                if event["target"] not in segment.get("roads", []):
                    continue
                if direction not in ("双向", "待核实", segment.get("direction")):
                    continue
                if vehicle_class not in ("全部车辆", "待核实", segment.get("vehicle_class")):
                    continue
                possible |= direction == "待核实" or vehicle_class == "待核实"
            hits.append({"route_id": route["id"], "segment": segment["name"], "possible": possible})
            break
    return hits


def incident_record(state: dict, body: dict) -> dict:
    event = {
        "id": uid(), "status": "待处理", "history": [], "mitigated": [],
        "created_at": amap.timestamp(), **body,
    }
    event["affected"] = affected_routes(state, event)
    state["events"].insert(0, event)
    return event


def add_incident(project_id: str, body: IncidentInput):
    with workspace.change(project_id) as state:
        if body.route_id:
            workspace.get_route(state, body.route_id)
        if body.type == "road":
            roads = {road for route in state["routes"] for segment in current(route)["segments"]
                     for road in segment.get("roads", [])}
            if body.target not in roads:
                raise HTTPException(422, "请选择当前路书中已有的路段。")
        incident_record(state, body.model_dump(mode="json"))
    return workspace.view(state)


def replay(project_id: str):
    with workspace.change(project_id) as state:
        if project_id != "ili" or not state["demo"]:
            raise HTTPException(422, "封路演练用于伊犁冰雪季项目。")
        if not any(event.get("scenario") == "guozigou" for event in state["events"]):
            incident_record(state, {
                "scenario": "guozigou", "type": "road", "title": "果子沟段降雪临时管制",
                "description": "模拟通告：G30 果子沟段因持续降雪实施双向临时管制，覆盖演练车队计划通过的时段。预计解除时间待核实。",
                "target": "G30 果子沟段", "direction": "双向", "vehicle_class": "全部车辆",
                "source": "演练通告", "source_url": None, "owner": "车队负责人",
                "reported_at": "2026-12-06T07:20:00+08:00",
                "starts_at": "2026-12-06T07:30:00+08:00", "ends_at": "2026-12-06T14:00:00+08:00",
            })
    return workspace.view(state)


def get_event(state: dict, event_id: str) -> dict:
    for event in state["events"]:
        if event["id"] == event_id:
            return event
    raise HTTPException(404, "当前项目没有这条事件。")


def record_action(event: dict, status: str, note: str):
    if event["status"] == "已关闭":
        raise HTTPException(409, "此事件已关闭。")
    event["status"] = status
    event["history"].insert(0, {"at": amap.timestamp(), "status": status, "note": note})


def update_event(project_id: str, event_id: str, body: EventUpdate):
    with workspace.change(project_id) as state:
        record_action(get_event(state, event_id), body.status, body.note)
    return workspace.view(state)


def apply_alternative(project_id: str, event_id: str, body: ApplyAlternative):
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, body.route_id)
        check_revision(route, body.version)
        event = get_event(state, event_id)
        old = current(route)
        backup = route["alternative"]
        if not backup or event["type"] != "road" or not any(
            hit["route_id"] == route["id"] for hit in affected_routes(state, event)
        ):
            raise HTTPException(409, "当前事件没有可应用的预设备选。")
        changed = deepcopy(old)
        locked = [segment for segment in old["segments"] if segment.get("locked")]
        changed.update(
            number=body.version + 1, title=f"伊宁 → {backup['destination']}",
            destination=backup["destination"], waypoints=backup["waypoints"],
            segments=sorted(locked + backup["segments"], key=lambda leg: leg["starts_at"]),
            created_at=amap.timestamp(), reason=f"{event['title']} · {body.note}",
            scenery=[], shape=[], distance_m=None, duration_s=None,
        )
        route["versions"].append(changed)
        reopen_tasks(route)
        route["alternative"] = None
        event["mitigated"].append(route["id"])
        record_action(event, "处理中", f"{route['label']}启用备选，保留已锁定安排。{body.note}")
    return workspace.view(state)


def get_vehicle(state: dict, vehicle_id: str) -> dict:
    for vehicle in state["vehicles"]:
        if vehicle["id"] == vehicle_id:
            return vehicle
    raise HTTPException(404, "当前项目没有这辆车。")


def add_vehicle(project_id: str, body: VehicleInput):
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, body.route_id) if body.route_id else None
        if route and (route["vehicle_id"] or body.stage != "可用"):
            raise HTTPException(409, "只有未安排车辆的路线可以绑定可用车辆。")
        vehicle_id = uid()
        state["vehicles"].append({
            "id": vehicle_id, "name": body.name, "model": body.model, "stage": body.stage,
        })
        if route:
            route["vehicle_id"] = vehicle_id
    return workspace.view(state)


def add_vehicle_incident(project_id: str, body: VehicleIncident):
    with workspace.change(project_id) as state:
        vehicle = get_vehicle(state, body.vehicle_id)
        evidence = []
        if body.manual_id:
            manual = manuals.select(state, body.manual_id)
            if manual["model"] != vehicle["model"]:
                raise HTTPException(422, "所选手册与车辆型号标签不一致。")
            for section in manual["sections"]:
                if section["title"] in body.matched_sections:
                    reference = f"{manual['title']} · {manual['edition']} · {section['title']} {section['reference']}"
                    if reference not in evidence:
                        evidence.append(reference)
                if len(evidence) == 4:
                    break
        record = {
            "type": "vehicle", "title": f"{vehicle['name']} 出现异常",
            "description": body.symptom, "location": body.location, "vehicle_id": vehicle["id"],
            "owner": body.owner, "source": "现场报告", "reported_at": body.occurred_at.isoformat(),
            "evidence": evidence,
        }
        vehicle["stage"] = "待售后确认"
        incident_record(state, record)
    return workspace.view(state)


def replace_vehicle(project_id: str, event_id: str, body: AssignSpare):
    with workspace.change(project_id) as state:
        route = workspace.get_route(state, body.route_id)
        check_revision(route, body.version)
        event = get_event(state, event_id)
        if event["type"] != "vehicle" or event["vehicle_id"] != route["vehicle_id"]:
            raise HTTPException(409, "该故障车辆已不在此路线，或事件不是车辆故障。")
        spare = get_vehicle(state, body.spare_id)
        original = get_vehicle(state, event["vehicle_id"])
        if spare["stage"] != "备用" or any(line["vehicle_id"] == spare["id"] for line in state["routes"]):
            raise HTTPException(409, "这辆备用车已经不可分配。")
        if spare["model"] != original["model"]:
            raise HTTPException(422, "当前只支持替换为同车型的备用车。")
        route["vehicle_id"] = spare["id"]
        spare["stage"] = "已调入"
        route["versions"].append({
            **deepcopy(current(route)), "number": body.version + 1, "created_at": amap.timestamp(),
            "reason": f"用车由 {original['name']} 调整为 {spare['name']} · {body.note}",
        })
        reopen_tasks(route)
        event["mitigated"].append(route["id"])
        record_action(event, "处理中", f"{route['label']}已调入 {spare['name']}，原车待售后复核。{body.note}")
    return workspace.view(state)
