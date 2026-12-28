"use client"

import type { AgentSettings } from "@flockai/protocol"
import {
  agentDirectory,
  archiveAgent,
  saveAgent,
  startDirect,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { IconBot, IconPlus, IconSparkles } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { cn } from "@/lib/utils"
import { useChatState } from "./chat-state"
import { detailPrefix, listKey } from "./history"

export const directoryKey = ["agent-directory"] as const
export const avatarLabels = {
  orbit: "轨道",
  spark: "星火",
  leaf: "叶片",
} as const
export const avatarMarks = { orbit: "◎", spark: "✦", leaf: "❧" } as const

export const avatarBadgeClass = {
  orbit: "bg-[#e3effd] text-[#2a62c9] dark:bg-[#1b2c44]",
  spark: "bg-[#f3e8fd] text-[#7b3fe4] dark:bg-[#2c203f]",
  leaf: "bg-[#e2f6ec] text-[#087c45] dark:bg-[#193528]",
} as const

type Directory = Awaited<ReturnType<typeof agentDirectory>>
type Agent = Directory["items"][number]

export function AgentPanel({ onOpen }: { onOpen: () => void }) {
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)
  const [editing, setEditing] = useState<string>()
  const directory = useQuery({
    queryKey: directoryKey,
    queryFn: ({ signal }) => agentDirectory(signal),
  })
  const open = useMutation({
    mutationFn: startDirect,
    onSuccess: (conversation) => {
      select(conversation.id)
      onOpen()
      return cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const archive = useMutation({
    mutationFn: archiveAgent,
    onSuccess: async () => {
      setEditing(undefined)
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
    },
  })
  const [confirm, setConfirm] = useState<string>()
  if (directory.isPending)
    return <p className="py-3 text-sm text-subtle">正在加载 Agent…</p>
  if (directory.isError)
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-3"
        onClick={() => void directory.refetch()}
      >
        重新加载 Agent
      </Button>
    )
  const { items, models } = directory.data
  const selected = items.find(({ id }) => id === editing)
  return (
    <div className="flex flex-col gap-3 pt-3.5">
      {items.length > 0 && (
        <ul aria-label="我的 Agent" className="space-y-2">
          {items.map((agent) => (
            <li
              key={agent.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-line-soft bg-surface p-2.5"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-full text-base",
                  avatarBadgeClass[agent.avatar],
                )}
              >
                {avatarMarks[agent.avatar]}
              </span>
              <span className="min-w-0 flex-1 wrap-anywhere text-sm font-semibold text-ink">
                {agent.name}
              </span>
              {agent.enabled ? (
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={open.isPending}
                    aria-label={`与 ${agent.name} 私聊`}
                    onClick={() => open.mutate(agent.actorId)}
                  >
                    开始私聊
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`编辑 ${agent.name}`}
                    onClick={() => {
                      setEditing(agent.id)
                      setConfirm(undefined)
                    }}
                  >
                    编辑
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-subtle"
                    aria-label={`归档 ${agent.name}`}
                    onClick={() => setConfirm(agent.id)}
                  >
                    归档
                  </Button>
                </div>
              ) : (
                <span className="rounded-full bg-fill-soft px-2.5 py-1 text-xs text-subtle">
                  已归档
                </span>
              )}
              {confirm === agent.id && agent.enabled && (
                <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-fill-soft p-2 text-xs text-subtle">
                  <span>归档后保留历史，停止生成新回复。</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={archive.isPending}
                    onClick={() => archive.mutate(agent.id)}
                  >
                    确认归档
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirm(undefined)}
                  >
                    取消
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {(open.isError || archive.isError) && (
        <p role="alert" className="text-sm text-destructive">
          操作失败，请重试。
        </p>
      )}
      {editing === undefined && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={!models.length}
          onClick={() => setEditing("new")}
        >
          <IconPlus className="size-3.5" />
          创建 Agent
        </Button>
      )}
      {!models.length && (
        <p className="flex items-start gap-2 rounded-xl bg-fill-soft px-3 py-2.5 text-xs leading-relaxed text-subtle">
          <IconBot className="mt-0.5 size-4 shrink-0" />
          当前实例尚未配置可用模型。
        </p>
      )}
      {editing !== undefined && (
        <AgentForm
          key={editing}
          agent={selected}
          models={models}
          close={() => setEditing(undefined)}
        />
      )}
    </div>
  )
}

function AgentForm({
  agent,
  models,
  close,
}: {
  agent?: Agent
  models: Directory["models"]
  close: () => void
}) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: (settings: AgentSettings) => saveAgent(settings, agent?.id),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
      close()
    },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const model = models[Number(data.get("model"))]
    const avatar = data.get("avatar")
    if (
      !model ||
      (avatar !== "orbit" && avatar !== "spark" && avatar !== "leaf")
    )
      return
    save.mutate({
      name: String(data.get("name") ?? ""),
      instructions: String(data.get("instructions") ?? ""),
      avatar,
      model,
      textStats: data.has("textStats"),
    })
  }
  const selectedModel = models.findIndex(
    (model) =>
      model.provider === agent?.model.provider &&
      model.model === agent.model.model,
  )
  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-3 rounded-2xl border border-mint-strong bg-surface p-4"
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-text">
        <IconSparkles className="size-4" />
        {agent ? "编辑 Agent" : "创建新 Agent"}
      </p>
      <AccountField
        id="agent-name"
        label="Agent 名称"
        name="name"
        defaultValue={agent?.name}
        required
        maxLength={80}
      />
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        人设
        <textarea
          name="instructions"
          className="rounded-xl border border-input bg-surface p-3 text-[15px] text-ink outline-none focus:border-primary/40 focus:ring-4 focus:ring-ring/15"
          rows={3}
          defaultValue={agent?.instructions}
          required
          maxLength={4000}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        模型
        <select
          name="model"
          required
          className="h-11 rounded-xl border border-input bg-surface px-3 text-sm text-ink"
          defaultValue={selectedModel < 0 ? "" : String(selectedModel)}
        >
          <option value="" disabled>
            选择模型
          </option>
          {models.map((model, index) => (
            <option key={`${model.provider}:${model.model}`} value={index}>
              {model.provider} · {model.model}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        头像
        <select
          name="avatar"
          className="h-11 rounded-xl border border-input bg-surface px-3 text-sm text-ink"
          defaultValue={agent?.avatar ?? "orbit"}
        >
          {Object.entries(avatarLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input
          type="checkbox"
          name="textStats"
          className="size-4 accent-[#087c45]"
          defaultChecked={agent?.textStats}
        />
        允许使用只读文本统计
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={save.isPending}>
          保存 Agent
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>
          取消编辑
        </Button>
      </div>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          无法保存 Agent，请检查设置。
        </p>
      )}
    </form>
  )
}
