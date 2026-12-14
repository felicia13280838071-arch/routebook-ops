"use client";
import { AlongRoute } from "./conditions";

import { useEffect, useRef, useState } from "react";
import { active, formatDistance, formatTime, formatTravelTime, type Forecast, type Observation, type Project, type Revision, type Route, type Scenery } from "./types";

export function Photo({ scene, className = "" }: { scene?: Scenery; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!scene) return null;
  if (broken) return className ? null : <div className="photo-empty">可从来源查看图片</div>;
  return <img
    className={className}
    src={scene.image}
    alt={scene.name + "风景参考图"}
    referrerPolicy="no-referrer"
    onError={() => setBroken(true)}
  />;
}

export function Shape({ route, demo = false }: { route: Revision; demo?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const surface = canvas.current;
    if (!surface || route.shape.length < 2) return;
    const draw = () => {
      const ctx = surface.getContext("2d");
      if (!ctx) return;
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      if (width <= 48 || height <= 48) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      surface.width = width * ratio;
      surface.height = height * ratio;
      ctx.scale(ratio, ratio);
      const xFactor = Math.cos(route.shape[0][1] * Math.PI / 180);
      const xs = route.shape.map(point => point[0] * xFactor);
      const ys = route.shape.map(point => point[1]);
      const minX = xs.reduce((min, x) => Math.min(min, x), Infinity);
      const maxX = xs.reduce((max, x) => Math.max(max, x), -Infinity);
      const minY = ys.reduce((min, y) => Math.min(min, y), Infinity);
      const maxY = ys.reduce((max, y) => Math.max(max, y), -Infinity);
      const scale = Math.min((width - 48) / Math.max(maxX - minX, 0.001), (height - 48) / Math.max(maxY - minY, 0.001));
      const plot = (lng: number, lat: number): [number, number] => [
        width / 2 + (lng * xFactor - (minX + maxX) / 2) * scale,
        height / 2 - (lat - (minY + maxY) / 2) * scale,
      ];
      ctx.strokeStyle = "#137c75";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      route.shape.forEach(([lng, lat], index) => {
        const [x, y] = plot(lng, lat);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      route.points?.forEach((place, index) => {
        const [x, y] = plot(place.lng, place.lat);
        ctx.beginPath();
        ctx.fillStyle = "#137c75";
        ctx.arc(x, y, 10, 0, 2 * Math.PI);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = "600 11px system-ui";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(index + 1), x, y);
      });
    };
    const observer = new ResizeObserver(draw);
    observer.observe(surface);
    draw();
    return () => observer.disconnect();
  }, [route]);
  return route.shape.length > 1
    ? <div className="map-paper"><canvas ref={canvas} role="img" aria-label={demo ? "演练路线轨迹" : "根据高德返回的坐标绘制的路线轨迹"} /></div>
    : null;
}

export function RouteSnapshot({ plan, src, demo = false }: { plan: Revision; src?: string; demo?: boolean }) {
  const [failedSource, setFailedSource] = useState<string>();
  const url = src && !demo && failedSource !== src ? src : undefined;
  if (plan.shape.length < 2) return <p className="muted route-snapshot-empty">该路线暂无地图坐标。</p>;
  return <figure className="route-snapshot">
    {url ? <a href={url} target="_blank" rel="noreferrer" aria-label={plan.title + "，查看大图"}>
      <img
        src={url} alt={plan.title + " 的高德路线快照"} width={960} height={480}
        loading="lazy" decoding="async" onError={() => setFailedSource(url)}
      />
    </a> : <Shape route={plan} demo={demo} />}
    <figcaption>{url ? "高德地图 · 路线快照" : demo ? "演练轨迹" : "高德路线轨迹 · 快照暂不可用"}
      {failedSource === src && src && <button type="button" className="text-button" onClick={() => setFailedSource(undefined)}>重试快照</button>}
    </figcaption>
  </figure>;
}

