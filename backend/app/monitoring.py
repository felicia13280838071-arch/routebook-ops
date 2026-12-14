"""Opt-in local polling of Amap forecasts and recalculated route traffic."""

import asyncio
import logging
from datetime import datetime, time, timedelta
from threading import Lock

from fastapi import HTTPException

from . import amap, workspace
from .config import get_settings
from .operations import current, dated, incident_record

INTERVAL = timedelta(minutes=15)
scan_lock = Lock()
logger = logging.getLogger(__name__)


def fingerprint(state):
    return [(route["id"], current(route)["number"]) for route in state["routes"]]


def check_config():
    if not get_settings().amap_web_service_key.get_secret_value().strip():
        raise HTTPException(503, "配置高德 Web 服务 Key 后即可查询。")


def has_future_window(state: dict, now: datetime) -> bool:
    for route in state["routes"]:
        plan = current(route)
        ends = [leg.get("ends_at") for leg in plan["segments"]]
        if any(end and dated(end) > now for end in ends):
            return True
        if not all(ends) and plan.get("depart_date") and plan["depart_date"] >= now.date().isoformat():
            return True
    return False


def toggle(project_id: str, enabled: bool):
    with workspace.change(project_id) as state:
        if state["demo"]:
            raise HTTPException(422, "演练项目提供固定快照。可在正式项目开启定时监测。")
        if enabled:
            check_config()
            if not has_future_window(state, dated(amap.timestamp())):
                raise HTTPException(422, "请先确认有效的出发日期，或使用立即查询。")
        state["monitor"]["enabled"] = enabled
        state["monitor"]["next_at"] = amap.timestamp() if enabled else None
    return workspace.view(state)


def forecast_rows(plan: dict, forecasts: dict) -> list[dict]:
    rows = []
    for point in plan["points"]:
        code = point["adcode"]
        if code not in forecasts:
            try:
                forecasts[code] = amap.weather(code)
            except amap.AmapError as error:
                forecasts[code] = {"error": str(error), "area": "", "days": [], "reported_at": ""}
        rows.append({"location": point["name"], **forecasts[code]})
    return rows


def traffic_row(plan: dict) -> str:
    if plan.get("travel_mode") == "walk":
        return "步行线路可查沿途天气，通行情况请向场地方核实。"
    points = plan["points"]
    point_groups = list(zip(points, points[1:])) if plan.get("travel_mode") == "drive" else [points]
    results = []
    errors = []
    for group in point_groups:
        try:
            results.append(amap.driving(list(group), plan["avoid_highways"]))
        except amap.AmapError as error:
            errors.append(str(error))
    if not results and errors:
        return errors[0]
    if not any(result["traffic_coverage"] for result in results):
        return "高德复算未返回有效路况，已保存路段的通行情况待核实。"
    known_roads = {road for segment in plan["segments"] for road in segment.get("roads", [])}
    lines = list(dict.fromkeys(
        f"{row['road']}（{row['status']}）"
        for result in results for row in result["slow"] if row["road"] in known_roads
    ))
    missing = len(point_groups) - sum(bool(result["traffic_coverage"]) for result in results)
    notice = f"有 {missing} 段未取得路况。 " if missing else ""
    if lines:
        return notice + f"复算路径上发现同名道路异常：{'、'.join(lines[:5])}。具体路段和方向待核实。"
    return notice + "复算结果有路况数据。已保存路段的封闭、放行和景区准入待核实。"


