import { agentConfigurationSchema } from "@flockai/protocol"

export function readAgentConfiguration(raw: unknown) {
  let value = raw
  for (let pass = 0; pass < 2 && typeof value === "string"; pass++) {
    value = JSON.parse(value) as unknown
  }
  if (
    value &&
    typeof value === "object" &&
    "skills" in value &&
    Array.isArray(value.skills)
  ) {
    value = { ...value, skills: value.skills.slice(0, 3) }
  }
  return agentConfigurationSchema.parse(value)
}
