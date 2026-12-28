"use client"

import type { AgentRunSummary, ImEvent } from "@flockai/protocol"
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
import { IconBot } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { avatarBadgeClass, avatarMarks } from "./agent-panel"
import { SafeMarkdown } from "./safe-markdown"

export const agentRunsKey = (id: string) => ["agent-runs", id] as const
const auditKey = (id: string) => ["agent-run-audit", id] as const

type RunList = { items: AgentRunSummary[] }

function mergeRun(list: RunList | undefined, run: AgentRunSummary): RunList {
  const items = list?.items ?? []
  const previous = items.find(({ id }) => id === run.id)
  if (previous && previous.revision >= run.revision) return { items }
  return {
    items: [run, ...items.filter(({ id }) => id !== run.id)].slice(0, 64),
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

const runLabel = {
  queued: "等待生成",
  running: "正在生成",
  completed: "已完成",
  failed: "生成失败",
  cancelled: "已取消",
}
const reasons = {
  ACCESS_REVOKED: "Agent 已归档或权限已变更。",
  MODEL_FAILED: "模型暂时无法生成回复。",
  NO_OUTPUT: "模型未返回文本。",
  BUDGET_EXCEEDED: "已达到运行额度。",
  TIMEOUT: "生成已超时。",
  TOOL_FAILED: "工具未能完成。",
  WORKER_LOST: "运行中断，请重试。",
}
const toolLabel = {
  running: "运行中",
  completed: "完成",
  failed: "失败",
  interrupted: "已中断",
}

export function AgentToolSummary({ run }: { run: AgentRunSummary }) {
  if (!run.tools.length) return null
  return (
    <ul
      aria-label="工具执行摘要"
      className="flex flex-wrap gap-1.5 text-xs text-subtle"
    >
      {run.tools.map((item) => (
        <li
          key={item.id}
          className="rounded-full bg-fill-soft px-2.5 py-1 text-[11px]"
        >
          {item.label} · {toolLabel[item.state]}
        </li>
      ))}
    </ul>
  )
}

export function AgentReplyState({
  run,
  enabled,
  avatar = "orbit",
  triggerLabel,
  canAudit = false,
}: {
  run: AgentRunSummary
  enabled: boolean
  avatar?: keyof typeof avatarMarks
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
      cache.invalidateQueries({ queryKey: agentRunsKey(run.conversationId) }),
  })
  const audit = useQuery({
    queryKey: auditKey(run.id),
    queryFn: () => getAgentRunAudit(run.id),
    enabled: canAudit && auditOpen,
  })
  const active = run.state === "queued" || run.state === "running"
  return (
    <li
      className="w-full max-w-[min(88%,38rem)] self-start rounded-[12px_24px_24px_24px] border border-line-soft bg-bubble-peer p-3.5 text-sm text-bubble-peer-ink shadow-[0_1px_2px_rgba(40,71,53,0.05)]"
      data-run-id={run.id}
      data-agent-id={run.agentId}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          aria-hidden="true"
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-full text-xs",
            avatarBadgeClass[avatar],
          )}
        >
          {avatarMarks[avatar]}
        </span>
        <span className="font-semibold text-ink">{run.agentName}</span>
        <span className="rounded bg-mint-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
          AI
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "size-2 rounded-full",
            active
              ? "animate-pulse bg-primary"
              : run.state === "failed"
                ? "bg-destructive"
                : "bg-quiet",
          )}
        />
        <p role="status" className="font-semibold">
          {runLabel[run.state]}
        </p>
        {triggerLabel && (
          <span className="text-[11px] font-normal text-subtle">
            {triggerLabel}
          </span>
        )}
      </div>
      {run.output && run.state === "running" && (
        <div className="mt-2 wrap-anywhere">
          <SafeMarkdown text={run.output} />
        </div>
      )}
      {run.error && (
        <p className="mt-1.5 text-xs text-subtle">{reasons[run.error]}</p>
      )}
      <div className="mt-2 empty:hidden">
        <AgentToolSummary run={run} />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2 empty:mt-0 empty:hidden">
        {active && enabled && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={action.isPending}
            onClick={() => action.mutate("cancel")}
          >
            取消生成
          </Button>
        )}
        {run.state === "failed" && enabled && run.attempt < 3 && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={action.isPending}
            onClick={() => action.mutate("retry")}
          >
            重试生成
          </Button>
        )}
        {canAudit && (
          <button
            type="button"
            aria-label={`执行审计 ${run.agentName}`}
            aria-expanded={auditOpen}
            onClick={() => setAuditOpen((value) => !value)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-subtle hover:bg-fill-soft hover:text-ink"
          >
            <IconBot className="size-3.5" />
            执行审计
          </button>
        )}
      </div>
      {auditOpen && canAudit && (
        <section
          aria-label="运行审计详情"
          className="mt-2.5 rounded-xl border border-line-soft bg-fill-soft/60 p-3 text-xs text-subtle"
        >
          {audit.isPending && <p>正在读取审计…</p>}
          {audit.isError && <p>无法读取审计详情。</p>}
          {audit.data && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt>模型</dt>
              <dd className="text-ink">
                {audit.data.model.provider} · {audit.data.model.model}
              </dd>
              <dt>Token</dt>
              <dd className="text-ink">
                输入 {audit.data.inputTokens} / 输出 {audit.data.outputTokens}
              </dd>
              <dt>快照工具</dt>
              <dd className="text-ink">
                {audit.data.allowedTools.join("、") || "无"}
              </dd>
              <dt>已确认副作用</dt>
              <dd className="text-ink">
                {audit.data.confirmedTools.join("、") || "无"}
              </dd>
            </dl>
          )}
        </section>
      )}
      {action.isError && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          操作未完成，请查看最新状态后重试。
        </p>
      )}
    </li>
  )
}
