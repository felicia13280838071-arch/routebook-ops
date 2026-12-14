"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { RouteMetrics, RouteSnapshot } from "./route-view";
import { Icon } from "./icons";
import { SiteBar } from "./navigation";
import { AlongRoute } from "./conditions";
import type { RouteConditions } from "./types";
import { active, api, formatDistance, formatTime, formatTravelTime, message, type PlanningSource, type Route } from "./types";

interface Plan {
  provider?: string;
  web_search?: boolean;
  title: string;
  routes: Route[];
  questions: string[];
  requirements: string[];
  transfers: string[];
  notes: string[];
  sources: PlanningSource[];
  context: string;
  draft_id: string | null;
  example: boolean;
}

interface Exchange {
  request: string;
  filename?: string;
  plan: Plan;
}

const MAX_ATTACHMENT_MB = 10;
const ATTACHMENT_HELP = `Word（.docx）或 PDF，${MAX_ATTACHMENT_MB} MB 以内`;

type PlannerEvent =
  | { type: "progress"; message: string }
  | { type: "error"; message: string }
  | { type: "result"; result: Plan };

function encodeDocument(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("无法读取文档，请重新选择。"));
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.readAsDataURL(file);
  });
}

async function readPlan(body: unknown, onProgress: (status: string) => void, signal: AbortSignal) {
  const response = await fetch("/api/planner", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal,
  });
  if (!response.ok || !response.body) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(
      typeof problem.detail === "string" ? problem.detail : "暂时无法连接到规划服务，请稍后重试。",
    );
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: Plan | undefined;

  function receive(line: string) {
    if (!line.trim()) return;
    const event: PlannerEvent = JSON.parse(line);
    if (event.type === "progress") onProgress(event.message);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "result") result = event.result;
  }

  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(receive);
    }
    receive(buffer + decoder.decode());
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (!result) throw new Error("规划中途断开，请重试。");
  return result;
}

function RouteCard({ route, draftId, refresh, busy }: { route: Route; draftId: string | null; refresh?: () => void; busy: boolean }) {
  const plan = active(route);
  const snapshotUrl = draftId
    ? `/api/planner/drafts/${encodeURIComponent(draftId)}/routes/${encodeURIComponent(route.id)}/snapshot?version=${plan.number}`
    : undefined;
  return <article className="agent-route">
    <div className="agent-route-head">
      <h3>{route.group}</h3>
      <span>{plan.window}</span>
    </div>
    <RouteMetrics plan={plan} className="agent-route-metrics" />
    <p className="agent-route-stops">{plan.waypoints.join(" → ")}</p>
    <RouteSnapshot plan={plan} src={snapshotUrl} demo={plan.data_source === "演练数据"} />
    <ol className="agent-legs">
      {plan.segments.map((leg, index) => <li key={index}>
        <div className="agent-leg-head"><strong>{leg.name}</strong>
          <span>{[formatDistance(leg.distance_m), formatTravelTime(leg.duration_s)].filter(Boolean).join(" · ")}</span>
        </div>
        {(leg.starts_at || leg.stay_minutes || leg.detail || !!leg.roads?.length) && <p>
          {[
            leg.starts_at && `${formatTime(leg.starts_at)} 出发`,
            leg.roads?.slice(0, 3).join(" → "),
            leg.detail,
            leg.stay_minutes && `停留 ${leg.stay_minutes} 分钟`,
          ].filter(Boolean).join(" · ")}
        </p>}
      </li>)}
    </ol>
    {draftId && <AlongRoute plan={plan} refresh={refresh} busy={busy} />}
  </article>;
}

function PlanList({ heading, items, className = "" }: { heading: string; items: string[]; className?: string }) {
  if (!items.length) return null;
  return <section className={"agent-list " + className}>
    <h3>{heading}</h3>
    <ul>{items.map((item, index) => <li key={index}>{item}</li>)}</ul>
  </section>;
}

