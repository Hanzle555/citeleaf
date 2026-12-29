import type { Metadata } from "next"
import "./globals.css"
import "./report.css"
import "./databases.css"

export const metadata: Metadata = {
  title: "引文猫 · 文献查证与反向检索",
  description: "从论文段落查找研究，逐条核对参考文献和 DOI，导出有据可查的报告。",
  icons: { icon: "/favicon.svg" }
}
export default function RootLayout({ children }: {children: React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>
}

