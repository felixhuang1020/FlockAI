import { zhCN } from "@/lib/i18n/zh-cn"
import { requireCurrentUser } from "@/features/auth/current-user"
import { SettingsCenter } from "@/features/settings/settings-center"

export const metadata = { title: zhCN.auth.profileMetaTitle }

export default async function ProfilePage() {
  const { user, actor } = await requireCurrentUser()
  return (
    <SettingsCenter
      initialName={user.name}
      initialImage={user.image ?? null}
      actorId={actor.id}
      initialTab="account"
    />
  )
}
