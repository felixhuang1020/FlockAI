"use client"

import { useState } from "react"
import { IconCopy } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"

export function CopyActorId({ id }: { id: string }) {
  const [message, setMessage] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(id)
      setMessage(zhCN.settings.copiedMemberId)
    } catch {
      setMessage(zhCN.settings.copyFailed)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-semibold text-ink">
          {zhCN.settings.memberIdLabel}
        </p>
        <p className="mt-0.5 text-xs text-subtle">
          {zhCN.settings.memberIdHelp}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line-soft bg-inset px-3 py-2">
        <code className="min-w-0 flex-1 break-all font-mono text-xs text-ink select-all">
          {id}
        </code>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-lg"
          onClick={copy}
        >
          <IconCopy className="size-3.5" />
          {zhCN.settings.copyMemberId}
        </Button>
      </div>
      {message && (
        <p role="status" className="text-xs text-brand-text">
          {message}
        </p>
      )}
    </div>
  )
}
