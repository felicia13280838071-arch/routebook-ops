import { active, type Project, type Revision, type Route, type Segment } from "../types";
import { newBoard, type Scenario } from "./model";

type Stop = [time: string, end: string, kind: string, name: string, detail: string, locked?: boolean];
interface Case {
  key: Exclude<Scenario, "custom">;
  project: string; region: string; date: string;
  image: string; credit: string; source: string;
  team: string; start: string; stops: string[]; meters: number; minutes: number; schedule: Stop[];
  incident: string; impact: string; fallback: string; verify: string;
  backupStops: string[]; backupSchedule: Stop[]; newMeters: number; newMinutes: number;
}

export const cases: Case[] = [
  {
    key: "drive", project: "伊犁冰雪季试驾", region: "新疆 · 伊犁", date: "2026-12-06",
    image: "/scenery/sayram.jpg", credit: "Yiwen Li", source: "https://unsplash.com/photos/vs9FCIo9Wtc",
    team: "上海试驾组", start: "伊宁", stops: ["伊宁集结点", "清水河", "果子沟", "赛里木湖东门"],
    meters: 145000, minutes: 157,
    schedule: [
      ["07:30","08:15","集结","伊宁集合 · 车辆交接","领航员核对手台频道、冬季轮胎和备用车。",true],
      ["08:30","11:07","试驾","车队经果子沟前往赛里木湖","经 G30 果子沟段。领航车确认放行后再出发。"],
      ["11:30","14:30","拍摄","湖岸静态与雪山远景","摄影组确认机位边界，车辆停放在许可区域。"],
      ["18:30","19:00","交接","伊宁驻地 · 交还车辆","清点装备，汇总当日素材。",true],
    ],
    incident: "果子沟临时封路", impact: "模拟通告覆盖 07:30–14:00。A 线计划经 G30 果子沟段，B 线前往那拉提，不经过该路段。",
    fallback: "转至伊宁市区棚拍", verify: "场地许可、车队交接和拍摄时段",
    backupStops: ["伊宁集结点","市区摄影棚"],
    backupSchedule: [
      ["09:30","10:00","转场","车队前往市区摄影棚","取消进山和环湖安排，重新核对停车入口。"],
      ["10:00","12:00","拍摄","座舱与静态细节","先拍摄内饰，再录制讲解。"],
    ], newMeters: 12600, newMinutes: 30,
  },
  {
    key: "film", project: "江畔夜景拍摄", region: "吉林 · 松花江", date: "2026-10-18",
    image: "/scenery/jilin.jpg", credit: "Hyory Liu", source: "https://unsplash.com/photos/MA7y4_80D2M",
    team: "外景组", start: "吉林市", stops: ["器材库","江边栈道","沿江夜景机位"], meters: 8600, minutes: 28,
    schedule: [
      ["15:00","15:30","集结","器材清点与装车","核对电池、雨罩和备份卡。",true],
      ["15:45","16:13","转场","送达江边栈道","场务在入口接车。"],
      ["16:30","19:30","拍摄","栈道延时与夜色人像","收音组避开江风，灯光组控制反光。"],
      ["21:00","21:30","交接","素材双备份","摄影和制片共同检查素材清单。",true],
    ],
    incident: "栈道拍摄许可变更", impact: "模拟场务来电。栈道傍晚暂停拍摄，夜景外拍与延时机位需要调整。",
    fallback: "改在室内观景窗拍摄", verify: "室内许可、供电与玻璃反光控制",
    backupStops: ["器材库","室内观景窗"], newMeters: 4900, newMinutes: 19,
    backupSchedule: [
      ["16:00","16:19","转场","前往室内机位","场务确认卸货口和货梯。"],
      ["16:45","19:30","拍摄","窗景延时与人物采访","使用遮光布减少室内反射。"],
    ],
  },
  {
    key: "visit", project: "草原生态考察", region: "新疆 · 那拉提", date: "2026-08-15",
    image: "/scenery/nalati.jpg", credit: "leoon liang", source: "https://unsplash.com/photos/wpyI21uYsCY",
    team: "调研组", start: "游客中心", stops: ["游客中心","草场样点","牧场访谈区"], meters: 3800, minutes: 65,
    schedule: [
      ["09:00","09:15","集合","游客中心点名","核对名单，说明访问范围。",true],
      ["09:20","10:25","步行","草场样点观察","两人一组，沿指定步道记录植被。"],
      ["10:30","11:30","访谈","牧场走访","取得同意后进行访谈和记录。"],
      ["13:00","13:15","返程","游客中心集合返程","带队人核对人数并交接记录。",true],
    ],
    incident: "草场样点暂停开放", impact: "模拟接待通知。上午暂时无法进入草场，原定观察和现场访谈都受影响。",
    fallback: "转至展馆开展访谈", verify: "接待老师、展馆时段与无障碍路线",
    backupStops: ["游客中心","生态展馆"], newMeters: 650, newMinutes: 12,
    backupSchedule: [
      ["09:30","09:42","步行","前往生态展馆","沿接待方指示路线入馆。"],
      ["10:00","11:30","访谈","展馆讲解与圆桌访谈","围绕草场管理与生态保护做小组记录。"],
    ],
  },
];

