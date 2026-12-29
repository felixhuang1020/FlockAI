"use client"

import type { AgentAvatar, AgentSettings } from "@flockai/protocol"
import {
  agentDirectory,
  archiveAgent,
  attachmentDownloadUrl,
  saveAgent,
  startDirect,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { type FormEvent, useState } from "react"
import { Avatar } from "@/components/avatar"
import { IconBot, IconPlus, IconSparkles } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AccountField } from "@/features/auth/account-field"
import { agentProfileCopy, fill, zhCN } from "@/lib/i18n/zh-cn"
import { useChatState } from "./chat-state"
import { detailPrefix, listKey } from "./history"

export const directoryKey = ["agent-directory"] as const
type Directory = Awaited<ReturnType<typeof agentDirectory>>
type Agent = Directory["items"][number]

export function AgentPanel({ onOpen }: { onOpen?: () => void }) {
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)
  const [editing, setEditing] = useState<string>()
  const [confirm, setConfirm] = useState<string>()
  const directory = useQuery({
    queryKey: directoryKey,
    queryFn: ({ signal }) => agentDirectory(signal),
  })
  const open = useMutation({
    mutationFn: startDirect,
    onSuccess: (conversation) => {
      select(conversation.id)
      onOpen?.()
      return cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const archive = useMutation({
    mutationFn: archiveAgent,
    onSuccess: async () => {
      setEditing(undefined)
      setConfirm(undefined)
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
    },
  })

  if (directory.isPending)
    return <p className="py-3 text-sm text-subtle">{zhCN.agents.loading}</p>
  if (directory.isError)
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-3 rounded-lg"
        onClick={() => void directory.refetch()}
      >
        {zhCN.agents.loadFailed}
      </Button>
    )
  const { items, models, connections } = directory.data
  const enabledConnections = (connections ?? []).filter(
    (connection) => connection.enabled,
  )
  const hasAnyModel = models.length > 0 || enabledConnections.length > 0
  const selected = items.find(({ id }) => id === editing)

  return (
    <div className="flex flex-col gap-4">
      {items.length === 0 && editing === undefined && (
        <div className="rounded-xl border border-dashed border-line bg-inset p-6 text-center text-sm text-subtle">
          {zhCN.agents.listEmpty}
        </div>
      )}
      {items.length > 0 && (
        <ul aria-label={zhCN.agents.mineTitle} className="flex flex-col gap-2">
          {items.map((agent) => (
            <li
              key={agent.id}
              className="flex flex-wrap items-center gap-3 rounded-xl border border-line-soft bg-surface p-3"
            >
              <Avatar
                name={agent.name}
                shape={agent.avatar}
                color={agent.color}
                isAgent
                image={
                  agent.avatarAttachmentId
                    ? attachmentDownloadUrl(agent.avatarAttachmentId)
                    : undefined
                }
              />
              <span className="min-w-0 flex-1 wrap-anywhere text-sm font-semibold text-ink">
                {agent.name}
              </span>
              {agent.enabled ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-lg"
                    disabled={open.isPending}
                    aria-label={fill(zhCN.agents.chatWith, {
                      name: agent.name,
                    })}
                    onClick={() => open.mutate(agent.actorId)}
                  >
                    {zhCN.agents.startChat}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    aria-label={fill(zhCN.agents.editItem, {
                      name: agent.name,
                    })}
                    onClick={() => {
                      setEditing(agent.id)
                      setConfirm(undefined)
                    }}
                  >
                    {zhCN.common.edit}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg text-subtle"
                    aria-label={fill(zhCN.agents.archiveItem, {
                      name: agent.name,
                    })}
                    onClick={() => setConfirm(agent.id)}
                  >
                    {zhCN.agents.archiveShort}
                  </Button>
                </div>
              ) : (
                <span className="rounded-full bg-fill-soft px-2.5 py-1 text-xs text-subtle">
                  {zhCN.agents.archivedStatus}
                </span>
              )}
              {confirm === agent.id && agent.enabled && (
                <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-fill-soft p-2.5 text-xs text-subtle">
                  <span>{zhCN.runs.accessRevoked}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="rounded-lg"
                    disabled={archive.isPending}
                    onClick={() => archive.mutate(agent.id)}
                  >
                    {zhCN.agents.confirmArchive}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    onClick={() => setConfirm(undefined)}
                  >
                    {zhCN.common.cancel}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {(open.isError || archive.isError) && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.agents.saveFailed}
        </p>
      )}
      {editing === undefined && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-lg"
            disabled={!hasAnyModel}
            onClick={() => setEditing("new")}
          >
            <IconPlus className="size-4" />
            {zhCN.agents.newAgent}
          </Button>
          {!hasAnyModel && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
              <IconBot className="size-4 shrink-0" />
              <span>{zhCN.models.noModelsAvailable}</span>
              <Link
                href="/settings?tab=models"
                className="font-medium text-brand-text underline underline-offset-2"
              >
                {zhCN.models.openSettings}
              </Link>
            </div>
          )}
        </div>
      )}
      {editing !== undefined && (
        <AgentForm
          key={editing}
          agent={selected}
          models={models}
          connections={enabledConnections}
          close={() => setEditing(undefined)}
        />
      )}
    </div>
  )
}

type ModelConnectionOption = NonNullable<Directory["connections"]>[number]

function platformProviderLabel(provider: string): string {
  if (provider === "openai") return zhCN.models.providerOpenai
  if (provider === "anthropic") return zhCN.models.providerAnthropic
  if (provider === "openai-compatible") return zhCN.models.providerCompatible
  return provider
}

function AgentForm({
  agent,
  models,
  connections,
  close,
}: {
  agent?: Agent
  models: Directory["models"]
  connections: ModelConnectionOption[]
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
    const rawModelValue = String(data.get("model") ?? "")
    const connection = rawModelValue.startsWith("conn:")
      ? connections.find((item) => item.id === rawModelValue.slice(5))
      : undefined
    const index = Number(rawModelValue)
    const platformModel =
      Number.isInteger(index) && index >= 0 ? models[index] : undefined
    const model = connection
      ? {
          provider: connection.provider,
          model: connection.defaultModel,
          modelConnectionId: connection.id,
          apiProtocol: connection.apiProtocol,
        }
      : platformModel
    const avatar = data.get("avatar")
    if (
      !model ||
      typeof avatar !== "string" ||
      (avatar && !(avatar in agentProfileCopy.shapes))
    )
      return
    save.mutate({
      name: String(data.get("name") ?? ""),
      instructions: String(data.get("instructions") ?? ""),
      ...(avatar ? { avatar: avatar as AgentAvatar } : {}),
      model,
      textStats: data.has("textStats"),
    })
  }
  const agentConnectionId =
    agent &&
    agent.model.provider !== "mock" &&
    "modelConnectionId" in agent.model
      ? agent.model.modelConnectionId
      : undefined
  const platformIndex = models.findIndex(
    (model) =>
      model.provider === agent?.model.provider &&
      model.model === agent.model.model,
  )
  const defaultSelectValue = agentConnectionId
    ? `conn:${agentConnectionId}`
    : platformIndex >= 0
      ? String(platformIndex)
      : ""
  const knownConnectionOption =
    agentConnectionId &&
    !connections.some((item) => item.id === agentConnectionId) ? (
      <option value={`conn:${agentConnectionId}`} disabled>
        {zhCN.models.statusDisabled} · {agent?.model.model}
      </option>
    ) : null
  return (
    <form
      onSubmit={submit}
      className="flex max-w-xl flex-col gap-4 rounded-xl border border-line bg-inset p-4"
    >
      <p className="flex items-center gap-1.5 text-sm font-semibold text-brand-text">
        <IconSparkles className="size-4" />
        {agent ? zhCN.agents.editAgent : zhCN.agents.createAgent}
      </p>
      <AccountField
        id="agent-name"
        label={zhCN.agents.nameFieldLabel}
        name="name"
        defaultValue={agent?.name}
        required
        maxLength={80}
      />
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        {zhCN.agents.personaFieldLabel}
        <textarea
          name="instructions"
          aria-label={zhCN.agents.personaFieldLabel}
          className="rounded-lg border border-input bg-surface p-3 text-sm text-ink outline-none focus:border-primary/50"
          rows={3}
          defaultValue={agent?.instructions}
          required
          maxLength={4000}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        {zhCN.agents.modelLabel}
        <select
          name="model"
          aria-label={zhCN.agents.modelLabel}
          required
          className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink"
          defaultValue={defaultSelectValue}
        >
          <option value="" disabled>
            {zhCN.agents.modelLabel}
          </option>
          {models.length > 0 && (
            <optgroup label={zhCN.models.platformModels}>
              {models.map((model, index) => (
                <option key={`${model.provider}:${model.model}`} value={index}>
                  {platformProviderLabel(model.provider)} · {model.model}
                </option>
              ))}
            </optgroup>
          )}
          {connections.length > 0 && (
            <optgroup label={zhCN.models.connectionModels}>
              {connections.map((item) => (
                <option key={item.id} value={`conn:${item.id}`}>
                  {item.label} · {item.defaultModel}
                </option>
              ))}
            </optgroup>
          )}
          {knownConnectionOption}
        </select>
        <span className="text-xs font-normal text-subtle">
          <Link
            href="/settings?tab=models"
            className="text-brand-text underline underline-offset-2"
          >
            {zhCN.models.openSettings}
          </Link>
        </span>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium text-ink">
        {zhCN.agents.avatarLabel}
        <select
          name="avatar"
          aria-label={zhCN.agents.avatarLabel}
          className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink"
          defaultValue={agent?.avatar ?? ""}
        >
          <option value="">{agentProfileCopy.automatic}</option>
          {Object.entries(agentProfileCopy.shapes).map(([key, label]) => (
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
          className="size-4 accent-primary"
          defaultChecked={agent?.textStats}
        />
        {zhCN.agents.textStatsOption}
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          size="sm"
          className="rounded-lg"
          disabled={save.isPending}
        >
          {zhCN.agents.saveLabel}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="rounded-lg"
          onClick={close}
        >
          {zhCN.common.cancel}
        </Button>
      </div>
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.agents.saveFailed}
        </p>
      )}
    </form>
  )
}
