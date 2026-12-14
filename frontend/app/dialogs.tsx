"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { active, api, isoTime, localInputTime, message, type Incident, type ManualResult, type Place, type Project, type Route } from "./types";
import type { DialogKind } from "./panels";

export interface DialogState {
  kind: DialogKind;
  event?: Incident;
  route?: Route;
  result?: ManualResult;
  query?: string;
}

type Submit = (path: string, method: string, payload: unknown, success: string) => Promise<boolean>;

const titles: Record<DialogKind, string> = {
  plan: "规划新路线", replan: "重新规划路线", incident: "录入异常", take: "记录处理进展",
  close: "关闭事件", alternative: "确认备选方案", spare: "确认备用车",
  vehicle: "添加车辆", report: "登记车辆故障", manual: "导入车型手册", photo: "添加风景参考",
};

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-header"><h2 id="dialog-title">{title}</h2>
      <button className="close-button" aria-label="关闭窗口" onClick={close}>×</button>
    </div>
    {children}
  </dialog>;
}

function PlacePicker({ label, value, setPlace, required }: {
  label: string; value?: Place; setPlace: (point?: Place) => void; required?: boolean;
}) {
  const [name, setName] = useState(value?.name || "");
  const [matches, setMatches] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState("");

  async function search() {
    if (!name.trim()) { setStatus("先输入地点名。"); return; }
    setSearching(true);
    setMatches([]);
    setStatus("");
    try {
      const places = await api<Place[]>("/places?q=" + encodeURIComponent(name.trim()));
      setMatches(places);
      if (!places.length) setStatus("未找到地点，可加上城市名重试。");
    } catch (error) { setStatus(message(error)); }
    finally { setSearching(false); }
  }
  return <div className="place-picker">
    <label>{label + (required ? "" : "（可选）")}
      <div className="search-inline">
        <input aria-label={label} value={name} maxLength={80} autoComplete="off" disabled={searching}
          placeholder="例如：伊宁机场" onChange={event => { setName(event.target.value); setMatches([]); setStatus(""); setPlace(undefined); }}
          onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); void search(); }
          }} />
        <button className="button secondary small" type="button" disabled={searching} onClick={search}>{searching ? "查找中…" : "搜索地点"}</button>
      </div>
    </label>
    {status && <p className="muted" role="status">{status}</p>}
    {value && <p className="place-selected">已选 {value.name} · {value.address}</p>}
    {!!matches.length && <ul className="place-results">
      {matches.map(point => <li key={point.id}><button type="button" onClick={() => {
        setPlace(point); setName(point.name); setMatches([]);
      }}><strong>{point.name}</strong><span>{point.address}</span></button></li>)}
    </ul>}
  </div>;
}

type EditableStop = { key: number; point?: Place; stay: string; activity: string };

