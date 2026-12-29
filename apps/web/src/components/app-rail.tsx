"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  FlockLogo,
  IconBot,
  IconChat,
  IconMoon,
  IconSettings,
  IconSun,
  IconUser,
  IconUsers,
} from "@/components/icons"
import { SignOut } from "@/features/auth/sign-out"
import { useChatState } from "@/features/im/chat-state"
import { useLocale, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"

export function AppRail() {
  const pathname = usePathname()
  const router = useRouter()
  const view = useChatState((store) => store.view)
  const setView = useChatState((store) => store.setView)
  const [dark, setDark] = useState(false)
  const locale = useLocale()

  useEffect(() => {
    let theme = "system"
    try {
      theme = localStorage.getItem("flockai.theme") ?? "system"
    } catch {
      theme = "system"
    }
    const isDark =
      theme === "dark" ||
      (theme === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches)
    setDark(isDark)
  }, [])

  function toggleTheme() {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle("dark", next)
    try {
      localStorage.setItem("flockai.theme", next ? "dark" : "light")
    } catch {
      // Theme still applies in memory when storage is blocked.
    }
  }

  function navigate(next: "chat" | "contacts" | "agents") {
    setView(next)
    if (pathname !== "/workspace") router.push("/workspace")
  }

  const isWorkspace = pathname === "/workspace"
  const items = [
    { key: "chat" as const, label: zhCN.nav.chat, icon: IconChat },
    { key: "contacts" as const, label: zhCN.nav.contacts, icon: IconUsers },
    { key: "agents" as const, label: zhCN.nav.agents, icon: IconBot },
  ]

  return (
    <aside
      data-locale={locale}
      aria-label={zhCN.nav.mainLabel}
      className="relative z-30 flex h-14 shrink-0 flex-row items-center justify-between border-b border-line workspace-rail px-3 lg:h-full lg:w-16 lg:flex-col lg:justify-start lg:border-r lg:border-b-0 lg:px-0 lg:py-3"
    >
      <Link
        href="/workspace"
        aria-label={zhCN.brand.workspaceTitle}
        title={zhCN.brand.name}
        className="shrink-0 rounded-lg"
      >
        <FlockLogo className="size-8" />
      </Link>

      <nav
        aria-label={zhCN.nav.workspaceLabel}
        className="flex flex-row items-center gap-1 lg:mt-6 lg:flex-col lg:gap-1.5"
      >
        {items.map(({ key, label, icon: Icon }) => {
          const active = isWorkspace && view === key
          return (
            <button
              key={key}
              type="button"
              aria-label={label}
              aria-pressed={active}
              onClick={() => navigate(key)}
              title={label}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 motion-press rounded-xl px-2 py-1 text-[11px] font-medium whitespace-nowrap lg:size-12 lg:gap-1 lg:p-0",
                active
                  ? "bg-mint text-brand-text"
                  : "text-subtle hover:bg-fill-soft hover:text-ink",
              )}
            >
              <Icon className="size-5" />
              <span className="leading-tight whitespace-nowrap">{label}</span>
            </button>
          )
        })}
      </nav>

      <div className="flex flex-row items-center gap-0.5 lg:mt-auto lg:flex-col lg:gap-1">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? zhCN.nav.toLight : zhCN.nav.toDark}
          title={dark ? zhCN.nav.toLight : zhCN.nav.toDark}
          className="hidden size-10 place-items-center rounded-lg text-subtle transition-colors hover:bg-fill-soft hover:text-ink lg:grid"
        >
          {dark ? (
            <IconSun className="size-[18px]" />
          ) : (
            <IconMoon className="size-[18px]" />
          )}
        </button>
        <Link
          href="/settings"
          aria-current={pathname === "/settings" ? "page" : undefined}
          aria-label={zhCN.nav.settings}
          title={zhCN.nav.settings}
          className={cn(
            "grid size-10 place-items-center rounded-lg transition-colors",
            pathname === "/settings"
              ? "bg-mint text-brand-text"
              : "text-subtle hover:bg-fill-soft hover:text-ink",
          )}
        >
          <IconSettings className="size-[19px]" />
        </Link>
        <Link
          href="/profile"
          aria-current={pathname === "/profile" ? "page" : undefined}
          aria-label={zhCN.nav.profile}
          title={zhCN.nav.profile}
          className={cn(
            "grid size-10 place-items-center rounded-lg transition-colors",
            pathname === "/profile"
              ? "bg-mint text-brand-text"
              : "text-subtle hover:bg-fill-soft hover:text-ink",
          )}
        >
          <IconUser className="size-[18px]" />
        </Link>
        <SignOut compact />
      </div>
    </aside>
  )
}
