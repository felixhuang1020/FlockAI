import type { AgentRunMode, AttachmentInfo, Message } from "@flockai/protocol"
import { create } from "zustand"

export type LocalMessage = {
  clientMessageId: string
  text: string
  replyToMessageId?: string
  mentionActorIds?: string[]
  attachmentIds?: string[]
  attachments?: AttachmentInfo[]
  state: "sending" | "failed" | "confirmed"
}

type ChatState = {
  selected: string | null
  view: "chat" | "contacts" | "agents"
  drafts: Record<string, string>
  pending: Record<string, LocalMessage[]>
  agentModes: Record<string, AgentRunMode>
  setAgentMode: (id: string, mode: AgentRunMode) => void
  typingEnabled: boolean
  typingByConversation: Record<string, Record<string, { name: string }>>
  setTypingEnabled: (enabled: boolean) => void
  desktopNotificationsEnabled: boolean
  setDesktopNotificationsEnabled: (enabled: boolean) => void
  soundEnabled: boolean
  setSoundEnabled: (enabled: boolean) => void
  recordTyping: (conversationId: string, actorId: string, name: string) => void
  clearTypingMember: (conversationId: string, actorId: string) => void
  clearAllTyping: () => void
  jumpRequest: { conversationId: string; seq: string; nonce: number } | null
  setView: (view: "chat" | "contacts" | "agents") => void
  select: (id: string | null) => void
  requestJump: (conversationId: string, seq: string) => void
  clearJumpRequest: () => void
  revoke: (id: string) => void
  setDraft: (id: string, text: string) => void
  saveLocal: (id: string, message: LocalMessage) => void
  acknowledge: (id: string, messages: Message[], actorId: string) => void
}

const agentModesStorageKey = "flockai.agentModes"

function loadSavedAgentModes(): Record<string, AgentRunMode> {
  if (typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(agentModesStorageKey)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return {}
    const out: Record<string, AgentRunMode> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (value === "quick" || value === "smart") out[key] = value
    }
    return out
  } catch {
    return {}
  }
}

function saveAgentModes(modes: Record<string, AgentRunMode>) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(agentModesStorageKey, JSON.stringify(modes))
  } catch {
    // Preference stays in memory for current session when storage is unavailable.
  }
}

const typingStorageKey = "flockai.typingEnabled"

function loadTypingEnabled(): boolean {
  if (typeof window === "undefined") return true
  try {
    return window.localStorage.getItem(typingStorageKey) !== "false"
  } catch {
    return true
  }
}

const desktopNotificationStorageKey = "flockai.desktopNotifications"
const soundStorageKey = "flockai.soundEnabled"

function loadBooleanPreference(key: string, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback
  try {
    const value = window.localStorage.getItem(key)
    if (value === "true") return true
    if (value === "false") return false
    return fallback
  } catch {
    return fallback
  }
}

function persistBooleanPreference(key: string, value: boolean) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(key, value ? "true" : "false")
  } catch {
    // Preference stays in memory for current session.
  }
}

export const useChatState = create<ChatState>((set) => ({
  selected: null,
  view: "chat",
  drafts: {},
  pending: {},
  agentModes: loadSavedAgentModes(),
  setAgentMode: (id, mode) =>
    set((store) => {
      const agentModes = { ...store.agentModes, [id]: mode }
      saveAgentModes(agentModes)
      return { agentModes }
    }),
  typingEnabled: loadTypingEnabled(),
  typingByConversation: {},
  setTypingEnabled: (enabled) => {
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          typingStorageKey,
          enabled ? "true" : "false",
        )
      } catch {
        // Preference remains in memory for this session.
      }
    }
    set(() =>
      enabled
        ? { typingEnabled: true }
        : { typingEnabled: false, typingByConversation: {} },
    )
  },
  desktopNotificationsEnabled: loadBooleanPreference(
    desktopNotificationStorageKey,
    false,
  ),
  setDesktopNotificationsEnabled: (enabled) => {
    persistBooleanPreference(desktopNotificationStorageKey, enabled)
    set({ desktopNotificationsEnabled: enabled })
  },
  soundEnabled: loadBooleanPreference(soundStorageKey, true),
  setSoundEnabled: (enabled) => {
    persistBooleanPreference(soundStorageKey, enabled)
    set({ soundEnabled: enabled })
  },
  recordTyping: (conversationId, actorId, name) =>
    set((store) => {
      const existing = store.typingByConversation[conversationId]
      if (existing?.[actorId]?.name === name) return store
      return {
        typingByConversation: {
          ...store.typingByConversation,
          [conversationId]: { ...existing, [actorId]: { name } },
        },
      }
    }),
  clearTypingMember: (conversationId, actorId) =>
    set((store) => {
      const existing = store.typingByConversation[conversationId]
      if (!existing || !(actorId in existing)) return store
      const nextConv = { ...existing }
      delete nextConv[actorId]
      const nextAll = { ...store.typingByConversation }
      if (Object.keys(nextConv).length === 0) delete nextAll[conversationId]
      else nextAll[conversationId] = nextConv
      return { typingByConversation: nextAll }
    }),
  clearAllTyping: () => set({ typingByConversation: {} }),
  jumpRequest: null,
  setView: (view) => set({ view }),
  select: (selected) => set({ selected, view: "chat" }),
  requestJump: (conversationId, seq) =>
    set({
      selected: conversationId,
      view: "chat",
      jumpRequest: { conversationId, seq, nonce: Date.now() },
    }),
  clearJumpRequest: () => set({ jumpRequest: null }),
  revoke: (id) =>
    set((store) => {
      const drafts = { ...store.drafts }
      const pending = { ...store.pending }
      delete drafts[id]
      delete pending[id]
      return {
        drafts,
        pending,
        selected: store.selected === id ? null : store.selected,
      }
    }),
  setDraft: (id, text) =>
    set((store) => ({ drafts: { ...store.drafts, [id]: text } })),
  saveLocal: (id, message) =>
    set((store) => {
      const pending = store.pending[id] ?? []
      const exists = pending.some(
        (item) => item.clientMessageId === message.clientMessageId,
      )
      const next = exists
        ? pending.map((item) =>
            item.clientMessageId === message.clientMessageId ? message : item,
          )
        : [...pending, message]
      return { pending: { ...store.pending, [id]: next } }
    }),
  acknowledge: (id, messages, actorId) =>
    set((store) => {
      const pending = store.pending[id]
      if (!pending?.length) return store
      const accepted = new Set(
        messages
          .filter((message) => message.senderActorId === actorId)
          .map((message) => message.clientMessageId),
      )
      const remaining = pending.filter(
        (message) => !accepted.has(message.clientMessageId),
      )
      if (remaining.length === pending.length) return store
      return { pending: { ...store.pending, [id]: remaining } }
    }),
}))
