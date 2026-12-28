"use client"

import { Button } from "@/components/ui/button"

export default function AccountError({ reset }: { reset: () => void }) {
  return (
    <main className="flex flex-col items-start gap-4">
      <h1 className="text-2xl font-semibold">暂时无法打开账户页面</h1>
      <Button onClick={reset}>重试</Button>
    </main>
  )
}
