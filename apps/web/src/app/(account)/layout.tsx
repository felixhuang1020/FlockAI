import type { ReactNode } from "react"
import { AppRail } from "@/components/app-rail"

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3 lg:flex-row lg:gap-3">
      <AppRail />
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
    </div>
  )
}
