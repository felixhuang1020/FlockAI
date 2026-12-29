import {
  type AgentAvatar,
  type AgentColor,
  agentAvatarSchema,
  agentColorSchema,
} from "@flockai/protocol"
import { eq } from "drizzle-orm"
import type { Transaction } from "./message-write"
import { agents } from "./schema"

export async function leastUsedAppearance(
  tx: Transaction,
  ownerId: string,
  overrides?: {
    avatar?: AgentAvatar | undefined
    color?: AgentColor | undefined
  },
) {
  const rows = await tx
    .select({ avatar: agents.avatar, color: agents.color })
    .from(agents)
    .where(eq(agents.ownerId, ownerId))
  const pairs = new Map<string, number>()
  const colors = new Map<AgentColor, number>()
  const shapes = new Map<AgentAvatar, number>()
  for (const { avatar, color } of rows) {
    const key = `${avatar}:${color}`
    pairs.set(key, (pairs.get(key) ?? 0) + 1)
    colors.set(color, (colors.get(color) ?? 0) + 1)
    shapes.set(avatar, (shapes.get(avatar) ?? 0) + 1)
  }
  const avatars = overrides?.avatar
    ? [overrides.avatar]
    : agentAvatarSchema.options
  const palette = overrides?.color
    ? [overrides.color]
    : agentColorSchema.options
  const choices = avatars.flatMap((avatar) =>
    palette.map((color) => ({
      avatar,
      color,
      pairCount: pairs.get(`${avatar}:${color}`) ?? 0,
      overallCount: (shapes.get(avatar) ?? 0) + (colors.get(color) ?? 0),
    })),
  )
  choices.sort(
    (a, b) => a.pairCount - b.pairCount || a.overallCount - b.overallCount,
  )
  const winner = choices[0]
  if (!winner) throw new Error("Missing Agent appearance choices")
  return { avatar: winner.avatar, color: winner.color }
}
