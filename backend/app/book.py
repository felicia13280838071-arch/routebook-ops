"""A decision and operations book shared by the browser and Word."""
from base64 import b64encode
from collections import defaultdict
from datetime import datetime, timedelta
from math import isfinite
import re

from . import amap, book_media
from .book_word import render


def block(kind, text):
    return {"kind": kind, "text": text}


def grid(rows, widths):
    return {"kind": "table", "rows": rows, "widths": widths}


def pictures(items):
    return {"kind": "pictures", "items": items}


def km(meters):
    return "待核" if meters is None else f"{meters / 1000:.1f} 公里"


def duration(seconds):
    if seconds is None:
        return "待核"
    h, m = divmod(round(seconds / 60), 60)
    return (f"{h} 小时 " if h else "") + f"{m} 分"


def total(plans, key):
    if all(plan.get(key) is not None for plan in plans):
        return sum(plan[key] for plan in plans)


def shorten(time):
    return (time or "")[:16].replace("T", " ")


def unique(lines, sep="、"):
    return sep.join(dict.fromkeys(x for x in lines if x))


def chunks(rows, count):
    for start in range(0, len(rows), count):
        yield rows[start:start + count]


def route_groups(state):
    observations = {(obs["route_id"], obs["number"]): obs for obs in state["monitor"]["observations"]}
    groups = defaultdict(list)
    for route in state["routes"]:
        plan = route["versions"][-1]
        info = plan.get("brief") or {}
        name = info.get("option") or (route["label"] + " · " + route["group"])
        data = observations.get((route["id"], plan["number"])) or plan.get("conditions") or {}
        groups[name].append((route, plan, info, data))
    return [(name, sorted(items, key=lambda x: x[2].get("day") or 0)) for name, items in groups.items()]


def weather_row(row, now):
    live = row.get("live") or {}
    date = row.get("visit_date")
    day = next((d for d in row.get("days", []) if date and d.get("date") == date), {})
    low = None
    checked = row.get("reported_at", "")
    if day and date >= now.date().isoformat() and checked:
        try:
            issued = datetime.fromisoformat(checked)
            if not issued.tzinfo:
                issued = issued.replace(tzinfo=amap.CHINA_TIME)
            if timedelta() <= now - issued <= timedelta(hours=24):
                value = float(day["low"])
                if isfinite(value) and -100 <= value <= 70:
                    low = value
        except (ValueError, TypeError, KeyError):
            pass
    sky = unique([day.get("day"),day.get("night")],"转") or "天气待核"
    forecast = (f"{sky}  {low:g}～{day.get('high') or '?'}℃"
                if low is not None else "预报待刷新" if date else "未排期")
    current = (f"{live.get('weather', '')} {live['temperature']}℃" if live.get("temperature") not in ("",None) else "无实况")
    area = row.get("area") or live.get("city") or "区域待核"
    return low, [area, date or "日期待定", forecast, current, shorten(checked or live.get("reporttime")) or "待查"]


