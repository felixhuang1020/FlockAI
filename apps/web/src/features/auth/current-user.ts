import { mePath, meSchema } from "@flockai/protocol"
import { withDeadline } from "@flockai/shared"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { internalApiOrigin } from "@/lib/internal-api"

export async function requireCurrentUser() {
  const cookie = (await cookies()).toString()
  if (!cookie) redirect("/login")

  return withDeadline(5_000, async (signal) => {
    const response = await fetch(new URL(mePath, internalApiOrigin()), {
      headers: { Cookie: cookie },
      cache: "no-store",
      redirect: "error",
      signal,
    })
    if (response.status === 401) redirect("/login")
    if (!response.ok) throw new Error("Account service unavailable")
    return meSchema.parse(await response.json())
  })
}

export async function getOptionalCurrentUser() {
  const cookie = (await cookies()).toString()
  if (!cookie) return null
  try {
    return await withDeadline(5_000, async (signal) => {
      const response = await fetch(new URL(mePath, internalApiOrigin()), {
        headers: { Cookie: cookie },
        cache: "no-store",
        redirect: "error",
        signal,
      })
      if (!response.ok) return null
      return meSchema.parse(await response.json())
    })
  } catch {
    return null
  }
}
