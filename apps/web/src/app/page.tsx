import Link from "next/link"
import { HealthCheck } from "@/components/health-check"
import { Button } from "@/components/ui/button"
import { FlockLogo } from "@/components/icons"

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-8 px-6 py-12 sm:px-12">
      <header className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <FlockLogo className="size-14" />
          <h1 className="text-5xl font-bold tracking-tight text-ink sm:text-6xl">
            FlockAI
          </h1>
        </div>
        <p className="text-base text-subtle">
          让人与 AI 在同一个空间中交流、协作和完成任务。
        </p>
      </header>
      <nav aria-label="账户入口" className="flex flex-wrap items-center gap-3">
        <Button asChild>
          <Link href="/login">登录</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/register">创建账户</Link>
        </Button>
      </nav>
      <HealthCheck />
    </main>
  )
}
