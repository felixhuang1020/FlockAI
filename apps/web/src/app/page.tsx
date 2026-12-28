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
      <HealthCheck />
    </main>
  )
}
