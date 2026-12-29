"use client"

import { authPath } from "@flockai/protocol"
import { useState } from "react"
import { IconLogout } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"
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
      setError(zhCN.auth.signOutFailed)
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
          className="size-10 rounded-lg text-subtle hover:text-destructive"
          aria-label={zhCN.nav.signOut}
          title={zhCN.nav.signOut}
          onClick={signOut}
          disabled={pending}
        >
          <IconLogout className="size-[18px]" />
        </Button>
        {error && (
          <p
            className="popover-surface absolute bottom-12 left-1/2 z-50 w-36 -translate-x-1/2 rounded-lg p-2 text-center text-xs text-destructive"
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
        className="rounded-lg"
        onClick={signOut}
        disabled={pending}
      >
        {pending ? zhCN.common.saving : zhCN.nav.signOut}
      </Button>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
