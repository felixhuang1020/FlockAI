"use client"

import type { GroupSharedKind } from "@flockai/protocol"
import { attachmentDownloadUrl, groupShared } from "@flockai/sdk"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { IconDownload, IconFile, IconLink } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { fill, zhCN } from "@/lib/i18n/zh-cn"
import { cn } from "@/lib/utils"
import { formatFileSize } from "./attachment-gallery"
import { timeLabel } from "./message-utils"
import { type LightboxImage, ImageLightbox } from "./image-lightbox"

export function GroupMediaPanel({
  conversationId,
}: {
  conversationId: string
}) {
  const [kind, setKind] = useState<GroupSharedKind>("image")
  const subTabs: { kind: GroupSharedKind; label: string }[] = [
    { kind: "image", label: zhCN.groupMedia.image },
    { kind: "file", label: zhCN.groupMedia.file },
    { kind: "link", label: zhCN.groupMedia.link },
  ]
  const [lightboxId, setLightboxId] = useState<string | null>(null)

  const shared = useInfiniteQuery({
    queryKey: ["im", "group-shared", conversationId, kind] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      groupShared(
        conversationId,
        { kind, limit: 20, ...(pageParam ? { cursor: pageParam } : {}) },
        signal,
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })

  const items = useMemo(
    () => shared.data?.pages.flatMap((page) => page.items) ?? [],
    [shared.data],
  )
  const imageItems = useMemo(
    () => items.filter((item) => item.kind === "image"),
    [items],
  )
  const lightboxImages: LightboxImage[] = useMemo(
    () =>
      imageItems.map((item) => ({
        id: item.attachmentId,
        fileName: item.fileName,
      })),
    [imageItems],
  )

  const emptyText =
    kind === "image"
      ? zhCN.groupMedia.imageEmpty
      : kind === "file"
        ? zhCN.groupMedia.fileEmpty
        : zhCN.groupMedia.linkEmpty

  return (
    <div className="flex flex-col gap-3">
      <fieldset
        aria-label={zhCN.groupMedia.tabsLabel}
        className="m-0 grid grid-cols-3 gap-1 rounded-lg border-0 bg-inset p-1"
      >
        {subTabs.map((tab) => (
          <button
            key={tab.kind}
            type="button"
            aria-pressed={kind === tab.kind}
            onClick={() => setKind(tab.kind)}
            className={cn(
              "motion-press rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
              kind === tab.kind
                ? "bg-surface text-brand-text shadow-sm"
                : "text-subtle hover:text-ink",
            )}
          >
            {tab.label}
          </button>
        ))}
      </fieldset>

      {shared.isPending && (
        <div className="flex flex-col gap-2" aria-hidden="true">
          {[0, 1, 2].map((n) => (
            <div key={n} className="h-14 animate-pulse rounded-lg bg-inset" />
          ))}
        </div>
      )}

      {shared.isError && (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p className="text-xs text-destructive">
            {zhCN.groupMedia.loadFailed}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-lg"
            onClick={() => void shared.refetch()}
          >
            {zhCN.groupMedia.retry}
          </Button>
        </div>
      )}

      {shared.isSuccess && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-10 text-center">
          <span className="grid size-11 place-items-center rounded-full bg-mint text-brand-text">
            {kind === "link" ? (
              <IconLink className="size-5" />
            ) : (
              <IconFile className="size-5" />
            )}
          </span>
          <p className="text-xs text-subtle">{emptyText}</p>
        </div>
      )}

      {kind === "image" && imageItems.length > 0 && (
        <div className="grid grid-cols-3 gap-1.5">
          {imageItems.map((item) => (
            <button
              key={item.attachmentId}
              type="button"
              aria-label={fill(zhCN.groupMedia.openImage, {
                name: item.fileName,
              })}
              title={item.fileName}
              onClick={() => setLightboxId(item.attachmentId)}
              className="motion-press group overflow-hidden rounded-lg bg-inset"
            >
              {/* biome-ignore lint/performance/noImgElement: Session-authorized private attachment download URL. */}
              <img
                src={attachmentDownloadUrl(item.attachmentId)}
                alt=""
                loading="lazy"
                className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            </button>
          ))}
        </div>
      )}

      {kind === "file" && items.some((i) => i.kind === "file") && (
        <ul className="flex flex-col gap-1.5">
          {items.map((item) =>
            item.kind === "file" ? (
              <li key={item.attachmentId}>
                <a
                  href={attachmentDownloadUrl(item.attachmentId, true)}
                  aria-label={fill(zhCN.groupMedia.downloadFile, {
                    name: item.fileName,
                  })}
                  className="motion-press flex items-center gap-2.5 rounded-lg border border-line-soft bg-surface p-2.5 text-left hover:bg-inset"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-mint text-brand-text">
                    <IconFile className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-xs font-medium text-ink">
                      {item.fileName}
                    </span>
                    <span className="truncate text-[11px] text-subtle">
                      {formatFileSize(item.sizeBytes)} · {item.senderName ?? ""}{" "}
                      · {timeLabel(item.createdAt)}
                    </span>
                  </span>
                  <IconDownload className="size-4 shrink-0 text-subtle" />
                </a>
              </li>
            ) : null,
          )}
        </ul>
      )}

      {kind === "link" && items.some((i) => i.kind === "link") && (
        <div className="flex flex-col gap-2">
          <ul className="flex flex-col gap-1.5">
            {items.map((item) =>
              item.kind === "link" ? (
                <li
                  key={`${item.messageId}-${item.url}`}
                  className="rounded-lg border border-line-soft bg-surface p-2.5"
                >
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={fill(zhCN.groupMedia.openLink, {
                      host: item.host,
                    })}
                    className="flex items-start gap-2.5 text-left hover:text-brand-text"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mint text-xs font-semibold text-brand-text">
                      {Array.from(item.host)[0]?.toUpperCase() ?? (
                        <IconLink className="size-4" />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-xs font-medium text-ink">
                        {item.url}
                      </span>
                      <span className="w-fit rounded bg-inset px-1.5 py-0.5 text-[11px] text-subtle">
                        {item.host}
                      </span>
                      <span className="line-clamp-2 text-[11px] leading-relaxed text-subtle">
                        {item.excerpt}
                      </span>
                      <span className="text-[11px] text-subtle">
                        {item.senderName ?? ""} · {timeLabel(item.createdAt)}
                      </span>
                    </span>
                  </a>
                </li>
              ) : null,
            )}
          </ul>
          <p className="px-1 text-[11px] leading-relaxed text-subtle">
            {zhCN.groupMedia.linkPolicyNote}
          </p>
        </div>
      )}

      {shared.hasNextPage && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="self-center rounded-lg"
          disabled={shared.isFetchingNextPage}
          onClick={() => void shared.fetchNextPage()}
        >
          {shared.isFetchingNextPage
            ? zhCN.groupMedia.loadingMore
            : zhCN.groupMedia.loadMore}
        </Button>
      )}

      <ImageLightbox
        images={lightboxImages}
        activeId={lightboxId}
        onClose={() => setLightboxId(null)}
        onSelect={setLightboxId}
      />
    </div>
  )
}
