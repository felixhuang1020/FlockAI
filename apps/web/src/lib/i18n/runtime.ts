import { create } from "zustand"
import { enAgentProfileCopy, enData } from "./en"
import {
  agentProfileCopyData,
  type AgentProfileCopy,
  type LocaleDictionary,
  zhCNData,
} from "./zh-cn-data"

export type AppLocale = "zh-CN" | "en"
export const localeStorageKey = "flockai.locale"

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "zh-CN" || value === "en"
}

function applyDocumentLang(locale: AppLocale) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale
  }
}

type LocaleState = {
  locale: AppLocale
  setLocale: (next: AppLocale) => void
}

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: "zh-CN",
  setLocale: (next) => {
    applyDocumentLang(next)
    try {
      if (typeof localStorage !== "undefined")
        localStorage.setItem(localeStorageKey, next)
    } catch {
      // Locale still applies for this session when storage is unavailable.
    }
    set({ locale: next })
  },
}))

export function hydrateLocale() {
  try {
    if (typeof localStorage === "undefined") return
    const stored = localStorage.getItem(localeStorageKey)
    if (isAppLocale(stored) && stored !== useLocaleStore.getState().locale)
      useLocaleStore.getState().setLocale(stored)
    else if (isAppLocale(stored)) applyDocumentLang(stored)
  } catch {
    // Keep default locale.
  }
}

export function useLocale(): AppLocale {
  return useLocaleStore((state) => state.locale)
}

function activeData(): LocaleDictionary {
  return useLocaleStore.getState().locale === "en" ? enData : zhCNData
}

function activeAgentProfile(): AgentProfileCopy {
  return useLocaleStore.getState().locale === "en"
    ? enAgentProfileCopy
    : agentProfileCopyData
}

// Proxy over the source object so existing zhCN.foo.bar reads resolve the active
// dictionary at render time while Object.keys/values still see every key.
export const activeZhCN: LocaleDictionary = new Proxy(zhCNData, {
  get: (target, prop, receiver) =>
    typeof prop === "string" && prop in target
      ? Reflect.get(activeData(), prop, receiver)
      : Reflect.get(target, prop, receiver),
})

export const activeAgentProfileCopy: AgentProfileCopy = new Proxy(
  agentProfileCopyData,
  {
    get: (target, prop, receiver) =>
      typeof prop === "string" && prop in target
        ? Reflect.get(activeAgentProfile(), prop, receiver)
        : Reflect.get(target, prop, receiver),
  },
)