function PlanReply({ plan }: { plan: Plan }) {
  const [routes, setRoutes] = useState(plan.routes);
  const [refreshing, setRefreshing] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function refresh(route: Route) {
    if (saved || saving || refreshing || !plan.draft_id) return;
    setRefreshing(route.id);
    setRefreshError("");
    try {
      const conditions = await api<RouteConditions>(`/planner/drafts/${plan.draft_id}/routes/${route.id}/conditions`, "POST");
      setRoutes(list => list.map(r => r.id === route.id ? { ...r, versions: [{ ...active(r), conditions }] } : r));
    } catch (failure) { setRefreshError(message(failure)); }
    finally { setRefreshing(""); }
  }

  async function save() {
    if (!plan.draft_id || saving || saved) return;
    setSaving(true);
    setError("");
    try {
      const project = await api<{ id: string }>(`/planner/drafts/${plan.draft_id}/save`, "POST");
      setSaved(project.id);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }

  return <section className="agent-reply" aria-label="规划结果">
    <div className="agent-reply-head">
      <h2>{plan.routes.length || plan.transfers.length ? plan.title : "还需要确认一些信息"}</h2>
      {plan.example && <span className="agent-test">测试演练</span>}
    </div>
    {plan.provider && <div className="agent-trace">{plan.provider} 规划 · {plan.web_search ? "公开资料 "+plan.sources.length+" 条" : "已关闭网页搜索"}
      {routes.length > 0 && " · 高德算路 "+routes.length+" 条"}</div>}
    <PlanList heading="已考虑的条件" items={plan.requirements} />
    {plan.draft_id && <div className="agent-save">
      <a className="agent-submit" target="_blank" rel="noreferrer"
        href={`/book?${saved ? "project=" + encodeURIComponent(saved) : "draft=" + encodeURIComponent(plan.draft_id)}`}>
        <Icon name="book" size={17}/>{routes.length > 1 ? "路线比选与执行路书" : "决策依据与执行路书"}<Icon name="arrow" size={15}/>
      </a>
    </div>}
    {routes.map(route => <RouteCard key={route.id} route={route} draftId={plan.draft_id}
      refresh={saved || saving || (refreshing && refreshing !== route.id) ? undefined : () => refresh(route)}
      busy={refreshing === route.id} />)}
    {refreshError && <p className="agent-error" role="alert">{refreshError}</p>}
    <PlanList heading="转场安排" items={plan.transfers} />
    <PlanList heading="待核实" items={plan.notes} />
    {plan.sources.length > 0 && <details className="agent-details agent-sources">
      <summary>搜索资料（{plan.sources.length}）</summary>
      <ul>{plan.sources.map(source => <li key={source.url}>
        <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
        {source.date && <span>{source.date}</span>}
        {source.snippet && <p>{source.snippet}</p>}
      </li>)}</ul>
    </details>}
    <PlanList heading="请在对话中补充" items={plan.questions} className="agent-questions" />
    {plan.draft_id && <div className="agent-save">
      {saved
        ? <a className="agent-secondary" href={`/workspace?project=${encodeURIComponent(saved)}`}>在运营台查看 →</a>
        : <button className="agent-secondary" type="button" onClick={save} disabled={saving || !!refreshing}>
          {saving ? "正在保存…" : "保存到运营台"}
        </button>}
      {error && <p className="agent-error" role="alert">{error}</p>}
    </div>}
  </section>;
}

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<File>();
  const [documentText, setDocumentText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [webSearch, setWebSearch] = useState(true);
  const [services, setServices] = useState("正在读取规划服务配置…");
  const previewId = useRef(0);
  const [sample, setSample] = useState<string>();
  const [isExample, setExample] = useState(false);
  const [conversation, setConversation] = useState<Exchange[]>([]);
  const [pending, setPending] = useState<Pick<Exchange, "request" | "filename">>();
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const requestInFlight = useRef<AbortController | null>(null);
  const filePicker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const tail = useRef<HTMLDivElement>(null);
  const started = Boolean(pending || conversation.length);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/planner/settings", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data) throw new Error();
        if (typeof data.example === "string") setSample(data.example);
        setServices((data.provider ? data.provider + " 决策" : "模型未配置") + " · " +
          (data.amap ? "高德路线、天气与沿途换电站" : "高德未配置"));
      })
      .catch(() => { if (!controller.signal.aborted) setServices("暂未连接规划后端，请检查本机服务。"); });
    return () => {
      controller.abort();
      requestInFlight.current?.abort();
    };
  }, []);

  useEffect(() => {
    const area = input.current;
    if (area) {
      area.style.height = "auto";
      area.style.height = area.scrollHeight + "px";
    }
  }, [prompt, pending]);

  useEffect(() => {
    if (pending) tail.current?.scrollIntoView({ block: "end" });
  }, [pending]);

  function clearFile() {
    previewId.current += 1;
    setFile(undefined);
    setDocumentText("");
    setExtracting(false);
  }

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!selected) return;
    clearFile();
    if (!/\.(docx|pdf)$/i.test(selected.name) || selected.name.length > 255) {
      setError("请选择 Word（.docx）或 PDF 文档。");
      return;
    }
    if (selected.size === 0 || selected.size > MAX_ATTACHMENT_MB * 1024 * 1024) {
      setError(`请选择有内容且不超过 ${MAX_ATTACHMENT_MB} MB 的文档。`);
      return;
    }
    setFile(selected);
    setExample(false);
    setError("");
    const current = previewId.current;
    setExtracting(true);
    try {
      const data = await encodeDocument(selected);
      if (current !== previewId.current) return;
      const response = await api<{document: string}>("/planner/preview", "POST", { attachment: { name: selected.name, data } });
      if (current === previewId.current) setDocumentText(response.document);
    } catch (error) {
      if (current === previewId.current) { clearFile(); setError(message(error)); }
    } finally {
      if (current === previewId.current) setExtracting(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const request = prompt.trim();
    if (extracting || (!request && !documentText.trim()) || requestInFlight.current) return;
    const controller = new AbortController();
    requestInFlight.current = controller;
    const entry = { request, filename: file?.name };
    setError("");
    setPending(entry);
    setProgress("正在启动规划…");
    try {
      const history = conversation.filter(turn => !turn.plan.example).slice(-4).flatMap(turn => [
        { role: "user", text: turn.request.slice(0, 4000) || "上传了一份立项文档" },
        { role: "assistant", text: turn.plan.context },
      ]);
      const plan = await readPlan({
        prompt: request, document: documentText, web_search: webSearch, history, example: isExample && request === sample && !file,
      }, setProgress, controller.signal);
      setConversation(previous => [...previous, { ...entry, plan }]);
      setPrompt("");
      clearFile();
      setExample(false);
    } catch (failure) {
      if (!controller.signal.aborted) setError(message(failure));
    } finally {
      requestInFlight.current = null;
      setPending(undefined);
      setProgress("");
    }
  }

  function reset() {
    setConversation([]);
    setError("");
    setPrompt("");
    clearFile();
    setExample(false);
    input.current?.focus();
  }

  return <div className="planner-shell">
    <SiteBar>
      {started ? <button type="button" className="reader-action" onClick={reset} disabled={!!pending}>新建规划</button> :
        <a className="reader-action" aria-current="page" href="/">路线规划</a>}
      <a className="reader-action" href="/workspace">运营台</a>
      <a className="reader-action" href="/demo.html" target="_blank" rel="noreferrer">模拟演练</a>
    </SiteBar>
    <main className={`agent-main${started ? " agent-started" : ""}`}>
      {!started && <div className="agent-intro">
        <h1>规划一份路书</h1>
        <p>比较路线、天气和补能条件，生成可编辑的 Word 路书。</p>
      </div>}
      {started && <div className="agent-conversation">
        {conversation.map((turn, index) => <div className="agent-exchange" key={index}>
          <div className="agent-user">
            {turn.filename && <span>附件 · {turn.filename}</span>}
            {turn.request && <p>{turn.request}</p>}
          </div>
          <PlanReply plan={turn.plan} />
        </div>)}
        {pending && <div className="agent-exchange">
          <div className="agent-user">
            {pending.filename && <span>附件 · {pending.filename}</span>}
            {pending.request && <p>{pending.request}</p>}
          </div>
          <p className="agent-progress" role="status"><span aria-hidden="true" />{progress}</p>
        </div>}
        <div ref={tail} />
      </div>}
      <div className="agent-compose-area">
        {error && <p className="agent-error" role="alert">{error}</p>}
        <form className="agent-composer" onSubmit={submit}>
          <textarea
            ref={input} aria-label="路线规划需求" value={pending ? "" : prompt} maxLength={12000} rows={1}
            placeholder={conversation.length ? "继续补充或调整行程" : "写下出发地、目的地、时间和其他要求，或上传立项文档…"}
            disabled={!!pending}
            onChange={event => { setPrompt(event.currentTarget.value); setExample(false); setError(""); }}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {file && !pending && <section className="brief-review">
            <div className="agent-file">
              <span title={file.name}>{file.name}</span>
              <button type="button" aria-label="移除附件" onClick={() => { clearFile(); setError(""); }}>×</button>
            </div>
            {extracting ? <p role="status">正在本机读取正文…</p> : <>
              <label>将发给模型的正文 · 可直接删改
                <textarea aria-label="文档正文预览" maxLength={80000} value={documentText} rows={5}
                  onChange={event => setDocumentText(event.currentTarget.value)} />
              </label>
              <div>
                <button className="agent-text-button" type="button" onClick={() => setDocumentText(value =>
                  value.replace(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/g, "〔邮箱〕")
                    .replace(/(?<!\d)\d{17}[\dXx](?!\d)/g, "〔证件号〕")
                    .replace(/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)/g, "〔手机号〕")
                )}>隐藏常见手机号、邮箱和身份证号</button>
                <span>请再核对姓名、项目代号等信息。</span>
              </div>
            </>}
          </section>}
          <div className="agent-compose-actions">
            <input ref={filePicker} type="file" accept=".docx,.pdf" onChange={pick} hidden />
            <button type="button" className="attach" onClick={() => filePicker.current?.click()} disabled={!!pending}
              title={ATTACHMENT_HELP} aria-describedby="upload-hint">
              <Icon name="clip" size={18}/>{file ? "更换文档" : "上传文档"}
            </button>
            <label className="search-toggle">
              <input type="checkbox" aria-label="联网搜索公开资料" checked={webSearch} disabled={!!pending}
                onChange={event => setWebSearch(event.target.checked)}/>联网搜索
            </label>
            {pending ? <button type="button" className="agent-send" onClick={() => requestInFlight.current?.abort()}>停止等待</button> :
              <button type="submit" className="agent-send" disabled={extracting || (!prompt.trim() && !documentText.trim())}>
                {conversation.length ? "更新路书" : "生成路书"}<Icon name="arrow" size={17}/>
              </button>}
          </div>
        </form>
        <div className="agent-compose-meta">
          <span id="upload-hint">{file && !pending ? "提交后，模型将收到预览正文和需求，高德将收到地点。" : ATTACHMENT_HELP}</span>
          <span role="status">{services}</span>
          {sample && <button className="agent-text-button" type="button" disabled={!!pending} onClick={() => {
            setPrompt(sample); clearFile(); setError(""); setExample(true); input.current?.focus();
          }}>填入测试示例</button>}
        </div>
      </div>
    </main>
  </div>;
}
