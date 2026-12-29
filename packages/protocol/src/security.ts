import { z } from "zod"

const timestamp = z.iso.datetime()

export const passwordChangeInputSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
  revokeOtherSessions: z.boolean().optional(),
})
export type PasswordChangeInput = z.infer<typeof passwordChangeInputSchema>

export const sessionInfoSchema = z.object({
  id: z.string().min(1).max(128),
  current: z.boolean(),
  clientKind: z.enum(["desktop", "mobile"]),
  browserKey: z.enum(["chrome", "safari", "firefox", "edge", "other"]),
  osKey: z.enum(["mac", "windows", "linux", "android", "ios", "other"]),
  createdAt: timestamp,
  expiresAt: timestamp,
})
export type SessionInfo = z.infer<typeof sessionInfoSchema>

export const sessionListResponseSchema = z.object({
  items: z.array(sessionInfoSchema),
})
export const sessionIdParamSchema = z.string().min(1).max(128)
export const revokeSessionResultSchema = z.object({
  ok: z.literal(true),
  revokedCurrent: z.boolean(),
})
