import { zhCN } from "@/lib/i18n/zh-cn"
import { requireCurrentUser } from "@/features/auth/current-user"
import { ChatWorkspace } from "@/features/im/chat-workspace"

export const metadata = { title: zhCN.auth.workspaceMetaTitle }

export default async function WorkspacePage() {
  const { user, actor } = await requireCurrentUser()
  return <ChatWorkspace actorId={actor.id} name={user.name} />
}
