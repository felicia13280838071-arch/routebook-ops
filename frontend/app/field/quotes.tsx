"use client";

import { useEffect, useState, type FormEvent } from "react";
import { isoTime, localInputTime } from "../types";
import { money, quoteLabels, type Quote } from "./model";

const hints = {
  住宿: "入住至离店日期、房型、间数、人数、早餐和退改",
  门票: "场次、票种、张数、适用人群、包含项目和退改",
  交通: "起终点、班次、舱位、人数、行李和退改",
};

export function Quotes({ items, version, busy, save }: {
  items: Quote[]; version: number; busy: boolean; save: (items: Quote[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState<Partial<Quote>>();
  const [category, setCategory] = useState<Quote["category"]>("住宿");
  const [issue, setIssue] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [removing, setRemoving] = useState(-1);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const labels = quoteLabels(items, version, now);

  function begin(item?: Quote) {
    setDraft(item || {});
    setCategory(item?.category || "住宿");
    setIssue("");
    setRemoving(-1);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) || "").trim();
    const checked = isoTime(get("checked_at"));
    const expires = isoTime(get("expires_at"));
    if (!get("product") || !get("terms") || !get("source")) return setIssue("请填写商品、完整条件和报价来源。");
    if (!checked || Date.parse(checked) > Date.now()) return setIssue("核价时间不能晚于现在。");
    if (expires && Date.parse(expires) <= Date.parse(checked)) return setIssue("失效时间必须晚于核价时间。");
    if (get("source_url")) {
      try {
        const url = new URL(get("source_url"));
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
      } catch { return setIssue("请填写不含账号的 HTTP 或 HTTPS 公开链接。"); }
    }
    const newItem: Quote = {
      route_version: version, category, product: get("product"), date_of_use: get("date_of_use"), terms: get("terms"),
      total_fen: Math.round(Number(get("amount")) * 100), source: get("source"), source_url: get("source_url") || null,
      checked_at: checked, expires_at: expires || null, availability: get("availability") as Quote["availability"],
    };
    if (await save([...items, newItem])) { setDraft(undefined); setNow(new Date()); }
  }
  return <div className="rb-quotes">
    <div className="rb-line"><h2>费用核价</h2>
      {!draft && <button className="rb-cta" disabled={busy || items.length >= 60} onClick={() => begin()}>＋ 录入报价</button>}
    </div>
    <p className="rb-sub">人工记录人民币含税总价。仅比较同版本、同商品、同使用日、条件完全相同且有效可订的报价。每个来源取最近一次核价。</p>
    {draft && <form className="rb-form" onSubmit={submit}>
      <label>费用类别<select value={category} onChange={e => setCategory(e.target.value as Quote["category"])}>
        {Object.keys(hints).map(k => <option key={k}>{k}</option>)}
      </select></label>
      <label>商品名称<input name="product" defaultValue={draft.product} required maxLength={100}/></label>
      <label>使用日期<input type="date" name="date_of_use" defaultValue={draft.date_of_use} required /></label>
      <label>含税总价（元）<input type="number" name="amount" inputMode="decimal" min="0" max="1000000000" step="0.01" required /></label>
      <label className="rb-span">比较条件<input name="terms" placeholder={hints[category]} defaultValue={draft.terms} required maxLength={200}/></label>
      <label>平台或供应商<input name="source" required maxLength={100}/></label>
      <label>公开来源链接（可选）<input type="url" name="source_url" maxLength={1800} placeholder="https://…"/></label>
      <label>核价时间（北京时间）<input type="datetime-local" name="checked_at" defaultValue={localInputTime()} required /></label>
      <label>失效时间（未知留空）<input type="datetime-local" name="expires_at" /></label>
      <label>库存状态<select name="availability"><option>待确认</option><option>可订</option><option>售罄</option></select></label>
      <div className="rb-tools"><button type="button" className="rb-btn" disabled={busy} onClick={() => setDraft(undefined)}>取消</button>
        <button className="rb-cta" disabled={busy}>保存记录</button></div>
      {issue && <p role="alert" className="rb-span rb-warn">{issue}</p>}
    </form>}
    {!items.length && !draft && <div className="rb-blank">还没有核实过的报价。可从酒店、景区或交通供应商的报价单开始。</div>}
    {items.map((q, i) => <article key={i} className="rb-quote">
      <div className="rb-line"><strong>{q.product} · {q.category}</strong><strong>{money(q.total_fen)} <small>{labels[i]}</small></strong></div>
      <p>{q.date_of_use} · {q.terms}</p>
      <p className="rb-sub">{q.source_url ? <a href={q.source_url} rel="noreferrer" target="_blank">{q.source} ↗</a> : q.source}
        {" · V" + q.route_version + " · 核价 " + localInputTime(new Date(q.checked_at)).replace("T", " ")}
        {" · " + (q.expires_at ? localInputTime(new Date(q.expires_at)).replace("T", " ") + " 失效" : "有效期未知") + " · " + q.availability}</p>
      <div className="rb-tools">
        {!draft && <button className="rb-link" disabled={busy || items.length >= 60} onClick={() => begin(q)}>录入同条件报价</button>}
        {removing === i ? <>
          <button className="rb-link" disabled={busy} onClick={() => setRemoving(-1)}>取消</button>
          <button className="rb-link" disabled={busy} onClick={async () => { if (await save(items.filter((_, n) => n !== i))) setRemoving(-1); }}>确认移除</button>
        </> : <button className="rb-link" disabled={busy} onClick={() => setRemoving(i)}>移除</button>}
      </div>
    </article>)}
  </div>;
}
