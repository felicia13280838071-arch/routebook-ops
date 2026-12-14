"use client";
import { AlongRoute } from "../conditions";

import { useCallback, useEffect, useRef, useState } from "react";
import { type DialogState, ProjectDialog } from "../dialogs";
import { HistoryView, KnowledgeView, MonitorView } from "../panels";
import { RouteView, RouteSnapshot } from "../route-view";
import { FieldDesk, RouteMark } from "../field/desk";
import { active, api, message, type Project, type ProjectSummary, type Surface } from "../types";

const views: { id: Surface; name: string; icon: string }[] = [
  { id: "field", name: "现场执行单", icon: "▧" },
  { id: "route", name: "路书与风景", icon: "⌘" },
  { id: "monitor", name: "风险监测", icon: "◉" },
  { id: "knowledge", name: "车辆与手册", icon: "▤" },
  { id: "history", name: "变更记录", icon: "◷" },
];

export default function Home() {
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<Project>();
  const [routeId, setRouteId] = useState("");
  const [surface, setSurface] = useState<Surface>("field");
  const [dialog, setDialog] = useState<DialogState>();
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [initial, setInitial] = useState(true);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const route = project?.routes.find(item => item.id === routeId) || project?.routes[0];

  const load = useCallback(async () => {
    setInitial(true);
    setError("");
    try {
      const result = await api<ProjectSummary[]>("/projects");
      setList(result);
      const requested = new URLSearchParams(window.location.search).get("project");
      const selected = requested ? result.find(item => item.id === requested) : result[0];
      if (requested && !selected) {
        window.history.replaceState(null, "", "/workspace");
        throw new Error("此项目在当前工作区不可用。重新连接可返回项目列表。");
      }
      setProject(selected ? await api<Project>("/projects/" + selected.id) : undefined);
    } catch (err) { setError(message(err)); }
    finally { setInitial(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const monitoredProject = project?.monitor.enabled ? project.id : undefined;
  useEffect(() => {
    if (!monitoredProject || busy || dialog) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const update = await api<Project>("/projects/" + monitoredProject);
        if (!cancelled && !operation.current) setProject(current => current?.id === update.id ? update : current);
      } catch {
        // Preserve the last timestamped snapshot until the next refresh.
      }
    }, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [monitoredProject, busy, dialog]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function select(id: string) {
    if (operation.current || id === project?.id) return;
    operation.current = true;
    setBusy(true);
    setError("");
    setToast("");
    try {
      setProject(await api<Project>("/projects/" + id));
      setRouteId("");
      setSurface("field");
      window.history.replaceState(null, "", "/workspace?project=" + encodeURIComponent(id));
    } catch (err) { setError(message(err)); }
    finally { operation.current = false; setBusy(false); }
  }

  function open(next: DialogState) {
    setError("");
    setDialog(next);
  }

  async function mutate(path: string, method = "POST", data?: unknown, success = "已保存") {
    if (operation.current) return false;
    operation.current = true;
    setBusy(true);
    setError("");
    setToast("");
    try {
      const next = await api<Project>(path, method, data);
      setProject(next);
      if (next.id !== project?.id) {
        const { id, name, region, demo } = next;
        setList(old => old.some(item => item.id === id) ? old : [...old, { id, name, region, demo }]);
        setRouteId("");
        setSurface("field");
        window.history.replaceState(null, "", "/workspace?project=" + encodeURIComponent(next.id));
      }
      if (dialog?.kind === "replan" || dialog?.kind === "alternative") {
        if (dialog.route) setRouteId(dialog.route.id);
        setSurface("field");
      }
      if (dialog?.kind === "report") setSurface("monitor");
      setDialog(undefined);
      setToast(success);
      return true;
    } catch (err) { setError(message(err)); return false; }
    finally { operation.current = false; setBusy(false); }
  }

  const pending = project?.events.filter(event => event.status !== "已关闭").length || 0;
  return <div className="shell">
    <aside className="sidebar">
      <a className="brand" href="/" aria-label="回到路书助手">
        <RouteMark/>
        <div>路书运营台<small>ROUTEBOOK OPS</small></div>
      </a>
      <div className="side-label">项目</div>
      <nav className="project-nav" aria-label="切换项目">
        {list.map(item => <button key={item.id} disabled={busy || initial} onClick={() => select(item.id)}
          className={"project-link " + (item.id === project?.id ? "selected" : "")}
          aria-current={item.id === project?.id ? "true" : undefined}>
          <span className="project-initial">{item.name.slice(0, 1)}</span>
          <span><strong>{item.name}</strong><small>{item.region}</small></span>
        </button>)}
      </nav>
      <div className="side-label">工作台</div>
      <nav className="view-nav" aria-label="工作台">
        {views.map(view => <button key={view.id} disabled={!project || busy}
          onClick={() => { setError(""); setSurface(view.id); }}
          className={surface === view.id ? "selected" : ""}
          aria-current={surface === view.id ? "page" : undefined}>
          <span className="nav-icon" aria-hidden="true">{view.icon}</span>
          {view.name}
          {view.id === "monitor" && pending > 0 && <span className="nav-count">{pending}</span>}
        </button>)}
      </nav>
      <div className="side-foot"><span />{project?.demo ? "本地演练" : "本地项目"}</div>
    </aside>
    <main className="dashboard">
      {project && route ? <>
        <header className="main-header">
          <div><div className="breadcrumb">{project.region} <b>/</b> {views.find(view => view.id === surface)?.name}</div>
            <div className="heading-line"><h1>{project.name}</h1>{project.demo && <span className="pill teal">演练项目</span>}</div>
          </div>
          <div style={{display:"flex", flexWrap:"wrap", gap:8}}>
            <a className="button" href={`/book?project=${encodeURIComponent(project.id)}`} target="_blank" rel="noreferrer">决策与执行路书 ↗</a>
            <a className="button primary" href="/">对话规划</a>
          </div>
        </header>
        {error && !dialog && <p className="form-error global-error" role="alert">{error}</p>}
        {(surface === "route" || surface === "field") && <>
          <div className="route-tabs" aria-label="选择路线">
            {project.routes.map(item => <button key={item.id}
              className={item.id === route.id ? "selected" : ""} aria-pressed={item.id === route.id}
              disabled={busy} onClick={() => setRouteId(item.id)}><b>{item.label}</b> {item.group}</button>)}
          </div>
          {surface === "field" ? <FieldDesk key={project.id + route.id + ":" + active(route).number}
            project={project} route={route} busy={busy}
            goMonitor={() => { setError(""); setSurface("monitor"); }}
            replan={project.demo ? undefined : () => open({ kind: "replan", route })}
            snapshot={<>
              {active(route).shape.length > 1 && <RouteSnapshot plan={active(route)} demo={project.demo}
                src={`/api/projects/${encodeURIComponent(project.id)}/routes/${encodeURIComponent(route.id)}/snapshot?version=${active(route).number}`} />}
              {!project.demo && <AlongRoute plan={active(route)} busy={busy}
                observation={project.monitor.observations.find(o => o.route_id === route.id && o.number === active(route).number)}
                refresh={() => mutate("/projects/" + project.id + "/scan", "POST", undefined, "已更新本项目沿途信息")} />}
            </>}
            save={board => mutate(`/projects/${project.id}/routes/${route.id}/field`, "PUT",
              { ...board, version: active(route).number }, "执行单已保存")} />
          : <RouteView key={route.id} project={project} route={route}
            goMonitor={() => { setError(""); setSurface("monitor"); }}
            replan={() => open({ kind: "replan", route })}
            addPhoto={() => open({ kind: "photo", route })} />}
        </>}
        {surface === "monitor" && <MonitorView project={project} open={open} busy={busy}
          request={(path, method, data, success) => mutate("/projects/" + project.id + path, method, data, success)} />}
        {surface === "knowledge" && <KnowledgeView key={project.id} project={project} open={open} />}
        {surface === "history" && <HistoryView key={project.id} project={project} />}
        {dialog && <ProjectDialog project={project} dialog={dialog} busy={busy} error={error} send={mutate}
          close={() => { setError(""); setDialog(undefined); }} />}
      </> : <section className="panel load-state">
        <h1>{initial ? "正在载入运营台…" : error ? "运营台暂不可用" : "还没有保存的路线"}</h1>
        {error && <p role="alert" className="form-error">{error}</p>}
        {!initial && (error
          ? <button className="button primary" onClick={load}>重新连接</button>
          : <a className="button primary" href="/">发起一次路线规划</a>)}
      </section>}
      {toast && <p className="toast" role="status">{toast}</p>}
    </main>
  </div>;
}