export function RouteMetrics({ plan, className, showVersion = false }: {
  plan: Revision; className?: string; showVersion?: boolean;
}) {
  const walking = plan.travel_mode === "walk";
  return <dl className={className}>
    <div><dt>{walking ? "步行距离" : "自驾距离"}</dt><dd>{formatDistance(plan.distance_m) || "待核实"}</dd></div>
    <div><dt>{walking ? "预计步行" : "预计驾车"}</dt><dd>{formatTravelTime(plan.duration_s) || "待核实"}</dd></div>
    {!walking && plan.tolls != null && <div>
      <dt>预估过路费</dt><dd>{Number(plan.tolls.toFixed(2))} 元</dd>
    </div>}
    {showVersion && <div><dt>路书版本</dt><dd>V{plan.number}</dd></div>}
  </dl>;
}

export function WatchCard({ observation, demo }: { observation?: Observation; demo: boolean }) {
  const forecasts = observation?.forecasts || (observation?.days ? [{
    location: observation.area,
    area: observation.area || "",
    days: observation.days,
    reported_at: observation.reported_at || "",
    error: observation.error,
  }] : []);
  const [showAll, setShowAll] = useState(!demo);
  const visible = forecasts.slice(showAll ? 0 : -1);
  return <div className="watch-block">
    <p className="body-copy">{observation?.traffic || "该版本尚无路况记录。"}</p>
    {visible.map((forecast: Forecast, index) => <div className="forecast" key={index}>
      <div className="forecast-head"><strong>{forecast.location || forecast.area}</strong>
        <span>{demo ? "演练快照" : "行政区预报"}</span></div>
      {forecast.live && <p className="muted">实况 {forecast.live.weather} {forecast.live.temperature}°C · {forecast.live.reporttime}</p>}
      {forecast.live_error && <p className="muted">{forecast.live_error}</p>}
      {forecast.error ? <p className="muted">{forecast.error}</p> : <>
        {!demo && forecast.area && <p className="muted">覆盖区域 {forecast.area}</p>}
        {forecast.days.map(day => <div className="forecast-line" key={day.date}>
          <span>{day.date.slice(5).replace("-", "/")}</span>
          <span>{day.day}{day.night && day.day !== day.night ? " / " + day.night : ""}</span>
          <strong>{day.low}° 至 {day.high}°</strong>
        </div>)}
        {forecast.reported_at && <p className="muted subtext">预报发布于 {formatTime(forecast.reported_at.replace(" ", "T") + (forecast.reported_at.includes("T") ? "" : "+08:00"))}</p>}
      </>}
    </div>)}
    {forecasts.length > 1 && <button className="text-button" onClick={() => setShowAll(!showAll)}>
      {showAll ? "只显示目的地" : "查看出发地与途经点预报"}
    </button>}
    {forecasts.length === 0 && <p className="muted">目的地天气待查询。</p>}
  </div>;
}

