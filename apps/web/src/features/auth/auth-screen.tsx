import Link from "next/link"
import { FlockLogo } from "@/components/icons"
import { zhCN } from "@/lib/i18n/zh-cn"
import { AuthForm } from "./auth-form"

export function AuthScreen({ register = false }: { register?: boolean }) {
  return (
    <main className="flex min-h-dvh items-center justify-center liquid-canvas px-4 py-10 sm:px-6">
      <div className="grid w-full max-w-4xl items-center gap-10 lg:grid-cols-[1fr_400px] lg:gap-16">
        <header className="flex flex-col items-start gap-5">
          <Link
            href="/"
            className="flex items-center gap-3"
            title={zhCN.brand.workspaceTitle}
          >
            <FlockLogo className="size-10" />
            <span className="text-2xl font-bold tracking-tight text-ink">
              {zhCN.brand.name}
            </span>
          </Link>
          <div className="space-y-3">
            <h1 className="text-2xl font-bold leading-snug tracking-tight text-ink sm:text-3xl">
              {zhCN.auth.heroTitleA}
              <span className="block text-brand-text">
                {zhCN.auth.heroTitleB}
              </span>
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-subtle sm:text-[15px]">
              {zhCN.auth.heroDesc}
            </p>
          </div>
          <ul className="hidden space-y-2 text-sm text-subtle lg:block">
            <li>· {zhCN.auth.heroPoint1}</li>
            <li>· {zhCN.auth.heroPoint2}</li>
            <li>· {zhCN.auth.heroPoint3}</li>
          </ul>
        </header>

        <section
          aria-labelledby="auth-title"
          className="mx-auto flex w-full max-w-[400px] flex-col gap-6 liquid-surface motion-arrive rounded-xl border p-7 sm:p-8"
        >
          <div>
            <h2 id="auth-title" className="text-xl font-bold text-ink">
              {register ? zhCN.auth.registerTitle : zhCN.auth.welcomeBack}
            </h2>
            <p className="mt-1 text-sm text-subtle">
              {register ? zhCN.auth.registerSub : zhCN.auth.loginSub}
            </p>
          </div>
          <AuthForm register={register} />
          <p className="text-center text-sm text-subtle">
            {register ? zhCN.auth.hasAccount : zhCN.auth.noAccount}{" "}
            <Link
              className="font-semibold text-brand-text hover:underline"
              href={register ? "/login" : "/register"}
            >
              {register ? zhCN.auth.goLogin : zhCN.auth.goRegister}
            </Link>
          </p>
        </section>
      </div>
    </main>
  )
}
