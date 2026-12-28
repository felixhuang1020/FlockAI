import Link from "next/link"
import type { ReactNode } from "react"
import { SignOut } from "@/features/auth/sign-out"

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-10 px-6 py-7 sm:px-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <Link
          className="text-2xl font-semibold tracking-tight text-primary"
          href="/workspace"
        >
          FlockAI
        </Link>
        <nav
          aria-label="工作区导航"
          className="flex flex-wrap items-center gap-4 text-sm"
        >
          <Link href="/workspace" className="font-medium hover:underline">
            工作区
          </Link>
          <Link href="/profile" className="font-medium hover:underline">
            个人资料
          </Link>
          <SignOut />
        </nav>
      </header>
      {children}
    </div>
  )
}