def weather_events(state: dict, route: dict, rows: list[dict], checked_at: datetime):
    plan = current(route)
    start = plan["segments"][0].get("starts_at")
    if start:
        depart = dated(start).astimezone(amap.CHINA_TIME)
        if depart <= checked_at:
            return
        date = depart.date().isoformat()
    else:
        date = plan.get("depart_date")
    if not date or date < checked_at.date().isoformat():
        return
    items = []
    sources = []
    for row in rows:
        try:
            reported = dated(row["reported_at"])
            if reported.tzinfo is None:
                reported = reported.replace(tzinfo=amap.CHINA_TIME)
        except (TypeError, ValueError):
            continue
        if not timedelta(0) <= checked_at - reported <= timedelta(hours=24):
            continue
        for day in row["days"]:
            conditions = f"{day['day']} / {day['night']}"
            if day["date"] == date and any(risk in conditions for risk in ("雪", "冻雨", "雾", "暴雨", "雷")):
                items.append(f"{row['location']}（{row['area']}）{conditions}")
                sources.append(reported)
    if not items:
        return
    marker = f"weather:{route['id']}:{plan['number']}:{date}"
    description = f"{date} 出发日的行政区天气线索：{'、'.join(items)}。需核实具体路段路况和到达时段。"
    existing = next((event for event in state["events"] if event.get("marker") == marker), None)
    if existing:
        if existing["status"] != "已关闭":
            existing.update(description=description, reported_at=max(sources).isoformat())
        return
    midnight = datetime.combine(datetime.fromisoformat(date).date(), time(), tzinfo=amap.CHINA_TIME)
    incident_record(state, {
        "marker": marker, "type": "weather", "title": "计划日天气需复核",
        "description": description, "source": "高德行政区预报", "source_url": amap.WEATHER_DOC,
        "reported_at": max(sources).isoformat(),
        "starts_at": midnight.isoformat(), "ends_at": (midnight + timedelta(days=1)).isoformat(),
        "owner": "待分派", "route_id": route["id"], "plan_version": plan["number"],
    })


def scan(project_id: str, scheduled: bool = False):
    if not scan_lock.acquire(blocking=False):
        if scheduled:
            return None
        raise HTTPException(409, "已有监测查询在执行，请稍后重试。")
    try:
        snap = workspace.read(project_id)
        if snap["demo"]:
            return workspace.view(snap)
        now = dated(amap.timestamp())
        watch = snap["monitor"]
        if scheduled:
            if not watch["enabled"] or not watch["next_at"] or dated(watch["next_at"]) > now:
                return None
            if not has_future_window(snap, now):
                return toggle(project_id, False)
        check_config()
        forecasts = {}
        observations = []
        for route in snap["routes"]:
            plan = current(route)
            observations.append({
                "route_id": route["id"], "number": plan["number"],
                "forecasts": forecast_rows(plan, forecasts), "traffic": traffic_row(plan),
            })
        done_time = dated(amap.timestamp())
        with workspace.change(project_id) as state:
            if fingerprint(state) != fingerprint(snap):
                raise HTTPException(409, "路线已更新，请用当前版本重新查询。")
            for route, observation in zip(state["routes"], observations):
                weather_events(state, route, observation["forecasts"], done_time)
            monitor = state["monitor"]
            monitor["observations"] = observations
            monitor["last_scan_at"] = done_time.isoformat()
            monitor["next_at"] = (
                (done_time + INTERVAL).isoformat() if monitor["enabled"] else None
            )
        return workspace.view(state)
    finally:
        scan_lock.release()


def poll_due():
    for state in workspace.projects():
        if state["monitor"]["enabled"]:
            try:
                scan(state["id"], scheduled=True)
            except HTTPException:
                # Retry only after a full interval on a configuration or query error.
                with workspace.change(state["id"]) as latest:
                    if latest["monitor"]["enabled"]:
                        retry_at = dated(amap.timestamp()) + INTERVAL
                        latest["monitor"]["next_at"] = retry_at.isoformat()
                logger.warning("Scheduled route observation could not be saved.")


async def poll():
    while True:
        await asyncio.sleep(25)
        try:
            await asyncio.to_thread(poll_due)
        except Exception as error:
            # Don't terminate scheduling for every project on a transient DB or upstream failure.
            logger.warning("Observation cycle interrupted (%s).", type(error).__name__)
