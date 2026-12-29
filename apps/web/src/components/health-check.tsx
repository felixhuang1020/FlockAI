"use client"

import { healthPath, healthSchema } from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"

const apiOrigin = process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://127.0.0.1:3001"

export function HealthCheck() {
  const [result, setResult] = useState<"checking" | "connected" | "failed">(
    "checking",
  )

  useEffect(() => {
    if (result !== "checking") return
    const lifecycle = new AbortController()
    void withDeadline(5_000, async (deadline) => {
      const response = await fetch(new URL(healthPath, apiOrigin), {
        cache: "no-store",
        signal: AbortSignal.any([deadline, lifecycle.signal]),
      })
      if (
        !response.ok ||
        !healthSchema.safeParse(await response.json()).success
      ) {
        throw new Error("Invalid health response")
      }
    }).then(
      () => {
        if (!lifecycle.signal.aborted) setResult("connected")
      },
      () => {
        if (!lifecycle.signal.aborted) setResult("failed")
      },
    )
    return () => lifecycle.abort()
  }, [result])

  const label =
    result === "connected"
      ? zhCN.health.connected
      : result === "failed"
        ? zhCN.health.failed
        : zhCN.health.checking

  return (
    <div className="flex items-center justify-between rounded-lg border border-line-soft bg-inset px-4 py-3">
      <p
        role="status"
        className={
          result === "connected"
            ? "text-sm font-medium text-brand-text"
            : result === "failed"
              ? "text-sm font-medium text-destructive"
              : "text-sm text-subtle"
        }
      >
        {label}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="rounded-lg"
        disabled={result === "checking"}
        onClick={() => setResult("checking")}
      >
        {result === "failed" ? zhCN.common.retry : zhCN.health.recheck}
      </Button>
    </div>
  )
}
