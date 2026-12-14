"""Ground itineraries shared by conversation drafts and manual revisions."""

from datetime import timedelta

from . import amap
from .planner_models import LineIntent


def geo_legs(line: LineIntent, places: list[dict]) -> list[dict]:
    legs = []
    for a, b in zip(places, places[1:]):
        if (a["lng"], a["lat"]) == (b["lng"], b["lat"]):
            raise amap.AmapError(f"「{a['name']}」与「{b['name']}」定位到同一位置，请确认点位。")
        item = amap.walking(a, b) if line.mode == "walk" else amap.driving([a, b], line.avoid_highways)
        if not item["distance_m"] or not item["duration_s"] or len(item["shape"]) < 2:
            raise amap.AmapError(f"「{a['name']} → {b['name']}」缺少完整的高德路径数据。")
        legs.append(item)
    return legs


def route_revision(line: LineIntent, places: list[dict], legs: list[dict], demo: bool = False) -> dict:
    departure = line.depart_at.astimezone(amap.CHINA_TIME) if line.depart_at else None
    departure_date = departure.date() if departure else line.depart_date
    time_at = departure
    segments = []
    shape = []
    for index, (start, end, leg) in enumerate(zip(places, places[1:], legs)):
        time_end = time_at + timedelta(seconds=leg["duration_s"]) if time_at else None
        stop = line.stops[index + 1]
        segment = {
            "kind": "步行" if line.mode == "walk" else "驾车",
            "name": f"{start['name']} → {end['name']}", "detail": stop.activity,
            "starts_at": time_at.isoformat(timespec="seconds") if time_at else None,
            "ends_at": time_end.isoformat(timespec="seconds") if time_end else None,
            "roads": leg["roads"], "distance_m": leg["distance_m"], "duration_s": leg["duration_s"],
            "stay_minutes": stop.stay_minutes,
            "direction": "返程" if index == len(legs) - 1 and end["id"] == places[0]["id"] else "去程",
            "vehicle_class": "小客车" if line.mode == "drive" else None,
        }
        segments.append(segment)
        shape.extend(leg["shape"])
        # A known arrival doesn't establish the next departure without a known dwell time.
        time_at = time_end + timedelta(minutes=stop.stay_minutes) if time_end and stop.stay_minutes is not None else None
    # Bound the itinerary preview size and keep the original endpoints.
    stride = max(1, (len(shape) + 1599) // 1600)
    trace = shape[::stride]
    if trace[-1] != shape[-1]:
        trace.append(shape[-1])
    tolls = sum(leg["tolls"] for leg in legs) if all(leg["tolls"] is not None for leg in legs) else None
    return {
        "number": 1, "title": f"{places[0]['name']} → {places[-1]['name']}",
        "destination": places[-1]["name"],
        "window": departure.strftime("%Y-%m-%d %H:%M 出发") if departure
                  else departure_date.isoformat() if departure_date else "出发时间待定",
        "depart_date": departure_date.isoformat() if departure_date else None,
        "created_at": amap.timestamp(), "reason": "从对话生成路线",
        "distance_m": sum(leg["distance_m"] for leg in legs),
        "duration_s": sum(leg["duration_s"] for leg in legs), "tolls": tolls,
        "shape": trace, "waypoints": [point["name"] for point in places],
        "points": places, "segments": segments, "scenery": [], "travel_mode": line.mode,
        "avoid_highways": line.avoid_highways,
        "data_source": "演练数据" if demo else "高德路径规划 · GCJ-02",
    }
