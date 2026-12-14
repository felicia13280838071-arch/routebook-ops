"use client";

import { useState, type FormEvent } from "react";
import { WatchCard } from "./route-view";
import { AlongRoute } from "./conditions";
import { active, api, formatTime, message, type Incident, type ManualResult, type Project, type Route } from "./types";

export type DialogKind = "plan" | "replan" | "incident" | "take" | "close" | "alternative" | "spare" | "vehicle" | "report" | "manual" | "photo";
export type OpenDialog = (dialog: { kind: DialogKind; event?: Incident; route?: Route; result?: ManualResult; query?: string }) => void;
export type ProjectRequest = (path: string, method?: string, data?: unknown, success?: string) => Promise<boolean>;

export function MonitorView({ project, open, request, busy }: {
  project: Project; open: OpenDialog; request: ProjectRequest; busy: boolean;
}) {
  const replayed = project.events.some(event => event.scenario === "guozigou");
  const watch = project.monitor;
  return <>
    <section className="panel monitor-top">
      <div className="panel-title"><div><h2>路线监测</h2>
        <p>{project.demo ? "演练数据 · 这里的路况与预报均为模拟" : "高德天气实况与预报、沿线换电站及复算路况"}</p></div>
        <div className="actions">
          {!project.demo && <>
            <button className="button secondary" disabled={busy} onClick={() => request(
              "/monitor", "PUT", { enabled: !watch.enabled }, watch.enabled ? "已暂停定时查询" : "已开启定时查询",
            )}>{watch.enabled ? "暂停定时查询" : "每 15 分钟查询"}</button>
            <button className="button primary" disabled={busy} onClick={() => request("/scan", "POST", undefined, "已更新查询状态")}>立即查询</button>
          </>}
          {project.id === "ili" && <button className="button primary" disabled={busy || replayed}
            onClick={() => request("/replay", "POST", undefined, "已录入模拟封路通告")}>
            {replayed ? "封路通告已载入" : "演练果子沟封路"}
          </button>}
          <button className="button secondary" onClick={() => open({ kind: "incident" })}>录入异常</button>
        </div>
      </div>
      {!project.demo && <p className="note">
        {watch.enabled ? "定时查询已开启，在本地后端运行时有效。" : "定时查询已暂停。"}
        {watch.last_scan_at && " 最近查询 " + formatTime(watch.last_scan_at) + "。"}
        {" 交通管制和景区开放可录入官方公告或现场记录。"}
      </p>}
      <div className="watch-grid">{project.routes.map(route => {
        const plan = active(route);
        const obs = watch.observations.find(o => o.route_id === route.id && o.number === plan.number);
        return <article key={route.id}>
          <div className="line"><span className="pill neutral">{route.label}</span><h3>{plan.title}</h3></div>
          {project.demo || (!plan.conditions && !obs?.checked_at) ? <WatchCard demo={project.demo} observation={obs} />
            : <><p className="body-copy">{obs?.traffic || "立即查询可更新路况。"}</p>
              <AlongRoute plan={plan} observation={obs} /></>}
        </article>;
      })}</div>
    </section>
    <section className="panel events-panel">
      <div className="panel-title"><div><h2>异常处理</h2><p>按当前项目查看受影响车组和处理记录</p></div>
        <span className="pill neutral">{project.events.filter(event => event.status !== "已关闭").length} 项未关闭</span>
      </div>
      {project.events.length === 0
        ? <div className="empty">还没有异常记录。{project.id === "ili" && "载入演练通告后可查看影响和备选方案。"}</div>
        : project.events.map(event => <EventCard key={event.id} project={project} event={event} open={open} />)}
    </section>
  </>;
}

