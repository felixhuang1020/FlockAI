"use client"

import type { BotTemplate } from "@flockai/protocol"
import {
  agentDirectory,
  archiveAgent,
  attachmentDownloadUrl,
  enableAgent,
  listBotTemplates,
  startDirect,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Avatar } from "@/components/avatar"
import { IconBot, IconPlus } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import {
  CustomBotDialog,
  GroupInviteDialog,
  TemplatePreviewDialog,
} from "./agent-hub-dialogs"
import { modelDisplayLabel } from "./agent-model-label"
import { directoryKey } from "./agent-panel"
import { useChatState } from "./chat-state"
import { detailKey, listKey } from "./history"

const botTemplatesQueryKey = ["bot-templates"] as const

type HubBotItem = NonNullable<
  Awaited<ReturnType<typeof agentDirectory>>["items"][number]
>

export function AgentsHubPage() {
  const cache = useQueryClient()
  const select = useChatState((store) => store.select)

  const directory = useQuery({
    queryKey: directoryKey,
    queryFn: ({ signal }) => agentDirectory(signal),
  })
  const templatesQuery = useQuery({
    queryKey: botTemplatesQueryKey,
    queryFn: ({ signal }) => listBotTemplates(signal),
  })

  const openDirect = useMutation({
    mutationFn: (peerActorId: string) => startDirect(peerActorId),
    onSuccess: (conversation) => {
      select(conversation.id)
      void cache.invalidateQueries({ queryKey: listKey })
    },
  })
  const enablePrimary = useMutation({
    mutationFn: (id: string) => enableAgent(id),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
      ])
    },
  })
  const archive = useMutation({
    mutationFn: (id: string) => archiveAgent(id),
    onSuccess: async () => {
      setConfirmArchiveId(undefined)
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
      ])
    },
  })

  const [previewTemplate, setPreviewTemplate] = useState<BotTemplate | null>(
    null,
  )
  const [customState, setCustomState] = useState<{
    key: string
    agent?: HubBotItem
    prefillTemplate?: BotTemplate
  } | null>(null)
  const [inviteBot, setInviteBot] = useState<{
    actorId: string
    name: string
  } | null>(null)
  const [confirmArchiveId, setConfirmArchiveId] = useState<string>()

  const items = directory.data?.items ?? []
  const models = directory.data?.models ?? []
  const connections = (directory.data?.connections ?? []).filter(
    (connection) => connection.enabled,
  )
  const templates = templatesQuery.data?.items ?? []
  const templateById = new Map(templates.map((t) => [t.id, t]))

  const enabledBots = items.filter((bot) => bot.enabled)
  const existingByTemplate = new Map<string, (typeof enabledBots)[number]>()
  for (const bot of enabledBots) {
    if (bot.sourceTemplateId && !existingByTemplate.has(bot.sourceTemplateId))
      existingByTemplate.set(bot.sourceTemplateId, bot)
  }

  const hasModels = models.length > 0 || connections.length > 0

  const previewExisting = previewTemplate
    ? existingByTemplate.get(previewTemplate.id)
    : undefined

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-7 px-4 py-6 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line-soft pb-5">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-ink">
            {zhCN.agents.pageTitle}
          </h1>
          <p className="mt-1 text-sm text-subtle">{zhCN.templates.pageSub}</p>
        </div>
        <Button
          type="button"
          size="sm"
          className="rounded-lg"
          disabled={!hasModels || directory.isPending}
          onClick={() => setCustomState({ key: `new-${Date.now()}` })}
        >
          <IconPlus className="size-4" />
          {zhCN.agents.newAgent}
        </Button>
      </header>

      {!hasModels && directory.isSuccess && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line-soft bg-mint/40 px-4 py-3 text-xs text-ink">
          <IconBot className="size-4 shrink-0 text-brand-text" />
          <span className="min-w-0 flex-1">
            {zhCN.templates.noModelInDialog}
          </span>
          <a
            href="/settings?tab=models"
            className="font-medium text-brand-text underline underline-offset-2"
          >
            {zhCN.templates.openModelSettings}
          </a>
        </div>
      )}

      <section
        aria-label={zhCN.agents.mineTitle}
        className="flex flex-col gap-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-bold text-ink">
            {zhCN.agents.mineTitle}
          </h2>
          <span className="text-xs text-subtle">{enabledBots.length}</span>
        </div>

        {directory.isPending && (
          <p className="text-sm text-subtle">{zhCN.agents.loading}</p>
        )}
        {directory.isError && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start rounded-lg"
            onClick={() => void directory.refetch()}
          >
            {zhCN.agents.loadFailed}
          </Button>
        )}
        {directory.isSuccess && items.length === 0 && (
          <p className="rounded-xl border border-dashed border-line bg-inset px-4 py-5 text-sm text-subtle">
            {zhCN.templates.mineEmpty}
          </p>
        )}

        {items.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((bot) => {
              const templateName = bot.sourceTemplateId
                ? templateById.get(bot.sourceTemplateId)?.name
                : undefined
              return (
                <li
                  key={bot.id}
                  className="liquid-tile flex flex-col gap-3 rounded-xl border border-line-soft bg-surface p-4"
                >
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={bot.name}
                      shape={bot.avatar}
                      color={bot.color}
                      isAgent
                      image={
                        bot.avatarAttachmentId
                          ? attachmentDownloadUrl(bot.avatarAttachmentId)
                          : undefined
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {bot.name}
                      </p>
                      <p className="truncate text-xs text-subtle">
                        {bot.description ||
                          modelDisplayLabel(
                            bot.model,
                            directory.data?.connections ?? [],
                          )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {bot.isPrimary && (
                      <span className="rounded bg-mint px-1.5 py-0.5 font-semibold text-brand-text">
                        {zhCN.primaryBot.badge}
                      </span>
                    )}
                    {!bot.enabled && (
                      <span className="rounded bg-fill-soft px-1.5 py-0.5 text-subtle">
                        {zhCN.agents.archivedStatus}
                      </span>
                    )}
                    {templateName && (
                      <span className="rounded bg-mint px-1.5 py-0.5 font-medium text-brand-text">
                        {fill(zhCN.templates.fromTemplate, {
                          name: templateName,
                        })}
                      </span>
                    )}
                    {bot.skills?.slice(0, 2).map((skill) => (
                      <span
                        key={skill.name}
                        className="rounded bg-fill-soft px-1.5 py-0.5 text-subtle"
                      >
                        {skill.name}
                      </span>
                    ))}
                  </div>

                  {bot.enabled ? (
                    <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="xs"
                        className="rounded-lg"
                        disabled={openDirect.isPending}
                        aria-label={fill(zhCN.agents.chatWith, {
                          name: bot.name,
                        })}
                        onClick={() => openDirect.mutate(bot.actorId)}
                      >
                        {zhCN.templates.continueChat}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-lg"
                        aria-label={fill(zhCN.templates.inviteGroupFor, {
                          name: bot.name,
                        })}
                        onClick={() =>
                          setInviteBot({ actorId: bot.actorId, name: bot.name })
                        }
                      >
                        {zhCN.templates.inviteGroup}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="rounded-lg"
                        aria-label={fill(zhCN.agents.editItem, {
                          name: bot.name,
                        })}
                        onClick={() =>
                          setCustomState({
                            key: `edit-${bot.id}-${Date.now()}`,
                            agent: bot,
                          })
                        }
                      >
                        {zhCN.common.edit}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="rounded-lg text-subtle"
                        onClick={() =>
                          setConfirmArchiveId(
                            confirmArchiveId === bot.id ? undefined : bot.id,
                          )
                        }
                      >
                        {bot.isPrimary
                          ? zhCN.primaryBot.deactivate
                          : zhCN.agents.archiveShort}
                      </Button>
                    </div>
                  ) : bot.isPrimary ? (
                    <div className="mt-auto pt-1">
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-lg"
                        disabled={enablePrimary.isPending}
                        onClick={() => enablePrimary.mutate(bot.id)}
                      >
                        {zhCN.primaryBot.reEnable}
                      </Button>
                    </div>
                  ) : null}

                  {confirmArchiveId === bot.id && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-fill-soft p-2 text-xs">
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        className="rounded-lg"
                        disabled={archive.isPending}
                        onClick={() => archive.mutate(bot.id)}
                      >
                        {zhCN.agents.confirmArchive}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="rounded-lg"
                        onClick={() => setConfirmArchiveId(undefined)}
                      >
                        {zhCN.common.cancel}
                      </Button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section
        aria-label={zhCN.templates.builtInTitle}
        className="flex flex-col gap-3 border-t border-line-soft pt-6"
      >
        <div>
          <h2 className="text-base font-bold text-ink">
            {zhCN.templates.builtInTitle}
          </h2>
          <p className="mt-1 text-xs text-subtle">
            {zhCN.templates.builtInSub}
          </p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => {
            const existing = existingByTemplate.get(template.id)
            return (
              <li
                key={template.id}
                className="liquid-tile flex flex-col gap-3 rounded-xl border border-line-soft bg-surface p-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {template.name}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-subtle">
                    {template.summary}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {template.skills.map((skill) => (
                    <span
                      key={skill.name}
                      className="rounded bg-fill-soft px-1.5 py-0.5 text-[11px] text-subtle"
                    >
                      {skill.name}
                    </span>
                  ))}
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                  {existing ? (
                    <Button
                      type="button"
                      size="xs"
                      className="rounded-lg"
                      disabled={openDirect.isPending}
                      aria-label={fill(zhCN.templates.openExistingFor, {
                        name: template.name,
                      })}
                      onClick={() => openDirect.mutate(existing.actorId)}
                    >
                      {zhCN.templates.continueChat}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="xs"
                      className="rounded-lg"
                      aria-label={fill(zhCN.templates.useFor, {
                        name: template.name,
                      })}
                      onClick={() => setPreviewTemplate(template)}
                    >
                      {zhCN.templates.use}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="rounded-lg"
                    aria-label={fill(zhCN.templates.previewFor, {
                      name: template.name,
                    })}
                    onClick={() => setPreviewTemplate(template)}
                  >
                    {zhCN.templates.preview}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="rounded-lg text-subtle"
                    aria-label={fill(zhCN.templates.customizeFor, {
                      name: template.name,
                    })}
                    onClick={() =>
                      setCustomState({
                        key: `tpl-${template.id}-${Date.now()}`,
                        prefillTemplate: template,
                      })
                    }
                  >
                    {zhCN.templates.customize}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      {previewTemplate && (
        <TemplatePreviewDialog
          key={previewTemplate.id}
          template={previewTemplate}
          models={models}
          connections={directory.data?.connections ?? []}
          {...(previewExisting
            ? {
                existingAgent: {
                  actorId: previewExisting.actorId,
                  name: previewExisting.name,
                },
              }
            : {})}
          onClose={() => setPreviewTemplate(null)}
          onOpenAgentChat={(actorId) => openDirect.mutate(actorId)}
          onCustomize={(template) =>
            setCustomState({
              key: `custom-${template.id}-${Date.now()}`,
              prefillTemplate: template,
            })
          }
          onOpenedConversation={(conversationId) => {
            void cache.invalidateQueries({ queryKey: listKey })
            select(conversationId)
          }}
        />
      )}

      {customState && (
        <CustomBotDialog
          key={customState.key}
          {...(customState.agent ? { agent: customState.agent } : {})}
          {...(customState.prefillTemplate
            ? { prefillTemplate: customState.prefillTemplate }
            : {})}
          models={models}
          connections={directory.data?.connections ?? []}
          onClose={() => setCustomState(null)}
          onSaved={() => {
            void cache.invalidateQueries({ queryKey: listKey })
          }}
        />
      )}

      {inviteBot && (
        <GroupInviteDialog
          key={inviteBot.actorId}
          bot={inviteBot}
          onClose={() => setInviteBot(null)}
          onJoined={(groupId) => {
            void cache.invalidateQueries({ queryKey: listKey })
            void cache.invalidateQueries({ queryKey: detailKey(groupId) })
            select(groupId)
          }}
        />
      )}
    </div>
  )
}
