"use client"

import type { SessionInfo } from "@flockai/protocol"
import {
  changeAccountPassword,
  ImRequestError,
  listAccountSessions,
  revokeAccountSession,
  revokeOtherAccountSessions,
} from "@flockai/sdk"
import { type FormEvent, useCallback, useEffect, useState } from "react"
import { IconShield } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { type AppLocale, useLocale, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"

const browserBrands: Record<SessionInfo["browserKey"], string> = {
  chrome: "Chrome",
  safari: "Safari",
  firefox: "Firefox",
  edge: "Edge",
  other: "",
}

const osNames: Record<SessionInfo["osKey"], string> = {
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
  other: "",
}

type Notice = { kind: "ok" | "error"; text: string } | null

function formatTime(iso: string, locale: AppLocale) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date)
}

export function AccountSecurityPanel() {
  const locale = useLocale()
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [revokeOtherSessions, setRevokeOtherSessions] = useState(true)
  const [pwBusy, setPwBusy] = useState(false)
  const [pwNotice, setPwNotice] = useState<Notice>(null)

  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [sessionsLoaded, setSessionsLoaded] = useState(false)
  const [sessionsError, setSessionsError] = useState(false)
  const [sessionNotice, setSessionNotice] = useState<Notice>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [revokingOthers, setRevokingOthers] = useState(false)

  const loadSessions = useCallback(async () => {
    setSessionsError(false)
    try {
      const items = await listAccountSessions()
      setSessions(items)
      setSessionsLoaded(true)
    } catch {
      setSessionsError(true)
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPwNotice({ kind: "error", text: zhCN.security.passwordLength })
      return
    }
    if (newPassword !== confirmPassword) {
      setPwNotice({ kind: "error", text: zhCN.security.passwordMismatch })
      return
    }
    setPwBusy(true)
    setPwNotice(null)
    try {
      await changeAccountPassword({
        currentPassword,
        newPassword,
        revokeOtherSessions,
      })
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setPwNotice({ kind: "ok", text: zhCN.security.passwordChanged })
      if (revokeOtherSessions) await loadSessions()
    } catch (problem) {
      const code = problem instanceof ImRequestError ? problem.code : undefined
      const text =
        code === "INVALID_PASSWORD"
          ? zhCN.security.passwordWrong
          : code === "INVALID_INPUT"
            ? zhCN.security.passwordLength
            : code === "RATE_LIMITED"
              ? zhCN.auth.errorRateLimited
              : zhCN.security.passwordFailed
      setPwNotice({ kind: "error", text })
    } finally {
      setPwBusy(false)
    }
  }

  async function revokeOne(id: string) {
    setRevokingId(id)
    setSessionNotice(null)
    try {
      await revokeAccountSession(id)
      setSessionNotice({ kind: "ok", text: zhCN.security.sessionRevoked })
      await loadSessions()
    } catch {
      setSessionNotice({
        kind: "error",
        text: zhCN.security.sessionsLoadFailed,
      })
    } finally {
      setRevokingId(null)
    }
  }

  async function revokeOthers() {
    setRevokingOthers(true)
    setSessionNotice(null)
    try {
      await revokeOtherAccountSessions()
      setSessionNotice({ kind: "ok", text: zhCN.security.othersRevoked })
      await loadSessions()
    } catch {
      setSessionNotice({
        kind: "error",
        text: zhCN.security.sessionsLoadFailed,
      })
    } finally {
      setRevokingOthers(false)
    }
  }

  function deviceLabel(s: SessionInfo) {
    const parts = [browserBrands[s.browserKey], osNames[s.osKey]].filter(
      Boolean,
    )
    const kindText =
      s.clientKind === "mobile"
        ? zhCN.security.mobileDevice
        : zhCN.security.desktopDevice
    return parts.length ? `${parts.join(" · ")} · ${kindText}` : kindText
  }

  const hasOthers = sessions.some((s) => !s.current)

  return (
    <div className="flex flex-col gap-6">
      <section className="rounded-xl border border-line-soft p-5 sm:p-6">
        <h2 className="text-base font-bold text-ink">
          {zhCN.security.passwordTitle}
        </h2>
        <form className="mt-4 flex flex-col gap-3.5" onSubmit={submitPassword}>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-subtle">
            {zhCN.security.currentPassword}
            <input
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              aria-label={zhCN.security.currentPassword}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-subtle">
            {zhCN.security.newPassword}
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-label={zhCN.security.newPassword}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-subtle">
            {zhCN.security.confirmPassword}
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              aria-label={zhCN.security.confirmPassword}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={revokeOtherSessions}
              onChange={(event) => setRevokeOtherSessions(event.target.checked)}
              aria-label={zhCN.security.revokeOthersOnChange}
              className="size-4 accent-primary"
            />
            {zhCN.security.revokeOthersOnChange}
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" className="rounded-lg" disabled={pwBusy}>
              {pwBusy
                ? zhCN.security.passwordSaving
                : zhCN.security.passwordSubmit}
            </Button>
            {pwNotice && (
              <p
                role="status"
                className={cn(
                  "text-xs",
                  pwNotice.kind === "ok"
                    ? "text-brand-text"
                    : "text-destructive",
                )}
              >
                {pwNotice.text}
              </p>
            )}
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-line-soft p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">
              {zhCN.security.sessionsTitle}
            </h2>
            <p className="mt-1 text-xs text-subtle">
              {zhCN.security.sessionsDesc}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-lg"
            disabled={!hasOthers || revokingOthers}
            onClick={() => void revokeOthers()}
          >
            {revokingOthers
              ? zhCN.security.revoking
              : zhCN.security.revokeOthers}
          </Button>
        </div>

        {sessionNotice && (
          <p
            role="status"
            className={cn(
              "mt-3 text-xs",
              sessionNotice.kind === "ok"
                ? "text-brand-text"
                : "text-destructive",
            )}
          >
            {sessionNotice.text}
          </p>
        )}

        {!sessionsLoaded && !sessionsError && (
          <p className="mt-4 text-xs text-subtle">{zhCN.common.loading}</p>
        )}

        {sessionsError && (
          <div className="mt-4 flex items-center gap-3">
            <p role="alert" className="text-xs text-destructive">
              {zhCN.security.sessionsLoadFailed}
            </p>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void loadSessions()}
            >
              {zhCN.security.retry}
            </Button>
          </div>
        )}

        {sessionsLoaded && !sessionsError && (
          <ul className="mt-4 flex flex-col gap-2.5">
            {sessions.map((item) => (
              <li
                key={item.id}
                data-session-id={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-soft bg-surface p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint text-brand-text">
                    <IconShield className="size-4" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                      <span>{deviceLabel(item)}</span>
                      {item.current && (
                        <span className="rounded-full bg-mint px-2 py-0.5 text-[11px] font-semibold text-brand-text">
                          {zhCN.security.currentBadge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-subtle">
                      {zhCN.security.createdAtLabel}:{" "}
                      {formatTime(item.createdAt, locale)}
                    </p>
                    <p className="text-xs text-subtle">
                      {zhCN.security.expiresAtLabel}:{" "}
                      {formatTime(item.expiresAt, locale)}
                    </p>
                  </div>
                </div>
                {!item.current && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-lg"
                    disabled={revokingId === item.id}
                    onClick={() => void revokeOne(item.id)}
                  >
                    {revokingId === item.id
                      ? zhCN.security.revoking
                      : zhCN.security.revokeOne}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
