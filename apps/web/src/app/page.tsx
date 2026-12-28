import Link from "next/link"
import { HealthCheck } from "@/components/health-check"

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-8 px-6 py-12 sm:px-12">
      <header className="flex flex-col gap-2">
        <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">
          FlockAI
        </h1>
        <p className="text-base text-muted-foreground">开发环境健康检查</p>
      </header>
      <nav
        aria-label="账户入口"
        className="flex flex-wrap gap-4 text-sm font-medium text-primary"
      >
        <Link className="underline-offset-4 hover:underline" href="/login">
          登录
        </Link>
        <Link className="underline-offset-4 hover:underline" href="/register">
          创建账户
        </Link>
      </nav>
      <HealthCheck />
    </main>
  )
}
