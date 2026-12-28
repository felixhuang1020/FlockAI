import type { Message } from "@flockai/protocol"
import { create } from "zustand"

export type LocalMessage = {
  clientMessageId: string
  text: string
  replyToMessageId?: string
  mentionActorIds?: string[]
  state: "sending" | "failed" | "confirmed"
}

type ChatState = {
  selected: string | null
  view: "chat" | "contacts"
  drafts: Record<string, string>
  pending: Record<string, LocalMessage[]>
  setView: (view: "chat" | "contacts") => void
  select: (id: string | null) => void
  revoke: (id: string) => void
  setDraft: (id: string, text: string) => void
  saveLocal: (id: string, message: LocalMessage) => void
  acknowledge: (id: string, messages: Message[], actorId: string) => void
}

export const useChatState = create<ChatState>((set) => ({
  selected: null,
  view: "chat",
  drafts: {},
  pending: {},
  setView: (view) => set({ view }),
  select: (selected) => set({ selected, view: "chat" }),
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
