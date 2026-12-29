import type { Metadata } from "next"
import type { ReactNode } from "react"
import "./globals.css"

export const metadata: Metadata = {
  title: "FlockAI · 人与智能体的协作空间",
  description: "让人与智能体在同一个空间里顺畅交流、协作。",
}

const themeInitScript =
  'try{var t=localStorage.getItem("flockai.theme")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark")}catch{}'

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script>{themeInitScript}</script>
      </head>
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  )
}
