import { z } from "zod"

export const apiProtocolSchema = z.enum([
  "openai-responses",
  "openai-chat",
  "anthropic-messages",
])
export type ApiProtocol = z.infer<typeof apiProtocolSchema>

export const modelConnectionProviderSchema = z.enum([
  "openai",
  "anthropic",
  "openai-compatible",
])
export type ModelConnectionProvider = z.infer<
  typeof modelConnectionProviderSchema
>

export const modelIdInputSchema = z
  .string()
  .trim()
  .regex(/^[\w.:/-]{1,120}$/)

const labelSchema = z.string().trim().min(1).max(60)
const baseUrlSchema = z.string().trim().url().max(300)
const apiKeySchema = z.string().min(1).max(512)

export function protocolAllowedForProvider(
  provider: ModelConnectionProvider,
  protocol: ApiProtocol,
): boolean {
  if (provider === "anthropic") return protocol === "anthropic-messages"
  return protocol === "openai-responses" || protocol === "openai-chat"
}

function withProtocolRule<
  T extends { provider: ModelConnectionProvider; apiProtocol: ApiProtocol },
>(schema: z.ZodType<T>) {
  return schema.check((ctx) => {
    if (
      !protocolAllowedForProvider(ctx.value.provider, ctx.value.apiProtocol)
    ) {
      ctx.issues.push({
        code: "custom",
        input: ctx.value.apiProtocol,
        path: ["apiProtocol"],
        message: "Protocol does not match provider",
      })
    }
  })
}

const inputShape = {
  provider: modelConnectionProviderSchema,
  apiProtocol: apiProtocolSchema,
  label: labelSchema,
  baseUrl: baseUrlSchema,
  apiKey: apiKeySchema,
  defaultModel: modelIdInputSchema,
}

export const modelConnectionInputSchema = withProtocolRule(
  z.strictObject(inputShape),
)
export type ModelConnectionInput = z.infer<typeof modelConnectionInputSchema>

export const modelConnectionUpdateSchema = z
  .strictObject({
    apiProtocol: apiProtocolSchema.optional(),
    label: labelSchema.optional(),
    baseUrl: baseUrlSchema.optional(),
    apiKey: apiKeySchema.optional(),
    defaultModel: modelIdInputSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required",
  })
export type ModelConnectionUpdate = z.infer<typeof modelConnectionUpdateSchema>

export const modelConnectionTestInputSchema = withProtocolRule(
  z.strictObject({
    provider: modelConnectionProviderSchema,
    apiProtocol: apiProtocolSchema,
    baseUrl: baseUrlSchema,
    apiKey: apiKeySchema.optional(),
    defaultModel: modelIdInputSchema,
    connectionId: z.uuid().optional(),
  }),
)
export type ModelConnectionTestInput = z.infer<
  typeof modelConnectionTestInputSchema
>

export const modelConnectionDtoSchema = z.object({
  id: z.uuid(),
  provider: modelConnectionProviderSchema,
  apiProtocol: apiProtocolSchema,
  label: z.string(),
  baseUrl: z.string(),
  hasKey: z.boolean(),
  keyLast4: z.string().length(4),
  defaultModel: z.string(),
  enabled: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})
export type ModelConnectionDto = z.infer<typeof modelConnectionDtoSchema>

export const modelConnectionListSchema = z.object({
  items: z.array(modelConnectionDtoSchema),
})

export const modelConnectionTestResultSchema = z.object({
  ok: z.literal(true),
  method: z.enum(["models", "probe"]),
  models: z.array(z.string()).max(200),
})
export type ModelConnectionTestResult = z.infer<
  typeof modelConnectionTestResultSchema
>

export const platformModelCatalogEntrySchema = z.discriminatedUnion(
  "provider",
  [
    z.strictObject({
      provider: z.literal("openai"),
      model: modelIdInputSchema,
      apiProtocol: z.enum(["openai-responses", "openai-chat"]).optional(),
      baseUrl: baseUrlSchema.optional(),
    }),
    z.strictObject({
      provider: z.literal("anthropic"),
      model: modelIdInputSchema,
      apiProtocol: z.literal("anthropic-messages").optional(),
      baseUrl: baseUrlSchema.optional(),
    }),
    z.strictObject({
      provider: z.literal("openai-compatible"),
      model: modelIdInputSchema,
      apiProtocol: z.enum(["openai-responses", "openai-chat"]).optional(),
      baseUrl: baseUrlSchema.optional(),
    }),
    z.strictObject({ provider: z.literal("mock"), model: z.literal("local") }),
  ],
)
export type PlatformModelCatalogEntry = z.infer<
  typeof platformModelCatalogEntrySchema
>
export const platformModelCatalogSchema = z.array(
  platformModelCatalogEntrySchema,
)
