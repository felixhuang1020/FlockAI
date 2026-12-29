import type { AgentAvatar, AgentColor } from "@flockai/protocol"

export const agentPalette: Record<AgentColor, readonly [string, string]> = {
  clay: ["#ebd8d1", "#814c40"],
  fern: ["#dce5d7", "#49604a"],
  fjord: ["#d6e6ed", "#356176"],
  mauve: ["#e6ddeb", "#664a78"],
  ochre: ["#efe2c8", "#815e2c"],
  slate: ["#dfe3e7", "#4d5e6d"],
  rose: ["#efdce2", "#824f64"],
  teal: ["#d5e8e4", "#36695f"],
  indigo: ["#dde0ee", "#4c5683"],
  olive: ["#e5e8d3", "#606837"],
}

export const shapes: Record<AgentAvatar, string> = {
  orbit:
    "M6 16a10 6 0 1 0 20 0 10 6 0 1 0-20 0Zm10-11a4 4 0 1 0 0 8 4 4 0 1 0 0-8Z",
  spark: "m16 4 3.4 8.6L28 16l-8.6 3.4L16 28l-3.4-8.6L4 16l8.6-3.4Z",
  leaf: "M7 24C1 16 10 7 25 6c1 15-8 24-17 18l12-12-1-1Z",
  kite: "m16 4 10 11-10 13L6 15Zm0 4-7 7h7Z",
  arch: "M5 26V15a11 11 0 0 1 22 0v11h-6V15a5 5 0 0 0-10 0v11Z",
  prism: "m16 4 11 6v12l-11 6-11-6V10Zm0 4-7 4 7 4 7-4Zm2 11v5l6-4v-5Z",
  ripple:
    "M4 11c4-7 8-7 12 0s8 7 12 0v5c-4 7-8 7-12 0S8 9 4 16Zm0 12c4-7 8-7 12 0 2 3 4 4 6 3l-3 3c-1 0-2-1-3-3-4-6-8-6-12 0Z",
  peak: "m4 25 8-15 4 6 4-10 8 19Zm9-4h7l-3-4Z",
}
