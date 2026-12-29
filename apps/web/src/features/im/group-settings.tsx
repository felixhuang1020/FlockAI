"use client"

import type {
  ConversationDetail,
  GroupPermissionPolicy,
} from "@flockai/protocol"
import {
  attachmentDownloadUrl,
  updateGroupDetails,
  uploadAttachment,
} from "@flockai/sdk"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { GroupAvatar } from "@/components/avatar"
import { Button } from "@/components/ui/button"
import { zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { detailKey, listKey } from "./history"

type Status = { kind: "ok" | "error"; text: string } | null

export function GroupSettings({
  detail,
  actorId,
}: {
  detail: ConversationDetail
  actorId: string
}) {
  if (detail.conversation.type !== "group") return null
  return (
    <GroupSettingsForm
      detail={detail}
      actorId={actorId}
      group={detail.conversation}
    />
  )
}

function GroupSettingsForm({
  detail,
  actorId,
  group,
}: {
  detail: ConversationDetail
  actorId: string
  group: Extract<ConversationDetail["conversation"], { type: "group" }>
}) {
  const client = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const role = detail.members.find((m) => m.actorId === actorId)?.role
  const isAdmin = role === "owner" || role === "admin"
  const canEditInfo = isAdmin || (group.editInfoPolicy ?? "admins") === "all"

  const [title, setTitle] = useState(group.title)
  const [announcement, setAnnouncement] = useState(group.announcement ?? "")
  const [infoMsg, setInfoMsg] = useState<Status>(null)
  const [avatarMsg, setAvatarMsg] = useState<Status>(null)
  const [policyMsg, setPolicyMsg] = useState<Status>(null)
  const [invitePolicy, setInvitePolicy] = useState<GroupPermissionPolicy>(
    group.invitePolicy ?? "admins",
  )
  const [editInfoPolicy, setEditInfoPolicy] = useState<GroupPermissionPolicy>(
    group.editInfoPolicy ?? "admins",
  )

  function invalidate() {
    void client.invalidateQueries({ queryKey: detailKey(group.id) })
    void client.invalidateQueries({ queryKey: listKey })
  }

  const saveInfo = useMutation({
    mutationFn: (body: { title?: string; announcement?: string | null }) =>
      updateGroupDetails(group.id, body),
    onSuccess: () => {
      setInfoMsg({ kind: "ok", text: zhCN.conversation.groupSaved })
      invalidate()
    },
    onError: () =>
      setInfoMsg({ kind: "error", text: zhCN.conversation.groupSaveFailed }),
  })

  const avatarMutation = useMutation({
    mutationFn: async (file: File | null) => {
      if (!file)
        return updateGroupDetails(group.id, { avatarAttachmentId: null })
      const uploaded = await uploadAttachment(file, undefined, "avatar")
      return updateGroupDetails(group.id, { avatarAttachmentId: uploaded.id })
    },
    onSuccess: () => {
      setAvatarMsg({ kind: "ok", text: zhCN.groupPanel.avatarUpdated })
      invalidate()
    },
    onError: () =>
      setAvatarMsg({ kind: "error", text: zhCN.groupPanel.avatarFailed }),
  })

  const policyMutation = useMutation({
    mutationFn: ({
      field,
      value,
    }: {
      field: "invitePolicy" | "editInfoPolicy"
      value: GroupPermissionPolicy
    }) => updateGroupDetails(group.id, { [field]: value }),
    onSuccess: () => {
      setPolicyMsg({ kind: "ok", text: zhCN.groupPanel.policySaved })
      invalidate()
    },
    onError: (_err, variables) => {
      if (variables.field === "invitePolicy")
        setInvitePolicy(group.invitePolicy ?? "admins")
      else setEditInfoPolicy(group.editInfoPolicy ?? "admins")
      setPolicyMsg({ kind: "error", text: zhCN.groupPanel.policyFailed })
      invalidate()
    },
  })

  function changePolicy(
    field: "invitePolicy" | "editInfoPolicy",
    value: GroupPermissionPolicy,
  ) {
    if (field === "invitePolicy") setInvitePolicy(value)
    else setEditInfoPolicy(value)
    setPolicyMsg(null)
    policyMutation.mutate({ field, value })
  }

  const policyOptions: { value: GroupPermissionPolicy; label: string }[] = [
    { value: "admins", label: zhCN.groupPanel.policyAdmins },
    { value: "all", label: zhCN.groupPanel.policyAll },
  ]

  function policyText(value: GroupPermissionPolicy) {
    return value === "all"
      ? zhCN.groupPanel.policyAll
      : zhCN.groupPanel.policyAdmins
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col items-center gap-2.5 rounded-xl border border-line-soft p-3.5 text-center">
        <h3 className="text-sm font-semibold text-ink">
          {zhCN.groupPanel.avatarSection}
        </h3>
        <GroupAvatar
          names={detail.members.map((member) => member.name)}
          image={
            group.avatarAttachmentId
              ? attachmentDownloadUrl(group.avatarAttachmentId)
              : null
          }
          size="lg"
        />
        {canEditInfo ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              aria-label={zhCN.groupPanel.avatarFileLabel}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (file) avatarMutation.mutate(file)
              }}
            />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rounded-lg"
                disabled={avatarMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
              >
                {avatarMutation.isPending
                  ? zhCN.groupPanel.uploadingAvatar
                  : zhCN.groupPanel.uploadAvatar}
              </Button>
              {group.avatarAttachmentId && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="rounded-lg"
                  disabled={avatarMutation.isPending}
                  onClick={() => avatarMutation.mutate(null)}
                >
                  {zhCN.groupPanel.resetAvatar}
                </Button>
              )}
            </div>
          </>
        ) : null}
        {avatarMsg && (
          <p
            role="status"
            className={cn(
              "text-xs",
              avatarMsg.kind === "ok" ? "text-brand-text" : "text-destructive",
            )}
          >
            {avatarMsg.text}
          </p>
        )}
      </section>

      {canEditInfo ? (
        <section className="rounded-xl border border-line-soft p-3.5">
          <h3 className="mb-2.5 text-sm font-semibold text-ink">
            {zhCN.conversation.editGroupInfo}
          </h3>
          <form
            className="flex flex-col gap-2.5"
            onSubmit={(event) => {
              event.preventDefault()
              setInfoMsg(null)
              saveInfo.mutate({
                title: title.trim() || group.title,
                announcement: announcement.trim() || null,
              })
            }}
          >
            <input
              aria-label={zhCN.conversation.groupName}
              maxLength={80}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <textarea
              aria-label={zhCN.conversation.announcementLabel}
              placeholder={zhCN.conversation.announcementPlaceholder}
              rows={3}
              maxLength={500}
              value={announcement}
              onChange={(event) => setAnnouncement(event.target.value)}
              className="w-full rounded-lg border border-input bg-surface p-2.5 text-xs text-ink outline-none focus:border-primary"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                size="sm"
                className="rounded-lg"
                disabled={saveInfo.isPending}
              >
                {zhCN.conversation.saveGroupInfo}
              </Button>
              {infoMsg && (
                <span
                  role="status"
                  className={cn(
                    "text-xs",
                    infoMsg.kind === "ok"
                      ? "text-brand-text"
                      : "text-destructive",
                  )}
                >
                  {infoMsg.text}
                </span>
              )}
            </div>
          </form>
        </section>
      ) : (
        <div className="rounded-lg bg-inset p-3 text-xs text-ink">
          <p className="mb-1 font-semibold text-subtle">
            {zhCN.conversation.announcementTitle}
          </p>
          <p className="whitespace-pre-wrap leading-relaxed">
            {group.announcement || zhCN.conversation.announcementEmpty}
          </p>
          <p className="mt-2 text-subtle">{zhCN.groupPanel.readOnlyInfoHint}</p>
        </div>
      )}

      <section className="rounded-xl border border-line-soft p-3.5">
        <h3 className="mb-2.5 text-sm font-semibold text-ink">
          {zhCN.groupPanel.permissionTitle}
        </h3>
        <div className="flex flex-col gap-3">
          <fieldset className="border-0 p-0">
            <legend className="mb-1.5 text-xs font-semibold text-subtle">
              {zhCN.groupPanel.invitePolicyLabel}
            </legend>
            {isAdmin ? (
              <div className="flex flex-col gap-1.5">
                {policyOptions.map((option) => (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-xs text-ink"
                  >
                    <input
                      type="radio"
                      name={`invite-policy-${group.id}`}
                      value={option.value}
                      checked={invitePolicy === option.value}
                      onChange={() =>
                        changePolicy("invitePolicy", option.value)
                      }
                      className="size-3.5 accent-primary"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-lg bg-inset px-2.5 py-2 text-xs text-ink">
                {policyText(group.invitePolicy ?? "admins")}
              </p>
            )}
          </fieldset>

          <fieldset className="border-0 p-0">
            <legend className="mb-1.5 text-xs font-semibold text-subtle">
              {zhCN.groupPanel.editPolicyLabel}
            </legend>
            {isAdmin ? (
              <div className="flex flex-col gap-1.5">
                {policyOptions.map((option) => (
                  <label
                    key={option.value}
                    className="flex cursor-pointer items-center gap-2 rounded-lg bg-inset px-2.5 py-2 text-xs text-ink"
                  >
                    <input
                      type="radio"
                      name={`edit-policy-${group.id}`}
                      value={option.value}
                      checked={editInfoPolicy === option.value}
                      onChange={() =>
                        changePolicy("editInfoPolicy", option.value)
                      }
                      className="size-3.5 accent-primary"
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-lg bg-inset px-2.5 py-2 text-xs text-ink">
                {policyText(group.editInfoPolicy ?? "admins")}
              </p>
            )}
          </fieldset>
          {policyMsg && (
            <p
              role="status"
              className={cn(
                "text-xs",
                policyMsg.kind === "ok"
                  ? "text-brand-text"
                  : "text-destructive",
              )}
            >
              {policyMsg.text}
            </p>
          )}
          <p className="text-xs leading-relaxed text-subtle">
            {zhCN.groupPanel.agentRoleNote}
          </p>
        </div>
      </section>
    </div>
  )
}
