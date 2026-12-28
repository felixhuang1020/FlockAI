import { requireCurrentUser } from "@/features/auth/current-user"
import { ChatWorkspace } from "@/features/im/chat-workspace"

export const metadata = { title: "工作区 · FlockAI" }

export default async function WorkspacePage() {
  const { user, actor } = await requireCurrentUser()
  return <ChatWorkspace actorId={actor.id} name={user.name} />
}