function EventCard({ project, event, open }: { project: Project; event: Incident; open: OpenDialog }) {
  const [copyNote, setCopyNote] = useState("");
  const vehicle = project.vehicles.find(item => item.id === event.vehicle_id);
  async function copy() {
    try {
      await navigator.clipboard.writeText([
        project.name, event.title, vehicle?.model, "发生时间 " + formatTime(event.reported_at),
        "地点 " + event.location, "现象 " + event.description, "负责人 " + event.owner,
        ...(event.evidence || []),
      ].filter(Boolean).join("\n"));
      setCopyNote("已复制售后摘要");
    } catch {
      setCopyNote("复制受浏览器限制，可选中事件文字手动复制。");
    }
  }
  return <article className="event-card">
    <div className="event-top">
      <div className="line"><span className={"pill " + (event.status === "已关闭" ? "neutral" : "amber")}>{event.status}</span><h3>{event.title}</h3></div>
      <span className="muted">{event.source} · {formatTime(event.reported_at)}</span>
    </div>
    <p className="body-copy">{event.description}</p>
    <div className="event-details">
      {event.starts_at && <span>生效 {formatTime(event.starts_at)} – {event.ends_at ? formatTime(event.ends_at) : "结束时间待核实"}</span>}
      {event.target && <span>{event.target} · {event.direction} · {event.vehicle_class}</span>}
      {event.location && <span>发生位置 {event.location}</span>}
      <span>跟进人 {event.owner}</span>
      {event.source_url && <a href={event.source_url} target="_blank" rel="noreferrer">公告原文</a>}
    </div>
    {!!event.evidence?.length && <ul className="reference-list">{event.evidence.map(item => <li key={item}>{item}</li>)}</ul>}
    {event.affected.length === 0 && <p className="note">未匹配到已录入的路书安排，请按公告范围复核。</p>}
    {event.affected.map(hit => {
      const route = project.routes.find(item => item.id === hit.route_id);
      if (!route) return null;
      const mitigated = event.mitigated.includes(route.id);
      const openEvent = event.status !== "已关闭" && !mitigated;
      const spare = project.vehicles.some(item => item.stage === "备用" && item.model === vehicle?.model);
      return <div className="impact" key={route.id}><div>
        <strong>{route.label} · {route.group}</strong>
        <p>{mitigated ? "此车组已调整" : (hit.possible ? "可能影响 " : "涉及 ") + hit.segment}</p>
      </div>
        {openEvent && event.type === "road" && route.alternative && <button className="button secondary small"
          onClick={() => open({ kind: "alternative", route, event })}>查看备选方案</button>}
        {openEvent && event.type === "vehicle" && spare && <button className="button secondary small"
          onClick={() => open({ kind: "spare", route, event })}>调入备用车</button>}
      </div>;
    })}
    <div className="actions event-actions">
      {event.status !== "已关闭" && <button className="text-button" onClick={() => open({ kind: "take", event })}>记录进展</button>}
      {event.status !== "已关闭" && <button className="text-button" onClick={() => open({ kind: "close", event })}>关闭事件</button>}
      {event.type === "vehicle" && <button className="text-button" onClick={copy}>复制售后摘要</button>}
      {copyNote && <span className="muted" role="status">{copyNote}</span>}
    </div>
    {!!event.history.length && <details><summary>处理记录（{event.history.length}）</summary>
      {event.history.map((log, index) => <div className="log-line" key={index}>
        <span>{formatTime(log.at)} · {log.status}</span><p>{log.note}</p>
      </div>)}
    </details>}
  </article>;
}

