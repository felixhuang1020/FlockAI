import type { AgentAvatar, AgentColor } from "@flockai/protocol"
import { IconBot, IconUsers } from "@/components/icons"
import { avatarToneFor } from "@/features/im/message-utils"
import { cn } from "@/lib/utils"
import { AgentGlyph } from "./agent-avatar"

export function Avatar({
  name,
  image,
  shape,
  color,
  isAgent = false,
  size = "md",
  badge = true,
  className,
}: {
  name: string
  image?: string | null
  shape?: AgentAvatar | undefined
  color?: AgentColor | undefined
  isAgent?: boolean
  size?: "xs" | "sm" | "md" | "lg"
  badge?: boolean
  className?: string
}) {
  const sizeClass = {
    xs: "size-7 text-xs",
    sm: "size-9 text-sm",
    md: "size-11 text-base",
    lg: "size-16 text-2xl",
  }[size]
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative inline-grid shrink-0 place-items-center rounded-full font-semibold select-none",
        sizeClass,
        !image && avatarToneFor(name || "·"),
        className,
      )}
    >
      {image ? (
        /* biome-ignore lint/performance/noImgElement: Private session-authorized avatar download URL. */
        <img
          src={image}
          alt=""
          loading="lazy"
          className="size-full rounded-full object-cover"
        />
      ) : shape ? (
        <AgentGlyph shape={shape} {...(color ? { color } : {})} />
      ) : (
        (Array.from(name.trim())[0] ?? "·")
      )}
      {isAgent && badge && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-4.5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-surface">
          <IconBot className="size-2.5" />
        </span>
      )}
    </span>
  )
}

export function GroupAvatar({
  names = [],
  image,
  size = "md",
  className,
}: {
  names?: string[]
  image?: string | null
  size?: "sm" | "md" | "lg"
  className?: string
}) {
  const boxSize =
    size === "sm" ? "size-9" : size === "lg" ? "size-16" : "size-11"
  if (image) {
    return (
      // biome-ignore lint/performance/noImgElement: Private session-authorized group avatar URL.
      <img
        src={image}
        alt=""
        aria-hidden="true"
        loading="lazy"
        className={cn("shrink-0 rounded-full object-cover", boxSize, className)}
      />
    )
  }
  const unique = [...new Set(names.filter(Boolean))].slice(0, 4)
  if (!unique.length) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-grid shrink-0 place-items-center rounded-full bg-mint text-brand-text select-none",
          boxSize,
          className,
        )}
      >
        <IconUsers className={size === "lg" ? "size-7" : "size-5"} />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 grid-cols-2 place-items-center gap-0.5 overflow-hidden rounded-full border border-line-soft bg-fill-soft p-1 select-none",
        boxSize,
        unique.length === 1 && "grid-cols-1",
        className,
      )}
    >
      {unique.map((name) => (
        <span
          key={name}
          className={cn(
            "grid aspect-square size-full place-items-center rounded-full text-[9px] font-semibold leading-none",
            avatarToneFor(name),
            unique.length === 1 && "text-sm",
          )}
        >
          {Array.from(name.trim())[0] ?? "·"}
        </span>
      ))}
    </span>
  )
}
