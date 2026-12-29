"use client"

import { authPath } from "@flockai/protocol"
import { type FormEvent, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"
import { AccountField } from "./account-field"
import { writeAccount } from "./client"

export function AuthForm({ register }: { register: boolean }) {
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const submitLabel = register ? zhCN.auth.registerTitle : zhCN.auth.submitLogin

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setError("")
    setPending(true)
    const fields = new FormData(event.currentTarget)
    const credentials = {
      email: fields.get("email"),
      password: fields.get("password"),
    }
    const input = register
      ? { ...credentials, name: fields.get("name") }
      : credentials
    const path = register ? "sign-up/email" : "sign-in/email"

    try {
      const result = await writeAccount(`${authPath}/${path}`, "POST", input)
      if (result.ok) {
        window.location.replace("/workspace")
        return
      }
      setError(result.message)
    } catch {
      setError(zhCN.auth.errorGeneric)
    }
    setPending(false)
  }

  return (
    <form
      method="post"
      className="flex flex-col gap-5"
      onSubmit={submit}
      aria-busy={pending}
    >
      {register && (
        <AccountField
          id="display-name"
          name="name"
          label={zhCN.auth.displayName}
          autoComplete="nickname"
          required
          maxLength={80}
        />
      )}
      <AccountField
        id="email"
        name="email"
        label={zhCN.auth.email}
        type="email"
        autoComplete="username"
        required
        maxLength={254}
      />
      <AccountField
        id="password"
        name="password"
        label={zhCN.auth.password}
        type="password"
        autoComplete={register ? "new-password" : "current-password"}
        required
        minLength={8}
        maxLength={128}
        aria-describedby={register ? "password-hint" : undefined}
      />
      {register && (
        <p id="password-hint" className="-mt-3 text-sm text-muted-foreground">
          {zhCN.auth.passwordHint}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button
        type="submit"
        size="lg"
        className="rounded-lg"
        disabled={!ready || pending}
      >
        {pending ? zhCN.auth.submitting : submitLabel}
      </Button>
    </form>
  )
}
