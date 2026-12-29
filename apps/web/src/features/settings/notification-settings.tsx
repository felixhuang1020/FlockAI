"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { useChatState } from "@/features/im/chat-state"
import {
  currentNotificationPermission,
  type NotificationPermissionState,
  playMessageChime,
  showDesktopNotification,
} from "@/features/im/message-alerts"

export function NotificationSettings() {
  const desktopEnabled = useChatState(
    (store) => store.desktopNotificationsEnabled,
  )
  const setDesktopEnabled = useChatState(
    (store) => store.setDesktopNotificationsEnabled,
  )
  const soundEnabled = useChatState((store) => store.soundEnabled)
  const setSoundEnabled = useChatState((store) => store.setSoundEnabled)
  const [permission, setPermission] =
    useState<NotificationPermissionState>("default")
  const [desktopStatus, setDesktopStatus] = useState("")

  useEffect(() => {
    setPermission(currentNotificationPermission())
  }, [])

  async function requestDesktopPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported")
      return
    }
    setDesktopStatus("")
    try {
      const next = await window.Notification.requestPermission()
      setPermission(next)
      if (next === "granted") {
        setDesktopEnabled(true)
        setDesktopStatus(zhCN.notifications.enableSuccess)
      } else {
        setDesktopEnabled(false)
        setDesktopStatus(zhCN.notifications.enableRejected)
      }
    } catch {
      setDesktopStatus(zhCN.notifications.enableRejected)
    }
  }

  function sendTestNotification() {
    const sent = showDesktopNotification(
      zhCN.brand.name,
      zhCN.notifications.testSent,
      "flockai-test-notification",
    )
    setDesktopStatus(zhCN.notifications.testSent)
    void sent
  }

  const permissionBadgeText =
    permission === "granted"
      ? zhCN.notifications.permissionGranted
      : permission === "denied"
        ? zhCN.notifications.permissionDenied
        : permission === "unsupported"
          ? zhCN.notifications.permissionUnsupported
          : zhCN.notifications.permissionDefault

  return (
    <div className="flex flex-col gap-5">
      <section className="rounded-xl border border-line-soft p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink">
            {zhCN.notifications.desktopTitle}
          </h2>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
              permission === "granted"
                ? "bg-mint text-brand-text"
                : "bg-inset text-subtle",
            )}
          >
            {permissionBadgeText}
          </span>
        </div>

        {permission === "granted" && (
          <label className="mt-4 flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-inset p-4">
            <span className="text-sm font-medium text-ink">
              {zhCN.notifications.enabledLabel}
            </span>
            <input
              type="checkbox"
              aria-label={zhCN.notifications.enabledLabel}
              checked={desktopEnabled}
              onChange={(event) => setDesktopEnabled(event.target.checked)}
              className="size-4 shrink-0 accent-primary"
            />
          </label>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {permission === "default" && (
            <Button
              type="button"
              className="rounded-lg"
              onClick={() => void requestDesktopPermission()}
            >
              {zhCN.notifications.enableButton}
            </Button>
          )}
          {permission === "granted" && (
            <Button
              type="button"
              variant="outline"
              className="rounded-lg"
              onClick={sendTestNotification}
            >
              {zhCN.notifications.testButton}
            </Button>
          )}
        </div>

        {desktopStatus && (
          <p role="status" className="mt-3 text-xs text-brand-text">
            {desktopStatus}
          </p>
        )}

        {permission === "denied" && (
          <p className="mt-3 text-xs leading-relaxed text-subtle">
            {zhCN.notifications.deniedHint}
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-subtle">
          {zhCN.notifications.backgroundHint}
        </p>
      </section>

      <section className="rounded-xl border border-line-soft p-5 sm:p-6">
        <h2 className="text-base font-bold text-ink">
          {zhCN.notifications.soundTitle}
        </h2>
        <label className="mt-4 flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-inset p-4">
          <span className="text-sm font-medium text-ink">
            {zhCN.notifications.soundLabel}
          </span>
          <input
            type="checkbox"
            aria-label={zhCN.notifications.soundLabel}
            checked={soundEnabled}
            onChange={(event) => setSoundEnabled(event.target.checked)}
            className="size-4 shrink-0 accent-primary"
          />
        </label>
        <div className="mt-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-lg"
            onClick={() => playMessageChime()}
          >
            {zhCN.notifications.soundPreviewButton}
          </Button>
        </div>
      </section>

      <section className="rounded-xl bg-inset p-4 text-xs leading-relaxed text-subtle">
        <p className="mb-1 font-semibold text-ink">
          {zhCN.notifications.dndTitle}
        </p>
        <p>{zhCN.notifications.dndBody}</p>
      </section>
    </div>
  )
}
