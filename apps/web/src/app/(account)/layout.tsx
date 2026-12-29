import type { ReactNode } from "react"
import { AppRail } from "@/components/app-rail"

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas lg:flex-row">
      <AppRail />
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
    </div>
  )
}
