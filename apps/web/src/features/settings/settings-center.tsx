"use client"

import { updateUserAvatar, uploadAttachment } from "@flockai/sdk"
import { useEffect, useRef, useState } from "react"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/ui/button"
import { HealthCheck } from "@/components/health-check"
import { IconUser } from "@/components/icons"
import { useLocale, useLocaleStore, zhCN } from "@/lib/i18n/zh-cn"
import { useHydrateLocale } from "@/lib/i18n/use-hydrate-locale"
import { cn } from "@/lib/utils"
import { ProfileForm } from "@/features/auth/profile-form"
import { useChatState } from "@/features/im/chat-state"
import { AccountSecurityPanel } from "./account-security-panel"
import { ModelConnectionsPanel } from "./model-connections-panel"
import { NotificationSettings } from "./notification-settings"
import { CopyActorId } from "@/features/im/copy-actor-id"

export type SettingsTab =
  | "account"
  | "models"
  | "notifications"
  | "privacy"
  | "security"
  | "appearance"
  | "language"
  | "shortcuts"
  | "diagnostics"
type Tab = SettingsTab
type ThemeMode = "light" | "dark" | "system"

export function SettingsCenter({
  initialName,
  initialImage = null,
  actorId,
  initialTab = "account",
}: {
  initialName: string
  initialImage?: string | null
  actorId: string
  initialTab?: Tab
}) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const [image, setImage] = useState<string | null>(initialImage)
  const [avatarMessage, setAvatarMessage] = useState("")
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [theme, setTheme] = useState<ThemeMode>("system")
  const typingEnabled = useChatState((store) => store.typingEnabled)
  const setTypingEnabled = useChatState((store) => store.setTypingEnabled)
  const locale = useLocale()
  useHydrateLocale()
  const setLocale = useLocaleStore((store) => store.setLocale)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      const stored = localStorage.getItem("flockai.theme")
      if (stored === "light" || stored === "dark" || stored === "system")
        setTheme(stored)
    } catch {
      // Keep system default when storage is unavailable.
    }
  }, [])

  useEffect(() => {
    if (theme !== "system") return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const apply = () =>
      document.documentElement.classList.toggle("dark", media.matches)
    apply()
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [theme])

  function applyTheme(next: ThemeMode) {
    setTheme(next)
    const dark =
      next === "dark" ||
      (next === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches)
    document.documentElement.classList.toggle("dark", dark)
    try {
      localStorage.setItem("flockai.theme", next)
    } catch {
      // Theme already applied to DOM.
    }
  }

  async function pickAvatar(file: File | undefined) {
    if (!file || avatarBusy) return
    setAvatarBusy(true)
    setAvatarMessage("")
    try {
      const info = await uploadAttachment(file, undefined, "avatar")
      const result = await updateUserAvatar(info.id)
      setImage(result.image)
      setAvatarMessage(zhCN.settings.avatarUpdated)
    } catch {
      setAvatarMessage(zhCN.settings.avatarFailed)
    } finally {
      setAvatarBusy(false)
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "account", label: zhCN.settings.tabAccount },
    { key: "models", label: zhCN.settings.tabModels },
    { key: "notifications", label: zhCN.settings.tabNotifications },
    { key: "privacy", label: zhCN.settings.tabPrivacy },
    { key: "security", label: zhCN.settings.tabSecurity },
    { key: "appearance", label: zhCN.settings.tabAppearance },
    { key: "language", label: zhCN.settings.tabLanguage },
    { key: "shortcuts", label: zhCN.settings.tabShortcuts },
    { key: "diagnostics", label: zhCN.settings.tabDiagnostics },
  ]

  const localeOptions: { value: "zh-CN" | "en"; label: string }[] = [
    { value: "zh-CN", label: "简体中文" },
    { value: "en", label: "English" },
  ]

  return (
    <main
      data-locale={locale}
      className="flex h-full min-h-0 flex-col bg-panel md:flex-row"
    >
      <nav
        aria-label={zhCN.settings.title}
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-line liquid-chrome p-2 md:w-52 md:flex-col md:border-r md:border-b-0 md:p-3"
      >
        <h1 className="hidden px-3 py-2 text-lg font-bold text-ink md:block">
          {zhCN.settings.title}
        </h1>
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              "shrink-0 motion-press rounded-lg px-3 py-2 text-left text-sm font-medium",
              tab === item.key
                ? "bg-mint text-brand-text"
                : "text-subtle hover:bg-fill-soft hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <div
          key={tab}
          className="motion-arrive mx-auto flex max-w-2xl flex-col gap-6"
        >
          {tab === "account" && (
            <>
              <section className="flex flex-col gap-5 rounded-xl border border-line-soft p-5 sm:p-6">
                <div className="flex flex-wrap items-center gap-4">
                  <Avatar
                    name={initialName}
                    image={image}
                    size="lg"
                    badge={false}
                  />
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
                    <input
                      ref={fileRef}
                      type="file"
                      aria-label={zhCN.settings.avatarLabel}
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(event) => {
                        void pickAvatar(event.target.files?.[0])
                        event.target.value = ""
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-lg"
                      disabled={avatarBusy}
                      onClick={() => fileRef.current?.click()}
                    >
                      {avatarBusy
                        ? zhCN.settings.uploadingAvatar
                        : zhCN.settings.changeAvatar}
                    </Button>
                    {avatarMessage && (
                      <p
                        role="status"
                        className={
                          avatarMessage === zhCN.settings.avatarUpdated
                            ? "text-xs text-brand-text"
                            : "text-xs text-destructive"
                        }
                      >
                        {avatarMessage}
                      </p>
                    )}
                  </div>
                </div>
                <div className="border-t border-line-soft pt-4">
                  <h2 className="mb-3 text-base font-bold text-ink">
                    {zhCN.settings.publicInfo}
                  </h2>
                  <ProfileForm name={initialName} />
                </div>
              </section>

              <section className="rounded-xl border border-line-soft p-5 sm:p-6">
                <CopyActorId id={actorId} />
              </section>
            </>
          )}

          {tab === "models" && <ModelConnectionsPanel />}

          {tab === "notifications" && <NotificationSettings />}

          {tab === "security" && <AccountSecurityPanel />}

          {tab === "privacy" && (
            <>
              <section className="rounded-xl border border-line-soft p-5 sm:p-6">
                <h2 className="text-base font-bold text-ink">
                  {zhCN.settings.tabPrivacy}
                </h2>
                <label className="mt-4 flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-inset p-4">
                  <span className="text-sm font-medium text-ink">
                    {zhCN.settings.typingToggleLabel}
                  </span>
                  <input
                    type="checkbox"
                    aria-label={zhCN.settings.typingToggleLabel}
                    checked={typingEnabled}
                    onChange={(event) => setTypingEnabled(event.target.checked)}
                    className="size-4 shrink-0 accent-primary"
                  />
                </label>
                <p className="mt-3 text-xs leading-relaxed text-subtle">
                  {zhCN.settings.typingToggleHint}
                </p>
                <p className="mt-1 text-xs text-subtle">
                  {zhCN.settings.typingToggleSaved}
                </p>
              </section>
              <section className="rounded-xl border border-line-soft p-5 sm:p-6">
                <h2 className="text-base font-bold text-ink">
                  {zhCN.privacyData.title}
                </h2>
                <ul className="mt-4 flex flex-col gap-4">
                  {zhCN.privacyData.items.map((item) => (
                    <li key={item.title} className="text-xs leading-relaxed">
                      <p className="font-semibold text-ink">{item.title}</p>
                      <p className="mt-1 text-subtle">{item.body}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {tab === "language" && (
            <section className="rounded-xl border border-line-soft p-5 sm:p-6">
              <h2 className="text-base font-bold text-ink">
                {zhCN.language.title}
              </h2>
              <p className="mt-1 text-sm text-subtle">{zhCN.language.desc}</p>
              <fieldset className="mt-4 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2">
                <legend className="sr-only">{zhCN.language.title}</legend>
                {localeOptions.map((option) => (
                  <label
                    key={option.value}
                    className={cn(
                      "liquid-tile motion-press flex cursor-pointer items-center gap-3 rounded-xl border p-4",
                      locale === option.value
                        ? "border-primary bg-mint/50"
                        : "border-line-soft hover:bg-inset",
                    )}
                  >
                    <input
                      type="radio"
                      name="interface-locale"
                      value={option.value}
                      checked={locale === option.value}
                      onChange={() => setLocale(option.value)}
                      aria-label={option.label}
                      className="size-4 accent-primary"
                    />
                    <span className="text-sm font-semibold text-ink">
                      {option.label}
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="mt-4 text-xs text-subtle">
                {zhCN.language.savedHint}
              </p>
            </section>
          )}

          {tab === "appearance" && (
            <section className="rounded-xl border border-line-soft p-5 sm:p-6">
              <h2 className="text-base font-bold text-ink">
                {zhCN.settings.appearanceTitle}
              </h2>
              <p className="mt-1 text-sm text-subtle">
                {zhCN.settings.appearanceDesc}
              </p>
              <fieldset className="mt-5 grid grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-3">
                <legend className="sr-only">
                  {zhCN.settings.appearanceTitle}
                </legend>
                {(
                  [
                    { key: "light", label: zhCN.settings.themeLight },
                    { key: "dark", label: zhCN.settings.themeDark },
                    { key: "system", label: zhCN.settings.themeSystem },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className={cn(
                      "liquid-tile motion-press flex flex-col items-center gap-3 rounded-xl border p-3",
                      theme === item.key
                        ? "border-primary bg-mint/50"
                        : "border-line-soft hover:bg-inset",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex h-16 w-full overflow-hidden rounded-lg border",
                        item.key === "light"
                          ? "border-slate-200 bg-white"
                          : item.key === "dark"
                            ? "border-slate-700 bg-slate-900"
                            : "border-line bg-gradient-to-r from-white from-50% to-slate-900 to-50%",
                      )}
                    />
                    <input
                      type="radio"
                      name="theme-mode"
                      value={item.key}
                      checked={theme === item.key}
                      onChange={() => applyTheme(item.key)}
                      className="sr-only"
                    />
                    <span className="text-sm font-medium text-ink">
                      {item.label}
                    </span>
                  </label>
                ))}
              </fieldset>
            </section>
          )}

          {tab === "shortcuts" && (
            <section className="rounded-xl border border-line-soft p-5 sm:p-6">
              <h2 className="text-base font-bold text-ink">
                {zhCN.settings.shortcutsTitle}
              </h2>
              <dl className="mt-4 divide-y divide-[var(--border-subtle)]">
                {zhCN.settings.shortcuts.map((row) => (
                  <div
                    key={row.keys}
                    className="flex items-center justify-between py-3 text-sm"
                  >
                    <dt className="font-medium text-ink">{row.keys}</dt>
                    <dd className="text-subtle">{row.action}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {tab === "diagnostics" && (
            <section className="flex flex-col gap-4 rounded-xl border border-line-soft p-5 sm:p-6">
              <div>
                <h2 className="text-base font-bold text-ink">
                  {zhCN.settings.diagnosticsTitle}
                </h2>
                <p className="mt-1 text-sm text-subtle">
                  {zhCN.settings.diagnosticsDesc}
                </p>
              </div>
              <HealthCheck />
              <p className="flex items-center gap-2 text-xs text-subtle">
                <IconUser className="size-3.5" />
                {zhCN.health.devVersion}
              </p>
            </section>
          )}
        </div>
      </div>
    </main>
  )
}