export function RouteView({ project, route, goMonitor, replan, addPhoto }: {
  project: Project; route: Route; goMonitor: () => void; replan: () => void; addPhoto: () => void;
}) {
  const plan = active(route);
  const photo = plan.scenery[0];
  const warnings = project.events.filter(event =>
    event.status !== "已关闭"
    && !event.mitigated.includes(route.id)
    && event.affected.some(hit => hit.route_id === route.id),
  );
  const observation = project.monitor.observations.find(item => item.route_id === route.id && item.number === plan.number);
  const vehicle = project.vehicles.find(item => item.id === route.vehicle_id);
  const context = project.planning_context;
  const snapshotUrl = project.demo ? undefined
    : `/api/projects/${encodeURIComponent(project.id)}/routes/${encodeURIComponent(route.id)}/snapshot?version=${plan.number}`;
  return <>
    <section className="route-hero" aria-label={plan.title}>
      <Photo key={photo?.image} scene={photo} className="hero-image" />
      <div className="hero-scrim" />
      <div className="hero-inner">
        <div className="hero-meta">
          <span>{route.label} / {route.group}</span>
          <span>{plan.window}</span>
        </div>
        <div><h2>{plan.title}</h2><p>{vehicle?.name || "车辆待分配"}</p></div>
        <div className="hero-bottom">
          <RouteMetrics plan={plan} showVersion />
          {photo && <a href={photo.source} target="_blank" rel="noreferrer" title={photo.credit}>风景参考 · {photo.credit}</a>}
        </div>
      </div>
    </section>
    <div className="content-grid">
      <section className="panel">
        <div className="panel-title"><div><h2>行程安排</h2><p>{plan.data_source}</p></div>
          {!project.demo && <button className="button secondary small" onClick={replan}>调整路线</button>}
        </div>
        <RouteSnapshot plan={plan} src={snapshotUrl} demo={project.demo} />
        {!project.demo && <AlongRoute plan={plan} observation={observation} />}
        <ol className="waypoints" aria-label="路线途经点">
          {plan.waypoints.map((name, index) => <li key={index}><i />{name}</li>)}
        </ol>
        {plan.transfer && <p className="note">抵达与车辆运输 · {plan.transfer}</p>}
        <div className="timeline">
          {plan.segments.map((segment, index) => <article key={index} className="timeline-item">
            <div className="timeline-kind">{segment.kind}</div>
            <div>
              <div className="line">
                <strong>{segment.name}</strong>{segment.locked && <span className="pill neutral">已锁定</span>}
              </div>
              {segment.detail && <p>{segment.detail}</p>}
              <p>{[formatDistance(segment.distance_m), formatTravelTime(segment.duration_s),
                segment.stay_minutes ? "停留 " + segment.stay_minutes + " 分钟" : ""].filter(Boolean).join(" · ")}</p>
              {segment.roads?.length ? <p className="road-list">{segment.roads.slice(0, 6).join(" · ")}{segment.roads.length > 6 && " 等"}</p> : null}
            </div>
            <time>{formatTime(segment.starts_at)}</time>
          </article>)}
        </div>
      </section>
      <section className="panel status-panel">
        <div className="panel-title"><div><h2>发车前核查</h2><p>{warnings.length ? warnings.length + " 项待处理" : "通行状态待核实"}</p></div>
          <button className="text-button" onClick={goMonitor}>查看监测</button>
        </div>
        {warnings.map(event => <p className="risk-note" key={event.id}>{event.title} · {event.status}</p>)}
        {project.demo || !plan.conditions ? <WatchCard observation={observation} demo={project.demo} />
          : <p className="body-copy">{observation?.traffic || "在风险监测中立即查询最新路况。"}</p>}
        {route.alternative && <div className="standby">
          <span className="pill neutral">备选场地</span><strong>{route.alternative.title}</strong>
          <p className="muted">{route.alternative.conditions}</p>
        </div>}
      </section>
    </div>
    {context && (context.requirements.length || context.transfers.length || context.verify.length || context.sources.length) > 0 && <section className="panel saved-planning">
      <details>
        <summary>规划条件与搜索资料</summary>
        {context.requirements.length > 0 && <p>已考虑 · {context.requirements.join("；")}</p>}
        {context.transfers.length > 0 && <p>转场安排 · {context.transfers.join("；")}</p>}
        {context.verify.length > 0 && <p>待核实 · {context.verify.join("；")}</p>}
        {context.sources.length > 0 && <ul>{context.sources.map(source => <li key={source.url}>
          <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
        </li>)}</ul>}
      </details>
    </section>}
    <section className="scenery-section">
      <div className="panel-title"><div><h2>沿途风景</h2><p>标注了拍摄季节的参考图</p></div>
        <button className="button secondary small" onClick={addPhoto}>添加风景</button>
      </div>
      {plan.scenery.length ? <div className="scenery-grid">{plan.scenery.map(scene => <article className="scenic" key={scene.name}>
        <div className="scenic-photo"><Photo scene={scene} /><span>{scene.season}</span></div>
        <div className="scenic-copy"><h3>{scene.name}</h3><p>{scene.caption}</p>
          <a href={scene.source} target="_blank" rel="noreferrer">{scene.credit}</a></div>
      </article>)}</div> : <p className="empty">当前路线暂无风景参考资料。</p>}
    </section>
  </>;
}
