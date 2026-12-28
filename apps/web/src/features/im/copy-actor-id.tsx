"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"

export function CopyActorId({ id }: { id: string }) {
  const [message, setMessage] = useState("")
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Actor ID</p>
      <code className="break-all text-sm text-muted-foreground">{id}</code>
      <Button
        variant="outline"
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
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
    </div>
  )
}
