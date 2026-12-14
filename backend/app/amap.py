"""Server-side access to the Amap Web Service APIs."""

import json
import re
from datetime import datetime
from heapq import heappop, heappush
from http.client import HTTPException
from os import environ
from pathlib import Path
from ssl import create_default_context, get_default_verify_paths
from time import sleep
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import HTTPSHandler, HTTPRedirectHandler, build_opener
from zoneinfo import ZoneInfo

from .config import get_settings

AMAP_URL = "https://restapi.amap.com"
ROUTE_DOC = "https://lbs.amap.com/api/webservice/guide/api/newroute"
WEATHER_DOC = "https://lbs.amap.com/api/webservice/guide/api/weatherinfo"
CHINA_TIME = ZoneInfo("Asia/Shanghai")


def timestamp() -> str:
    return datetime.now(CHINA_TIME).isoformat(timespec="seconds")


class AmapError(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def https_opener():
    certificates = get_default_verify_paths()
    system_bundle = Path("/etc/ssl/cert.pem")
    # Some Python installations on macOS have no default CA path.
    if not any((
        certificates.cafile, certificates.capath,
        environ.get(certificates.openssl_cafile_env), environ.get(certificates.openssl_capath_env),
    )) and system_bundle.is_file():
        context = create_default_context(cafile=str(system_bundle))
        return build_opener(NoRedirect(), HTTPSHandler(context=context))
    return build_opener(NoRedirect())


def open_amap(path: str, params: dict):
    key = get_settings().amap_web_service_key.get_secret_value().strip()
    if not key:
        raise AmapError("请在项目根目录的 .env 配置 AMAP_WEB_SERVICE_KEY 并重启后端。")
    # Keep the URL server-side because the API accepts the key as a query parameter.
    query = urlencode({**params, "key": key})
    return https_opener().open(f"{AMAP_URL}{path}?{query}", timeout=9)


def request(path: str, params: dict, *, retry=True) -> dict:
    try:
        with open_amap(path, {**params, "output": "JSON"}) as response:
            payload = json.loads(response.read(8_000_000))
    except (URLError, OSError, ValueError, HTTPException):
        raise AmapError("暂时无法获取高德数据，请检查连接后重试。") from None
    if isinstance(payload, dict) and str(payload.get("infocode")) in {"10015", "10019", "10020", "10021"}:
        if retry:
            sleep(1.25)
            return request(path, params, retry=False)
        raise AmapError("高德暂时限制了查询频率，请稍后刷新。")
    return require_success(payload)


def require_success(payload) -> dict:
    if not isinstance(payload, dict):
        raise AmapError("高德返回了无法识别的数据。")
    if str(payload.get("status")) != "1":
        code = str(payload.get("infocode", ""))
        suffix = f"（{code}）" if re.fullmatch(r"\d{5,8}", code) else ""
        raise AmapError(f"高德拒绝了请求{suffix}，请检查 Key 类型、权限和配额。")
    return payload


def coordinate(value) -> list[float] | None:
    if not isinstance(value, str):
        return None
    try:
        lng, lat = map(float, value.split(","))
    except ValueError:
        return None
    if -180 <= lng <= 180 and -90 <= lat <= 90:
        return [lng, lat]
    return None


def string(value) -> str:
    return value if isinstance(value, str) else ""


def number(value) -> float | None:
    try:
        numeric = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return numeric if 0 <= numeric < 100_000_000 else None


def search_places(keywords: str, region: str) -> list[dict]:
    params = {"keywords": keywords, "page_size": 6}
    if region:
        params["region"] = region
        params["city_limit"] = "true"
    return place_rows(request("/v5/place/text", params))


def swap_stations(lng: float, lat: float, radius: int, nio: bool) -> list[dict]:
    places = place_rows(request("/v5/place/around", {
        "keywords": "蔚来换电站" if nio else "换电站", "location": f"{lng:.6f},{lat:.6f}",
        "radius": radius, "page_size": 25,
    }))
    matches = []
    for item in places:
        name = item["name"]
        is_nio = "蔚来" in name or "NIO" in name.upper()
        if nio and not is_nio:
            continue
        if ("换电站" in name or (is_nio and "换电" in name)) and not re.search(
            r"电动自行车|电瓶车|两轮|电摩|换电柜|换电站.*(停车场|出入口|卫生间)$", name
        ):
            matches.append({**item, "nio": is_nio})
    return matches


def place_rows(payload: dict) -> list[dict]:
    places = []
    for poi in payload.get("pois") or []:
        if not isinstance(poi, dict):
            continue
        point = coordinate(poi.get("location"))
        if point is None or not string(poi.get("id")) or not string(poi.get("name")):
            continue
        places.append({
            "id": poi["id"],
            "name": poi["name"],
            "address": " ".join(filter(None, map(string, [
                poi.get("cityname"), poi.get("adname"), poi.get("address"),
            ]))),
            "adcode": string(poi.get("adcode")),
            "lng": point[0],
            "lat": point[1],
        })
    return places


def geocode(address: str, region: str) -> list[dict]:
    params = {"address": address}
    if region:
        params["city"] = region
    places = []
    for row in request("/v3/geocode/geo", params).get("geocodes") or []:
        point = coordinate(row.get("location"))
        formatted = string(row.get("formatted_address"))
        if point is not None and formatted:
            places.append({
                "id": f"geocode:{point[0]},{point[1]}", "name": address, "address": formatted,
                "adcode": string(row.get("adcode")), "lng": point[0], "lat": point[1],
                "level": string(row.get("level")),
            })
    return places


def coords(place: dict) -> str:
    return f"{place['lng']:.6f},{place['lat']:.6f}"


def driving(points: list[dict], avoid_highways: bool) -> dict:
    params = {
        "origin": coords(points[0]),
        "destination": coords(points[-1]),
        "strategy": 35 if avoid_highways else 32,
        "show_fields": "cost,polyline,tmcs",
    }
    for field, point in (("origin_id", points[0]), ("destination_id", points[-1])):
        if point["id"] and not point["id"].startswith("geocode:"):
            params[field] = point["id"]
    if len(points) > 2:
        params["waypoints"] = ";".join(coords(point) for point in points[1:-1])
    return route_result(request("/v5/direction/driving", params))


def walking(start: dict, end: dict) -> dict:
    return route_result(request("/v5/direction/walking", {
        "origin": coords(start), "destination": coords(end), "show_fields": "cost,polyline",
    }))


def route_result(payload: dict) -> dict:
    paths = (payload.get("route") or {}).get("paths") or []
    if not paths:
        raise AmapError("高德未返回可查询的路线，请核实地点或交通方式。")
    path = paths[0]
    cost = path.get("cost") or {}
    steps = path.get("steps") or []
    shape = []
    roads = []
    slow = []
    observed_groups = 0
    for step in steps:
        road = string(step.get("road_name"))
        if road and road not in roads:
            roads.append(road)
        for raw_point in string(step.get("polyline")).split(";"):
            point = coordinate(raw_point)
            if point is not None and (not shape or point != shape[-1]):
                shape.append(point)
        for tmc in step.get("tmcs") or []:
            status = string(tmc.get("tmc_status"))
            if status not in {"畅通", "缓行", "拥堵", "严重拥堵"}:
                continue
            observed_groups += 1
            if status != "畅通":
                slow.append({"road": road or "未命名道路", "status": status})
    return {
        "distance_m": number(path.get("distance")),
        "duration_s": number(cost.get("duration") or path.get("duration")),
        "tolls": number(cost.get("tolls")),
        "shape": shape,
        "roads": roads,
        "traffic_coverage": observed_groups,
        "slow": list({(row["road"], row["status"]): row for row in slow}.values()),
        "queried_at": timestamp(),
    }


def snapshot_shape(shape: list[list[float]], limit: int = 96) -> list[list[float]]:
    """Keep the largest bends and both endpoints within the static map URL budget."""
    if len(shape) <= limit:
        return shape
    candidates = []

    def add_interval(first: int, last: int):
        if last - first < 2:
            return
        x, y = shape[first]
        dx, dy = shape[last][0] - x, shape[last][1] - y
        length_squared = dx * dx + dy * dy

        def deviation(index: int) -> float:
            px, py = shape[index][0] - x, shape[index][1] - y
            if not length_squared:
                return px * px + py * py
            along = max(0.0, min(1.0, (px * dx + py * dy) / length_squared))
            return (px - along * dx) ** 2 + (py - along * dy) ** 2

        pivot = max(range(first + 1, last), key=deviation)
        heappush(candidates, (-deviation(pivot), first, pivot, last))

    kept = {0, len(shape) - 1}
    add_interval(0, len(shape) - 1)
    while candidates and len(kept) < limit:
        error, first, pivot, last = heappop(candidates)
        if not error:
            break
        kept.add(pivot)
        add_interval(first, pivot)
        add_interval(pivot, last)
    return [shape[index] for index in sorted(kept)]


def static_snapshot(shape: list[list[float]], points: list[dict], *, tracks=None) -> tuple[bytes, str]:
    if len(shape) < 2:
        raise AmapError("该路线缺少可用的地图轨迹。")
    tracks = tracks or [shape]
    # Separate paths prevent spurious straight lines across overnight transfers.
    paths = "|".join("6,0x157c72,1,,:" + ";".join(
        f"{lng:.6f},{lat:.6f}" for lng, lat in snapshot_shape(track, max(12, 96 // len(tracks)))
    ) for track in tracks)
    stops = [coords(place) for place in points]
    if len(stops) < 2:
        stops = [f"{lng:.6f},{lat:.6f}" for lng, lat in (shape[0], shape[-1])]
    if len(stops) > 10:
        stops = stops[:9] + stops[-1:]
    round_trip = stops[0] == stops[-1]
    if round_trip:
        stops = stops[:-1]
    markers = []
    for index, stop in enumerate(stops):
        if index == 0:
            label, color = "起", "0xBEEDE1"
        elif index == len(stops) - 1 and not round_trip:
            label, color = "终", "0xF7C589"
        else:
            label, color = str(index + 1), "0xEFEFF2"
        markers.append(f"mid,{color},{label}:{stop}")
    params = {
        "size": "960*480",
        "paths": paths,
        "markers": "|".join(markers),
    }
    max_bytes = 3 * 1024 * 1024
    try:
        with open_amap("/v3/staticmap", params) as response:
            media_type = response.headers.get_content_type()
            data = response.read(max_bytes + 1)
    except (URLError, OSError, ValueError, HTTPException):
        raise AmapError("暂时无法获取高德路线快照。") from None
    signatures = {"image/png": b"\x89PNG\r\n\x1a\n", "image/jpeg": b"\xff\xd8\xff"}
    signature = signatures.get(media_type)
    if signature and len(data) <= max_bytes and data.startswith(signature):
        return data, media_type
    try:
        failure = json.loads(data)
    except ValueError:
        raise AmapError("高德未返回可用的路线快照。") from None
    require_success(failure)
    raise AmapError("高德未返回可用的路线快照。")


def current_weather(adcode: str) -> dict:
    if not re.fullmatch(r"\d{6}", adcode):
        raise AmapError("地点缺少行政区编码，实况待核实。")
    groups = request("/v3/weather/weatherInfo", {"city": adcode, "extensions": "base"}).get("lives")
    if not groups or not isinstance(groups[0], dict):
        raise AmapError("高德未返回该行政区的天气实况。")
    row = groups[0]
    return {key: string(row.get(key)) for key in (
        "city", "weather", "temperature", "winddirection", "windpower", "reporttime"
    )}


def weather(adcode: str) -> dict:
    if not re.fullmatch(r"\d{6}", adcode):
        raise AmapError("地点缺少行政区编码，天气待核实。")
    forecasts = request("/v3/weather/weatherInfo", {"city": adcode, "extensions": "all"})
    groups = forecasts.get("forecasts") or []
    if not groups or not isinstance(groups[0], dict) or not groups[0].get("casts"):
        raise AmapError("高德未返回该行政区的预报。")
    forecast = groups[0]
    return {
        "area": forecast.get("city", ""),
        "reported_at": forecast.get("reporttime", ""),
        "days": [
            {
                "date": row.get("date", ""),
                "day": row.get("dayweather", ""),
                "night": row.get("nightweather", ""),
                "high": row.get("daytemp", ""),
                "low": row.get("nighttemp", ""),
            }
            for row in forecast["casts"][:4] if isinstance(row, dict)
        ],
    }
