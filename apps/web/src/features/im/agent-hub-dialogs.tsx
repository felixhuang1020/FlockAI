"use client"

import type {
  AgentAvatar,
  AgentColor,
  AgentModel,
  AgentSettings,
  BotTemplate,
} from "@flockai/protocol"
import { noModelAgentModel } from "@flockai/protocol"
import {
  type agentDirectory,
  changeMember,
  createBotFromTemplate,
  ImRequestError,
  listConversations,
  saveAgent,
  uploadAttachment,
} from "@flockai/sdk"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Dialog } from "radix-ui"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  agentProfileCopy,
  fill,
  templateErrorMessage,
  zhCN,
} from "@/lib/i18n/zh-cn"
import {
  agentModelSelectValue,
  defaultModelSelectValue,
  modelFromSelectValue,
  platformProviderLabel,
} from "./agent-model-label"
import { directoryKey } from "./agent-panel"
import { detailPrefix, listKey } from "./history"
import { SafeMarkdown } from "./safe-markdown"

type Directory = Awaited<ReturnType<typeof agentDirectory>>
export type HubModels = Directory["models"]
export type HubConnections = NonNullable<Directory["connections"]>
type HubAgent = Directory["items"][number]

const dialogContentClass =
  "liquid-dialog popover-surface fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl p-5 outline-none sm:p-6"

