"use client"

import { healthPath, healthSchema } from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"

const apiOrigin = process.env.NEXT_PUBLIC_API_ORIGIN ?? "http://127.0.0.1:3001"

const statuses = {
  checking: { label: "正在检查", className: "text-muted-foreground" },
  connected: { label: "API 已连接", className: "text-primary" },
  failed: { label: "API 连接失败", className: "text-destructive" },
} as const

export function HealthCheck() {
  const [result, setResult] = useState<keyof typeof statuses>("checking")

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

  const status = statuses[result]

  return (
    <section
      aria-labelledby="api-heading"
      className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8"
    >
      <div className="flex flex-col gap-2">
        <h2 id="api-heading" className="text-xl font-semibold">
          Hono API
        </h2>
        <code className="break-all text-sm text-muted-foreground">
          GET {healthPath}
        </code>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p role="status" className={status.className}>
          {status.label}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={result === "checking"}
          onClick={() => setResult("checking")}
        >
          {result === "failed" ? "重试" : "重新检查"}
        </Button>
      </div>
    </section>
  )
}
