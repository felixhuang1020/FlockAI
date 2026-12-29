"use client"

import type { AgentProposal } from "@flockai/protocol"
import { findBotTemplate } from "@flockai/protocol"
import {
  acceptAgentProposal,
  dismissAgentProposal,
  ImRequestError,
  startDirect,
} from "@flockai/sdk"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { CustomBotDialog } from "./agent-hub-dialogs"
import { modelDisplayLabel } from "./agent-model-label"
import { directoryKey } from "./agent-panel"
import { useChatState } from "./chat-state"
import { detailKey, listKey } from "./history"
import { useAgentDirectoryQuery } from "./group-controls"

function proposalErrorMessage(code?: string): string {
  switch (code) {
    case "PROPOSAL_EXPIRED":
      return zhCN.proposals.expiredError
    case "PROPOSAL_NOT_PENDING":
    case "PROPOSAL_ALREADY_ACCEPTED":
      return zhCN.proposals.closedError
    case "PROPOSAL_MODEL_NOT_ALLOWED":
      return zhCN.proposals.modelInvalidError
    case "PROPOSAL_TOOL_NOT_ALLOWED":
      return zhCN.proposals.toolInvalidError
    case "AGENT_LIMIT":
      return zhCN.proposals.limitError
    default:
      return zhCN.proposals.actionFailed
  }
}

