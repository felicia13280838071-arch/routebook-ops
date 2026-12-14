import type { ReactNode } from "react";
import { RouteMark } from "./icons";

export function Wordmark() {
  return <span className="rb-wordmark"><RouteMark/><span>Routebook <b>Ops</b></span></span>;
}

export function SiteBar({children}: {children: ReactNode}) {
  return <header className="reader-bar">
    <div>
      <a href="/" aria-label="Routebook Ops 路线规划"><Wordmark/></a>
      <nav aria-label="路书导航">{children}</nav>
    </div>
  </header>;
}