function ModelSelectOptions({
  models,
  connections,
}: {
  models: HubModels
  connections: HubConnections
}) {
  return (
    <>
      {models.length > 0 && (
        <optgroup label={zhCN.models.platformModels}>
          {models
            .map((model, index) => ({ model, value: String(index) }))
            .filter(
              (entry, idx, all) =>
                all.findIndex(
                  (other) =>
                    other.model.provider === entry.model.provider &&
                    other.model.model === entry.model.model,
                ) === idx,
            )
            .map(({ model, value }) => (
              <option key={`${model.provider}:${model.model}`} value={value}>
                {model.provider === "mock"
                  ? zhCN.templates.mockModelLabel
                  : `${platformProviderLabel(model.provider)} · ${model.model}`}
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
    </>
  )
}

export function TemplatePreviewDialog({
  template,
  models,
  connections,
  existingAgent,
  onClose,
  onOpenAgentChat,
  onCustomize,
  onOpenedConversation,
}: {
  template: BotTemplate
  models: HubModels
  connections: HubConnections
  existingAgent?: { actorId: string; name: string }
  onClose: () => void
  onOpenAgentChat: (actorId: string) => void
  onCustomize: (template: BotTemplate) => void
  onOpenedConversation: (conversationId: string) => void
}) {
  const cache = useQueryClient()
  const [name, setName] = useState(template.name)
  const enabledConnections = connections.filter((item) => item.enabled)
  const [modelValue, setModelValue] = useState(() =>
    defaultModelSelectValue(models, enabledConnections),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const hasModels = models.length > 0 || enabledConnections.length > 0

  async function createAndOpen() {
    if (busy) return
    const model = modelFromSelectValue(modelValue, models, enabledConnections)
    if (!model) {
      setError(templateErrorMessage("INVALID_INPUT"))
      return
    }
    setBusy(true)
    setError("")
    try {
      const result = await createBotFromTemplate({
        templateId: template.id,
        version: template.version,
        name: name.trim() || template.name,
        model,
      })
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
        cache.invalidateQueries({ queryKey: listKey }),
      ])
      onOpenedConversation(result.conversationId)
      onClose()
    } catch (problem) {
      const code = problem instanceof ImRequestError ? problem.code : undefined
      if (code === "TEMPLATE_VERSION_CHANGED")
        void cache.invalidateQueries({ queryKey: ["bot-templates"] })
      setError(templateErrorMessage(code))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="liquid-scrim fixed inset-0 z-40 bg-[var(--scrim)]" />
        <Dialog.Content className={dialogContentClass}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-bold text-ink">
                {template.name}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-xs text-subtle">
                {template.summary}
              </Dialog.Description>
            </div>
            <span className="shrink-0 rounded bg-mint px-2 py-0.5 text-xs font-medium text-brand-text">
              {zhCN.templates.versionLabel} {template.version}
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <p className="text-xs font-semibold text-subtle">
              {zhCN.templates.sampleLabel}
            </p>
            <div className="max-h-52 overflow-y-auto rounded-lg border border-line-soft bg-inset p-3 text-sm text-ink">
              <SafeMarkdown text={template.sample} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {template.skills.map((skill) => (
                <span
                  key={skill.name}
                  className="rounded bg-fill-soft px-2 py-0.5 text-xs text-subtle"
                >
                  {skill.name}
                </span>
              ))}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-subtle">
              {zhCN.templates.welcomeLabel}：{template.welcomeMessage}
            </p>
          </div>

          {existingAgent ? (
            <div className="mt-4 flex flex-col gap-3">
              <p className="text-xs text-brand-text">
                {zhCN.templates.alreadyCreatedNote}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="rounded-lg"
                  onClick={() => {
                    onOpenAgentChat(existingAgent.actorId)
                    onClose()
                  }}
                >
                  {zhCN.templates.continueChat}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => {
                    onCustomize(template)
                    onClose()
                  }}
                >
                  {zhCN.templates.customize}
                </Button>
              </div>
            </div>
          ) : !hasModels ? (
            <div className="mt-4 flex flex-col gap-3">
              <p className="text-xs text-subtle">
                {zhCN.templates.noModelInDialog}
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href="/settings?tab=models"
                  className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground"
                >
                  {zhCN.templates.openModelSettings}
                </a>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => {
                    onCustomize(template)
                    onClose()
                  }}
                >
                  {zhCN.templates.customize}
                </Button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                void createAndOpen()
              }}
              className="mt-4 flex flex-col gap-3 border-t border-line-soft pt-4"
            >
              <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
                {zhCN.agents.nameFieldLabel}
                <input
                  type="text"
                  aria-label={zhCN.agents.nameFieldLabel}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                  maxLength={80}
                  className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
                {zhCN.agents.modelLabel}
                <select
                  aria-label={zhCN.agents.modelLabel}
                  value={modelValue}
                  onChange={(event) => setModelValue(event.target.value)}
                  className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
                >
                  <ModelSelectOptions
                    models={models}
                    connections={enabledConnections}
                  />
                </select>
              </label>
              <p className="text-xs leading-relaxed text-subtle">
                {zhCN.templates.dataScopeNote}
              </p>
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  size="sm"
                  className="rounded-lg"
                  disabled={busy || !modelValue}
                >
                  {busy
                    ? zhCN.templates.creating
                    : zhCN.templates.createAndChat}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="rounded-lg"
                  onClick={() => onClose()}
                >
                  {zhCN.common.cancel}
                </Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

type PrefillBotDraft = {
  name: string
  description?: string
  instructions: string
  model?: AgentModel
  textStats?: boolean
}

export function CustomBotDialog({
  agent,
  prefillTemplate,
  prefill,
  models,
  connections,
  allowNoModel = false,
  onClose,
  onSaved,
}: {
  agent?: HubAgent
  prefillTemplate?: BotTemplate
  prefill?: PrefillBotDraft
  models: HubModels
  connections: HubConnections
  /** Allow creating the bot before any model is configured. */
  allowNoModel?: boolean
  onClose: () => void
  onSaved?: (
    saved: Awaited<ReturnType<typeof saveAgent>>,
  ) => void | Promise<void>
}) {
  const cache = useQueryClient()
  const enabledConnections = connections.filter((item) => item.enabled)
  const [name, setName] = useState(
    agent?.name ?? prefill?.name ?? prefillTemplate?.name ?? "",
  )
  const [instructions, setInstructions] = useState(
    agent?.instructions ??
      prefill?.instructions ??
      prefillTemplate?.instructions ??
      "",
  )
  const [avatar, setAvatar] = useState<AgentAvatar | "">(agent?.avatar ?? "")
  const [color, setColor] = useState<AgentColor | "">(agent?.color ?? "")
  const [description, setDescription] = useState(
    agent?.description ??
      prefill?.description ??
      prefillTemplate?.summary.slice(0, 120) ??
      "",
  )
  const [skills, setSkills] = useState(() =>
    (agent?.skills ?? prefillTemplate?.skills ?? []).map((value, index) => ({
      ...value,
      slot: String(index),
    })),
  )
  const [avatarAttachmentId, setAvatarAttachmentId] = useState(
    agent?.avatarAttachmentId ?? null,
  )
  const [avatarFile, setAvatarFile] = useState<File>()
  const [modelValue, setModelValue] = useState(() => {
    const fallback = defaultModelSelectValue(models, enabledConnections)
    const candidate = agent
      ? agentModelSelectValue(agent.model, models)
      : prefill?.model
        ? agentModelSelectValue(prefill.model, models)
        : ""
    if (!candidate) return fallback
    const known = [
      ...models.map((_, index) => String(index)),
      ...enabledConnections.map((item) => `conn:${item.id}`),
    ]
    return known.includes(candidate) ? candidate : fallback
  })
  const [textStats, setTextStats] = useState(
    agent?.textStats ?? prefill?.textStats ?? false,
  )
  const [confirmTool, setConfirmTool] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const optionValues = [
    ...models.map((_, index) => String(index)),
    ...enabledConnections.map((item) => `conn:${item.id}`),
  ]
  const hasModels = models.length > 0 || enabledConnections.length > 0
  const canSave = hasModels || allowNoModel

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const model =
      modelFromSelectValue(modelValue, models, enabledConnections) ??
      (allowNoModel && !hasModels ? noModelAgentModel : undefined)
    if (!model || !name.trim()) {
      setError(templateErrorMessage("INVALID_INPUT"))
      return
    }
    setBusy(true)
    setError("")
    const settings: AgentSettings = {
      name: name.trim(),
      instructions: instructions.trim() || zhCN.templates.defaultInstructions,
      ...(avatar ? { avatar } : {}),
      ...(color ? { color } : {}),
      description,
      skills: skills.map(({ slot: _slot, ...value }) => value),
      avatarAttachmentId,
      model,
      textStats,
    }
    try {
      if (avatarFile) {
        try {
          settings.avatarAttachmentId = (
            await uploadAttachment(avatarFile, undefined, "avatar")
          ).id
        } catch {
          setError(agentProfileCopy.uploadError)
          return
        }
      }
      const saved = await saveAgent(settings, agent?.id)
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
      await onSaved?.(saved)
      onClose()
    } catch (problem) {
      const code = problem instanceof ImRequestError ? problem.code : undefined
      setError(
        code === "AGENT_LIMIT"
          ? templateErrorMessage(code)
          : templateErrorMessage("INVALID_INPUT"),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="liquid-scrim fixed inset-0 z-40 bg-[var(--scrim)]" />
        <Dialog.Content className={dialogContentClass}>
          <Dialog.Title className="text-lg font-bold text-ink">
            {agent
              ? zhCN.templates.customEditTitle
              : prefillTemplate
                ? `${zhCN.templates.customForTitle} · ${prefillTemplate.name}`
                : prefill
                  ? zhCN.proposals.adjustDialogTitle
                  : zhCN.templates.customTitle}
          </Dialog.Title>
          <Dialog.Description className="mt-1 text-xs text-subtle">
            {zhCN.templates.customSub}
          </Dialog.Description>

          <form
            onSubmit={(event) => void submit(event)}
            className="mt-4 flex flex-col gap-3.5"
          >
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              {zhCN.agents.nameFieldLabel}
              <input
                type="text"
                aria-label={zhCN.agents.nameFieldLabel}
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={80}
                className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
              />
            </label>

            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                {zhCN.agents.modelLabel}
                <select
                  aria-label={zhCN.agents.modelLabel}
                  value={modelValue}
                  onChange={(event) => setModelValue(event.target.value)}
                  className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
                >
                  {modelValue && !optionValues.includes(modelValue) && (
                    <option value={modelValue}>
                      {zhCN.models.statusDisabled}
                    </option>
                  )}
                  <ModelSelectOptions
                    models={models}
                    connections={enabledConnections}
                  />
                </select>
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                {zhCN.agents.avatarLabel}
                <select
                  aria-label={zhCN.agents.avatarLabel}
                  value={avatar}
                  onChange={(event) =>
                    setAvatar(event.target.value as AgentAvatar | "")
                  }
                  className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
                >
                  <option value="">{agentProfileCopy.automatic}</option>
                  {Object.entries(agentProfileCopy.shapes).map(
                    ([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-sm">
              {agentProfileCopy.color}
              <select
                value={color}
                className="rounded-md border border-input p-2"
                onChange={(event) =>
                  setColor(event.target.value as AgentColor | "")
                }
              >
                <option value="">{agentProfileCopy.automatic}</option>
                {Object.entries(agentProfileCopy.colors).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {agentProfileCopy.description}
              <input
                value={description}
                maxLength={120}
                className="rounded-md border border-input p-2"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {agentProfileCopy.customAvatar}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(event) => setAvatarFile(event.target.files?.[0])}
              />
            </label>
            {(avatarAttachmentId || avatarFile) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAvatarAttachmentId(null)
                  setAvatarFile(undefined)
                }}
              >
                {agentProfileCopy.removeAvatar}
              </Button>
            )}
            <details className="rounded-lg border border-line-soft bg-inset p-3">
              <summary className="cursor-pointer text-xs font-semibold text-subtle select-none">
                {zhCN.templates.advancedLabel}
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
                  {zhCN.agents.personaFieldLabel}
                  <textarea
                    aria-label={zhCN.agents.personaFieldLabel}
                    rows={4}
                    maxLength={4000}
                    value={instructions}
                    onChange={(event) => setInstructions(event.target.value)}
                    className="rounded-lg border border-input bg-surface p-3 text-sm text-ink outline-none focus:border-primary"
                  />
                </label>
                <fieldset className="flex flex-col gap-2">
                  <legend>{agentProfileCopy.skills}</legend>
                  <p className="text-xs text-subtle">
                    {agentProfileCopy.skillHint}
                  </p>
                  {skills.map((skill, index) => (
                    <div
                      key={skill.slot}
                      className="space-y-2 rounded-md border border-line p-2"
                    >
                      {(["name", "description", "body"] as const).map(
                        (field) => {
                          const label = {
                            name: agentProfileCopy.skillName,
                            description: agentProfileCopy.skillSummary,
                            body: agentProfileCopy.skillBody,
                          }[field]
                          return (
                            <label
                              key={field}
                              className="flex flex-col text-xs"
                            >
                              {label}
                              <textarea
                                required
                                rows={field === "body" ? 3 : 1}
                                maxLength={
                                  { name: 40, description: 300, body: 2000 }[
                                    field
                                  ]
                                }
                                value={skill[field]}
                                className="rounded-md border border-input p-2"
                                onChange={(event) =>
                                  setSkills(
                                    skills.map((item, i) =>
                                      i === index
                                        ? {
                                            ...item,
                                            [field]: event.target.value,
                                          }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </label>
                          )
                        },
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setSkills(skills.filter((_, i) => i !== index))
                        }
                      >
                        {agentProfileCopy.removeSkill}
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={skills.length >= 3}
                    onClick={() =>
                      setSkills([
                        ...skills,
                        {
                          name: "",
                          description: "",
                          body: "",
                          slot: crypto.randomUUID(),
                        },
                      ])
                    }
                  >
                    {agentProfileCopy.addSkill}
                  </Button>
                </fieldset>
                <label className="flex items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={textStats}
                    onChange={(event) => {
                      if (event.target.checked) setConfirmTool(true)
                      else {
                        setTextStats(false)
                        setConfirmTool(false)
                      }
                    }}
                  />
                  {zhCN.agents.textStatsOption}
                </label>
                {confirmTool && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setTextStats(true)
                        setConfirmTool(false)
                      }}
                    >
                      {agentProfileCopy.confirmTool}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmTool(false)}
                    >
                      {agentProfileCopy.cancelTool}
                    </Button>
                  </div>
                )}
              </div>
            </details>

            {!hasModels && (
              <p className="text-xs text-subtle">
                {allowNoModel
                  ? zhCN.noModel.manualCreateHint
                  : zhCN.templates.noModelInDialog}{" "}
                <a
                  href="/settings?tab=models"
                  className="text-brand-text underline"
                >
                  {zhCN.templates.openModelSettings}
                </a>
              </p>
            )}
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                size="sm"
                className="rounded-lg"
                disabled={
                  busy ||
                  !canSave ||
                  !name.trim() ||
                  (!modelValue && !(allowNoModel && !hasModels))
                }
              >
                {busy ? zhCN.models.saving : zhCN.agents.saveLabel}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-lg"
                onClick={onClose}
              >
                {zhCN.common.cancel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function GroupInviteDialog({
  bot,
  onClose,
  onJoined,
}: {
  bot: { actorId: string; name: string }
  onClose: () => void
  onJoined: (groupId: string) => void
}) {
  const conversations = useQuery({
    queryKey: [...listKey, "agent-invite-groups"] as const,
    queryFn: ({ signal }) => listConversations(undefined, signal),
  })
  const groups = (conversations.data?.items ?? []).flatMap((item) =>
    item.type === "group" && !item.archived
      ? [{ id: item.id, title: item.title }]
      : [],
  )
  const [groupId, setGroupId] = useState("")
  const [noticeAccepted, setNoticeAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!groupId || !noticeAccepted || busy) return
    setBusy(true)
    setError("")
    try {
      await changeMember(groupId, bot.actorId, "invite", {
        agentDataNoticeAccepted: true,
      })
      onJoined(groupId)
      onClose()
    } catch {
      setError(templateErrorMessage("INVITE_FAILED"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="liquid-scrim fixed inset-0 z-40 bg-[var(--scrim)]" />
        <Dialog.Content className={`${dialogContentClass} max-w-md`}>
          <Dialog.Title className="text-base font-bold text-ink">
            {fill(zhCN.templates.inviteDialogTitle, { name: bot.name })}
          </Dialog.Title>
          <form
            onSubmit={(event) => void invite(event)}
            className="mt-4 flex flex-col gap-3"
          >
            {conversations.isPending ? (
              <p className="text-xs text-subtle">{zhCN.common.loading}</p>
            ) : groups.length === 0 ? (
              <p className="text-xs text-subtle">{zhCN.templates.noGroups}</p>
            ) : (
              <label className="flex flex-col gap-1.5 text-xs font-medium text-ink">
                {zhCN.templates.targetGroupLabel}
                <select
                  aria-label={zhCN.templates.targetGroupLabel}
                  value={groupId}
                  onChange={(event) => setGroupId(event.target.value)}
                  className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
                >
                  <option value="" disabled>
                    {zhCN.templates.selectGroupPlaceholder}
                  </option>
                  {groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.title}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {groupId && (
              <div className="rounded-lg bg-mint/60 p-3 text-xs leading-relaxed text-subtle">
                <p>{zhCN.conversation.agentNoticeShort}</p>
                <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-ink">
                  <input
                    type="checkbox"
                    aria-label={zhCN.conversation.confirmAgentNotice}
                    className="size-4 accent-primary"
                    checked={noticeAccepted}
                    onChange={(event) =>
                      setNoticeAccepted(event.target.checked)
                    }
                  />
                  {zhCN.conversation.acceptAgentNotice}
                </label>
              </div>
            )}

            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                size="sm"
                className="rounded-lg"
                disabled={busy || !groupId || !noticeAccepted}
              >
                {busy ? zhCN.templates.inviting : zhCN.templates.confirmInvite}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="rounded-lg"
                onClick={onClose}
              >
                {zhCN.common.cancel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
