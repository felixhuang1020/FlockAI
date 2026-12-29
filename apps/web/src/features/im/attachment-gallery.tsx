"use client"

import type { AttachmentInfo } from "@flockai/protocol"
import { attachmentDownloadUrl } from "@flockai/sdk"
import { IconDownload, IconFile } from "@/components/icons"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"

export function formatFileSize(sizeBytes: number) {
  if (sizeBytes < 1024) return `${sizeBytes} B`
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`
  return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`
}

export function AttachmentGallery({
  attachments,
  onOpenImage,
}: {
  attachments: AttachmentInfo[]
  mine: boolean
  onOpenImage?: (id: string) => void
}) {
  const images = attachments.filter((item) => item.kind === "image")
  const files = attachments.filter((item) => item.kind === "file")
  return (
    <div className="flex flex-col gap-2">
      {images.length > 0 && (
        <div
          className={cn(
            "grid gap-1.5",
            images.length > 1 ? "grid-cols-2" : "w-full grid-cols-1",
          )}
        >
          {images.map((item) => (
            <div
              key={item.id}
              className="group relative overflow-hidden rounded-lg bg-fill-soft"
            >
              <button
                type="button"
                aria-label={fill(zhCN.message.imageViewOriginal, {
                  name: item.fileName,
                })}
                onClick={() => onOpenImage?.(item.id)}
                className="block w-full cursor-zoom-in"
              >
                {/* biome-ignore lint/performance/noImgElement: Private session-authorized downloads cannot use the public image optimizer. */}
                <img
                  src={attachmentDownloadUrl(item.id)}
                  alt={item.fileName}
                  loading="lazy"
                  className="max-h-60 min-h-28 w-full object-cover"
                />
              </button>
              <a
                href={attachmentDownloadUrl(item.id, true)}
                download={item.fileName}
                aria-label={fill(zhCN.message.downloadFileLabel, {
                  name: item.fileName,
                })}
                title={zhCN.message.lightboxDownload}
                className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-black/55 text-white opacity-90 transition-opacity hover:bg-black/75 focus-visible:opacity-100"
              >
                <IconDownload className="size-4" />
              </a>
            </div>
          ))}
        </div>
      )}
      {files.map((item) => (
        <a
          key={item.id}
          href={attachmentDownloadUrl(item.id, true)}
          download={item.fileName}
          className="flex w-full min-w-0 items-center gap-3 rounded-lg border border-line-soft bg-inset px-3 py-2.5 text-left transition-colors hover:bg-mint/70"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint-soft text-brand-text">
            <IconFile className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">
              {item.fileName}
            </span>
            <span className="block text-xs text-subtle">
              {formatFileSize(item.sizeBytes)}
            </span>
          </span>
          <IconDownload className="size-4 shrink-0 text-subtle" />
        </a>
      ))}
    </div>
  )
}
