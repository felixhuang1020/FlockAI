"use client"

import { botTemplates, noModelAgentModel } from "@flockai/protocol"
import { createBotFromTemplate } from "@flockai/sdk"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { IconBot } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { CustomBotDialog } from "./agent-hub-dialogs"
import { directoryKey } from "./agent-panel"
import { detailPrefix, listKey } from "./history"

export function NoModelNoticeCard({
  variant,
}: {
  variant: "primary" | "agent"
}) {
  const cache = useQueryClient()
  const [created, setCreated] = useState<string[]>([])
  const [manualOpen, setManualOpen] = useState(false)

  const create = useMutation({
    mutationFn: (templateId: string) => {
      const template = botTemplates.find((item) => item.id === templateId)
      if (!template) throw new Error("Template missing")
      return createBotFromTemplate({
        templateId: template.id,
        version: template.version,
        model: noModelAgentModel,
      })
    },
    onSuccess: async (result) => {
      setCreated((items) =>
        items.includes(result.agent.name)
          ? items
          : [...items, result.agent.name],
      )
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: listKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
    },
  })

  return (
    <div className="ml-0 flex flex-col gap-3 rounded-xl border border-line-soft bg-surface p-4 sm:ml-12">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-mint text-brand-text">
          <IconBot className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-ink">
            {variant === "primary"
              ? zhCN.noModel.primaryTitle
              : zhCN.noModel.title}
          </p>
          <p className="mt-1 text-xs leading-5 text-subtle">
            {variant === "primary"
              ? zhCN.noModel.primaryDesc
              : zhCN.noModel.agentDesc}
          </p>
        </div>
      </div>

      <p className="text-xs leading-5 text-subtle">{zhCN.noModel.guideText}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          asChild
          type="button"
          size="sm"
          className="motion-press rounded-lg"
        >
          <a href="/settings?tab=models">{zhCN.noModel.openSettings}</a>
        </Button>
      </div>

      <div className="rounded-lg bg-inset p-3">
        <p className="text-xs font-semibold text-ink">
          {zhCN.noModel.templateTitle}
        </p>
        <p className="mt-0.5 text-xs text-subtle">
          {zhCN.noModel.templateHint}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {botTemplates.map((template) => (
            <Button
              key={template.id}
              type="button"
              size="sm"
              variant="outline"
              className="motion-press rounded-lg"
              disabled={create.isPending}
              onClick={() => create.mutate(template.id)}
            >
              {fill(zhCN.noModel.useTemplate, { name: template.name })}
            </Button>
          ))}
        </div>
        {created.length > 0 ? (
          <p className="mt-2 text-xs text-brand-text">
            {fill(zhCN.noModel.created, {
              name: created[created.length - 1] ?? "",
            })}
          </p>
        ) : null}
        {create.isError ? (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {zhCN.noModel.createFailed}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="motion-press rounded-lg"
          onClick={() => setManualOpen(true)}
        >
          {zhCN.noModel.manualCreate}
        </Button>
        <span className="text-xs text-subtle">
          {zhCN.noModel.manualCreateHint}
        </span>
      </div>

      {manualOpen ? (
        <CustomBotDialog
          models={[]}
          connections={[]}
          allowNoModel
          onClose={() => setManualOpen(false)}
        />
      ) : null}
    </div>
  )
}
