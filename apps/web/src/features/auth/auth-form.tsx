"use client"

import { authPath } from "@flockai/protocol"
import { type FormEvent, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { AccountField } from "./account-field"
import { writeAccount } from "./client"

export function AuthForm({ register }: { register: boolean }) {
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  const submitLabel = register ? "创建账户" : "登录"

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
      setError("连接账户服务失败，请重试。")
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
          label="显示名"
          autoComplete="nickname"
          required
          maxLength={80}
        />
      )}
      <AccountField
        id="email"
        name="email"
        label="邮箱"
        type="email"
        autoComplete="username"
        required
        maxLength={254}
      />
      <AccountField
        id="password"
        name="password"
        label="密码"
        type="password"
        autoComplete={register ? "new-password" : "current-password"}
        required
        minLength={8}
        maxLength={128}
        aria-describedby={register ? "password-hint" : undefined}
      />
      {register && (
        <p id="password-hint" className="-mt-3 text-sm text-muted-foreground">
          使用至少 8 个字符。
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" disabled={!ready || pending}>
        {pending ? "正在提交…" : submitLabel}
      </Button>
    </form>
  )
}
