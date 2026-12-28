"use client"

import { authPath } from "@flockai/protocol"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { writeAccount } from "./client"

export function SignOut() {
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

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={signOut} disabled={pending}>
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
