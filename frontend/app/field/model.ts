import { active, formatDistance, formatTime, formatTravelTime, latestConditions, localInputTime, type Project, type Route } from "../types";

export type Scenario = "drive" | "film" | "visit" | "custom";
export type Task = { title: string; owner: string; done: boolean };
export type Quote = {
  route_version: number;
  category: "住宿" | "门票" | "交通";
  product: string;
  date_of_use: string;
  terms: string;
  total_fen: number;
  source: string;
  source_url: string | null;
  checked_at: string;
  expires_at: string | null;
  availability: "可订" | "待确认" | "售罄";
};
export interface FieldBoard {
  revision: number;
  scenario: Scenario;
  tasks: Task[];
  quotes: Quote[];
  updated_at?: string;
}

export const profiles: Record<Scenario, { name: string; tasks: [string, string][] }> = {
  drive: { name: "冬季试驾", tasks: [
    ["车队", "核对试驾车、备用车和补能点"],
    ["领航", "复核道路管制与车队放行条件"],
    ["制片", "确认拍摄许可与替代场地"],
    ["接待", "通知各组集合时间与接驳点"],
  ] },
  film: { name: "外景拍摄", tasks: [
    ["制片", "确认场地许可与进场时段"],
    ["摄影", "核对光线窗口和备选机位"],
    ["器材", "安排器材转运和供电"],
    ["场务", "同步转场通告与收工时间"],
  ] },
  visit: { name: "团队考察", tasks: [
    ["联络", "确认接待人和参访名单"],
    ["带队", "复核集合点与无障碍通道"],
    ["记录", "分配访谈提纲和记录任务"],
    ["接待", "核对返程车次与离场时间"],
  ] },
  custom: { name: "自定义", tasks: [] },
};

export function newBoard(scenario: Scenario = "custom"): FieldBoard {
  return { scenario, revision: 0, quotes: [], tasks: profiles[scenario].tasks.map(([owner, title]) => ({ owner, title, done: false })) };
}

export function quoteState(q: Quote, version: number, now: Date) {
  if (q.route_version !== version) return "旧版待复核";
  if (q.date_of_use < localInputTime(now).slice(0, 10)) return "已过使用日";
  if (q.expires_at && Date.parse(q.expires_at) <= now.valueOf()) return "已过期";
  if (q.availability !== "可订") return q.availability;
  if (!q.expires_at || !Number.isFinite(Date.parse(q.expires_at)) || !(Date.parse(q.checked_at) <= now.valueOf())) return "有效期待核实";
  return "可比较";
}

export function quoteLabels(items: Quote[], version: number, now: Date) {
  const labels = items.map(q => quoteState(q, version, now) as string);
  const groups = new Map<string, Map<string, number>>();
  items.forEach((q, index) => {
    if (q.route_version !== version) return;
    const key = JSON.stringify([q.category, q.product, q.date_of_use, q.terms]);
    const sources = groups.get(key) ?? new Map<string, number>();
    const source = q.source.trim().toLowerCase();
    const previous = sources.get(source);
    if (previous == null || Date.parse(q.checked_at) >= Date.parse(items[previous].checked_at)) {
      if (previous != null) labels[previous] = "已有更新";
      sources.set(source, index);
    } else labels[index] = "已有更新";
    groups.set(key, sources);
  });
  for (const group of groups.values()) {
    const indexes = Array.from(group.values()).filter(i => labels[i] === "可比较");
    const min = Math.min(...indexes.map(i => items[i].total_fen));
    for (const i of indexes) {
      labels[i] = indexes.length === 1 ? "单一来源" : items[i].total_fen === min
        ? "同条件最低 · " + indexes.length + " 家"
        : "高出 " + money(items[i].total_fen - min);
    }
  }
  return labels;
}

export function money(fen: number) {
  return "¥" + (fen / 100).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function routeRisks(project: Project, route: Route) {
  return project.events.filter(e => e.status !== "已关闭" && !e.mitigated.includes(route.id) && e.affected.some(a => a.route_id === route.id));
}

export function brief(project: Project, route: Route, board: FieldBoard, now = new Date()) {
  const plan = active(route);
  const vehicle = project.vehicles.find(v => v.id === route.vehicle_id);
  const risks = routeRisks(project, route);
  const ctx = project.planning_context;
  const watch = project.monitor.observations.find(o => o.route_id === route.id && o.number === plan.number);
  const conditions = latestConditions(plan, watch);
  const sections: string[][] = [
    [`${project.demo ? "【模拟演练】" : ""}${project.name} · ${route.label} ${route.group} · V${plan.number}`,
     plan.window + " ｜ " + plan.data_source, plan.waypoints.join(" → "),
     [formatDistance(plan.distance_m), formatTravelTime(plan.duration_s), plan.tolls == null ? "" : "预估过路费 " + plan.tolls + " 元"].filter(Boolean).join(" · ") || "里程与耗时待核实",
     vehicle ? "用车 " + vehicle.name + " · " + vehicle.stage : "", plan.number > 1 ? "变更 " + plan.reason : ""],
    ["行程安排 · 北京时间", ...plan.segments.map(s => [
      formatTime(s.starts_at) + (s.ends_at ? " – " + formatTime(s.ends_at) : "") + (s.locked ? " [锁定] " : " ") + s.name,
      formatDistance(s.distance_m), formatTravelTime(s.duration_s), s.detail,
      s.stay_minutes ? "停留 " + s.stay_minutes + " 分钟" : "",
    ].filter(Boolean).join(" · ")), plan.transfer || ""],
    ["沿途天气 · 高德行政区实况与预报", ...(conditions?.forecasts || []).map(f => {
      const day = f.days.find(d => d.date === f.visit_date);
      return [f.location, f.live ? f.live.reporttime + " " + f.live.weather + " " + f.live.temperature + "°C" : "实况待核实",
        day ? day.date + " " + day.day + " / " + day.night + " " + day.low + " 至 " + day.high + "°C" : "行程日预报待核实"].join(" · ");
    })],
    ["换电站候选 · 出发前核实可达性与库存", ...(conditions && plan.travel_mode !== "walk" ? [
      "高德查询 " + formatTime(conditions.checked_at), conditions.station_warning,
      ...conditions.stations.map(s => [s.name, s.address, "距轨迹约 " + formatDistance(s.offset_m)].filter(Boolean).join(" · ")),
      !conditions.stations.length ? "本次采样没有匹配的候选站，请复核。" : "",
    ] : [])],
    ["现场分工", ...board.tasks.map(t => `${t.done ? "✓" : "□"} ${t.owner} · ${t.title}`)],
    ["风险与核实", ...risks.map(e => `! ${e.title} · ${e.owner} · ${e.source} · ${e.status}`),
     !risks.length ? "暂无匹配的未处理事件，出发前仍需核实道路与场地。" : "",
     watch ? formatTime(project.monitor.last_scan_at) + " " + watch.traffic : "",
     ...(ctx?.verify || []).map(s => "□ " + s)],
    ["项目转场", ...(ctx?.transfers || [])],
    ["查询依据", ...(ctx?.sources || []).map(s => s.title + " " + s.url)],
    ["生成于 " + localInputTime(now).replace("T", " ") + " UTC+8 · Routebook Ops"],
  ];
  return sections.filter((s, i) => i === sections.length - 1 || s.slice(1).some(Boolean)).map(s => s.filter(Boolean).join("\n")).join("\n\n");
}

export function downloadText(name: string, value: string) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", value], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 100) + ".txt";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