def evaluate(state, name, items, now):
    ctx = state.get("planning_context", {})
    plans = [item[1] for item in items]
    limit = ctx.get("min_temperature_c")
    warnings, holds, lows, weather, notes, venues = [], [], [], [], [], []
    stations, choices, days, roads, prices = {}, [], [], [], []
    current = True
    expected = 0
    for idx, (route, plan, info, data) in enumerate(items, 1):
        day = "D" + str(info["day"]) if info.get("day") else (f"第 {idx} 段" if len(items) > 1 else route["label"])
        if plan.get("depart_date"):
            day += "\n" + plan["depart_date"][5:]
        if info.get("venue") and info["venue"] not in venues:
            venues.append(info["venue"])
        if info.get("road_note"):
            notes.append("原始资料中的道路监测段  " + info["road_note"])
        if plan["number"] > 1:
            current = False
            warnings.append("已改线，重新核对场地与排期")
        if plan.get("transfer"):
            notes.append(plan["transfer"])
        for e in state.get("events", []):
            if (e["status"] != "已关闭" and route["id"] not in e.get("mitigated", [])
                    and any(r["route_id"] == route["id"] for r in e["affected"])):
                holds.append("未解除事件 · " + e["title"])
        if any(re.search(r"暂停营业|停业中|暂时关闭|暂停开放|永久关闭", pt) for pt in plan["waypoints"]):
            holds.append("地图点位标注停业或关闭，须核实")
        cap = info.get("max_travel_minutes")
        if cap and plan.get("duration_s") and plan["duration_s"] > cap * 60:
            holds.append(f"{day.splitlines()[0]} 超过 {cap} 分钟上限")
        forecasts = data.get("forecasts") or []
        expected += max(1, len(plan.get("points") or plan["waypoints"]), len(forecasts))
        for row in forecasts:
            value, summary = weather_row(row, now)
            if summary not in weather:
                weather.append(summary)
            if value is not None:
                lows.append(value)
        if data.get("traffic"):
            notes.append(data["traffic"])
        if data.get("station_warning"):
            notes.append(data["station_warning"])
        candidates = data.get("stations") or []
        for station in candidates:
            key = station.get("id") or station["name"]
            if key not in stations or stations[key]["offset_m"] > station["offset_m"]:
                stations[key] = station
        advice = plan.get("advice") or {}
        if advice and ((advice.get("based_on") and advice["based_on"] != data.get("checked_at"))
                       or (not advice.get("based_on") and data.get("route_id"))
                       or (data.get("checked_at") and now-datetime.fromisoformat(data["checked_at"]) > timedelta(hours=24))):
            current = False
            warnings.append("监测已更新，原建议需复核")
        elif advice and plan["number"] == 1:
            choices.append(advice)
        for quote in (route.get("field") or {}).get("quotes", []):
            if quote["route_version"] != plan["number"] or quote["category"] != "门票":
                continue
            status = quote["availability"]
            if (quote["date_of_use"] < now.date().isoformat()
                    or (quote.get("expires_at") and datetime.fromisoformat(quote["expires_at"]) <= now)):
                status = "已过期"
            elif quote["date_of_use"] != plan.get("depart_date") or not quote.get("expires_at"):
                status = "日期或有效期待核"
            prices.append(f"{quote['product']} ¥{quote['total_fen']/100:.2f}（{quote['terms']}），"
                          f"{quote['date_of_use']} · {status} · {quote['source']}，核价于 {shorten(quote['checked_at'])}")
        segments = plan.get("segments", [])
        road_list = list(dict.fromkeys(r for leg in segments for r in leg.get("roads", []) if r))
        roads.extend(road_list)
        mode = "步行" if plan.get("travel_mode") == "walk" else "驾车"
        goal = info.get("goal") or unique((s.get("detail") for s in segments), "。")
        day_energy = "步行" if mode == "步行" else (
            info.get("energy_note") or unique([s["name"] for s in candidates[:2]]) or "另核充电方案")
        distance = km(plan.get("distance_m")) + "\n" + mode + " " + duration(plan.get("duration_s"))
        if info.get("stated_distance"):
            distance += "\n原资料 " + info["stated_distance"]
        days.append([day, " → ".join(plan["waypoints"]) + ("\n" + goal if goal else ""), distance, day_energy])
    if limit is not None and lows and min(lows) < limit:
        holds.append(f"预报最低 {min(lows):g}℃，低于 {limit:g}℃ 下限")
    if len(lows) < expected:
        warnings.append("计划日天气未覆盖全程")
    if any(a[1]["waypoints"][-1] != b[1]["waypoints"][0] for a, b in zip(items, items[1:])):
        warnings.append("跨日接驳未计入")
    if ctx.get("missing_lines"):
        warnings.append("部分行程未算出")
    if not stations and any(plan.get("swap_network") == "nio" for plan in plans):
        warnings.append("未检出换电站，另核充电")
    outlook = (f"最低 {min(lows):g}℃" if lows else "无匹配预报")
    weather_flags = unique(word for word in ("雪","雨","雾","沙尘") if any(word in line[2] for line in weather))
    if weather_flags:
        outlook += " · " + weather_flags
    if limit is not None:
        outlook += f" · 下限 {limit:g}℃"
    risk = unique(holds or warnings) or "待核对通行与场地"
    station_status = (f"{len(stations)} 座候选" if stations else "未检出" if any(
        data.get("station_samples") for _, _, _, data in items) else "未查询")
    if any(data.get("station_warning") for _, _, _, data in items):
        station_status += " · 采样不全"
    def priority(road):
        if re.search(r"高速|国道|省道|^[GS]\d", road):
            return 0
        return 1 if re.search(r"大桥|隧道", road) else 2
    return dict(name=name, plans=plans, days=days, roads=sorted(dict.fromkeys(roads), key=priority), venues=venues,
                warnings=warnings, holds=holds, risk=risk, stations=list(stations.values()),
                station_status=station_status, weather=weather, prices=prices, notes=notes,
                choices=choices, current=current, outlook=outlook, km=total(plans,"distance_m"),
                time=total(plans, "duration_s"), coverage=f"{len(lows)}/{expected} 个到访点",
                stamps=unique([shorten(data.get("checked_at")) for _, _, _, data in items]))


