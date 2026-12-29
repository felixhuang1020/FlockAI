"use client"

import type {
  AgentAvatar,
  AgentColor,
  AgentRunSummary,
  ImEvent,
} from "@flockai/protocol"
import {
  cancelAgentRun,
  getAgentRunAudit,
  listAgentRuns,
  retryAgentRun,
} from "@flockai/sdk"
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useState } from "react"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/ui/button"
import { IconCheck } from "@/components/icons"
import { zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { SafeMarkdown } from "./safe-markdown"

export const agentRunsKey = (id: string) => ["agent-runs", id] as const
const auditKey = (id: string) => ["agent-run-audit", id] as const

type RunList = { items: AgentRunSummary[] }

function mergeRun(list: RunList | undefined, run: AgentRunSummary): RunList {
  const items = list?.items ?? []
  const previous = items.find(({ id }) => id === run.id)
  if (previous && previous.revision >= run.revision) return { items }
  const merged: AgentRunSummary =
    run.proposals === undefined && previous?.proposals !== undefined
      ? { ...run, proposals: previous.proposals }
      : run
  return {
    items: [merged, ...items.filter(({ id }) => id !== run.id)].slice(0, 64),
  }
}

export function applyAgentEvent(
  cache: QueryClient,
  event: Extract<
    ImEvent,
    { type: "agent.run.updated" | "agent.run.delta" | "agent.run.refresh" }
  >,
) {
  const key = agentRunsKey(event.conversationId)
  if (event.type === "agent.run.refresh") {
    void cache.invalidateQueries({ queryKey: key })
    return
  }
  if (event.type === "agent.run.updated") {
    cache.setQueryData<RunList>(key, (list) => mergeRun(list, event.payload))
    void cache.invalidateQueries({ queryKey: key })
    return
  }
  const { baseRevision, delta, ...run } = event.payload
  const current = cache
    .getQueryData<RunList>(key)
    ?.items.find(({ id }) => id === run.id)
  if (current && current.revision >= run.revision) return
  if (!current || current.revision !== baseRevision) {
    void cache.invalidateQueries({ queryKey: key })
    return
  }
  cache.setQueryData<RunList>(key, (list) =>
    mergeRun(list, { ...run, output: current.output + delta }),
  )
}

export function useAgentRuns(id: string, enabled: boolean) {
  return useQuery({
    queryKey: agentRunsKey(id),
    enabled,
    queryFn: ({ signal }) => listAgentRuns(id, signal),
    refetchInterval: ({ state }) =>
      state.data?.items.some(
        (run) => run.state === "running" || run.state === "queued",
      )
        ? 2000
        : false,
    structuralSharing: (previous, incoming) => {
      const next = incoming as RunList
      const before = (previous as RunList | undefined)?.items ?? []
      return {
        items: next.items.map(
          (run) =>
            before.find(
              (item) => item.id === run.id && item.revision > run.revision,
            ) ?? run,
        ),
      }
    },
  })
}

function runLabels(): Record<AgentRunSummary["state"], string> {
  return {
    queued: zhCN.runs.queued,
    running: zhCN.runs.running,
    completed: zhCN.runs.completed,
    failed: zhCN.runs.failed,
    cancelled: zhCN.runs.cancelled,
  }
}

function runReasons(): Record<string, string> {
  return {
    ACCESS_REVOKED: zhCN.runs.accessRevoked,
    MODEL_FAILED: zhCN.runs.modelFailed,
    NO_OUTPUT: zhCN.runs.noOutput,
    BUDGET_EXCEEDED: zhCN.runs.budgetExceeded,
    TIMEOUT: zhCN.runs.timeout,
    TOOL_FAILED: zhCN.runs.toolFailed,
    WORKER_LOST: zhCN.runs.workerLost,
    MODEL_CONNECTION_UNAVAILABLE: zhCN.runs.modelConnectionUnavailable,
  }
}

function toolLabels(): Record<string, string> {
  return {
    running: zhCN.runs.toolRunning,
    completed: zhCN.runs.toolDone,
    failed: zhCN.runs.toolFailedState,
    interrupted: zhCN.runs.toolInterrupted,
  }
}

export function AgentToolSummary({ run }: { run: AgentRunSummary }) {
  if (!run.tools.length) return null
  const labels = toolLabels()
  return (
    <ul
      aria-label={zhCN.runs.toolSummaryLabel}
      className="flex flex-wrap gap-1.5"
    >
      {run.tools.map((item) => (
        <li
          key={item.id}
          className="motion-arrive inline-flex items-center gap-1.5 rounded-full bg-inset px-2.5 py-1 text-[11px] text-subtle ring-1 ring-line-soft"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              item.state === "running"
                ? "animate-pulse bg-primary"
                : item.state === "completed"
                  ? "bg-emerald-500"
                  : item.state === "failed"
                    ? "bg-destructive"
                    : "bg-amber-500",
            )}
          />
          <span>
            {item.label} · {labels[item.state] ?? item.state}
          </span>
          {item.state === "completed" && (
            <IconCheck className="size-3 text-brand-text" />
          )}
        </li>
      ))}
    </ul>
  )
}

