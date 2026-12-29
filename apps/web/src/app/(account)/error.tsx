"use client"

import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"

export default function AccountError({ reset }: { reset: () => void }) {
  return (
    <main className="flex h-full flex-col items-start justify-center gap-4 bg-panel p-8">
      <div role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold text-ink">
          {zhCN.pageState.errorTitle}
        </h1>
        <p className="text-sm text-subtle">{zhCN.pageState.errorBody}</p>
      </div>
      <Button onClick={reset} className="rounded-lg">
        {zhCN.common.retry}
      </Button>
    </main>
  )
}
