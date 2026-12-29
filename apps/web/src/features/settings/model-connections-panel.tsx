"use client"

import type {
  ApiProtocol,
  ModelConnectionDto,
  ModelConnectionProvider,
} from "@flockai/protocol"
import {
  createModelConnection,
  deleteModelConnection,
  ImRequestError,
  listModelConnections,
  testModelConnection,
  updateModelConnection,
} from "@flockai/sdk"
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { Button } from "@/components/ui/button"
import { fill, modelConnectionErrorMessage, zhCN } from "@/lib/i18n/zh-cn"
import { directoryKey } from "@/features/im/agent-panel"

const modelConnectionsKey = ["model-connections"] as const

function protocolLabelMap(): Record<ApiProtocol, string> {
  return {
    "openai-responses": zhCN.models.protocolResponses,
    "openai-chat": zhCN.models.protocolChat,
    "anthropic-messages": zhCN.models.protocolAnthropic,
  }
}

function providerLabelMap(): Record<ModelConnectionProvider, string> {
  return {
    openai: zhCN.models.providerOpenai,
    anthropic: zhCN.models.providerAnthropic,
    "openai-compatible": zhCN.models.providerCompatible,
  }
}

function protocolsForProvider(
  provider: ModelConnectionProvider,
): ApiProtocol[] {
  return provider === "anthropic"
    ? ["anthropic-messages"]
    : ["openai-responses", "openai-chat"]
}

function defaultBaseUrl(
  provider: ModelConnectionProvider,
  protocol: ApiProtocol,
): string {
  if (protocol === "anthropic-messages") return "https://api.anthropic.com/v1"
  if (provider === "openai") return "https://api.openai.com/v1"
  return ""
}

export function protocolRequestPath(protocol: ApiProtocol): string {
  switch (protocol) {
    case "openai-responses":
      return "/responses"
    case "openai-chat":
      return "/chat/completions"
    case "anthropic-messages":
      return "/messages"
  }
}

