"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { active, formatDistance, formatTime, formatTravelTime, type Project, type Route } from "../types";
import { brief, downloadText, newBoard, profiles, routeRisks, type FieldBoard, type Scenario, type Task } from "./model";
import { Quotes } from "./quotes";

export function RouteMark() {
  return <svg className="rb-mark" viewBox="0 0 38 38" aria-hidden="true">
    <rect width="38" height="38" rx="11" fill="currentColor"/>
    <path d="m7 25 8-14 6 10 5-7 5 9" fill="none" stroke="#dbfa72" strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round"/>
    <circle cx="28" cy="27" r="2.2" fill="#fff"/>
  </svg>;
}

type Update = (next: FieldBoard) => Promise<boolean>;

function Tasks({ board, save, busy }: {board: FieldBoard; save: Update; busy: boolean}) {
  const [edit, setEdit] = useState<number>();
  const [problem, setProblem] = useState("");
  const tasks = board.tasks;
  const count = tasks.filter(t => t.done).length;
  const change = (tasks: Task[]) => save({ ...board, tasks });
  async function upsert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title")).trim();
    const owner = String(data.get("owner")).trim();
    if (!title || !owner) return setProblem("请填写任务和负责人。");
    const next = [...tasks];
    next[edit ?? tasks.length] = { title, owner, done: false };
    if (await change(next)) setEdit(undefined);
  }
  return <section className="rb-panel rb-tasks">
    <div className="rb-line"><h2>出发前核对</h2><span className="rb-count">{count} / {tasks.length}</span></div>
    {!!tasks.length && <progress value={count} max={tasks.length} aria-label="已完成任务" />}
    {tasks.length === 0 && edit == null && <p className="rb-sub">选择一套分工模板，或直接添加自己的任务。</p>}
    {tasks.length > 0 && <p className="rb-sub">{count === tasks.length ? "清单已完成，通行和场地仍以现场核实为准。" : "勾选已核实事项。点击任务文字可修改分工。"}</p>}
    {tasks.map((t, i) => <div key={i} className={"rb-task" + (t.done ? " is-done" : "")}>
      <input type="checkbox" aria-label={"完成 " + t.title} checked={t.done} disabled={busy || edit != null}
        onChange={() => change(tasks.map((item,n) => i === n ? { ...item, done: !item.done } : item))}/>
      <button disabled={busy || edit != null} onClick={() => {setProblem(""); setEdit(i);}}><span>{t.title}</span><small>{t.owner}</small></button>
    </div>)}
    {edit != null ? <form className="rb-editor" onSubmit={upsert}>
      <label>任务<input name="title" maxLength={160} defaultValue={tasks[edit]?.title} required autoFocus /></label>
      <label>负责人或岗位<input name="owner" maxLength={100} defaultValue={tasks[edit]?.owner} required /></label>
      {problem && <p className="rb-warn" role="alert">{problem}</p>}
      <div className="rb-tools">{tasks[edit] && <button type="button" className="rb-link" disabled={busy}
        onClick={async () => {if (await change(tasks.filter((_, n) => n !== edit))) setEdit(undefined);}}>移除</button>}
        <button className="rb-btn" type="button" disabled={busy} onClick={() => setEdit(undefined)}>取消</button>
        <button className="rb-cta" disabled={busy}>保存</button></div>
    </form> : <div className="rb-tools rb-task-add"><button className="rb-link" disabled={busy || tasks.length >= 60} onClick={() => {setProblem("");setEdit(tasks.length);}}>＋ 添加任务</button>
      <select value="" disabled={busy || tasks.length >= 60} aria-label="添加分工模板" onChange={event => {
        const scenario = event.target.value as Scenario;
        const add = newBoard(scenario).tasks.filter(t => !tasks.some(old => t.title === old.title));
        void save({...board, scenario, tasks: [...tasks, ...add]});
      }}><option value="" disabled>{tasks.length ? "追加模板" : "选择模板"}</option>
        {(["drive","film","visit"] as const).map(k => <option key={k} value={k}
          disabled={tasks.length + profiles[k].tasks.length > 60}>{profiles[k].name}</option>)}
      </select>
    </div>}
  </section>;
}

export function Handoff({project, route, board, close}: {project: Project; route: Route; board: FieldBoard; close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLTextAreaElement>(null);
  const [status, setStatus] = useState("");
  const [value] = useState(() => brief(project,route,board));
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setStatus("已复制，可粘贴到工作群。"); }
    catch { preview.current?.select(); setStatus("已选中内容，请手动复制。"); }
  }
  return <dialog ref={ref} className="rb-modal" onCancel={close} aria-labelledby="handoff-title">
    <div className="rb-line"><h2 id="handoff-title">交接执行单</h2><button className="rb-btn" onClick={close} aria-label="关闭执行单">×</button></div>
    <p className="rb-sub">包含当前路线的分工和未处理风险。报价、手册正文及上传原件不随单导出。</p>
    <textarea readOnly ref={preview} aria-label="执行单正文" value={value} />
    {status && <p role="status" className="rb-sub">{status}</p>}
    <div className="rb-tools"><button className="rb-btn" onClick={() => downloadText(project.name+"-"+route.label+"-V"+active(route).number, value)}>下载 TXT</button>
      <button className="rb-cta" onClick={copy}>复制给团队</button></div>
  </dialog>;
}

