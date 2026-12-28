"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { cn } from "@/lib/utils"
import {
  FlockLogo,
  IconChat,
  IconMoon,
  IconSun,
  IconUser,
  IconUsers,
} from "@/components/icons"
import { SignOut } from "@/features/auth/sign-out"
import { useChatState } from "@/features/im/chat-state"

export function AppRail() {
  const pathname = usePathname()
  const router = useRouter()
  const view = useChatState((store) => store.view)
  const setView = useChatState((store) => store.setView)
  const [dark, setDark] = useState(false)

  useEffect(() => {
    let stored: string | null = null
    try {
      stored = localStorage.getItem("flockai.theme")
    } catch {
      stored = null
    }
    const isDark = stored === "dark"
    document.documentElement.classList.toggle("dark", isDark)
    setDark(isDark)
  }, [])

  function toggleTheme() {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle("dark", next)
    try {
      localStorage.setItem("flockai.theme", next ? "dark" : "light")
    } catch {
      // Theme still applies for the current page when storage is unavailable.
    }
  }

  function navigate(next: "chat" | "contacts") {
    setView(next)
    if (pathname !== "/workspace") router.push("/workspace")
  }

  const chatActive = pathname === "/workspace" && view === "chat"
  const contactsActive = pathname === "/workspace" && view === "contacts"

  return (
    <aside
      aria-label="主导航"
      className="glass-pane flex shrink-0 flex-row items-center justify-between rounded-[20px] px-3 py-2 lg:h-full lg:w-[72px] lg:flex-col lg:justify-start lg:rounded-[24px] lg:px-0 lg:pt-4 lg:pb-12"
    >
      <Link
        href="/workspace"
        aria-label="工作区"
        title="FlockAI 工作区"
        className="shrink-0 rounded-xl transition-transform hover:scale-105"
      >
        <FlockLogo className="size-8 lg:size-10" />
      </Link>

      <nav
        aria-label="工作区入口"
        className="flex flex-row items-center gap-1.5 lg:mt-8 lg:flex-col lg:gap-3"
      >
        <button
          type="button"
          aria-pressed={chatActive}
          onClick={() => navigate("chat")}
          title="会话"
          className={cn(
            "flex flex-row items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-semibold transition-all duration-150 lg:size-12 lg:flex-col lg:justify-center lg:gap-1 lg:px-0 lg:py-1",
            chatActive
              ? "bg-mint-soft text-brand-text shadow-[inset_0_0_0_1px_rgba(8,124,69,0.08)]"
              : "text-subtle hover:bg-fill-soft hover:text-ink",
          )}
        >
          <IconChat className="size-5" />
          <span className="text-[11px] leading-none">会话</span>
        </button>
        <button
          type="button"
          aria-pressed={contactsActive}
          onClick={() => navigate("contacts")}
          title="联系人"
          className={cn(
            "flex flex-row items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-semibold transition-all duration-150 lg:size-12 lg:flex-col lg:justify-center lg:gap-1 lg:px-0 lg:py-1",
            contactsActive
              ? "bg-mint-soft text-brand-text shadow-[inset_0_0_0_1px_rgba(8,124,69,0.08)]"
              : "text-subtle hover:bg-fill-soft hover:text-ink",
          )}
        >
          <IconUsers className="size-5" />
          <span className="text-[11px] leading-none">联系人</span>
        </button>
      </nav>

      <div className="flex flex-row items-center gap-1 lg:mt-auto lg:flex-col lg:gap-2.5">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? "切换到浅色模式" : "切换到深色模式"}
          title={dark ? "浅色模式" : "深色模式"}
          className="grid size-8 place-items-center rounded-xl text-subtle transition-colors hover:bg-fill-soft hover:text-ink lg:size-9"
        >
          {dark ? (
            <IconSun className="size-[18px]" />
          ) : (
            <IconMoon className="size-[18px]" />
          )}
        </button>
        <Link
          href="/profile"
          aria-label="个人资料"
          title="个人资料"
          className={cn(
            "grid size-8 place-items-center rounded-full border transition-colors lg:size-9",
            pathname === "/profile"
              ? "border-primary/30 bg-mint-soft text-brand-text"
              : "border-line-soft bg-fill-soft text-ink hover:bg-mint-soft",
          )}
        >
          <IconUser className="size-[18px]" />
        </Link>
        <SignOut compact />
      </div>
    </aside>
  )
}
