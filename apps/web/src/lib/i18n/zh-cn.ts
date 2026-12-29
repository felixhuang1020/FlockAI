import {
  type AgentProfileCopy,
  type LocaleDictionary,
  agentProfileCopyData,
  zhCNData,
} from "./zh-cn-data"
import { activeAgentProfileCopy, activeZhCN } from "./runtime"

export type { AgentProfileCopy, LocaleDictionary }
export type Dictionary = LocaleDictionary
export { agentProfileCopyData, zhCNData }
export {
  useLocale,
  useLocaleStore,
  hydrateLocale,
  type AppLocale,
} from "./runtime"

export const zhCN: LocaleDictionary = activeZhCN
export const agentProfileCopy: AgentProfileCopy = activeAgentProfileCopy

export function fill(
  template: string,
  params: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    String(params[key] ?? ""),
  )
}

export function modelConnectionErrorMessage(code?: string): string {
  const errors: Record<string, string> = zhCN.models.errors
  return (code ? errors[code] : undefined) ?? zhCN.models.errorGeneric
}

export function templateErrorMessage(code?: string): string {
  const messages: Record<string, string> = zhCN.templates.errors
  return (code && messages[code]) || zhCN.templates.errors.default
}
