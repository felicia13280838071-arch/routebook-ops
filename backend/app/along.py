"""Build dated route observations from Amap. Search on the road trace, not the endpoint chord."""

from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime
from math import ceil, cos, hypot, radians
from time import monotonic, sleep
from threading import Lock

from . import amap

CORRIDOR = 5000
MAX_SAMPLES = 16
POOL = ThreadPoolExecutor(max_workers=5, thread_name_prefix="along")
_pace = Lock()
_next = {}


def _fetch(key, deadline):
    # Share a modest per-endpoint request rate across simultaneous groups and refreshes.
    with _pace:
        kind = "weather" if key[0] != "station" else "station"
        now = monotonic()
        slot = max(now, _next.get(kind, now))
        if slot >= deadline:
            return None, "本轮查询未完成，请刷新。"
        _next[kind] = slot + (.56 if kind == "weather" else .36)
    if slot > now:
        sleep(slot - now)
    try:
        fn = {"station": amap.swap_stations, "live": amap.current_weather, "forecast": amap.weather}[key[0]]
        return fn(*key[1:]), ""
    except amap.AmapError as error:
        return None, str(error)
    except (ValueError, TypeError, KeyError, IndexError, AttributeError):
        return None, "高德返回数据不完整，请刷新。"


def trace(shape):
    """Lengths in metres follow the ordered GCJ-02 polyline. Ignore duplicate leg joins."""
    parts, ends = [], []
    total = 0.0
    for (x, y), (u, v) in zip(shape, shape[1:]):
        scale = 111195 * cos(radians((y + v) / 2))
        dx, dy = (u - x) * scale, (v - y) * 111195
        length = hypot(dx, dy)
        if length < .01:
            continue
        parts.append((x, y, u, v, scale, dx, dy, length, total))
        total += length
        ends.append(total)
    return parts, ends


def samples(plan):
    if plan.get("travel_mode") == "walk":
        return [], [], False
    parts, ends = trace(plan.get("shape") or [])
    if not parts:
        return [], [], True
    count = min(MAX_SAMPLES, max(1, ceil(ends[-1] / 18000)))
    span = ends[-1] / count
    radius = min(50000, ceil(span / 2) + CORRIDOR)
    centers = []
    for i in range(count):
        target = (i + .5) * span
        x, y, u, v, _, _, _, length, offset = parts[bisect_left(ends, target)]
        f = (target - offset) / length
        centers.append(("station", round(x + (u - x) * f, 6), round(y + (v - y) * f, 6),
                        radius, plan.get("swap_network") == "nio"))
    return parts, list(dict.fromkeys(centers)), span / 2 + CORRIDOR > radius


def nearby(parts, candidates):
    result = []
    for station in candidates.values():
        best = (float("inf"), 0)
        for x, y, _, _, scale, dx, dy, length, offset in parts:
            px = (station["lng"] - x) * scale
            py = (station["lat"] - y) * 111195
            f = max(0., min(1., (px * dx + py * dy) / (length * length)))
            best = min(best, (hypot(px - dx * f, py - dy * f), offset + length * f))
        if best[0] <= CORRIDOR:
            result.append({**station, "offset_m": round(best[0]), "along_m": round(best[1])})
    return sorted(result, key=lambda item: (item["along_m"], item["offset_m"]))


def visit_date(plan, index):
    legs = plan.get("segments") or []
    if len(legs) == len(plan["points"]) - 1 and legs:
        ts = legs[index - 1].get("ends_at") if index else legs[0].get("starts_at")
        if ts:
            return datetime.fromisoformat(ts).astimezone(amap.CHINA_TIME).date().isoformat()
        if index > 0 and legs[0].get("starts_at"):
            # A missing dwell time makes the next arrival, possibly on a later day, uncertain.
            return None
    elif legs:
        ts = legs[0].get("starts_at" if index == 0 else "ends_at" if index == len(plan["points"]) - 1 else "")
        if ts:
            return datetime.fromisoformat(ts).astimezone(amap.CHINA_TIME).date().isoformat()
    return plan.get("depart_date")


def observe(plans: list[dict]) -> list[dict]:
    """Share identical lookups for one request only. A failure never invalidates a computed route."""
    jobs = {}
    for plan in plans:
        for p in plan["points"]:
            for kind in ("live", "forecast"):
                jobs[kind, p.get("adcode") or ""] = None
    tracks = [samples(plan) for plan in plans]
    for _, keys, _ in tracks:
        for key in keys:
            jobs[key] = None
    deadline = monotonic() + 23
    work = {key: POOL.submit(_fetch, key, deadline) for key in jobs}
    wait(work.values(), timeout=24)
    for key, task in work.items():
        if task.done():
            jobs[key] = task.result()
        else:
            task.cancel()
            jobs[key] = (None, "查询超时，请稍后刷新。")
    result = []
    for plan, (parts, keys, gaps) in zip(plans, tracks):
        forecasts = []
        for i, point in enumerate(plan["points"]):
            code = point.get("adcode") or ""
            forecast, problem = jobs["forecast", code]
            live, live_error = jobs["live", code]
            forecasts.append({
                "location": point["name"], "visit_date": visit_date(plan, i),
                "live": live, "live_error": live_error, "error": problem,
                **(forecast or {"area": (live or {}).get("city", ""), "days": [], "reported_at": ""}),
            })
        candidates, errors = {}, []
        for key in keys:
            pois, error = jobs[key]
            if error:
                errors.append(error)
            for poi in pois or []:
                candidates[poi["id"]] = poi
        warnings = []
        if gaps:
            warnings.append("轨迹过长或缺失，仅覆盖部分路段。")
        if errors:
            warnings.append(f"{len(errors)}/{len(keys)} 个采样点查询失败。{errors[0]}")
        result.append({
            "forecasts": forecasts, "stations": nearby(parts, candidates),
            "station_samples": len(keys), "station_warning": " ".join(warnings),
            "checked_at": amap.timestamp(),
        })
    return result
