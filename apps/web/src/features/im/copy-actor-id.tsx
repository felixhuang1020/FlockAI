"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

export function CopyActorId({ id }: { id: string }) {
  const [message, setMessage] = useState("")
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-semibold text-ink">Actor ID</p>
      <code className="block break-all rounded-xl bg-inset px-3 py-2.5 font-mono text-xs text-subtle">
        {id}
      </code>
      <div className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(id)
              setMessage("已复制 Actor ID。")
            } catch {
              setMessage("无法自动复制，请手动选中上方 ID。")
            }
          }}
        >
          复制 Actor ID
        </Button>
        {message && (
          <p role="status" className="text-xs text-brand-text">
            {message}
          </p>
        )}
      </div>
    </div>
  )
}
