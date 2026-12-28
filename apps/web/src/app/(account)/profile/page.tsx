import { requireCurrentUser } from "@/features/auth/current-user"
import { ProfileForm } from "@/features/auth/profile-form"
import { CopyActorId } from "@/features/im/copy-actor-id"

export const metadata = { title: "个人资料 · FlockAI" }

export default async function ProfilePage() {
  const { user, actor } = await requireCurrentUser()
  return (
    <main className="flex max-w-lg flex-col gap-6">
      <h1 className="text-3xl font-semibold tracking-tight">个人资料</h1>
      <div className="flex min-w-0 flex-col gap-6 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <dl className="flex flex-col gap-2 break-words text-sm">
          <dt className="font-medium">登录邮箱</dt>
          <dd className="text-muted-foreground">{user.email}</dd>
        </dl>
        <CopyActorId id={actor.id} />
        <ProfileForm name={user.name} />
      </div>
    </main>
  )
}