export function AgentReplyState({
  run,
  enabled,
  avatar = "orbit",
  color,
  image,
  triggerLabel,
  canAudit = false,
}: {
  run: AgentRunSummary
  enabled: boolean
  avatar?: AgentAvatar
  color?: AgentColor | undefined
  image?: string | null | undefined
  triggerLabel?: string
  canAudit?: boolean
}) {
  const cache = useQueryClient()
  const [auditOpen, setAuditOpen] = useState(false)
  const action = useMutation({
    mutationFn: async (type: "cancel" | "retry") => {
      if (type === "cancel") {
        await cancelAgentRun(run.id)
        return undefined
      }
      return retryAgentRun(run.id)
    },
    onSuccess: (next) => {
      if (next)
        cache.setQueryData<RunList>(agentRunsKey(run.conversationId), (list) =>
          mergeRun(list, next),
        )
    },
    onSettled: () =>
      cache.invalidateQueries({
        queryKey: agentRunsKey(run.conversationId),
      }),
  })
  const audit = useQuery({
    queryKey: auditKey(run.id),
    queryFn: () => getAgentRunAudit(run.id),
    enabled: canAudit && auditOpen,
  })
  const active = run.state === "queued" || run.state === "running"
  const statusLabels = runLabels()
  const reasonText = run.error
    ? (runReasons()[run.error] ?? zhCN.runs.modelFailed)
    : zhCN.runs.modelFailed
  const showRetry = run.state === "failed" && enabled && run.attempt < 3
  return (
    <li
      className="chat-bubble bubble-enter w-full max-w-[min(86%,36rem)] self-start rounded-xl rounded-tl-[4px] bg-bubble-peer p-3.5 text-sm text-bubble-peer-ink"
      data-run-id={run.id}
      data-agent-id={run.agentId}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Avatar
          name={run.agentName}
          shape={avatar}
          color={color}
          image={image}
          size="xs"
        />
        <span className="text-sm font-semibold text-ink">{run.agentName}</span>
        <span className="rounded bg-mint px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
          {zhCN.message.agentTag}
        </span>
        <p
          role="status"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
            active
              ? "bg-mint text-brand-text"
              : run.state === "failed"
                ? "bg-destructive/10 text-destructive"
                : run.state === "completed"
                  ? "bg-mint/70 text-brand-text"
                  : "bg-inset text-subtle",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-1.5 rounded-full",
              active
                ? "animate-pulse bg-primary"
                : run.state === "failed"
                  ? "bg-destructive"
                  : "bg-emerald-500",
            )}
          />
          {statusLabels[run.state]}
        </p>
        {triggerLabel && (
          <span className="text-xs text-subtle">{triggerLabel}</span>
        )}
      </div>
      {run.output && run.state === "running" && (
        <div className="mt-2.5 wrap-anywhere leading-6 text-ink">
          <SafeMarkdown text={run.output} />
          <span className="stream-caret" aria-hidden="true" />
        </div>
      )}
      {active && !run.output && (
        <div className="mt-2.5 flex items-center">
          <span className="typing-dots m-0" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
      )}
      {run.error && run.state !== "failed" && (
        <p className="mt-1.5 text-xs text-subtle">{reasonText}</p>
      )}
      {run.tools.length > 0 && (
        <div className="mt-2.5">
          <AgentToolSummary run={run} />
        </div>
      )}

      {run.state === "failed" && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">
            {reasonText}
          </p>
          {showRetry && (
            <Button
              variant="default"
              size="sm"
              type="button"
              className="motion-press rounded-lg"
              disabled={action.isPending}
              onClick={() => action.mutate("retry")}
            >
              {zhCN.runs.retryRun}
            </Button>
          )}
        </div>
      )}

      {
        <div className="mt-2.5 flex flex-wrap items-center gap-2 empty:mt-0 empty:hidden">
          {active && enabled && (
            <Button
              variant="outline"
              size="sm"
              type="button"
              className="motion-press rounded-lg"
              disabled={action.isPending}
              onClick={() => action.mutate("cancel")}
            >
              {zhCN.runs.cancel}
            </Button>
          )}
          {canAudit && (
            <button
              type="button"
              aria-expanded={auditOpen}
              onClick={() => setAuditOpen((value) => !value)}
              className="motion-press rounded-lg px-2 py-1 text-xs text-subtle transition-colors hover:bg-inset hover:text-ink"
            >
              {zhCN.runs.auditToggle}
            </button>
          )}
        </div>
      }
      {auditOpen && canAudit && (
        <section
          aria-label={zhCN.runs.auditToggle}
          className="mt-2 rounded-lg border border-line-soft bg-fill-soft/60 p-3 text-xs text-subtle"
        >
          {audit.isPending && <p>{zhCN.runs.auditLoading}</p>}
          {audit.isError && <p>{zhCN.runs.auditError}</p>}
          {audit.data && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt>{zhCN.runs.auditModel}</dt>
              <dd className="text-ink">
                {audit.data.model.provider} · {audit.data.model.model}
              </dd>
              <dt>{zhCN.runs.auditUsage}</dt>
              <dd className="text-ink">
                {audit.data.inputTokens} / {audit.data.outputTokens}
              </dd>
              <dt>{zhCN.runs.auditTools}</dt>
              <dd className="text-ink">
                {audit.data.allowedTools.join("、") || zhCN.common.emptyDot}
              </dd>
            </dl>
          )}
        </section>
      )}
      {action.isError && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {run.state === "failed"
            ? zhCN.runs.retryFailed
            : zhCN.message.errorSendGeneric}
        </p>
      )}
    </li>
  )
}