function segments(c: Case, stops: Stop[]): Segment[] {
  return stops.map(([start,end,kind,name,detail,locked]) => ({
    starts_at: c.date + "T" + start + ":00+08:00", ends_at: c.date + "T" + end + ":00+08:00", kind,name,detail,locked,
  }));
}
function buildRoute(c: Case, second = false): Route {
  const field = newBoard(c.key);
  field.tasks[0].done = true;
  const plan: Revision = {
    number: 1, title: c.start + " → " + (second ? "那拉提" : c.key === "drive" ? "赛里木湖" : c.stops.at(-1)),
    destination: second ? "那拉提" : c.stops.at(-1)!, window: c.date, created_at: c.date + "T07:00:00+08:00",
    reason: "导入演练行程", distance_m: second ? 234000 : c.meters, duration_s: (second ? 205 : c.minutes) * 60,
    waypoints: second ? ["伊宁集结点","墩麻扎","那拉提游客中心"] : c.stops,
    segments: segments(c, second ? [c.schedule[0],
      ["08:15","11:40","试驾","经伊墩高速前往那拉提","该路线不经过果子沟。"],
      ["12:00","14:30","拍摄","那拉提外景","确认进场许可与拍摄区域。"], c.schedule[3]] : c.schedule),
    travel_mode: c.key === "visit" ? "walk" : "drive", shape: [], data_source: "模拟演练 · 非导航数据",
    scenery: [{ name: c.region, image: second ? cases[2].image : c.image, source: second ? cases[2].source : c.source,
      credit: second ? cases[2].credit : c.credit, season: "风景参考", caption: "" }],
  };
  return { id: second ? "b" : "a", group: second ? "北京试驾组" : c.team, label: second ? "B 线" : "A 线",
    versions: [plan], vehicle_id: c.key === "drive" ? (second ? "v2" : "v1") : null, alternative: null, field };
}

export function buildProject(c: Case): Project {
  return { id: c.key, name: c.project, region: c.region, demo: true, routes: c.key === "drive" ? [buildRoute(c), buildRoute(c,true)] : [buildRoute(c)],
    events: [], manuals: [], vehicles: c.key === "drive" ? ["v1","v2"].map((id,i) => ({
      id, name: (i ? "B02" : "A01") + " · 试驾车", stage: "演练", model: "示例车辆",
    })) : [], monitor: { enabled: false, observations: [], next_at: null, last_scan_at: null } };
}

export function simulate(project: Project, c: Case): Project {
  const at = c.date + (c.key === "film" ? "T15:15:00+08:00" : "T07:20:00+08:00");
  return {...project, events: [{ id: c.key, type: c.key === "drive" ? "road" : "venue", title: c.incident, description: c.impact,
    source: "情景演练", reported_at: at, created_at: at, owner: c.key === "drive" ? "领航" : c.key === "film" ? "制片" : "带队",
    status: "待处理", affected: [{route_id: "a", segment: c.schedule[1][3], possible:false}], mitigated: [], history: [] }]};
}

export function applyBackup(project: Project, c: Case): Project {
  const route = project.routes[0];
  const v1 = active(route);
  if (!project.events.length || v1.number !== 1) return project;
  const v2: Revision = { ...v1, number: 2, title: c.start + " → " + c.backupStops.at(-1), destination: c.backupStops.at(-1)!,
    waypoints: c.backupStops, reason: c.incident + "，" + c.fallback + "（演练）", created_at: new Date().toISOString(),
    scenery: [], distance_m: c.newMeters, duration_s: c.newMinutes * 60,
    segments: [...v1.segments.filter(s => s.locked), ...segments(c, c.backupSchedule)].sort((a,b) => a.starts_at!.localeCompare(b.starts_at!)) };
  const field = route.field!;
  return { ...project, routes: [{...route, versions: [v1,v2], field:{...field, revision:field.revision + 1, tasks:field.tasks.map(t => ({...t,done:false}))}}, ...project.routes.slice(1)],
    events: project.events.map(e => ({...e, status:"处理中", mitigated:["a"]})) };
}
