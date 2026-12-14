"use client";

import { useState } from "react";
import { formatDistance, formatTime, latestConditions, type Forecast, type Observation, type Revision } from "./types";

function WeatherRow({ item, label }: { item: Forecast; label: string }) {
  const live = item.live;
  const target = item.days.find(day => day.date === item.visit_date);
  const text = (day: Forecast["days"][number]) => [
    day.day === day.night ? day.day : [day.day, day.night].filter(Boolean).join(" / "),
    day.low !== "" && day.high !== "" ? day.low + " 至 " + day.high + "°C" : "温度待核实"
  ].filter(Boolean).join(" · ");
  return <div className="way-weather">
    <div><strong>{label} · {item.location}</strong>
      <span>{item.area || live?.city || "行政区待核实"}</span></div>
    <div>{live ? <><b>{[live.weather, live.temperature && live.temperature+"°C",
        live.winddirection && live.winddirection + "风", live.windpower && live.windpower + " 级"].filter(Boolean).join(" · ") || "实况待核实"}</b>
        <span>实况发布 {live.reporttime || "时间未知"}</span></> : <span>{item.live_error || "暂无实况"}</span>}</div>
    <div>{item.error ? <span>{item.error}</span> : <>
      {item.visit_date && <span>{item.visit_date} {target ? text(target) : "暂无对应预报"}</span>}
      {item.days.length > 0 && <details>
        <summary>查看 {item.days.length} 天预报</summary>
        {item.days.map(day => <span key={day.date}>{day.date}　{text(day)}</span>)}
        <span>发布于 {item.reported_at || "时间未知"}</span>
      </details>}
    </>}</div>
  </div>;
}

export function AlongRoute({ plan, observation, busy, refresh }: {
  plan: Revision; observation?: Observation; busy?: boolean; refresh?: () => void;
}) {
  const [all, setAll] = useState(false);
  const [nio, setNio] = useState(false);
  const data = latestConditions(plan, observation);
  const driving = plan.travel_mode !== "walk";
  const restricted = plan.swap_network === "nio";
  const stations = (data?.stations || []).filter(s => !nio || s.nio);
  const advice = plan.advice;
  if (!data && !refresh) return null;
  return <div className="way-data">
    {advice && <div className="way-decision">
      <strong>{advice.provider} 规划建议</strong> <small>生成于 {formatTime(advice.checked_at)}</small>
      <p>{advice.text}</p>
      {data && Date.parse(data.checked_at) > Date.parse(advice.checked_at) && <small>沿途信息已更新，以上建议基于上次规划时的数据。</small>}
      {advice.sources.map((source,i) => <a key={i} href={source.url} target="_blank" rel="noreferrer">[{i+1}] {source.title} ↗</a>)}
    </div>}
    <div className="way-top">
      <strong>高德沿途信息</strong>
      {data && <small>查询于 {formatTime(data.checked_at)} · 北京时间</small>}
      {refresh && <button type="button" disabled={busy} onClick={refresh}>{busy ? "查询中…" : "刷新沿途信息"}</button>}
    </div>
    {!data && <p>此版本尚未查询。点击刷新获取沿途信息。</p>}
    {data && <>
      <div className="way-heading">途经点天气 <small>按行政区查询 · 实况与行程日预报分开显示</small></div>
      {data.forecasts.map((item,i) => <WeatherRow key={i} item={item}
        label={i === 0 ? "起点" : i === data.forecasts.length-1 ? "终点" : "途经 "+i} />)}
    </>}
    {data && driving && <>
      <div className="way-heading">
        {restricted ? "蔚来换电站" : "换电站"}候选 · {stations.length} 处
        {!restricted && data.stations.length > 0 &&
          <label><input type="checkbox" checked={nio} onChange={e => { setNio(e.target.checked); setAll(false); }} /> 只看蔚来</label>}
      </div>
      <small>沿轨迹采样 {data.station_samples} 处，筛选距路线 5 公里以内的地点。距离为直线偏移，实际绕行、车道方向、库存及排队请在运营商 App 核实。</small>
      {data.station_warning && <p className="way-warn" role="status">{data.station_warning}</p>}
      {!stations.length && <p>本次采样没有匹配的候选站，请结合运营商地图复核。</p>}
      {stations.slice(0, all ? undefined : 3).map(s => <div className="way-station" key={s.id}>
        <div><b>{s.name}</b><span>{s.address || "地址待确认"}</span>
          <span>约在路线 {formatDistance(s.along_m)} 处 · 距轨迹约 {formatDistance(s.offset_m)}</span></div>
        <a href={"https://uri.amap.com/marker?position="+s.lng+","+s.lat+"&name="+encodeURIComponent(s.name)+"&coordinate=gaode"}
           target="_blank" rel="noreferrer">高德定位 ↗</a>
      </div>)}
      {stations.length > 3 && <button type="button" onClick={() => setAll(v => !v)}>{all ? "收起站点" : "查看全部 "+stations.length+" 处"}</button>}
    </>}
  </div>;
}