def recommendation(options, ctx):
    if len(options) == 1:
        g = options[0]
        return ("暂缓确认" if g["holds"] else "单线评估") + " · " + g["name"] + "，" + g["risk"] + "。"
    if not ctx.get("compare"):
        return "各组独立执行。逐组核对时间、场地和异常，不能以总里程决定取消某一组。"
    if ctx.get("missing_lines") or not all(g["current"] for g in options):
        return "行程或监测数据有变化。先补齐路段并复核最新条件，暂不沿用原方案的推荐顺序。"
    eligible = [g for g in options if not g["holds"] and not (
        ctx.get("min_temperature_c") is not None and "计划日天气未覆盖全程" in g["warnings"])]
    if not eligible:
        if all(any("预报最低" in h for h in g["holds"]) for g in options):
            return f"建议改期或更换区域。所有方案的计划日预报都低于 {ctx['min_temperature_c']:g}℃ 下限，仅在这几条路线之间切换无法满足要求。"
        if all(any("关闭" in h for h in g["holds"]) for g in options):
            return "暂不锁定场地。所有方案都有点位标注停业或关闭，先核实场地身份、开放日期和准入条件，再确定主线。"
        return "暂不定线。各方案均有关键条件冲突或缺失，先逐项核实下表中的限制，再决定是否换线或延期。"
    for g in eligible:
        for a in g["choices"]:
            compare = a.get("comparison")
            if compare:
                return f"{a['provider']} 建议优先核验{g['name']}。{compare['reason']} {compare['switch']}"
    if len(eligible) == 1:
        return "优先核验" + eligible[0]["name"] + "。其余方案存在限制或关键数据缺失，待条件变化后重评。"
    return "暂不指定主线。按下表核实时间窗口、通行与补能，关键条件满足后再确定执行顺序。"


def daily_tradeoffs(pair):
    lines = []
    for a,b in zip(pair[0]["plans"],pair[1]["plans"]):
        day = (a.get("brief") or {}).get("day")
        if not day or day != (b.get("brief") or {}).get("day"):
            continue
        if not a.get("duration_s") or not b.get("duration_s") or a["duration_s"] == b["duration_s"]:
            continue
        faster = pair[int(a["duration_s"] > b["duration_s"])]["name"]
        lines.append(f"D{day} {faster}少用 {duration(abs(a['duration_s'] - b['duration_s']))}")
    return "，".join(lines)


def daily_maps(groups, demo):
    by_day = defaultdict(list)
    for g in groups:
        if len(g["plans"]) < 2:
            continue
        for idx, plan in enumerate(g["plans"]):
            day = (plan.get("brief") or {}).get("day") or idx + 1
            image, source = book_media.snapshot([plan], demo)
            label = f"{g['name']}  D{day}  ·  {km(plan.get('distance_m'))}  /  {duration(plan.get('duration_s'))}"
            by_day[day].append({"image": image, "caption": label + "  ·  " + source,"source": ""})
    return [pictures(pair) for day in sorted(by_day) for pair in chunks(by_day[day],2)]


def actions(groups, ctx):
    actions = []
    warnings = unique(note for g in groups for note in g["holds"]+g["warnings"])
    if "关闭" in warnings:
        actions.append("核对地图标注、实际入口和场方开放时段。未获确认时，暂停该场地安排并另选可用场地。")
    if "预报最低" in warnings:
        actions.append("剔除低于温度下限的方案。若所有方案都受影响，调整日期或地区后重新查询。")
    if "天气未覆盖" in warnings:
        actions.append("补齐到访日期，进入预报期后刷新途经点天气。当前实况不能用于判断计划日是否达标。")
    if "跨日接驳" in warnings:
        actions.append("相邻两日的终点和起点不同。补入接驳路段后再比较可用时间。")
    if "未检出换电站" in warnings:
        actions.append("向运营方确认沿线充电站、开放时间与绕行成本，再确定补能安排。")
    if "未解除事件" in warnings:
        actions.append("先在运营台核查未解除事件的影响范围，再确认对应路段或车辆。")
    if ctx.get("compare") and not actions:
        actions.append("如遇道路管制或场地无法接待，先核实备选方案的准入、补能和返程时限，再决定是否切换。")
    return actions


