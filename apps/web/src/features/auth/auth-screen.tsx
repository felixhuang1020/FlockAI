import Link from "next/link"
import { FlockLogo } from "@/components/icons"
import { AuthForm } from "./auth-form"

export function AuthScreen({ register = false }: { register?: boolean }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -right-24 size-96 rounded-full bg-mint-soft/50 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -left-24 size-96 rounded-full bg-mint/80 blur-3xl"
      />
      <div className="relative grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16">
        <header className="flex flex-col items-start gap-5">
          <Link
            href="/"
            className="flex items-center gap-3"
            title="FlockAI 首页"
          >
            <FlockLogo className="size-12" />
            <span className="text-3xl font-bold tracking-tight text-ink">
              FlockAI
            </span>
          </Link>
          <div className="space-y-3">
            <h1 className="text-3xl font-bold leading-tight tracking-tight text-ink sm:text-4xl">
              让人与 AI 在同一个空间里
              <span className="block text-brand-text">协作与创造</span>
            </h1>
            <p className="max-w-md text-[15px] leading-relaxed text-subtle">
              真人私聊、群组讨论与 AI Agent
              共用一个统一的会话工作区，支持私有化自托管与实时消息同步。
            </p>
          </div>
          <ul className="hidden space-y-2.5 text-sm text-subtle lg:block">
            <li className="flex items-center gap-2.5">
              <span className="size-2 rounded-full bg-primary" />
              私聊、群聊与 Agent 共享同一消息时间轴
            </li>
            <li className="flex items-center gap-2.5">
              <span className="size-2 rounded-full bg-primary" />
              基于会话成员权限的安全隔离
            </li>
            <li className="flex items-center gap-2.5">
              <span className="size-2 rounded-full bg-primary" />
              自托管模型配置，不绑定单一供应商
            </li>
          </ul>
        </header>

        <section
          aria-labelledby="auth-title"
          className="glass-pane mx-auto flex w-full max-w-md flex-col gap-6 rounded-[28px] p-7 sm:p-9"
        >
          <div>
            <h2 id="auth-title" className="text-2xl font-bold text-ink">
              {register ? "创建账户" : "欢迎回来"}
            </h2>
            <p className="mt-1 text-sm text-subtle">
              {register
                ? "填写资料即可开始你的协作空间。"
                : "登录以进入你的 FlockAI 工作区。"}
            </p>
          </div>
          <AuthForm register={register} />
          <p className="text-center text-sm text-subtle">
            {register ? "已有账户？" : "还没有账户？"}{" "}
            <Link
              className="font-semibold text-brand-text hover:underline"
              href={register ? "/login" : "/register"}
            >
              {register ? "直接登录" : "创建账户"}
            </Link>
          </p>
        </section>
      </div>
    </main>
  )
}
