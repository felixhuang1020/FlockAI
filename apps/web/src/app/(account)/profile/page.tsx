import { requireCurrentUser } from "@/features/auth/current-user"
import { ProfileForm } from "@/features/auth/profile-form"
import { CopyActorId } from "@/features/im/copy-actor-id"

export const metadata = { title: "个人资料 · FlockAI" }

export default async function ProfilePage() {
  const { user, actor } = await requireCurrentUser()
  return (
    <main className="glass-pane h-full overflow-y-auto rounded-[24px]">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-5 py-8 sm:px-10 sm:py-12">
        <header className="flex items-center gap-5">
          <div
            aria-hidden="true"
            className="grid size-20 shrink-0 place-items-center rounded-full bg-mint-soft text-3xl font-bold text-brand-text ring-4 ring-mint"
          >
            {Array.from(user.name.trim())[0] ?? "我"}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-wide text-brand-text uppercase">
              个人资料
            </p>
            <h1 className="truncate text-2xl font-bold text-ink sm:text-3xl">
              {user.name}
            </h1>
            <p className="truncate text-sm text-subtle">{user.email}</p>
          </div>
        </header>

        <section className="flex flex-col gap-5 rounded-[20px] border border-line-soft bg-surface p-5 shadow-[0_1px_2px_rgba(40,71,53,0.04)] sm:p-6">
          <h2 className="text-base font-bold text-ink">公开信息</h2>
          <ProfileForm name={user.name} />
        </section>

        <section className="flex flex-col gap-4 rounded-[20px] border border-line-soft bg-surface p-5 sm:p-6">
          <CopyActorId id={actor.id} />
        </section>

        <p className="text-xs text-subtle">
          如需退出登录，可使用左侧导航栏底部的退出按钮。
        </p>
      </div>
    </main>
  )
}