export function KnowledgeView({ project, open }: { project: Project; open: OpenDialog }) {
  const [manualId, setManualId] = useState(project.manuals[0]?.id || "");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<ManualResult>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const selected = project.manuals.find(item => item.id === manualId) || project.manuals[0];

  async function lookup(value: string) {
    if (!selected || value.trim().length < 2) {
      setError("请输入至少两个字的症状或告警关键字。");
      return;
    }
    setError("");
    setLoading(true);
    setResult(undefined);
    try {
      const res = await api<ManualResult>(`/projects/${project.id}/manuals/${selected.id}/lookup?q=${encodeURIComponent(value.trim())}`);
      setResult(res);
    } catch (err) { setError(message(err)); }
    finally { setLoading(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void lookup(query);
  }

  return <div className="content-grid">
    <section className="panel">
      <div className="panel-title"><div><h2>车型手册检索</h2>
        <p>选择适用版本，输入仪表原文或症状</p></div>
        <button className="button secondary small" onClick={() => open({ kind: "manual" })}>导入手册</button>
      </div>
      {selected ? <>
        <form onSubmit={submit} className="knowledge-form">
          <label>手册版本<select value={selected.id} onChange={event => { setManualId(event.target.value); setResult(undefined); }} disabled={loading}>
            {project.manuals.map(item => <option key={item.id} value={item.id}>{item.title} · {item.model} · {item.edition}</option>)}
          </select></label>
          {selected.demo && <p className="note">此为演练手册。现场使用时请导入对应车型、年款和版本的正式手册。</p>}
          <div className="search-inline">
            <input value={query} aria-label="告警关键字或症状" placeholder="例如：充电中断、胎压告警" maxLength={200}
              onChange={event => { setQuery(event.target.value); setResult(undefined); }} disabled={loading} />
            <button className="button primary" disabled={loading}>{loading ? "检索中…" : "找手册原文"}</button>
          </div>
          {selected.demo && <div className="actions">
            {["充电中断", "胎压告警"].map(word => <button type="button" className="quick" key={word} disabled={loading}
              onClick={() => { setQuery(word); void lookup(word); }}>{word}</button>)}
          </div>}
        </form>
        {error && <p role="alert" className="form-error">{error}</p>}
        {result && <div className="manual-results" aria-live="polite">
          {result.matches.length ? <>
            {result.matches.map((entry, index) => <article key={index}>
              <h3>{entry.title}</h3><div className="muted">{result.manual.title} · {result.manual.edition} · {entry.reference}</div>
              <blockquote>{entry.text}</blockquote>
              {result.manual.source_url && <a href={result.manual.source_url} target="_blank" rel="noreferrer">查看手册来源</a>}
            </article>)}
            <button className="button secondary" onClick={() => open({ kind: "report", result, query })} disabled={!project.vehicles.length}>据此登记故障</button>
          </> : <p className="note">所选手册中未找到相关段落。可尝试仪表原文或联系售后核实。</p>}
        </div>}
      </> : <p className="empty">当前项目暂无手册。可导入文本、Markdown 或粘贴手册章节。</p>}
    </section>
    <section className="panel">
      <div className="panel-title"><div><h2>车辆台账</h2><p>当前项目的试驾与备用车辆</p></div>
        <button className="button secondary small" onClick={() => open({ kind: "vehicle" })}>添加车辆</button>
      </div>
      {project.vehicles.map(vehicle => <div className="fleet-row" key={vehicle.id}>
        <div><strong>{vehicle.name}</strong><p>{vehicle.model}</p></div>
        <span className={"pill " + (vehicle.stage === "待售后确认" ? "amber" : "neutral")}>{vehicle.stage}</span>
      </div>)}
      {!project.vehicles.length && <p className="empty">尚未登记车辆。</p>}
      {!!project.vehicles.length && <button className="button secondary" onClick={() => open({ kind: "report" })}>登记车辆故障</button>}
      <p className="muted subtext">以手册原文定位检查项，车辆状态由现场或售后确认。</p>
    </section>
  </div>;
}

export function HistoryView({ project }: { project: Project }) {
  const [copyNote, setCopyNote] = useState("");
  async function copy(route: Route) {
    const current = active(route);
    try {
      await navigator.clipboard.writeText([
        project.name + " · " + route.label + " · V" + current.number,
        current.title + "｜" + current.window,
        "更新记录 " + current.reason,
        ...current.segments.map(item => formatTime(item.starts_at) + " " + item.name + (item.locked ? "（已锁定）" : "")),
      ].join("\n"));
      setCopyNote("已复制当前路书摘要");
    } catch { setCopyNote("浏览器未允许复制，请手动复制正文。"); }
  }
  return <section className="panel history">
    <div className="panel-title"><div><h2>路书版本</h2><p>按路线保留每次确认的安排</p></div></div>
    {!!copyNote && <p role="status" className="note">{copyNote}</p>}
    {project.routes.map(route => <div className="history-route" key={route.id}>
      <h3>{route.label} · {route.group}</h3>
      {route.versions.slice().reverse().map(revision => <details key={revision.number} open={revision.number === active(route).number}>
        <summary><span className="pill neutral">V{revision.number}</span> {revision.title}
          {revision.number === active(route).number && <span className="pill teal">当前版本</span>}
        </summary>
        <p className="body-copy">{revision.reason}</p>
        <p className="muted subtext">{formatTime(revision.created_at)}</p>
        <ul className="reference-list">{revision.segments.map((item, index) => <li key={index}>
          {formatTime(item.starts_at)} · {item.name}{item.locked ? "（已锁定）" : ""}
        </li>)}</ul>
        {revision.number === active(route).number && <button className="text-button" onClick={() => copy(route)}>复制当前摘要</button>}
      </details>)}
    </div>)}
  </section>;
}
