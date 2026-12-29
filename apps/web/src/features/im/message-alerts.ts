import type { Message } from "@flockai/protocol"

export type NotificationPermissionState =
  "default" | "granted" | "denied" | "unsupported"

export type AlertDecisionInput = {
  desktopEnabled: boolean
  soundEnabled: boolean
  permission: NotificationPermissionState
  senderActorId: string
  viewerActorId: string
  conversationId: string
  selectedConversationId: string | null
  documentHidden: boolean
  muted: boolean
}

export function evaluateIncomingAlert(input: AlertDecisionInput): {
  notify: boolean
  sound: boolean
} {
  if (input.muted || input.senderActorId === input.viewerActorId)
    return { notify: false, sound: false }
  const away =
    input.documentHidden ||
    input.conversationId !== input.selectedConversationId
  if (!away) return { notify: false, sound: false }
  return {
    notify: input.desktopEnabled && input.permission === "granted",
    sound: input.soundEnabled,
  }
}

export function currentNotificationPermission(): NotificationPermissionState {
  if (typeof window === "undefined" || !("Notification" in window))
    return "unsupported"
  return window.Notification.permission
}

let audioContext: AudioContext | null = null

export function playMessageChime(): boolean {
  if (typeof window === "undefined") return false
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!Ctor) return false
    audioContext ??= new Ctor()
    const ctx = audioContext
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined)
    const now = ctx.currentTime
    for (const [freq, start] of [
      [784, 0],
      [1046.5, 0.09],
    ] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = "sine"
      osc.frequency.setValueAtTime(freq, now + start)
      gain.gain.setValueAtTime(0.0001, now + start)
      gain.gain.exponentialRampToValueAtTime(0.05, now + start + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + 0.22)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + start)
      osc.stop(now + start + 0.24)
    }
    return true
  } catch {
    return false
  }
}

export function showDesktopNotification(
  title: string,
  body: string,
  tag: string,
): boolean {
  if (currentNotificationPermission() !== "granted") return false
  try {
    const notice = new window.Notification(title, { body, tag })
    notice.onclick = () => {
      try {
        window.focus()
      } catch {
        // Ignore focus errors in restricted browsers.
      }
      notice.close()
    }
    return true
  } catch {
    // Some mobile browsers only allow notifications via service workers.
    return false
  }
}

export function messagePreviewText(message: Message): string {
  const text = message.parts[0]?.text?.trim() ?? ""
  return text.slice(0, 100)
}
