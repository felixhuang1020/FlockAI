import {
  imSocketPath,
  type SocketInput,
  type SocketOutput,
  socketOutputSchema,
} from "@flockai/protocol"

export type ConnectionStatus =
  "connecting" | "online" | "reconnecting" | "expired"

export function imSocketUrl(pageOrigin: string, configured?: string) {
  const page = new URL(pageOrigin)
  const source = new URL(configured || page.origin)
  if (
    source.hostname !== page.hostname ||
    source.username ||
    source.password ||
    source.href !== `${source.origin}/`
  ) {
    throw new Error(
      "The WebSocket URL must use the same hostname as the Web app",
    )
  }
  if (["https:", "wss:"].includes(source.protocol)) source.protocol = "wss:"
  else if (
    page.protocol === "http:" &&
    ["http:", "ws:"].includes(source.protocol)
  )
    source.protocol = "ws:"
  else throw new Error("The WebSocket URL must use a compatible protocol")
  source.pathname = imSocketPath
  return source.href
}

export function connectIm(
  url: string,
  onFrame: (frame: SocketOutput) => void,
  onStatus: (status: ConnectionStatus) => void,
) {
  let ws: WebSocket | undefined
  let stopped = false
  let backoff = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let heartbeat: ReturnType<typeof setInterval> | undefined

  function clearHeartbeat() {
    clearInterval(heartbeat)
    heartbeat = undefined
  }

  function open() {
    let lastResponse = Date.now()
    const socket = new WebSocket(url)
    ws = socket
    socket.addEventListener("open", () => {
      heartbeat = setInterval(() => {
        if (Date.now() - lastResponse > 35_000)
          socket.close(4000, "Heartbeat timeout")
        else if (socket.readyState === WebSocket.OPEN)
          socket.send(JSON.stringify({ type: "ping" } satisfies SocketInput))
      }, 10_000)
    })
    socket.addEventListener("message", (event) => {
      if (stopped || ws !== socket) return
      let data: unknown
      try {
        data = JSON.parse(event.data)
      } catch {
        data = undefined
      }
      const frame = socketOutputSchema.safeParse(data)
      if (!frame.success) {
        socket.close(4002, "Invalid server frame")
        return
      }
      lastResponse = Date.now()
      if (frame.data.type === "ready") {
        socket.send(
          JSON.stringify({
            type: "hello",
            capabilities: ["group-im", "agent-dm"],
          } satisfies SocketInput),
        )
        backoff = 0
        onStatus("online")
      }
      onFrame(frame.data)
    })
    socket.addEventListener("close", (event) => {
      clearHeartbeat()
      if (stopped) return
      if (event.code === 4401) {
        onStatus("expired")
        return
      }
      onStatus("reconnecting")
      const delay = Math.min(15_000, 250 * 2 ** backoff) + Math.random() * 200
      backoff = Math.min(backoff + 1, 6)
      retry = setTimeout(open, delay)
    })
  }

  onStatus("connecting")
  open()
  return {
    send(frame: SocketInput) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame))
    },
    close() {
      stopped = true
      clearTimeout(retry)
      clearHeartbeat()
      ws?.close()
    },
  }
}
