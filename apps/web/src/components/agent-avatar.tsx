import type { AgentAvatar, AgentColor } from "@flockai/protocol"
import { agentPalette, shapes } from "../lib/agent-look"

export { agentPalette }

export function AgentGlyph({
  shape,
  color = "clay",
}: {
  shape: AgentAvatar
  color?: AgentColor
}) {
  const [background, foreground] = agentPalette[color]
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className="size-full rounded-full"
      style={{ background }}
    >
      <path d={shapes[shape]} fill={foreground} fillRule="evenodd" />
    </svg>
  )
}
