"use client"

import { authPath } from "@flockai/protocol"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { IconLogout } from "@/components/icons"
import { writeAccount } from "./client"

export function SignOut({ compact = false }: { compact?: boolean }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")

  async function signOut() {
    setPending(true)
    setError("")
    try {
      const result = await writeAccount(`${authPath}/sign-out`, "POST")
      if (result.ok) {
        window.location.replace("/login")
        return
      }
      setError(result.message)
    } catch {
      setError("退出失败，请重试。")
    }
    setPending(false)
  }

  if (compact) {
    return (
      <div className="relative">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="rounded-xl text-subtle hover:text-destructive"
          aria-label={pending ? "正在退出…" : "退出登录"}
          title="退出登录"
          onClick={signOut}
          disabled={pending}
        >
          <IconLogout className="size-[18px]" />
        </Button>
        {error && (
          <p
            className="popover-surface absolute bottom-12 left-1/2 z-50 w-36 -translate-x-1/2 rounded-xl p-2 text-center text-xs text-destructive"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="outline"
        onClick={signOut}
        disabled={pending}
      >
        {pending ? "正在退出…" : "退出登录"}
      </Button>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
