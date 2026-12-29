import { z } from "zod"

export const healthPath = "/api/v1/healthz"
export const readinessPath = "/api/v1/readyz"

export const healthSchema = z.object({ status: z.literal("ok") })
export const readinessSchema = z.object({ status: z.literal("ready") })
export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string().min(1),
})

export type HealthResponse = z.infer<typeof healthSchema>
export type ReadinessResponse = z.infer<typeof readinessSchema>
export type ApiError = z.infer<typeof apiErrorSchema>

export const authPath = "/api/auth"
export const mePath = "/api/v1/me"

const displayName = z.string().trim().min(1).max(80)
const email = z.string().trim().toLowerCase().max(254).pipe(z.email())
const password = z.string().min(8).max(128)

export const signUpSchema = z.strictObject({
  name: displayName,
  email,
  password,
})
export const signInSchema = z.strictObject({ email, password })
export const profileUpdateSchema = z.strictObject({ name: displayName })
export const meSchema = z.object({
  user: z.object({
    id: z.string(),
    name: displayName,
    email,
    image: z.string().nullable().optional(),
  }),
  actor: z.object({ id: z.uuid(), type: z.literal("human") }),
})

export type Me = z.infer<typeof meSchema>

export * from "./agent"
export * from "./agent-memory"
export * from "./agent-templates"
export * from "./im"
export * from "./model-connections"
export * from "./proposals"
export * from "./security"
