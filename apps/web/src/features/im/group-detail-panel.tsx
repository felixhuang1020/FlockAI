"use client"

import type { ConversationDetail } from "@flockai/protocol"
import { useState } from "react"
import { zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { GroupMembers } from "./group-controls"
import { GroupMediaPanel } from "./group-media-panel"
import { GroupSettings } from "./group-settings"

export function GroupDetailPanel({
  detail,
  actorId,
}: {
  detail: ConversationDetail
  actorId: string
}) {
  const [tab, setTab] = useState<"members" | "media" | "settings">("members")
  if (detail.conversation.type !== "group") return null

  const tabs = [
    { key: "members" as const, label: zhCN.groupPanel.tabMembers },
    { key: "media" as const, label: zhCN.groupPanel.tabMedia },
    { key: "settings" as const, label: zhCN.groupPanel.tabSettings },
  ]

  return (
    <div className="flex flex-col gap-3">
      <fieldset
        aria-label={zhCN.groupPanel.tabsLabel}
        className="sticky top-0 z-10 m-0 grid grid-cols-3 gap-1 rounded-lg border-0 bg-inset p-1 shadow-sm"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={tab === item.key}
            onClick={() => setTab(item.key)}
            className={cn(
              "motion-press rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
              tab === item.key
                ? "bg-surface text-brand-text shadow-sm"
                : "text-subtle hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </fieldset>

      {tab === "members" && <GroupMembers detail={detail} actorId={actorId} />}
      {tab === "media" && (
        <GroupMediaPanel conversationId={detail.conversation.id} />
      )}
      {tab === "settings" && (
        <GroupSettings detail={detail} actorId={actorId} />
      )}
    </div>
  )
}
