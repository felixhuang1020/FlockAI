"use client"

import {
  type AgentColor,
  type AgentSettings,
  agentAvatarSchema,
  agentColorSchema,
  type Conversation,
  findBotTemplate,
} from "@flockai/protocol"
import {
  agentDirectory,
  saveAgent,
  updateConversationPreferences,
  uploadAttachment,
} from "@flockai/sdk"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type ChangeEvent, useEffect, useRef, useState } from "react"
import { agentPalette } from "@/components/agent-avatar"
import { Avatar } from "@/components/avatar"
import { Button } from "@/components/ui/button"
import { agentProfileCopy as copy, fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { AgentMemoryPanel } from "./agent-memory-panel"
import { modelDisplayLabel } from "./agent-model-label"
import { directoryKey } from "./agent-panel"
import { BotChangeCards, PersonaHistoryPanel } from "./bot-change-cards"
import { detailKey, detailPrefix, listKey } from "./history"

const tabs = [
  "about",
  "permissions",
  "preferences",
  "memory",
  "personaHistory",
] as const

export function AgentProfileDrawer({
  agentId,
  conversation,
}: {
  agentId: string
  conversation: Conversation
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>("about")
  const [prefLocal, setPrefLocal] = useState({
    pinned: conversation.pinned ?? false,
    muted: conversation.muted ?? false,
    archived: conversation.archived ?? false,
  })
  useEffect(() => {
    setPrefLocal({
      pinned: conversation.pinned ?? false,
      muted: conversation.muted ?? false,
      archived: conversation.archived ?? false,
    })
  }, [conversation.pinned, conversation.muted, conversation.archived])
  const cache = useQueryClient()
  const directory = useQuery({
    queryKey: directoryKey,
    queryFn: ({ signal }) => agentDirectory(signal),
  })
  const profile = directory.data?.items.find((item) => item.id === agentId)
  const template = profile?.sourceTemplateId
    ? findBotTemplate(profile.sourceTemplateId)
    : undefined

  const preference = useMutation({
    mutationFn: (update: {
      pinned?: boolean
      muted?: boolean
      archived?: boolean
    }) => updateConversationPreferences(conversation.id, update),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: detailKey(conversation.id) }),
        cache.invalidateQueries({ queryKey: listKey }),
      ])
    },
  })

  const [editing, setEditing] = useState(false)
  const [shape, setShape] = useState<AgentSettings["avatar"]>()
  const [color, setColor] = useState<AgentColor | undefined>()
  const [description, setDescription] = useState("")
  const [skillsDraft, setSkillsDraft] = useState<
    { slot: string; name: string; description: string; body: string }[]
  >([])
  const [skillName, setSkillName] = useState("")
  const [skillSummary, setSkillSummary] = useState("")
  const [skillBody, setSkillBody] = useState("")
  const [avatarFile, setAvatarFile] = useState<File>()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [avatarRemoved, setAvatarRemoved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [profileMsg, setProfileMsg] = useState("")
  const [toolBusy, setToolBusy] = useState(false)
  const [toolMsg, setToolMsg] = useState("")

  function fullSettings(
    overrides: Partial<AgentSettings>,
  ): AgentSettings | undefined {
    if (!profile) return undefined
    return {
      name: profile.name,
      instructions: profile.instructions,
      model: profile.model,
      avatar: profile.avatar,
      color: profile.color,
      description: profile.description ?? "",
      skills: profile.skills ?? [],
      avatarAttachmentId: profile.avatarAttachmentId ?? null,
      textStats: profile.textStats,
      ...overrides,
    }
  }

  function startEdit() {
    if (!profile) return
    setShape(profile.avatar)
    setColor(profile.color)
    setDescription(profile.description ?? "")
    setSkillsDraft(
      (profile.skills ?? []).map((item) => ({
        ...item,
        slot: crypto.randomUUID(),
      })),
    )
    setSkillName("")
    setSkillSummary("")
    setSkillBody("")
    setAvatarFile(undefined)
    setAvatarRemoved(false)
    setProfileMsg("")
    setEditing(true)
  }

  async function saveProfileEdits() {
    if (!profile || busy) return
    setBusy(true)
    setProfileMsg("")
    try {
      let nextAttachmentId = profile.avatarAttachmentId ?? null
      if (avatarRemoved) nextAttachmentId = null
      if (avatarFile) {
        const uploaded = await uploadAttachment(avatarFile, undefined, "avatar")
        nextAttachmentId = uploaded.id
      }
      const settings = fullSettings({
        ...(shape ? { avatar: shape } : {}),
        ...(color ? { color } : {}),
        description: description.trim(),
        skills: skillsDraft
          .slice(0, 3)
          .map(({ slot: _slot, ...value }) => value),
        avatarAttachmentId: nextAttachmentId,
      })
      if (!settings) return
      await saveAgent(settings, profile.id)
      await Promise.all([
        cache.invalidateQueries({ queryKey: directoryKey }),
        cache.invalidateQueries({ queryKey: detailPrefix }),
      ])
      setEditing(false)
      setAvatarFile(undefined)
      setProfileMsg(copy.profileSaved)
    } catch {
      setProfileMsg(copy.profileSaveError)
    } finally {
      setBusy(false)
    }
  }

  async function changeToolGrant(nextEnabled: boolean) {
    if (!profile || toolBusy) return
    setToolBusy(true)
    setToolMsg("")
    try {
      const settings = fullSettings({ textStats: nextEnabled })
      if (!settings) return
      await saveAgent(settings, profile.id)
      await cache.invalidateQueries({ queryKey: directoryKey })
      setToolMsg(copy.toolSaved)
    } catch {
      setToolMsg(copy.toolUpdateError)
    } finally {
      setToolBusy(false)
    }
  }

  function onPickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    setAvatarFile(file)
    if (file) setAvatarRemoved(false)
  }

  function addSkillToDraft() {
    if (!skillName.trim() || !skillBody.trim() || skillsDraft.length >= 3)
      return
    setSkillsDraft((list) => [
      ...list,
      {
        slot: crypto.randomUUID(),
        name: skillName.trim().slice(0, 40),
        description: skillSummary.trim().slice(0, 300),
        body: skillBody.trim().slice(0, 2000),
      },
    ])
    setSkillName("")
    setSkillSummary("")
    setSkillBody("")
  }

  return (
    <div
      className="space-y-4"
      data-testid="agent-profile-drawer"
      data-agent-id={agentId}
    >
      <div className="flex flex-wrap gap-1 border-b border-line-soft pb-2">
        {tabs
          .filter(
            (key) =>
              (key !== "memory" && key !== "personaHistory") || !!profile,
          )
          .map((key) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant={tab === key ? "secondary" : "ghost"}
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              {copy[key]}
            </Button>
          ))}
      </div>

      {tab === "preferences" ? (
        <div className="space-y-3">
          {(["pinned", "muted", "archived"] as const).map((key) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={prefLocal[key]}
                disabled={preference.isPending}
                onChange={(event) => {
                  const previous = prefLocal
                  setPrefLocal({
                    ...prefLocal,
                    [key]: event.target.checked,
                  })
                  preference.mutate(
                    { [key]: event.target.checked },
                    {
                      onError: () => setPrefLocal(previous),
                    },
                  )
                }}
              />
              {key === "archived" ? copy.archive : copy[key]}
            </label>
          ))}
          {preference.isError && (
            <p role="alert" className="text-sm text-destructive">
              {copy.preferenceError}
            </p>
          )}
        </div>
      ) : directory.isPending ? (
        <p className="text-sm text-subtle">{zhCN.agents.loading}</p>
      ) : !profile ? (
        <p className="text-sm text-subtle">{copy.hiddenProfile}</p>
      ) : tab === "memory" ? (
        <div className="space-y-3">
          <BotChangeCards agentId={agentId} kind="memory" />
          <AgentMemoryPanel key={agentId} agentId={agentId} />
        </div>
      ) : tab === "personaHistory" ? (
        <div className="space-y-3">
          <BotChangeCards agentId={agentId} kind="persona" />
          <PersonaHistoryPanel key={agentId} agentId={agentId} />
        </div>
      ) : tab === "about" ? (
        <section className="space-y-3 text-sm">
          {profile.description && !editing && (
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink">
              {profile.description}
            </p>
          )}
          {profileMsg && !editing && (
            <p
              role={profileMsg === copy.profileSaved ? "status" : "alert"}
              className={cn(
                "text-xs",
                profileMsg === copy.profileSaved
                  ? "text-brand-text"
                  : "text-destructive",
              )}
            >
              {profileMsg}
            </p>
          )}

          {!editing ? (
            <>
              <div className="flex flex-col items-start gap-2 text-xs">
                <span className="text-subtle">
                  {modelDisplayLabel(
                    profile.model,
                    directory.data?.connections ?? [],
                  )}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-lg"
                  onClick={startEdit}
                >
                  {copy.editProfile}
                </Button>
              </div>

              {profile.skills && profile.skills.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-subtle">
                    {copy.skills}
                  </p>
                  {profile.skills.map((skill) => (
                    <details
                      key={skill.name}
                      className="rounded-lg border border-line-soft p-2 text-xs"
                    >
                      <summary className="cursor-pointer font-medium">
                        {skill.name}
                      </summary>
                      <p className="mt-2 text-subtle">{skill.description}</p>
                      <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-subtle">
                        {skill.body}
                      </p>
                    </details>
                  ))}
                </div>
              )}

              {template && (
                <div className="text-xs">
                  <h3 className="font-medium text-ink">{copy.welcome}</h3>
                  <p className="mt-1 whitespace-pre-wrap text-subtle">
                    {template.welcomeMessage}
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-3 rounded-lg border border-line-soft bg-inset p-3 text-xs">
              <fieldset className="border-0 p-0">
                <legend className="mb-1.5 font-semibold text-ink">
                  {copy.shape}
                </legend>
                <div className="grid grid-cols-4 gap-1.5">
                  {agentAvatarSchema.options.map((key) => (
                    <label
                      key={key}
                      className={cn(
                        "flex cursor-pointer flex-col items-center gap-1 rounded-lg border p-1.5",
                        shape === key
                          ? "border-primary bg-mint/60"
                          : "border-line-soft bg-surface",
                      )}
                    >
                      <input
                        type="radio"
                        name="drawer-bot-shape"
                        value={key}
                        checked={shape === key}
                        onChange={() => setShape(key)}
                        className="sr-only"
                      />
                      <Avatar
                        name={profile.name}
                        shape={key}
                        color={color ?? "clay"}
                        isAgent={false}
                        size="xs"
                      />
                      <span>{copy.shapes[key]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="border-0 p-0">
                <legend className="mb-1.5 font-semibold text-ink">
                  {copy.color}
                </legend>
                <div className="grid grid-cols-5 gap-1.5">
                  {agentColorSchema.options.map((key) => (
                    <label
                      key={key}
                      className={cn(
                        "flex cursor-pointer flex-col items-center gap-1 rounded-lg border p-1.5",
                        color === key
                          ? "border-primary bg-mint/60"
                          : "border-line-soft bg-surface",
                      )}
                    >
                      <input
                        type="radio"
                        name="drawer-bot-color"
                        value={key}
                        checked={color === key}
                        onChange={() => setColor(key)}
                        className="sr-only"
                      />
                      <span
                        className="size-5 rounded-full border border-black/10"
                        style={{
                          background: agentPalette[key][0],
                          borderColor: agentPalette[key][1],
                        }}
                      />
                      <span>{copy.colors[key]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <p className="font-semibold text-ink">{copy.customAvatar}</p>
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label={copy.avatarFileInputLabel}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={onPickFile}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="rounded-lg"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {copy.customAvatar}
                  </Button>
                  {avatarFile && (
                    <span className="text-subtle">{avatarFile.name}</span>
                  )}
                </div>
                {(profile.avatarAttachmentId || avatarFile) && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="self-start rounded-lg"
                    onClick={() => {
                      setAvatarRemoved(true)
                      setAvatarFile(undefined)
                    }}
                  >
                    {copy.removeAvatar}
                  </Button>
                )}
              </div>

              <label className="flex flex-col gap-1 font-semibold text-ink">
                {copy.description}
                <textarea
                  aria-label={copy.description}
                  rows={2}
                  maxLength={120}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="rounded-lg border border-input bg-surface p-2 font-normal text-ink outline-none focus:border-primary"
                />
              </label>

              <div className="flex flex-col gap-2">
                <p className="font-semibold text-ink">{copy.skills}</p>
                <p className="text-subtle">{copy.skillHint}</p>
                {skillsDraft.map((skill) => (
                  <div
                    key={skill.slot}
                    className="flex items-center justify-between gap-2 rounded border border-line-soft bg-surface px-2 py-1"
                  >
                    <span className="truncate">{skill.name}</span>
                    <button
                      type="button"
                      aria-label={`${copy.removeSkill} ${skill.name}`}
                      className="text-destructive hover:underline"
                      onClick={() =>
                        setSkillsDraft((list) =>
                          list.filter((entry) => entry.slot !== skill.slot),
                        )
                      }
                    >
                      {copy.removeSkill}
                    </button>
                  </div>
                ))}
                {skillsDraft.length < 3 && (
                  <div className="flex flex-col gap-1.5 rounded border border-line-soft bg-surface p-2">
                    <input
                      type="text"
                      aria-label={copy.skillName}
                      placeholder={copy.skillName}
                      maxLength={40}
                      value={skillName}
                      onChange={(event) => setSkillName(event.target.value)}
                      className="h-8 rounded border border-input bg-surface px-2 text-xs"
                    />
                    <input
                      type="text"
                      aria-label={copy.skillSummary}
                      placeholder={copy.skillSummary}
                      maxLength={300}
                      value={skillSummary}
                      onChange={(event) => setSkillSummary(event.target.value)}
                      className="h-8 rounded border border-input bg-surface px-2 text-xs"
                    />
                    <textarea
                      aria-label={copy.skillBody}
                      placeholder={copy.skillBody}
                      rows={2}
                      maxLength={2000}
                      value={skillBody}
                      onChange={(event) => setSkillBody(event.target.value)}
                      className="rounded border border-input bg-surface p-2 text-xs"
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="self-end rounded-lg"
                      disabled={!skillName.trim() || !skillBody.trim()}
                      onClick={addSkillToDraft}
                    >
                      {copy.addSkill}
                    </Button>
                  </div>
                )}
              </div>

              {profileMsg && (
                <p role="alert" className="text-destructive">
                  {profileMsg}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="rounded-lg"
                  disabled={busy}
                  onClick={() => void saveProfileEdits()}
                >
                  {copy.saveProfile}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="rounded-lg"
                  disabled={busy}
                  onClick={() => setEditing(false)}
                >
                  {copy.cancelEdit}
                </Button>
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft p-3">
            <div className="flex flex-col gap-1">
              <span className="font-medium text-ink">{copy.toolTextStats}</span>
              <span className="text-xs text-subtle">
                {profile.textStats ? copy.toolEnabled : copy.toolDisabled}
              </span>
            </div>
            <Button
              type="button"
              size="xs"
              variant={profile.textStats ? "ghost" : "outline"}
              className="rounded-lg"
              disabled={toolBusy}
              onClick={() => void changeToolGrant(!profile.textStats)}
            >
              {profile.textStats ? copy.cancelTool : copy.confirmTool}
            </Button>
          </div>
          {toolMsg && (
            <p
              role="status"
              className={cn(
                "text-xs",
                toolMsg === copy.toolSaved
                  ? "text-brand-text"
                  : "text-destructive",
              )}
            >
              {toolMsg}
            </p>
          )}
          <p className="text-xs text-subtle">{copy.toolConfirmation}</p>
          <p className="text-xs text-subtle">
            {fill(copy.context, {
              bytes: directory.data?.contextBytes ?? 8000,
            })}
          </p>
          <p className="text-xs text-subtle">{copy.groupData}</p>
        </section>
      )}
    </div>
  )
}
