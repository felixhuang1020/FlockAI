"use client"

import { attachmentDownloadUrl } from "@flockai/sdk"
import { useEffect, useRef } from "react"
import {
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconX,
} from "@/components/icons"
import { zhCN } from "@/lib/i18n/zh-cn"

export type LightboxImage = { id: string; fileName: string }

export function ImageLightbox({
  images,
  activeId,
  onClose,
  onSelect,
}: {
  images: LightboxImage[]
  activeId: string | null
  onClose: () => void
  onSelect: (id: string) => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const index = images.findIndex((item) => item.id === activeId)
  const current = index >= 0 ? images[index] : undefined

  useEffect(() => {
    if (!current) return
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
      } else if (event.key === "ArrowLeft" && images.length > 1) {
        event.preventDefault()
        const next = images[(index - 1 + images.length) % images.length]
        if (next) onSelect(next.id)
      } else if (event.key === "ArrowRight" && images.length > 1) {
        event.preventDefault()
        const next = images[(index + 1) % images.length]
        if (next) onSelect(next.id)
      }
    }
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("keydown", onKey)
      previousFocus?.focus()
    }
  }, [current, images, index, onClose, onSelect])

  if (!current) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={zhCN.message.lightboxLabel}
      className="liquid-scrim fixed inset-0 z-50 flex flex-col bg-black/85"
    >
      <button
        type="button"
        aria-label={zhCN.common.close}
        onClick={onClose}
        className="absolute inset-0 size-full cursor-zoom-out"
      />
      <div className="relative z-10 flex items-center justify-between px-4 py-3 text-sm text-white">
        <span className="min-w-0 truncate font-medium">
          {current.fileName}
          {images.length > 1 && (
            <span className="ml-2 text-white/70">
              {index + 1} / {images.length}
            </span>
          )}
        </span>
        <div className="flex items-center gap-2">
          <a
            href={attachmentDownloadUrl(current.id, true)}
            download={current.fileName}
            aria-label={zhCN.message.lightboxDownload}
            title={zhCN.message.lightboxDownload}
            className="grid size-9 place-items-center rounded-lg bg-white/10 text-white motion-press hover:bg-white/20"
          >
            <IconDownload className="size-5" />
          </a>
          <button
            ref={closeRef}
            type="button"
            aria-label={zhCN.message.lightboxClose}
            title={zhCN.message.lightboxClose}
            onClick={onClose}
            className="grid size-9 place-items-center rounded-lg bg-white/10 text-white motion-press hover:bg-white/20"
          >
            <IconX className="size-5" />
          </button>
        </div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-4 pb-6">
        {images.length > 1 && (
          <button
            type="button"
            aria-label={zhCN.message.lightboxPrev}
            title={zhCN.message.lightboxPrev}
            onClick={() => {
              const prev = images[(index - 1 + images.length) % images.length]
              if (prev) onSelect(prev.id)
            }}
            className="absolute left-4 z-20 grid size-10 place-items-center rounded-full bg-white/15 text-white motion-press hover:bg-white/25"
          >
            <IconChevronLeft className="size-6" />
          </button>
        )}
        {/* biome-ignore lint/performance/noImgElement: Lightbox previews a session-authorized private image URL. */}
        <img
          key={current.id}
          src={attachmentDownloadUrl(current.id)}
          alt={current.fileName}
          className="lightbox-image pointer-events-auto max-h-full max-w-full rounded-lg object-contain shadow-2xl"
        />
        {images.length > 1 && (
          <button
            type="button"
            aria-label={zhCN.message.lightboxNext}
            title={zhCN.message.lightboxNext}
            onClick={() => {
              const next = images[(index + 1) % images.length]
              if (next) onSelect(next.id)
            }}
            className="absolute right-4 z-20 grid size-10 place-items-center rounded-full bg-white/15 text-white motion-press hover:bg-white/25"
          >
            <IconChevronRight className="size-6" />
          </button>
        )}
      </div>
    </div>
  )
}
