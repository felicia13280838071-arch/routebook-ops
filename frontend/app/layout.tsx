import type { Metadata } from "next";
import "./globals.css";
import "./planner.css";
import "./field/field.css";
import "./conditions.css";
export const metadata: Metadata = { title: "Routebook Ops · 路书助手", description: "从立项文档到现场执行单，规划多组路线、应对临时变更、核对分工与报价。" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