def comparison(options, ctx, demo):
    lead = recommendation(options, ctx)
    blocks = [block("lead", lead)]
    if ctx.get("requirements"):
        blocks.append(block("text", "决策条件  " + unique([s.rstrip("。") for s in ctx["requirements"][:3]], "。") + "。"))
    for pair in chunks(options, 2):
        shots = []
        for g in pair:
            src, source = book_media.snapshot(g["plans"], demo)
            shots.append({"image": src, "caption": f"{g['name']}   ·   {source}", "source": ""})
        blocks.append(pictures(shots))
        rows = [
            ["决策项", *[g["name"] for g in pair]],
            ["已算路段", *[km(g["km"]) + "  /  " + duration(g["time"]) for g in pair]],
            ["主要道路", *[unique(g["roads"][:4]) or "待核实" for g in pair]],
            ["计划日天气", *[g["outlook"] + "\n预报覆盖 " + g["coverage"] for g in pair]],
            ["场地定位", *[unique(v.get("positioning") or v["name"] for v in g["venues"]) or
                      g["plans"][-1]["destination"] for g in pair]],
            ["票价线索", *["详见核价记录" if g["prices"] else
                        unique(v.get("ticket") for v in g["venues"]) or "待核实" for g in pair]],
            ["沿线换电", *[g["station_status"] for g in pair]],
            ["决策限制", *[unique(g["holds"] + g["warnings"]) or g["risk"] for g in pair]],
        ]
        blocks.append(grid(rows, [20,40,40] if len(pair)==2 else [25,75]))
        if (ctx.get("compare") and len(pair)==2 and all(g["time"] and g["km"] for g in pair)
                and not ctx.get("missing_lines") and len(pair[0]["plans"])==len(pair[1]["plans"])
                and len({p.get("travel_mode","drive") for g in pair for p in g["plans"]})==1):
            a,b = sorted(pair, key=lambda item:item["time"])
            gap = b["km"] - a["km"]
            blocks.append(block("text", f"按已算路段，{a['name']}比{b['name']}少用 {duration(b['time']-a['time'])}，"
                                + ("少走 " if gap >= 0 else "多走 ") + km(abs(gap)) + "。"))
            days = daily_tradeoffs(pair) if len(a["plans"])>1 else ""
            if days:
                blocks.append(block("text","分日比较  "+days+"。"))
    blocks.append(block("note", "地图自动缩放，按数值比较。耗时不含停留、排队和未列接驳。场地资料与价格须向运营方核实。"))
    steps = actions(options, ctx)
    if steps:
        blocks.append(block("sub", "什么情况下调整计划"))
        blocks.extend(block("text", step) for step in steps)
    if len(ctx.get("requirements", [])) > 3:
        blocks.append(block("sub", "其他项目要求"))
        blocks.extend(block("text", s) for s in ctx["requirements"][3:])
    return blocks


