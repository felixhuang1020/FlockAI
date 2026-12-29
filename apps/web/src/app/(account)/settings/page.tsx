import { zhCN } from "@/lib/i18n/zh-cn"
import { requireCurrentUser } from "@/features/auth/current-user"
import {
  SettingsCenter,
  type SettingsTab,
} from "@/features/settings/settings-center"

export const metadata = { title: zhCN.settings.metaTitle }

const validTabs: SettingsTab[] = [
  "account",
  "models",
  "notifications",
  "privacy",
  "security",
  "appearance",
  "language",
  "shortcuts",
  "diagnostics",
]

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const [{ user, actor }, params] = await Promise.all([
    requireCurrentUser(),
    searchParams,
  ])
  const raw = typeof params.tab === "string" ? params.tab : undefined
  const initialTab = validTabs.find((tab) => tab === raw) ?? "account"
  return (
    <SettingsCenter
      initialName={user.name}
      initialImage={user.image ?? null}
      actorId={actor.id}
      initialTab={initialTab}
    />
  )
}