function Planner({ project, route, send, busy, error, close }: {
  project: Project; route?: Route; send: Submit; busy: boolean; error: string; close: () => void;
}) {
  const version = route ? active(route) : undefined;
  const points = version?.points || [];
  const serial = useRef(points.length + 2);
  const [stops, setStops] = useState<EditableStop[]>(() => Array.from({ length: Math.max(2, points.length) }, (_, key) => {
    const segment = version?.travel_mode && key > 0 ? version.segments[key - 1] : undefined;
    return { key, point: points[key], stay: String(segment?.stay_minutes ?? ""), activity: segment?.detail || "" };
  }));
  const updateStop = (key: number, change: Partial<EditableStop>) =>
    setStops(items => items.map(s => s.key === key ? { ...s, ...change } : s));
  const walking = version?.travel_mode === "walk";
  const [errorLocal, setErrorLocal] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (stops.some(s => !s.point)) { setErrorLocal("请逐一搜索并选中地点，或移除空白途经点。"); return; }
    const form = new FormData(event.currentTarget);
    setErrorLocal("");
    const payload = {
      name: route ? project.name : form.get("name"),
      group: route?.group || form.get("group"),
      depart_at: isoTime(String(form.get("depart_at"))),
      avoid_highways: form.has("avoid_highways"),
      transfer: form.get("transfer"),
      points: stops.map(s => s.point),
      stays: stops.slice(1).map(s => s.stay === "" ? null : Number(s.stay)),
      activities: stops.slice(1).map(s => s.activity.trim()),
      ...(version ? { version: version.number, reason: form.get("reason") } : {}),
    };
    const path = route ? `/projects/${project.id}/routes/${route.id}` : "/projects";
    await send(path, route ? "PUT" : "POST", payload, route ? "已保存新版本" : "已保存新路线");
  }
  return <form className="dialog-form" onSubmit={submit}>
    <p className="note">高德将重新计算{walking ? "步行" : "驾车"}路线。经停时长留空时，后续出发时间待定。直接经过请填 0。改线后需重新核实执行任务和报价。</p>
    {!route && <div className="form-grid">
      <label>项目名称<input name="name" maxLength={100} required placeholder="例如：吉林冬季试驾" /></label>
      <label>车组<input name="group" maxLength={100} required /></label>
    </div>}
    {stops.map((stop, i) => <section className="edit-stop" key={stop.key}>
      <PlacePicker label={i === 0 ? (walking ? "步行起点" : "驾车起点") : i === stops.length-1 ? "目的地" : "途经点 " + i}
        value={stop.point} setPlace={point => updateStop(stop.key, { point, activity: "", stay: "" })} required />
      {i > 0 && route && <div className="form-grid">
        <label>到达后安排<input maxLength={160} value={stop.activity} onChange={e=>updateStop(stop.key,{activity:e.target.value})}/></label>
        <label>停留分钟数<input type="number" min="0" max="720" value={stop.stay} onChange={e=>updateStop(stop.key,{stay:e.target.value})}/></label>
      </div>}
      {i > 0 && i < stops.length-1 && <button className="text-button" type="button"
        onClick={() => setStops(items => items.filter(s => s.key !== stop.key))}>移除此途经点</button>}
      {i === stops.length-2 && stops.length < 8 && <button className="text-button" type="button"
        onClick={() => {
          const added = { key: serial.current++, stay:"", activity:"" };
          setStops(items => [...items.slice(0,-1), added, items[items.length-1]]);
        }}>＋ 添加途经点</button>}
    </section>)}
    <div className="form-grid">
      <label>计划出发时间<input name="depart_at" type="datetime-local" required defaultValue={
        version?.segments[0]?.starts_at ? localInputTime(new Date(version.segments[0].starts_at)) : undefined
      } /></label>
      {!walking && <label className="check-field"><input name="avoid_highways" type="checkbox" defaultChecked={version?.avoid_highways} /> 避开高速</label>}
    </div>
    <label>抵达与运车备注（可选）<input name="transfer" maxLength={300} defaultValue={version?.transfer} placeholder="例如：北京组抵达伊宁后接车" /></label>
    {route && <label>变更原因<textarea name="reason" required maxLength={2000} rows={2} /></label>}
    <FormEnd busy={busy} close={close} error={errorLocal || error} label="算路并保存" />
  </form>;
}

function FormEnd({ busy, close, error, label }: { busy: boolean; close: () => void; error: string; label: string }) {
  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="dialog-actions">
      <button className="button secondary" type="button" onClick={close} disabled={busy}>取消</button>
      <button className="button primary" disabled={busy}>{busy ? "正在处理…" : label}</button>
    </div>
  </>;
}