def details(g, ctx):
    plans = g["plans"]
    stamps = unique([f"V{p['number']} · {shorten(p.get('created_at'))}" for p in plans])
    blocks = [block("note", f"{unique(p['data_source'] for p in plans)}  /  {stamps}"),
              block("sub", "分日行程与补能"),
              grid([["日程","路段与任务","距离与耗时","补能线索"],*g["days"]],[13,44,20,23])]
    if g["roads"]:
        blocks.append(block("text", "重点道路  " + unique(g["roads"][:12])))
    if g["venues"]:
        blocks.append(block("sub", "场地与开放条件"))
        blocks.append(grid([["场地","定位与地形","票价参考","售票时间"],
                            *[[v["name"], unique([v.get("positioning"),v.get("facilities")],"。") or "待核",
                               v.get("ticket") or "待核",v.get("hours") or "待核"] for v in g["venues"]]],
                           [24,42,17,17]))
    for price in g["prices"]:
        blocks.append(block("text", "人工核价  " + price))
    if g["weather"]:
        blocks.append(block("sub", "途经点与目的地天气"))
        blocks.append(grid([["行政区","到访日","计划日预报","查询时实况","数据发布时间"],*g["weather"]],
                           [15,18,25,18,24]))
        blocks.append(block("note", "同一行政区同日合并展示。区县气象数据不能代替雪场、山口或具体机位的观测。"))
    if g["stations"]:
        blocks.append(block("text","换电候选  " + unique([
            f"{s['name']}（距轨迹直线约 {s['offset_m']} 米）" for s in g["stations"][:5]])))
    if g["stamps"]:
        blocks.append(block("note", "高德查询于 " + g["stamps"] + "。站点位置不代表实时可用，须另核绕行、营业与库存。"))
    if g["holds"] or g["warnings"] or g["notes"] or g["choices"]:
        blocks.append(block("sub", "影响决策的事项"))
    if g["holds"] or g["warnings"]:
        blocks.append(block("text",unique(g["holds"]+g["warnings"],"。")+"。"))
    for note in dict.fromkeys(g["notes"]):
        blocks.append(block("text",note))
    for choice in g["choices"]:
        if not g["current"]:
            break
        refs = [str(i) for i,s in enumerate(ctx.get("sources",[]),1) if s in choice.get("sources",[])]
        label = "〔资料 " + "、".join(refs) + "〕" if refs else ""
        if not g["holds"]:
            blocks.append(block("text",choice["provider"] + "  ·  " + choice["text"] + label))
        if refs and choice.get("venue_clue"):
            blocks.append(block("text","场地线索  " + choice["venue_clue"] + label))
    scenes = [book_media.photo(scene) for p in plans for scene in p.get("scenery", [])]
    if scenes:
        blocks.append(block("sub", "场景参考"))
        blocks.extend(pictures(pair) for pair in chunks(scenes, 2))
    return blocks


def build(state):
    now = datetime.now(amap.CHINA_TIME)
    ctx = state.get("planning_context") or {}
    groups = [evaluate(state, name, items, now) for name, items in route_groups(state)]
    sections = []
    def add(title, blocks, page=False):
        sections.append({"heading": title, "blocks": blocks, "page": page})
    add("一、路线比选与决策依据" if ctx.get("compare") else "一、路线与执行条件",
        comparison(groups, ctx, state["demo"]))
    for i, g in enumerate(groups):
        add(f"二、路线规划   /   {g['name']}" if i==0 else "路线规划   /   "+g["name"], details(g,ctx), True)
    daily = daily_maps(groups, state["demo"])
    if daily:
        add("分日路线快照", daily, True)
    checks = [block("text", line) for line in ctx.get("transfers", []) + ctx.get("verify", [])]
    tasks = [[r["label"],t["title"],t["owner"] or "待指派","已完成" if t["done"] else "待办"]
             for r in state["routes"] for t in (r.get("field") or {}).get("tasks", [])]
    if tasks:
        checks.append(grid([["路线","任务","负责人","状态"],*tasks],[15,50,20,15]))
    campaign = ctx.get("campaign") or {}
    if any(campaign.values()):
        checks.append(grid([["现场联络","服务中心","车辆运维","排期确认"],
                            ["负责人及电话","待填写","待填写","待填写"]],[25,25,25,25]))
    if checks:
        add("转场与出发前复核", checks)
    strategy = []
    if campaign.get("strategy"):
        strategy.extend([block("sub","平台策略"), block("text",campaign["strategy"])])
    for key, title in [("topics","平台话题"), ("ideas","创意选题与拍摄方向")]:
        if campaign.get(key):
            strategy.append(block("sub",title))
            strategy.extend(block("text",str(i)+"  "+item) for i,item in enumerate(campaign[key],1))
    if strategy:
        add("三、传播策略", strategy, True)
    if campaign.get("scenes"):
        add(("四" if strategy else "三")+"、产品心智与场景结合",
            [block("text",str(i)+"  "+item) for i,item in enumerate(campaign["scenes"],1)])
    if ctx.get("sources"):
        add("资料索引", [block("note",f"〔{i}〕{s['title']}  {s.get('date','')}\n{s['url']}")
                       for i,s in enumerate(ctx["sources"],1)])
    return {"title": ("【演练】" if state["demo"] else "") + state["name"].removesuffix("执行路书") + "执行路书",
            "stamp": now.strftime("%Y-%m-%d %H:%M 北京时间") + f"    /    {len(groups)} 个方案    /    "
                     + str(len(state["routes"])) + " 条行程", "sections": sections}


def package(state):
    book = build(state)
    # The user downloads exactly what they have reviewed, even after a new monitoring scan.
    return {**book, "word": b64encode(render(book)).decode("ascii")}