export function AgentProposalCard({ proposal }: { proposal: AgentProposal }) {
  const cache = useQueryClient()
  const directory = useAgentDirectoryQuery()
  const select = useChatState((store) => store.select)
  const setDraft = useChatState((store) => store.setDraft)
  const { payload } = proposal

  const [selectedTools, setSelectedTools] = useState<string[]>(
    () => proposal.payload.toolNames,
  )
  const [personaOpen, setPersonaOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [acceptedConversationId, setAcceptedConversationId] = useState<
    string | null
  >(null)
  const [locallyClosed, setLocallyClosed] = useState(false)
  const [errorText, setErrorText] = useState("")
  const [openingChat, setOpeningChat] = useState(false)

  const effectiveStatus = acceptedConversationId
    ? "accepted"
    : locallyClosed
      ? "dismissed"
      : proposal.status === "accepted"
        ? "accepted"
        : proposal.status === "dismissed"
          ? "dismissed"
          : proposal.status === "expired" ||
              Date.parse(proposal.expiresAt) <= Date.now()
            ? "expired"
            : "pending"

  const acceptMutation = useMutation({
    mutationFn: () =>
      acceptAgentProposal(proposal.id, { toolNames: selectedTools }),
    onSuccess: (result) => {
      setErrorText("")
      setAcceptedConversationId(result.conversationId)
      if (payload.starterPrompt.trim())
        setDraft(result.conversationId, payload.starterPrompt)
      void cache.invalidateQueries({ queryKey: ["agent-runs"] })
      void cache.invalidateQueries({ queryKey: directoryKey })
      void cache.invalidateQueries({ queryKey: listKey })
      void cache.invalidateQueries({
        queryKey: detailKey(result.conversationId),
      })
      // Only switch to the new conversation; draft is in composer, never auto-sent.
      select(result.conversationId)
    },
    onError: (problem) => {
      setErrorText(
        proposalErrorMessage(
          problem instanceof ImRequestError ? problem.code : undefined,
        ),
      )
      void cache.invalidateQueries({ queryKey: ["agent-runs"] })
    },
  })

  const dismissMutation = useMutation({
    mutationFn: () => dismissAgentProposal(proposal.id),
    onSuccess: () => {
      setErrorText("")
      setLocallyClosed(true)
      void cache.invalidateQueries({ queryKey: ["agent-runs"] })
    },
    onError: (problem) => {
      setErrorText(
        proposalErrorMessage(
          problem instanceof ImRequestError ? problem.code : undefined,
        ),
      )
      void cache.invalidateQueries({ queryKey: ["agent-runs"] })
    },
  })

  async function openAcceptedChat() {
    if (acceptedConversationId) {
      select(acceptedConversationId)
      return
    }
    const record = directory.data?.items.find(
      (item) => item.id === proposal.createdAgentId,
    )
    if (!record) {
      setErrorText(zhCN.proposals.actionFailed)
      return
    }
    setOpeningChat(true)
    setErrorText("")
    try {
      const conv = await startDirect(record.actorId)
      select(conv.id)
    } catch {
      setErrorText(zhCN.proposals.actionFailed)
    } finally {
      setOpeningChat(false)
    }
  }

  function toggleTool(name: string, checked: boolean) {
    setSelectedTools((prev) =>
      checked ? [...new Set([...prev, name])] : prev.filter((t) => t !== name),
    )
  }

  function toolLabelText(name: string) {
    return name === "text_stats" ? zhCN.agents.textStatsLabel : name
  }

  const statusBadge =
    effectiveStatus === "pending"
      ? { text: zhCN.proposals.pendingLabel, cls: "bg-mint text-brand-text" }
      : effectiveStatus === "accepted"
        ? {
            text:
              zhCN.proposals.goChatButton.split(" · ")[0] ??
              zhCN.proposals.pendingLabel,
            cls: "bg-mint text-brand-text",
          }
        : effectiveStatus === "expired"
          ? { text: zhCN.proposals.expiredLabel, cls: "bg-inset text-subtle" }
          : { text: zhCN.proposals.dismissedLabel, cls: "bg-inset text-subtle" }

  const template = payload.templateId
    ? findBotTemplate(payload.templateId)
    : undefined

  return (
    <section
      data-proposal-id={proposal.id}
      data-status={effectiveStatus}
      aria-label={zhCN.proposals.title}
      className="chat-bubble w-full max-w-[min(92%,30rem)] rounded-xl rounded-tl-[4px] border border-line-soft bg-surface p-3.5 text-left text-sm text-ink"
    >
      <div className="flex items-center gap-2.5">
        <Avatar
          name={payload.name}
          shape={payload.avatar ?? "spark"}
          color={payload.color ?? "teal"}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold text-ink">
              {payload.name}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                statusBadge.cls,
              )}
            >
              {statusBadge.text}
            </span>
          </div>
          <p className="text-[11px] text-subtle">
            {zhCN.proposals.proposedByLabel}
          </p>
        </div>
      </div>

      {payload.description && (
        <p className="mt-2 text-xs leading-relaxed text-ink">
          {payload.description}
        </p>
      )}

      <dl className="mt-2.5 flex flex-col gap-1.5 text-xs">
        <div className="flex flex-wrap items-baseline gap-2">
          <dt className="shrink-0 text-subtle">{zhCN.proposals.modelLabel}</dt>
          <dd className="font-medium text-ink">
            {modelDisplayLabel(
              payload.model,
              directory.data?.connections ?? [],
            )}
          </dd>
        </div>
        {template && (
          <div className="flex flex-wrap items-center gap-2">
            <dt className="sr-only">{zhCN.templates.builtInTitle}</dt>
            <dd>
              <span className="rounded bg-mint px-1.5 py-0.5 text-[11px] font-medium text-brand-text">
                {fill(zhCN.proposals.basedOnTemplate, { name: template.name })}
              </span>
            </dd>
          </div>
        )}
      </dl>

      <fieldset className="mt-2.5 border-0 p-0">
        <legend className="mb-1 text-xs font-semibold text-subtle">
          {zhCN.proposals.toolsLabel}
        </legend>
        {payload.toolNames.length === 0 ? (
          <p className="text-xs text-subtle">{zhCN.proposals.noToolsLabel}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {payload.toolNames.map((toolName) => (
              <label
                key={toolName}
                className="inline-flex items-center gap-1.5 rounded-lg bg-inset px-2 py-1 text-xs text-ink"
              >
                <input
                  type="checkbox"
                  checked={selectedTools.includes(toolName)}
                  disabled={effectiveStatus !== "pending"}
                  onChange={(event) =>
                    toggleTool(toolName, event.target.checked)
                  }
                  className="size-3.5 accent-primary"
                />
                {toolLabelText(toolName)}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <div className="mt-2.5 rounded-lg bg-inset px-2.5 py-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium text-subtle">
            {zhCN.proposals.roleSummaryLabel}
          </span>
          {payload.instructions.length > 40 && (
            <button
              type="button"
              aria-expanded={personaOpen}
              onClick={() => setPersonaOpen((v) => !v)}
              className="text-brand-text hover:underline"
            >
              {personaOpen
                ? zhCN.proposals.collapsePersona
                : zhCN.proposals.expandPersona}
            </button>
          )}
        </div>
        <p className="mt-1 whitespace-pre-wrap leading-relaxed text-ink">
          {personaOpen
            ? payload.instructions
            : payload.instructions.length > 60
              ? `${payload.instructions.slice(0, 60)}…`
              : payload.instructions}
        </p>
      </div>

      {effectiveStatus === "pending" && (
        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              className="motion-press rounded-lg"
              disabled={acceptMutation.isPending || dismissMutation.isPending}
              onClick={() => {
                setErrorText("")
                acceptMutation.mutate()
              }}
            >
              {acceptMutation.isPending
                ? zhCN.proposals.creating
                : zhCN.proposals.confirmButton}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="motion-press rounded-lg"
              disabled={acceptMutation.isPending || dismissMutation.isPending}
              onClick={() => setAdjustOpen(true)}
            >
              {zhCN.proposals.adjustButton}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="motion-press rounded-lg"
              disabled={acceptMutation.isPending || dismissMutation.isPending}
              onClick={() => {
                setErrorText("")
                dismissMutation.mutate()
              }}
            >
              {dismissMutation.isPending
                ? zhCN.proposals.dismissing
                : zhCN.proposals.dismissButton}
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-subtle">
            {zhCN.proposals.safeHint}
          </p>
        </div>
      )}

      {effectiveStatus === "accepted" && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          {proposal.createdAgentId || acceptedConversationId ? (
            <p className="text-xs text-subtle">
              {proposal.createdAgentName
                ? fill(zhCN.proposals.createdNameLine, {
                    name: proposal.createdAgentName,
                  })
                : ""}
            </p>
          ) : null}
          <Button
            type="button"
            size="sm"
            className="motion-press rounded-lg"
            disabled={openingChat}
            onClick={() => void openAcceptedChat()}
          >
            {openingChat
              ? zhCN.proposals.openingChat
              : zhCN.proposals.goChatButton}
          </Button>
        </div>
      )}

      {errorText && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {errorText}
        </p>
      )}

      {adjustOpen && directory.data && effectiveStatus === "pending" && (
        <CustomBotDialog
          prefill={{
            name: payload.name,
            description: payload.description,
            instructions: payload.instructions,
            model: payload.model,
            textStats: selectedTools.includes("text_stats"),
          }}
          models={directory.data.models}
          connections={directory.data.connections ?? []}
          onClose={() => setAdjustOpen(false)}
          onSaved={async (saved) => {
            if (!saved) return
            try {
              await dismissAgentProposal(proposal.id)
              setLocallyClosed(true)
            } catch {
              // Custom bot already created; closing card locally is still safe.
              setLocallyClosed(true)
            }
            try {
              const conv = await startDirect(saved.actorId)
              if (payload.starterPrompt.trim())
                setDraft(conv.id, payload.starterPrompt)
              void cache.invalidateQueries({ queryKey: ["agent-runs"] })
              void cache.invalidateQueries({ queryKey: listKey })
              select(conv.id)
            } catch {
              // Bot is created; keep dialog closing cleanly.
            }
          }}
        />
      )}
    </section>
  )
}
