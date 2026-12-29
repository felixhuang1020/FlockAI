import type { SVGProps } from "react"

type IconProps = SVGProps<SVGSVGElement>

function Base({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  )
}

export function FlockLogo(props: IconProps) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <circle cx="16" cy="16" r="15.5" fill="#00a884" />
      <path
        d="M11.5 7.5h9A4.5 4.5 0 0 1 25 12v3.5a4.5 4.5 0 0 1-4.5 4.5H15l-4.6 3.8a.6.6 0 0 1-.98-.47V20A4.5 4.5 0 0 1 7 15.5V12a4.5 4.5 0 0 1 4.5-4.5Z"
        fill="#ffffff"
      />
      <path
        d="M10.5 14.6c1.7-1.9 3.3-1.9 4.9 0 1.6-1.9 3.2-1.9 4.9 0"
        stroke="#00a884"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function IconChat(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3.8c-4.8 0-8.5 3.1-8.5 7s3.7 7 8.5 7c.9 0 1.8-.1 2.6-.3l3.9 2.4c.5.3 1.1-.1 1-.7l-.5-3c1.5-1.4 2.5-3.2 2.5-5.4 0-3.9-3.7-7-8.5-7Z" />
    </Base>
  )
}

export function IconUsers(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </Base>
  )
}

export function IconUser(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </Base>
  )
}

export function IconUserPlus(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M15 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="8" cy="7" r="4" />
      <path d="M19 8v6M16 11h6" />
    </Base>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 5v14M5 12h14" />
    </Base>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Base>
  )
}

export function IconMoon(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M20.9 13.5A8.5 8.5 0 1 1 10.5 3.1a7 7 0 0 0 10.4 10.4Z" />
    </Base>
  )
}

export function IconSun(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
    </Base>
  )
}

export function IconLogout(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </Base>
  )
}

export function IconArrowRight(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M5 12h14m-7-7 7 7-7 7" />
    </Base>
  )
}

export function IconArrowLeft(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M19 12H5m7-7-7 7 7 7" />
    </Base>
  )
}

export function IconSmile(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.4 14a4.9 4.9 0 0 0 7.2 0M9 9.4h.01M15 9.4h.01" />
    </Base>
  )
}

export function IconReply(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M9 17l-5-5 5-5M4 12h10a6 6 0 0 1 6 6v1" />
    </Base>
  )
}

export function IconPanelRight(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M15 4v16" />
    </Base>
  )
}

export function IconX(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m6 6 12 12M18 6 6 18" />
    </Base>
  )
}

export function IconBot(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="4" y="7" width="16" height="13" rx="4" />
      <path d="M12 3v4M8.5 12.5h.01M15.5 12.5h.01M9 16.5h6" />
    </Base>
  )
}

export function IconChevronDown(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m6 9 6 6 6-6" />
    </Base>
  )
}

export function IconChevronRight(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m9 6 6 6-6 6" />
    </Base>
  )
}

export function IconSparkles(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
    </Base>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m5 12 4 4L19 6" />
    </Base>
  )
}

export function IconCopy(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Base>
  )
}

export function IconWand(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m15 4 5 5L7 22l-5-5L15 4ZM12 7l5 5M6 3v4M4 5h4M19 15v4M17 17h4" />
    </Base>
  )
}

export function IconPaperclip(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m16.7 8.1-7.6 7.6a2.35 2.35 0 0 1-3.32-3.32l8.5-8.5a4 4 0 0 1 5.66 5.66l-9 9a5.2 5.2 0 0 1-7.35-7.35l7.2-7.2" />
    </Base>
  )
}

export function IconFile(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6M8 13h8M8 17h5" />
    </Base>
  )
}

export function IconLink(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M10 13.5a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
      <path d="M14 10.5a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
    </Base>
  )
}

export function IconDownload(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
    </Base>
  )
}

export function IconPin(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 17v5M9 3h6l1 7 3 3H5l3-3Z" />
    </Base>
  )
}

export function IconBellOff(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m3 3 18 18M10.6 3.6A6 6 0 0 1 18 9c0 2.5.4 4.6 1.2 6M6.2 6.2C6.1 6.8 6 7.4 6 8c0 5-3 7-3 7h14M10 19a2 2 0 0 0 4 0" />
    </Base>
  )
}

export function IconArchive(props: IconProps) {
  return (
    <Base {...props}>
      <rect x="3" y="4" width="18" height="4" rx="1" />
      <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4" />
    </Base>
  )
}

export function IconMore(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </Base>
  )
}

export function IconForward(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m14 5 7 7-7 7v-4c-5 0-8.5 1.5-11 5 1-6 4-9 11-9Z" />
    </Base>
  )
}

export function IconTrash(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />
    </Base>
  )
}

export function IconCheckCheck(props: IconProps) {
  return (
    <Base {...props} strokeWidth={2}>
      <path d="m2 12.6 4.1 4.1L15.4 7.4M10.6 15.4l1.5 1.5 9.4-9.5" />
    </Base>
  )
}

export function IconSettings(props: IconProps) {
  return (
    <Base {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </Base>
  )
}

export function IconArrowDown(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 5v14M5 12l7 7 7-7" />
    </Base>
  )
}

export function IconChevronLeft(props: IconProps) {
  return (
    <Base {...props}>
      <path d="m15 6-6 6 6 6" />
    </Base>
  )
}

export function IconShield(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M12 3 4 6v6c0 5 3.4 8 8 9 4.6-1 8-4 8-9V6Z" />
    </Base>
  )
}

export function IconType(props: IconProps) {
  return (
    <Base {...props}>
      <path d="M4 7V4h16v3M9 20h6M12 4v16" />
    </Base>
  )
}

export function IconSendNote(props: IconProps) {
  return (
    <Base {...props} strokeWidth={1.9}>
      <path d="M21 3.5 3 10.6l6.5 2.7 2.7 6.7Z" />
      <path d="M9.5 13.3 21 3.5" />
    </Base>
  )
}
