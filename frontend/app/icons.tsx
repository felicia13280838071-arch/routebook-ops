const paths = {
  clip: "m19.7 11-8.65 8.65a5.25 5.25 0 0 1-7.42-7.42L13 2.87a3.5 3.5 0 0 1 4.95 4.95l-9.2 9.2a1.75 1.75 0 0 1-2.47-2.47L15 5.8",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  close: "M6 6l12 12M18 6 6 18",
  refresh: "M20 10a8 8 0 1 0-1.35 6.7M20 4v6h-6",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  list: "M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11",
  map: "m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15m6-12v15",
  alert: "M10 4a2.3 2.3 0 0 1 4 0l8 14a2 2 0 0 1-2 3H4a2 2 0 0 1-2-3ZM12 9v5m0 3v.1",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
};
export type IconName = keyof typeof paths;
export function Icon({name, size=20}: {name: IconName; size?: number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function RouteMark() {
  return <svg className="rb-mark" width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M7 6h14a5 5 0 1 1 0 10H11a5 5 0 0 0 0 10h14" stroke="currentColor" strokeWidth="2.7"/>
    <circle cx="6.5" cy="6" r="3.8" fill="currentColor"/>
    <circle cx="25.5" cy="26" r="3.8" fill="currentColor"/>
  </svg>;
}
