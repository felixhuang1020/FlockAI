import Link from "next/link"
import { AuthForm } from "./auth-form"

export function AuthScreen({ register = false }: { register?: boolean }) {
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center items-start gap-8 px-6 py-12 sm:px-12 md:grid-cols-2 md:gap-16">
      <header className="flex flex-col gap-4 md:pt-9">
        <Link
          className="w-fit text-4xl font-semibold tracking-tight sm:text-5xl"
          href="/"
        >
          FlockAI
        </Link>
        <p className="text-base text-muted-foreground">
          登录后进入你的工作区。
        </p>
      </header>
      <section
        aria-labelledby="auth-title"
        className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8"
      >
        <h1 id="auth-title" className="text-2xl font-semibold">
          {register ? "创建账户" : "登录"}
        </h1>
        <AuthForm register={register} />
        <p className="text-sm text-muted-foreground">
          {register ? "已有账户？" : "没有账户？"}
          <Link
            className="font-medium text-primary underline-offset-4 hover:underline"
            href={register ? "/login" : "/register"}
          >
            {register ? "登录" : "创建账户"}
          </Link>
        </p>
      </section>
    </main>
  )
}
