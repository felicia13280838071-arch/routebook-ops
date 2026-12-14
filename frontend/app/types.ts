import type { FieldBoard } from "./field/model";

export interface ProjectSummary {
  id: string;
  name: string;
  region: string;
  demo: boolean;
}

export interface Place {
  id: string;
  name: string;
  address: string;
  adcode: string;
  lng: number;
  lat: number;
}

export interface Scenery {
  name: string;
  caption: string;
  // Local licensed reference photo, or user-supplied HTTPS reference.
  image: string;
  source: string;
  credit: string;
  season: string;
}

export interface PlanningSource {
  title: string;
  url: string;
  date: string;
  snippet: string;
}

export interface Segment {
  kind: string;
  name: string;
  detail: string;
  starts_at: string | null;
  ends_at: string | null;
  distance_m?: number | null;
  duration_s?: number | null;
  stay_minutes?: number | null;
  roads?: string[];
  locked?: boolean;
}

export interface Revision {
  conditions?: RouteConditions;
  swap_network?: "nio" | "all";
  advice?: { provider: string; text: string; checked_at: string; sources: PlanningSource[] };
  number: number;
  title: string;
  destination: string;
  window: string;
  created_at: string;
  reason: string;
  distance_m: number | null;
  duration_s: number | null;
  tolls?: number | null;
  waypoints: string[];
  segments: Segment[];
  scenery: Scenery[];
  shape: [number, number][];
  points?: Place[];
  avoid_highways?: boolean;
  transfer?: string;
  travel_mode?: "drive" | "walk";
  depart_date?: string | null;
  data_source: string;
}

export interface Route {
  field?: FieldBoard;
  id: string;
  label: string;
  group: string;
  vehicle_id: string | null;
  versions: Revision[];
  alternative: { title: string; destination: string; conditions: string } | null;
}

export interface Incident {
  id: string;
  type: string;
  title: string;
  description: string;
  status: "待处理" | "处理中" | "已关闭";
  source: string;
  source_url?: string;
  owner: string;
  reported_at: string;
  created_at: string;
  starts_at?: string;
  ends_at?: string | null;
  direction?: string;
  vehicle_class?: string;
  target?: string;
  scenario?: string;
  vehicle_id?: string;
  location?: string;
  evidence?: string[];
  affected: { route_id: string; segment: string; possible: boolean }[];
  mitigated: string[];
  history: { at: string; status: string; note: string }[];
}

export interface Vehicle {
  id: string;
  name: string;
  model: string;
  stage: string;
}

export interface Manual {
  id: string;
  title: string;
  model: string;
  edition: string;
  source_url: string | null;
  demo: boolean;
}

export interface Match {
  title: string;
  reference: string;
  text: string;
}

export interface ManualResult {
  manual: Manual;
  matches: Match[];
}

interface ForecastDay {
  date: string;
  day: string;
  night: string;
  high: string;
  low: string;
}

export interface Forecast {
  visit_date?: string | null;
  live?: { city: string; weather: string; temperature: string; winddirection: string; windpower: string; reporttime: string } | null;
  live_error?: string;
  location?: string;
  area: string;
  reported_at: string;
  days: ForecastDay[];
  error?: string;
}

export interface RouteConditions {
  checked_at: string;
  forecasts: Forecast[];
  stations: (Place & {nio: boolean; offset_m: number; along_m: number})[];
  station_samples: number;
  station_warning: string;
}

export interface Observation extends Partial<Forecast>, Partial<RouteConditions> {
  route_id: string;
  number: number;
  forecasts?: Forecast[];
  traffic: string;
}

export interface Project extends ProjectSummary {
  routes: Route[];
  planning_context?: {
    requirements: string[];
    transfers: string[];
    verify: string[];
    sources: PlanningSource[];
  };
  vehicles: Vehicle[];
  events: Incident[];
  manuals: Manual[];
  monitor: {
    enabled: boolean;
    last_scan_at: string | null;
    next_at: string | null;
    observations: Observation[];
  };
}

export type Surface = "route" | "field" | "monitor" | "knowledge" | "history";

export function active(route: Route) {
  return route.versions[route.versions.length - 1];
}

export function latestConditions(plan: Revision, now?: Observation): RouteConditions | undefined {
  if (now?.number === plan.number && now.checked_at && now.stations && now.forecasts) {
    return {checked_at: now.checked_at, forecasts: now.forecasts, stations: now.stations,
      station_warning: now.station_warning || "", station_samples: now.station_samples ?? 0};
  }
  return plan.conditions;
}

export const shortTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatDistance(value: number | null | undefined) {
  return value == null ? "" : value < 1000 ? `${Math.round(value)} 米` : `${Number((value / 1000).toFixed(1))} 公里`;
}

export function formatTravelTime(value: number | null | undefined) {
  if (value == null) return "";
  const minutes = Math.max(1, Math.round(value / 60));
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours ? hours + " 小时" : "", remainder ? remainder + " 分钟" : ""].filter(Boolean).join(" ");
}

export function formatTime(value: string | null | undefined) {
  if (!value) return "时间待定";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : shortTime.format(date);
}

export function localInputTime(value = new Date()) {
  return new Date(value.valueOf() + 8 * 3600_000).toISOString().slice(0, 16);
}

export function isoTime(value: string) {
  return value ? value + ":00+08:00" : undefined;
}

export async function api<T>(path: string, method = "GET", payload?: unknown): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    cache: "no-store",
    ...(payload === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const messages = Array.isArray(data.detail)
      ? data.detail.map((item: { msg?: string }) => item.msg?.replace("Value error, ", "")).filter(Boolean)
      : [];
    throw new Error(
      typeof data.detail === "string" ? data.detail
      : messages.length ? messages.join("；")
      : "当前无法连接到后端，请确认 FastAPI 服务已启动。",
    );
  }
  return response.json();
}

export function message(error: unknown): string {
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message)) {
    return "连接中断，请确认本地服务运行正常后重试。";
  }
  return error instanceof Error ? error.message : "操作未完成，请稍后重试。";
}
