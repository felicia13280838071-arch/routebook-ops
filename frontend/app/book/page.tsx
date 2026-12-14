"use client";

import { useEffect, useRef, useState } from "react";
import { api, message } from "../types";
import "./book.css";

type Frame = { image: string; caption: string; source: string };
type Block = { kind: "table"; rows: string[][]; widths: number[] }
  | { kind: "pictures"; items: Frame[] }
  | { kind: "sub" | "text" | "lead" | "note"; text: string };
type Book = { title: string; stamp: string; sections: { heading: string; blocks: Block[] }[]; word: string };

function Content({ block, open }: { block: Block; open: (file: Frame) => void }) {
  if (block.kind === "table") return <div className="book-table">
    <table>
      <colgroup>{block.widths.map((width,i) => <col key={i} style={{width:width+"%"}}/>)}</colgroup>
      <thead><tr>{block.rows[0].map((label,i) => <th key={i} scope="col">{label}</th>)}</tr></thead>
      <tbody>{block.rows.slice(1).map((row,i) => <tr key={i}>
        {row.map((cell,j) => j ? <td key={j}>{cell}</td> : <th key={j} scope="row">{cell}</th>)}
      </tr>)}</tbody>
    </table>
  </div>;
  if (block.kind === "pictures") return <div className="book-pair">
    {block.items.map((file,i) => <figure key={i}>
      {file.image && <button onClick={() => open(file)} aria-label={`放大查看${file.caption}`}>
        <img src={file.image} alt={file.caption} />
      </button>}
      <figcaption>{file.caption}
        {file.source && /^https:\/\//i.test(file.source) && <a href={file.source} rel="noreferrer" target="_blank"> 图片来源 ↗</a>}
      </figcaption>
    </figure>)}
  </div>;
  if (block.kind === "sub") return <h3>{block.text}</h3>;
  return <p className={"book-"+block.kind}>{block.text}</p>;
}

function download(book: Book) {
  const bytes = Uint8Array.from(atob(book.word), c => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = book.title.replace(/[\\/:*?"<>|]/g,"_") + ".docx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export default function BookPage() {
  const [book,setBook] = useState<Book>();
  const [error,setError] = useState("");
  const [picture,setPicture] = useState<Frame>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy,setBusy] = useState(true);
  const started = useRef(false);

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("project") || params.get("draft");
      if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("请从规划结果或运营台打开整份路书。");
      const path = (params.get("project") ? "/projects/" : "/planner/drafts/") + id;
      setBook(await api<Book>(path + "/book","POST"));
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void generate();
    }
  }, []);

  return <main className="book-shell">
    <header className="book-toolbar">
      <a href="/">路书助手</a>
      <button type="button" className="button" disabled={busy} onClick={generate}>
        {busy ? "正在生成…" : "重新生成"}
      </button>
      <button type="button" className="button primary" disabled={busy || !book} onClick={() => book && download(book)}>
        下载 Word
      </button>
    </header>
    {error && <p role="alert" className="book-status">{error}{book && " 当前显示上次生成的版本。"}</p>}
    {!book && busy && <p className="book-status" role="status">正在整理路线快照、逐日行程和决策依据…</p>}
    {book && <div className="book-spread">
      <nav aria-label="路书目录">
        <strong>项目路书</strong>
        {book.sections.map((s,i) => <a key={i} href={"#chapter-"+i}>{s.heading}</a>)}
        <small>沿用已获取的天气与补能记录。如需新数据，先在原页面刷新监测，再重新生成。</small>
      </nav>
      <article>
        <h1>{book.title}</h1><p className="book-note">{book.stamp}</p>
        {book.sections.map((s,i) => <section key={i} id={"chapter-"+i}>
          <h2>{s.heading}</h2>
          {s.blocks.map((b,j) => <Content key={j} block={b} open={file => {
            setPicture(file);
            dialog.current?.showModal();
          }}/>)}
        </section>)}
      </article>
    </div>}
    <dialog ref={dialog} aria-label="查看大图" onClick={() => dialog.current?.close()}>
      {picture && <img src={picture.image} alt={picture.caption} />}
      <button type="button" className="button">关闭</button>
    </dialog>
  </main>;
}