export function FieldDesk({project, route, save, busy, control, snapshot, goMonitor, replan, extra}: {
  project: Project; route: Route; save: Update; busy: boolean; control?: ReactNode;
  snapshot?: ReactNode; goMonitor?: () => void; replan?: () => void; extra?: ReactNode;
}) {
  const plan = active(route);
  const board = route.field ?? newBoard();
  const [handoff, setHandoff] = useState(false);
  const [tab, setTab] = useState<"timeline"|"quotes"|"changes">("timeline");
  const risks = routeRisks(project, route);
  const scene = plan.scenery[0];
  const vehicle = project.vehicles.find(v => v.id === route.vehicle_id);
  const observation = project.monitor.observations.find(o => o.route_id === route.id && o.number === plan.number);
  const schedule = plan.segments;
  const slot = (time: string | null) => formatTime(time).split(" ").at(-1);
  return <div className="rb">
    <section className={"rb-cover" + (!scene ? " rb-no-photo" : "")}>
      {scene && <img className="rb-photo" src={scene.image} referrerPolicy="no-referrer" alt="" />}
      <div className="rb-shade"/>
      <div className="rb-cover-info">
        <div className="rb-kicker"><span className="rb-v">V{plan.number}</span>{route.label}　/　{route.group}　·　{plan.window}</div>
        <h1>{plan.title}</h1>
        <div className="rb-stats">
          <div><span>{plan.travel_mode === "walk" ? "步行距离" : "自驾距离"}</span><strong>{formatDistance(plan.distance_m) || "待核实"}</strong></div>
          <div><span>预计在途</span><strong>{formatTravelTime(plan.duration_s) || "待核实"}</strong></div>
          {plan.tolls != null && plan.travel_mode !== "walk" && <div><span>预估过路费</span><strong>{plan.tolls} 元</strong></div>}
          {vehicle && <div><span>当前用车</span><strong>{vehicle.name}</strong></div>}
        </div>
      </div>
      {scene && <a className="rb-credit" href={scene.source} rel="noreferrer" target="_blank">参考图 · {scene.credit} ↗</a>}
    </section>
    <div className="rb-bar">
      <div className="rb-bar-tabs" aria-label="执行单内容">{([["timeline","行程安排"],["quotes","费用核价"],["changes","版本记录"]] as const).map(([key,name]) =>
        <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{name}</button>
      )}</div>
      <div className="rb-tools">{extra}
        <button className="rb-cta" disabled={busy} onClick={() => setHandoff(true)}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M10 13V2M6 6l4-4 4 4M3 11v6h14v-6"/></svg>
          导出执行单</button>
      </div>
    </div>
    <div className="rb-grid">
      <section className="rb-panel rb-main">
        {tab === "timeline" && <>
          <div className="rb-line"><h2>路线与时间</h2><span className="rb-sub">{project.demo ? "模拟数据" : plan.data_source} · 北京时间</span></div>
          {snapshot}
          <ol className="rb-path" aria-label="途经顺序">{plan.waypoints.map((name,i) => <li key={i}>{name}</li>)}</ol>
          {plan.transfer && <p className="rb-sub">{plan.transfer}</p>}
          <ol className="rb-schedule">{schedule.map((s,i) => <li key={i}>
            <div className="rb-timing"><strong>{s.starts_at ? slot(s.starts_at) : "待定"}</strong><small>{s.starts_at && formatTime(s.starts_at).split(" ")[0]}</small></div>
            <div className="rb-pin" aria-hidden="true"><i/></div>
            <div className="rb-event">
              <div><b>{s.name}</b> {s.locked && <small>已锁定</small>}</div>
              <p>{[s.kind,formatDistance(s.distance_m),formatTravelTime(s.duration_s),s.ends_at && ("至 " + formatTime(s.ends_at)),s.stay_minutes ? ("停留 " + s.stay_minutes + " 分钟") : ""].filter(Boolean).join(" · ")}</p>
              {s.detail && <p>{s.detail}</p>}
            </div>
          </li>)}</ol>
          {project.planning_context?.verify.length ? <details><summary>待核实事项</summary>
            {project.planning_context.verify.map((v,i) => <p className="rb-sub" key={i}>{v}</p>)}</details> : null}
        </>}
        {tab === "quotes" && <Quotes items={board.quotes} version={plan.number} busy={busy} save={quotes => save({...board,quotes})}/>}
        {tab === "changes" && <>
          <h2>版本记录</h2>
          {route.versions.slice().reverse().map(v => <article className="rb-revision" key={v.number}>
            <strong>V{v.number} · {v.title}</strong> {v.number === plan.number && <small>当前</small>}
            <p>{v.reason}</p><p className="rb-sub">{v.waypoints.join(" → ")}</p>
            <p className="rb-sub">{[formatDistance(v.distance_m), formatTravelTime(v.duration_s), formatTime(v.created_at)].filter(Boolean).join(" · ")}</p>
            <details><summary>查看行程</summary>{v.segments.map((s,i) => <p className="rb-sub" key={i}>{formatTime(s.starts_at)}　{s.name}{s.locked && " · 已锁定"}</p>)}</details>
          </article>)}
        </>}
      </section>
      <aside className="rb-side">
        {control || <section className={"rb-panel rb-signal" + (risks.length ? " rb-danger":"")}>
          <div className="rb-line"><h2>现场动态</h2><button className="rb-link" onClick={goMonitor}>风险监测 ↗</button></div>
          {risks.length > 0 ? risks.map(e => <p key={e.id}>{e.title} · {e.owner} · {e.status}</p>) : <p>暂无匹配的未处理事件。出发前请核实通行和场地状态。</p>}
          {observation && <p className="rb-sub">{formatTime(project.monitor.last_scan_at)} · {observation.traffic}</p>}
          {replan && <button className="rb-btn" disabled={busy} onClick={replan}>调整路线与时间</button>}
        </section>}
        <Tasks board={board} save={save} busy={busy}/>
      </aside>
    </div>
    {handoff && <Handoff project={project} route={route} board={board} close={() => setHandoff(false)}/>}
  </div>;
}
