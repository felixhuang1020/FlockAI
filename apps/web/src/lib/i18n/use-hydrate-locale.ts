"use client"

import { useEffect } from "react"
import { hydrateLocale, localeStorageKey } from "./runtime"

export function useHydrateLocale() {
  useEffect(() => {
    hydrateLocale()
    const onStorage = (event: StorageEvent) => {
      if (event.key === localeStorageKey || event.key === null) hydrateLocale()
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [])
}
