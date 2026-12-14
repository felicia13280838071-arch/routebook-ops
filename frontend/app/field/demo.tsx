import { createRoot } from "react-dom/client";
import { useState } from "react";
import { FieldDesk, RouteMark } from "./desk";
import { active, type Project } from "../types";
import { applyBackup, buildProject, cases, simulate } from "./demo-data";
import { profiles } from "./model";

const repository = "https://github.com/felicia13280838071-arch/routebook-ops";
const plannerUrl = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "/" : "http://127.0.0.1:3005/";

function Demo() {
  const [projects, setProjects] = useState(() => cases.map(buildProject));
  const [index, setIndex] = useState(0);
  const [team, setTeam] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [reset, setReset] = useState(false);
  const [cycle, setCycle] = useState(0);
  const c = cases[index];
  const project = projects[index];
  const route = project.routes[team];
  const changed = active(project.routes[0]).number > 1;
  const incident = project.events[0];
  function update(next: Project) {
    setProjects(p => p.map((item,i) => i === index ? next : item));
    setReset(false);
  }
  const panel = <section className={"rb-panel rb-signal" + (team === 0 && incident && !changed ? " rb-danger" : "")} aria-live="polite">
    {team !== 0 ? <>
      <div className="rb-kicker">B / 现场动态</div>
      <h2>{incident ? "本组不经过管制路段" : "两组独立执行"}</h2>
      <p>北京组经伊墩高速前往那拉提。{changed ? "A 线已改为棚拍，B 线仍沿用 V1。" : "切换到 A 线体验封路处置。"}</p>
      <button className="rb-btn" onClick={() => setTeam(0)}>查看 A 线 →</button>
    </> : !incident ? <>
      <div className="rb-kicker"><i/> 现场推演　01 / 03</div>
      <h2>{["如果大雪封了进山路？","如果夜景机位临时取消？","如果草场临时关闭？"][index]}</h2>
      <p>载入模拟通知，查看受影响的安排，保留已锁定的时间。</p>
      <button className="rb-cta" onClick={() => update(simulate(project,c))}>模拟{c.incident} <span>→</span></button>
    </> : !changed ? <>
      <div className="rb-kicker"><i/> 影响研判　02 / 03</div>
      <h2>{incident.title}</h2><p>{c.impact}</p>
      <strong>备选 · {c.fallback}</strong>
      <p>{c.backupSchedule[0][0]} 出发 · {c.newMeters >= 1000 ? c.newMeters/1000+" 公里" : c.newMeters+" 米"} · 约 {c.newMinutes} 分钟</p>
      <label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>模拟已核实{c.verify}</label>
      <button className="rb-cta" disabled={!confirmed} onClick={() => {update(applyBackup(project,c)); setConfirmed(false);}}>应用备选并生成 V2 →</button>
    </> : <>
      <div className="rb-kicker"><i/> 已更新　03 / 03</div>
      <h2>{c.fallback}</h2>
      <p>保留 {active(route).segments.filter(s => s.locked).length} 项锁定安排。任务已重置，请按新路线核对后导出执行单。</p>
      <strong>{project.routes.length > 1 ? "A 线 V2 · B 线仍为 V1" : "V1 已保留，可在版本记录中查看"}</strong>
    </>}
  </section>;
  return <div className="rb-demo">
    <header className="rb-header"><div>
      <div className="rb-wordmark"><RouteMark/>Routebook <b>Ops</b></div>
      <div className="rb-head-links"><span>交互演练 · 使用模拟数据</span>
        <a href={repository} target="_blank" rel="noreferrer">☆ GitHub ↗</a>
      </div>
    </div></header>
    <main>
      <section className="rb-live-link" aria-label="使用真实路线规划">
        <div><strong>要规划自己的路线？</strong>
          <p>本机完整版支持文档上传、Kimi 决策与搜索、高德算路、换电站和途经点天气。下方为模拟演练。</p>
        </div>
        <div className="rb-tools">
          <a href={repository+"#quickstart"} target="_blank" rel="noreferrer">安装说明</a>
          <a className="rb-full-link" href={plannerUrl} target="_blank" rel="noreferrer">打开本机完整版 ↗</a>
        </div>
      </section>
      <div className="rb-project">
        <div><div className="rb-brow">FIELD OPERATIONS <b>/</b> {c.region}</div><h2>{project.name}</h2></div>
        <nav aria-label="演练场景">{cases.map((item,i) => <button key={item.key} aria-pressed={index === i}
          onClick={() => {if (i !== index) {setIndex(i); setTeam(0); setConfirmed(false); setReset(false);}}}>{profiles[item.key].name}</button>)}</nav>
      </div>
      <div className="rb-project-line"><div className="rb-tools">{project.routes.map((r,i) =>
        <button className="rb-team" key={r.id} aria-pressed={i === team} onClick={() => {setTeam(i);setConfirmed(false);}}>{r.label} · {r.group}{incident && i === 0 && !changed && <i/>}</button>)}</div>
        <div className="rb-tools">{reset ? <><span className="rb-sub">清空本场演练的修改？</span><button className="rb-link" onClick={() => setReset(false)}>取消</button>
          <button className="rb-link" onClick={() => { update(buildProject(c));setTeam(0);setCycle(k=>k+1);setConfirmed(false);}}>确认重置</button></> :
          <button className="rb-link" onClick={() => setReset(true)}>↺ 重置演练</button>}</div>
      </div>
      <FieldDesk key={[c.key,team,cycle,active(route).number].join("-")} project={project} route={route} control={panel} busy={false}
        save={async board => {
          update({...project, routes: project.routes.map((r,i) => i === team ? {...r, field: {...board, revision:board.revision+1}} : r)});
          return true;
        }}/>
      <footer><span>离线演练 · 刷新即重置 · 路线仅作示意</span><a href={repository+"#quickstart"} target="_blank" rel="noreferrer">在本地用文档和高德规划真实路线 ↗</a></footer>
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(<Demo/>);
