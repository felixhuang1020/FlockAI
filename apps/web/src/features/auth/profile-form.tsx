"use client"

import { mePath } from "@flockai/protocol"
import { useRouter } from "next/navigation"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { AccountField } from "./account-field"
import { writeAccount } from "./client"

export function ProfileForm({ name }: { name: string }) {
  const router = useRouter()
  const [result, setResult] = useState<{ ok: boolean; message: string }>()
  const [pending, setPending] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setResult(undefined)
    const fields = new FormData(event.currentTarget)
    try {
      const response = await writeAccount(mePath, "PATCH", {
        name: fields.get("name"),
      })
      setResult(response.ok ? { ok: true, message: "资料已保存。" } : response)
      if (response.ok) router.refresh()
    } catch {
      setResult({ ok: false, message: "无法保存资料，请重试。" })
    } finally {
      setPending(false)
    }
  }

  return (
    <form
      onSubmit={save}
      aria-busy={pending}
      className="flex flex-col items-start gap-4"
    >
      <div className="w-full">
        <AccountField
          id="display-name"
          label="显示名"
          name="name"
          defaultValue={name}
          required
          maxLength={80}
        />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "正在保存…" : "保存资料"}
      </Button>
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={
            result.ok ? "text-sm text-brand-text" : "text-sm text-destructive"
          }
        >
          {result.message}
        </p>
      )}
    </form>
  )
}
