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
