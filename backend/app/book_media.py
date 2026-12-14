"""Only server-side tracks and packaged scenery can become embedded pictures."""
from base64 import b64encode
from io import BytesIO
from math import cos, radians
from pathlib import Path

from PIL import Image, ImageDraw

from . import amap


def uri(raw, media):
    return "data:" + media + ";base64," + b64encode(raw).decode("ascii")


def photo(scene):
    path = scene.get("image", "")
    item = {"caption": " · ".join(filter(None, (scene.get("name"), scene.get("credit")))),
            "source": scene.get("source", ""), "image": ""}
    if path in {"/scenery/sayram.jpg", "/scenery/sayram-shore.jpg",
                "/scenery/nalati.jpg", "/scenery/jilin.jpg"}:
        file = Path(__file__).resolve().parents[2] / "frontend" / "public" / path[1:]
        if file.is_file():
            item["image"] = uri(file.read_bytes(), "image/jpeg")
    return item


def trace_picture(tracks):
    scale = cos(radians(tracks[0][0][1]))
    xs = [x * scale for track in tracks for x, _ in track]
    ys = [y for track in tracks for _, y in track]
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    factor = min(880 / max(.0001, max(xs) - min(xs)), 400 / max(.0001, max(ys) - min(ys)))
    image = Image.new("RGB", (960, 480), "#edf4f1")
    draw = ImageDraw.Draw(image)
    for line in tracks:
        pts = [(480 + (x * scale - cx) * factor, 240 - (y - cy) * factor) for x, y in line]
        draw.line(pts, fill="#006a60", width=7, joint="curve")
        for x, y in (pts[0], pts[-1]):
            draw.ellipse((x-9, y-9, x+9, y+9), fill="#f3b371", outline="#13493d", width=3)
    stream = BytesIO()
    image.save(stream, "PNG")
    return uri(stream.getvalue(), "image/png")


def snapshot(plans, demo=False):
    tracks = [p["shape"] for p in plans if len(p.get("shape", [])) > 1]
    if not tracks or len(tracks) != len(plans):
        return "", "缺少完整轨迹，按下表核对分段行程"
    if demo:
        return trace_picture(tracks), "演练轨迹示意"
    stops = [pt for plan in plans for pt in plan.get("points", [])]
    unique = list({(pt["lng"], pt["lat"]): pt for pt in stops}.values())
    if len(stops) > 1 and stops[-1] == stops[0]:
        unique.append(stops[0])
    try:
        data, media = amap.static_snapshot(tracks[0], unique, tracks=tracks)
        return uri(data, media), "高德地图"
    except amap.AmapError:
        return trace_picture(tracks), "高德底图不可用，仅示轨迹"