export function ProjectDialog({ project, dialog, busy, close, send, error }: {
  project: Project; dialog: DialogState; busy: boolean; close: () => void; send: Submit; error: string;
}) {
  const [eventType, setEventType] = useState("road");
  const [manualText, setManualText] = useState("");
  const [localError, setLocalError] = useState("");
  const [vehicleId, setVehicleId] = useState(
    project.vehicles.find(vehicle => vehicle.model === dialog.result?.manual.model)?.id || project.vehicles[0]?.id || "",
  );
  const { kind, event, route, result, query } = dialog;
  const prefix = "/projects/" + project.id;
  const eventPath = prefix + "/events/" + event?.id;
  const roadNames = Array.from(new Set(
    project.routes.flatMap(item => active(item).segments.flatMap(segment => segment.roads || [])),
  ));
  const affectedVehicle = project.vehicles.find(item => item.id === event?.vehicle_id);
  const attachment = result?.manual.model === project.vehicles.find(vehicle => vehicle.id === vehicleId)?.model ? result : undefined;
  const closeForm = () => { if (!busy) close(); };

  async function submit(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    const form = new FormData(submission.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    switch (kind) {
      case "incident":
        return send(prefix + "/events", "POST", {
          type: eventType, title: value("title"), description: value("description"), owner: value("owner"),
          source: value("source"), source_url: value("source_url") || null,
          reported_at: isoTime(value("reported_at")), starts_at: isoTime(value("starts_at")), ends_at: isoTime(value("ends_at")),
          direction: value("direction") || "待核实", vehicle_class: value("vehicle_class") || "待核实",
          target: value("target"), route_id: value("route_id"),
        }, "已保存异常并匹配车组");
      case "take":
      case "close":
        return send(eventPath, "PATCH", { status: kind === "take" ? "处理中" : "已关闭", note: value("note") },
          kind === "take" ? "已记录进展" : "已关闭事件");
      case "alternative":
      case "spare":
        if (!route) return;
        return send(eventPath + "/" + kind, "POST", {
          route_id: route.id, version: active(route).number, note: value("note"),
          ...(kind === "spare" ? { spare_id: value("spare_id") } : {}),
        }, kind === "alternative" ? "已启用备选并更新路书" : "已调入备用车并更新路书");
      case "vehicle":
        return send(prefix + "/vehicles", "POST", {
          name: value("name"), model: value("model"), stage: value("stage"), route_id: value("route_id"),
        }, "已添加车辆");
      case "report":
        return send(prefix + "/vehicle-incidents", "POST", {
          vehicle_id: vehicleId, symptom: value("symptom"), location: value("location"),
          owner: value("owner"), occurred_at: isoTime(value("occurred_at")),
          manual_id: attachment?.manual.id || "",
          matched_sections: attachment?.matches.map(match => match.title) || [],
        }, "故障已登记，车辆待售后确认");
      case "manual":
        return send(prefix + "/manuals", "POST", {
          title: value("title"), model: value("model"), edition: value("edition"),
          source_url: value("source_url") || null, text: manualText,
        }, "已导入手册，可开始检索");
      case "photo":
        if (!route) return;
        return send(prefix + "/routes/" + route.id + "/scenery", "POST", {
          version: active(route).number, name: value("name"), season: value("season"),
          caption: value("caption"), image: value("image"), source: value("source"), credit: value("credit"),
        }, "已添加风景");
    }
  }

  return <Modal title={titles[kind]} close={closeForm}>
    {kind === "plan" || kind === "replan"
      ? <Planner project={project} route={route} send={send} close={closeForm} error={error} busy={busy} />
      : <form className="dialog-form" onSubmit={submit}>
        {kind === "incident" && <>
          <div className="form-grid">
            <label>异常类型<select value={eventType} onChange={e => setEventType(e.target.value)}>
              <option value="road">道路管制</option><option value="weather">天气预警</option>
              <option value="venue">场地变更</option><option value="transport">抵达或运输</option><option value="other">其他</option>
            </select></label>
            <label>负责人<input name="owner" required maxLength={100} placeholder="例如：车队负责人" /></label>
          </div>
          <label>事件标题<input name="title" required maxLength={100} /></label>
          <label>公告或现场记录<textarea name="description" rows={3} required maxLength={2000} /></label>
          <div className="form-grid">
            <label>来源类型<select name="source"><option>第三方线索</option><option>官方公告</option><option>现场核实</option></select></label>
            <label>原文链接<input name="source_url" type="url" placeholder="官方公告须填写" /></label>
          </div>
          {eventType === "road" ? <>
            <label>已录入路段<select name="target" required><option value="">请选择路段</option>
              {roadNames.map(road => <option key={road}>{road}</option>)}
            </select></label>
            <div className="form-grid">
              <label>适用方向<select name="direction">{["待核实", "双向", "去程", "返程"].map(x => <option key={x}>{x}</option>)}</select></label>
              <label>适用车辆<select name="vehicle_class">{["待核实", "全部车辆", "小客车", "运输货车"].map(x => <option key={x}>{x}</option>)}</select></label>
            </div>
          </> : <label>关联路线<select name="route_id" required>
            {project.routes.map(item => <option key={item.id} value={item.id}>{item.label} · {item.group}</option>)}
          </select></label>}
          <label>公告发布时间<input type="datetime-local" name="reported_at" required defaultValue={localInputTime()} /></label>
          <div className="form-grid">
            <label>影响开始<input type="datetime-local" name="starts_at" required /></label>
            <label>影响结束（公告未给可留空）<input type="datetime-local" name="ends_at" /></label>
          </div>
        </>}
        {(kind === "take" || kind === "close") && <>
          <p>{event?.title}</p><label>处理记录<textarea name="note" rows={4} maxLength={2000} required /></label>
        </>}
        {kind === "alternative" && route?.alternative && <>
          <div className="note"><strong>{route.label} · {route.alternative.title}</strong><p>{route.alternative.conditions}</p></div>
          <p className="body-copy">确认后生成新版路书，原有锁定的抵达、运输和返程安排会保留。</p>
          <label>核实结果<textarea name="note" rows={3} maxLength={2000} required placeholder="记录场地、车辆和拍摄时间的确认情况" /></label>
        </>}
        {kind === "spare" && route && <>
          <p className="body-copy">{route.label} · 当前用车 {affectedVehicle?.name}</p>
          <label>同车型备用车<select name="spare_id" required>
            {project.vehicles.filter(item => item.stage === "备用" && item.model === affectedVehicle?.model)
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>核实结果<textarea name="note" rows={3} maxLength={2000} required placeholder="记录备用车和交接安排确认情况" /></label>
        </>}
        {kind === "vehicle" && <>
          <div className="form-grid">
            <label>车辆代号<input name="name" maxLength={100} required placeholder="例如：A02" /></label>
            <label>车型和版本<input name="model" maxLength={100} required list="known-models" /></label>
          </div>
          <datalist id="known-models">{Array.from(new Set(project.manuals.map(item => item.model))).map(model => <option key={model} value={model} />)}</datalist>
          <div className="form-grid">
            <label>车辆状态<select name="stage"><option>可用</option><option>备用</option><option>待检查</option></select></label>
            <label>分配到路线<select name="route_id"><option value="">暂不分配</option>
              {project.routes.filter(item => !item.vehicle_id).map(item => <option key={item.id} value={item.id}>{item.label} · {item.group}</option>)}
            </select></label>
          </div>
        </>}
        {kind === "report" && <>
          <label>车辆<select value={vehicleId} onChange={e => setVehicleId(e.target.value)} required>
            {project.vehicles.map(item => <option key={item.id} value={item.id}>{item.name} · {item.model}</option>)}
          </select></label>
          <label>仪表原文或故障现象<textarea name="symptom" rows={3} maxLength={2000} required defaultValue={query} /></label>
          <div className="form-grid">
            <label>位置<input name="location" maxLength={100} required /></label>
            <label>跟进人<input name="owner" maxLength={100} required /></label>
          </div>
          <label>发生时间<input name="occurred_at" type="datetime-local" required defaultValue={localInputTime()} /></label>
          {attachment && <p className="note">将附上 {attachment.manual.title} · {attachment.manual.edition} 中匹配的段落。</p>}
        </>}
        {kind === "manual" && <>
          <label>手册名称<input name="title" maxLength={100} required /></label>
          <div className="form-grid">
            <label>适用车型（与车辆台账一致）<input name="model" maxLength={100} required /></label>
            <label>年款或版本<input name="edition" maxLength={100} required /></label>
          </div>
          <label>手册来源（可选）<input name="source_url" type="url" /></label>
          <label>选择文本文件<input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            setLocalError("");
            if (file.size > 600_000 || !/\.(txt|md)$/i.test(file.name)) {
              setLocalError("请选择不超过 600 KB 的 TXT 或 Markdown 文件。");
              return;
            }
            try {
              const contents = await file.text();
              if (contents.length > 180_000) {
                setLocalError("正文超过 18 万字，请分章节导入。");
                return;
              }
              setManualText(contents);
            } catch { setLocalError("读取文本失败，可复制手册正文后粘贴。"); }
          }} /></label>
          <label>手册正文<textarea rows={7} minLength={20} maxLength={180_000} required value={manualText}
            onChange={e => setManualText(e.target.value)} placeholder="可粘贴手册正文，用 Markdown 标题标出章节" /></label>
        </>}
        {kind === "photo" && <>
          <div className="form-grid">
            <label>点位名称<input name="name" maxLength={100} required /></label>
            <label>拍摄季节<input name="season" maxLength={100} required placeholder="例如：冬季实拍参考" /></label>
          </div>
          <label>图片 HTTPS 链接<input name="image" type="url" required /></label>
          <label>来源网页<input name="source" type="url" required /></label>
          <label>作者与授权<input name="credit" maxLength={100} required /></label>
          <label>机位与画面说明<textarea name="caption" rows={3} maxLength={2000} required /></label>
        </>}
        <FormEnd busy={busy} close={closeForm} error={error || localError}
          label={kind === "alternative" ? "应用到当前路书" : kind === "spare" ? "确认调车" : "保存"} />
      </form>}
  </Modal>;
}
