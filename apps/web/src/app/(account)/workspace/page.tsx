import { requireCurrentUser } from "@/features/auth/current-user"

export const metadata = { title: "工作区 · FlockAI" }

export default async function WorkspacePage() {
  const { user } = await requireCurrentUser()
  return (
    <main className="flex min-w-0 flex-col gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">工作区</h1>
      <section
        aria-label="当前账户"
        className="flex flex-col gap-2 break-words rounded-2xl border border-border bg-card p-6"
      >
        <h2 className="text-xl font-semibold">{user.name}</h2>
        <p className="text-sm text-muted-foreground">{user.email}</p>
      </section>
    </main>
  )
}