function ModelConnectionsInner() {
  const cache = useQueryClient()
  const list = useQuery({
    queryKey: modelConnectionsKey,
    queryFn: ({ signal }) => listModelConnections(signal),
  })

  const [editingId, setEditingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [provider, setProvider] = useState<ModelConnectionProvider>("openai")
  const [apiProtocol, setApiProtocol] =
    useState<ApiProtocol>("openai-responses")
  const [label, setLabel] = useState("")
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1")
  const [apiKey, setApiKey] = useState("")
  const [defaultModel, setDefaultModel] = useState("")

  const [busy, setBusy] = useState<"test" | "save" | "item" | null>(null)
  const [formError, setFormError] = useState("")
  const [testedModels, setTestedModels] = useState<string[]>([])
  const [panelStatus, setPanelStatus] = useState("")
  const [panelError, setPanelError] = useState("")
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>()
  const [rowBusyId, setRowBusyId] = useState<string>()

  const items = list.data?.items ?? []
  const trimmedBase = baseUrl.trim().replace(/\/+$/, "")
  const previewUrl = trimmedBase
    ? `${trimmedBase}${protocolRequestPath(apiProtocol)}`
    : ""

  function resetMessages() {
    setFormError("")
    setPanelStatus("")
    setPanelError("")
  }

  function openNew() {
    resetMessages()
    setEditingId(null)
    setProvider("openai")
    setApiProtocol("openai-responses")
    setLabel("")
    setBaseUrl(defaultBaseUrl("openai", "openai-responses"))
    setApiKey("")
    setDefaultModel("")
    setConfirmDeleteId(undefined)
    setTestedModels([])
    setFormOpen(true)
  }

  function openEdit(item: ModelConnectionDto) {
    resetMessages()
    setEditingId(item.id)
    setProvider(item.provider)
    setApiProtocol(item.apiProtocol)
    setLabel(item.label)
    setBaseUrl(item.baseUrl)
    setApiKey("")
    setDefaultModel(item.defaultModel)
    setConfirmDeleteId(undefined)
    setTestedModels([])
    setFormOpen(true)
  }

  function changeProvider(next: ModelConnectionProvider) {
    setProvider(next)
    const nextProtocol: ApiProtocol =
      next === "anthropic"
        ? "anthropic-messages"
        : next === "openai-compatible"
          ? "openai-chat"
          : "openai-responses"
    setApiProtocol(nextProtocol)
    setBaseUrl(defaultBaseUrl(next, nextProtocol))
  }

  function changeProtocol(next: ApiProtocol) {
    setApiProtocol(next)
    const defaultUrl = defaultBaseUrl(provider, next)
    if (
      defaultUrl &&
      (baseUrl === "" ||
        baseUrl === "https://api.openai.com/v1" ||
        baseUrl === "https://api.anthropic.com/v1")
    )
      setBaseUrl(defaultUrl)
  }

  async function refreshAll() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: modelConnectionsKey }),
      cache.invalidateQueries({ queryKey: directoryKey }),
    ])
  }

  function errorText(error: unknown): string {
    if (error instanceof ImRequestError)
      return modelConnectionErrorMessage(error.code)
    return modelConnectionErrorMessage("MODEL_ENDPOINT_UNREACHABLE")
  }

  async function runTest(): Promise<string[] | null> {
    setFormError("")
    if (!baseUrl.trim() || !defaultModel.trim()) {
      setFormError(modelConnectionErrorMessage("INVALID_INPUT"))
      return null
    }
    if (!apiKey.trim() && !editingId) {
      setFormError(zhCN.models.keyRequired)
      return null
    }
    setBusy("test")
    try {
      const result = await testModelConnection({
        provider,
        apiProtocol,
        baseUrl: baseUrl.trim(),
        defaultModel: defaultModel.trim(),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(editingId ? { connectionId: editingId } : {}),
      })
      setTestedModels(result.models)
      return result.models
    } catch (error) {
      setFormError(errorText(error))
      return null
    } finally {
      setBusy(null)
    }
  }

  async function handleTestClick() {
    if (busy) return
    const ok = await runTest()
    if (ok !== null) setFormError("")
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const passed = await runTest()
    if (passed === null) return
    setBusy("save")
    setFormError("")
    try {
      if (editingId) {
        await updateModelConnection(editingId, {
          label: label.trim(),
          apiProtocol,
          baseUrl: baseUrl.trim(),
          defaultModel: defaultModel.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        })
      } else {
        await createModelConnection({
          provider,
          apiProtocol,
          label: label.trim(),
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          defaultModel: defaultModel.trim(),
        })
      }
      await refreshAll()
      setPanelStatus(editingId ? zhCN.models.updated : zhCN.models.saved)
      setFormOpen(false)
      setEditingId(null)
      setApiKey("")
    } catch (error) {
      setFormError(errorText(error))
    } finally {
      setBusy(null)
    }
  }

  async function toggleEnabled(item: ModelConnectionDto) {
    if (rowBusyId) return
    resetMessages()
    setRowBusyId(item.id)
    try {
      await updateModelConnection(item.id, { enabled: !item.enabled })
      await refreshAll()
    } catch (error) {
      setPanelError(errorText(error))
    } finally {
      setRowBusyId(undefined)
    }
  }

  async function confirmRemove(id: string) {
    if (rowBusyId) return
    resetMessages()
    setRowBusyId(id)
    try {
      await deleteModelConnection(id)
      await refreshAll()
      setConfirmDeleteId(undefined)
      setPanelStatus(zhCN.models.deleted)
    } catch (error) {
      setPanelError(errorText(error))
      setConfirmDeleteId(undefined)
    } finally {
      setRowBusyId(undefined)
    }
  }

  const allowedProtocols = protocolsForProvider(provider)

  return (
    <section className="flex flex-col gap-5 rounded-xl border border-line-soft p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-lg">
          <h2 className="text-base font-bold text-ink">{zhCN.models.title}</h2>
          <p className="mt-1 text-sm text-subtle">{zhCN.models.subtitle}</p>
        </div>
        {!formOpen && (
          <Button
            type="button"
            size="sm"
            className="rounded-lg"
            onClick={openNew}
          >
            {zhCN.models.add}
          </Button>
        )}
      </div>

      {panelStatus && (
        <p role="status" className="text-xs font-medium text-brand-text">
          {panelStatus}
        </p>
      )}
      {panelError && (
        <p role="alert" className="text-xs text-destructive">
          {panelError}
        </p>
      )}

      {formOpen && (
        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-4 rounded-xl border border-line bg-inset p-4"
        >
          <p className="text-sm font-semibold text-ink">
            {editingId ? zhCN.models.edit : zhCN.models.add}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              {zhCN.models.providerLabel}
              <select
                aria-label={zhCN.models.providerLabel}
                value={provider}
                onChange={(event) =>
                  changeProvider(event.target.value as ModelConnectionProvider)
                }
                className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
              >
                {(
                  Object.keys(providerLabelMap()) as ModelConnectionProvider[]
                ).map((key) => (
                  <option key={key} value={key}>
                    {providerLabelMap()[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
              {zhCN.models.protocolLabel}
              <select
                aria-label={zhCN.models.protocolLabel}
                value={apiProtocol}
                onChange={(event) =>
                  changeProtocol(event.target.value as ApiProtocol)
                }
                className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
              >
                {allowedProtocols.map((key) => (
                  <option key={key} value={key}>
                    {protocolLabelMap()[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            {zhCN.models.labelLabel}
            <input
              type="text"
              aria-label={zhCN.models.labelLabel}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={zhCN.models.labelPlaceholder}
              required
              maxLength={60}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="model-connection-base-url"
              className="text-sm font-medium text-ink"
            >
              {zhCN.models.baseUrlLabel}
            </label>
            <input
              id="model-connection-base-url"
              type="text"
              aria-label={zhCN.models.baseUrlLabel}
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://"
              required
              maxLength={300}
              className="h-10 rounded-lg border border-input bg-surface px-3 font-mono text-xs text-ink outline-none focus:border-primary"
            />
            <p className="text-xs text-subtle">{zhCN.models.baseUrlHint}</p>
            {previewUrl && (
              <p className="text-xs text-subtle">
                {zhCN.models.fullUrlPreview}：
                <code className="break-all text-ink">{previewUrl}</code>
              </p>
            )}
          </div>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            {zhCN.models.keyLabel}
            <input
              type="password"
              aria-label={zhCN.models.keyLabel}
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={
                editingId
                  ? zhCN.models.keyEditPlaceholder
                  : zhCN.models.keyPlaceholder
              }
              required={!editingId}
              maxLength={512}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            {zhCN.models.modelFieldLabel}
            <input
              type="text"
              aria-label={zhCN.models.modelFieldLabel}
              value={defaultModel}
              onChange={(event) => setDefaultModel(event.target.value)}
              placeholder={zhCN.models.modelPlaceholder}
              list="model-connection-tested-models"
              required
              maxLength={120}
              className="h-10 rounded-lg border border-input bg-surface px-3 text-sm text-ink outline-none focus:border-primary"
            />
            <datalist id="model-connection-tested-models">
              {testedModels.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
            {testedModels.length > 0 &&
              defaultModel.trim() &&
              !testedModels.includes(defaultModel.trim()) && (
                <p className="text-xs text-subtle">
                  {zhCN.models.modelNotInListHint}
                </p>
              )}
          </label>

          {formError && (
            <p role="alert" className="text-xs text-destructive">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="submit"
              size="sm"
              className="rounded-lg"
              disabled={busy !== null}
            >
              {busy === "save"
                ? zhCN.models.saving
                : busy === "test"
                  ? zhCN.models.testing
                  : editingId
                    ? zhCN.models.saveChanges
                    : zhCN.models.testAndSave}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="rounded-lg"
              disabled={busy !== null}
              onClick={() => void handleTestClick()}
            >
              {busy === "test" ? zhCN.models.testing : zhCN.models.test}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="rounded-lg"
              disabled={busy !== null}
              onClick={() => {
                setFormOpen(false)
                setEditingId(null)
                setApiKey("")
                setFormError("")
              }}
            >
              {zhCN.common.cancel}
            </Button>
          </div>
        </form>
      )}

      {list.isPending && (
        <p className="text-sm text-subtle">{zhCN.common.loading}</p>
      )}
      {list.isError && (
        <p role="alert" className="text-sm text-destructive">
          {zhCN.models.errorGeneric}
        </p>
      )}
      {list.isSuccess && !items.length && !formOpen && (
        <div className="rounded-xl border border-dashed border-line bg-inset p-5 text-sm text-subtle">
          {zhCN.models.empty}
        </div>
      )}

      {!!items.length && (
        <ul aria-label={zhCN.models.title} className="flex flex-col gap-3">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-3 rounded-xl border border-line-soft bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                  <span className="wrap-anywhere">{item.label}</span>
                  <span className="rounded bg-mint px-1.5 py-0.5 text-[11px] font-medium text-brand-text">
                    {protocolLabelMap()[item.apiProtocol]}
                  </span>
                  <span className="text-xs font-normal text-subtle">
                    {item.enabled
                      ? zhCN.models.statusEnabled
                      : zhCN.models.statusDisabled}
                  </span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    aria-label={fill(zhCN.models.testItem, {
                      name: item.label,
                    })}
                    disabled={rowBusyId === item.id}
                    onClick={async () => {
                      if (rowBusyId) return
                      resetMessages()
                      setRowBusyId(item.id)
                      try {
                        await testModelConnection({
                          provider: item.provider,
                          apiProtocol: item.apiProtocol,
                          baseUrl: item.baseUrl,
                          defaultModel: item.defaultModel,
                          connectionId: item.id,
                        })
                        setPanelStatus(zhCN.models.testPassed)
                      } catch (error) {
                        setPanelError(errorText(error))
                      } finally {
                        setRowBusyId(undefined)
                      }
                    }}
                  >
                    {zhCN.models.test}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    disabled={rowBusyId === item.id}
                    onClick={() => void toggleEnabled(item)}
                  >
                    {item.enabled ? zhCN.models.disable : zhCN.models.enable}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    aria-label={fill(zhCN.models.editConnectionFor, {
                      name: item.label,
                    })}
                    onClick={() => openEdit(item)}
                  >
                    {zhCN.common.edit}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg text-destructive"
                    onClick={() => {
                      setPanelError("")
                      setConfirmDeleteId(
                        confirmDeleteId === item.id ? undefined : item.id,
                      )
                    }}
                  >
                    {zhCN.models.delete}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-subtle">
                <span className="break-all">{item.baseUrl}</span>
                <span className="font-mono">{item.defaultModel}</span>
                <span>
                  {zhCN.models.keyMaskedPrefix}：••••{item.keyLast4}
                </span>
              </div>

              {confirmDeleteId === item.id && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-fill-soft p-2.5 text-xs text-ink">
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="rounded-lg"
                    disabled={rowBusyId === item.id}
                    onClick={() => void confirmRemove(item.id)}
                  >
                    {zhCN.models.deleteConfirm}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="rounded-lg"
                    onClick={() => setConfirmDeleteId(undefined)}
                  >
                    {zhCN.models.deleteCancel}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function ModelConnectionsPanel() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, refetchOnWindowFocus: false },
        },
      }),
  )
  return (
    <QueryClientProvider client={client}>
      <ModelConnectionsInner />
    </QueryClientProvider>
  )
}
