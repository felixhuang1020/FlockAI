import { afterAll, describe, expect, test } from "bun:test"
import { createAuth } from "@flockai/auth"
import { getAttachmentRecord, openDatabase } from "@flockai/database"
import {
  cleanupOrphanAttachments,
  createAttachmentService,
  createIm,
  createS3AttachmentStorage,
} from "@flockai/im"
import {
  type AttachmentInfo,
  type AttachmentMime,
  attachmentInfoSchema,
  meSchema,
  type SocketOutput,
  socketOutputSchema,
} from "@flockai/protocol"
import { websocket } from "@hono/bun"
import { SQL } from "bun"
import { createApp } from "../../apps/server/src/app"
import {
  readAttachmentLimits,
  readImConfig,
} from "../../apps/server/src/config"
import { createRealtime } from "../../apps/server/src/realtime"
import { testDatabaseUrl } from "../test-database"
import { testS3Credentials, testS3Endpoint } from "../test-storage"

const origin = "http://127.0.0.1:3300"
const url = testDatabaseUrl()
const { db, close } = openDatabase(url)
const sql = new SQL(url)
const auth = createAuth(
  db,
  origin,
  "m7-attachment-isolated-secret-never-for-production",
)
const im = createIm(db)
const limits = readImConfig({ IM_WRITES_PER_MINUTE: "1000" })
const attachmentLimits = readAttachmentLimits({
  ATTACHMENT_MAX_BYTES: String(2 * 1024 * 1024),
  ATTACHMENT_MAX_PER_MESSAGE: "4",
  ATTACHMENT_DOWNLOADS_PER_MINUTE: "500",
})
const bucket = `flockai-test-${crypto.randomUUID().slice(0, 8)}`
const s3Endpoint = testS3Endpoint()
const storage = createS3AttachmentStorage({
  endpoint: s3Endpoint,
  publicEndpoint: s3Endpoint,
  bucket,
  accessKeyId: testS3Credentials.accessKeyId,
  secretAccessKey: testS3Credentials.secretAccessKey,
  region: "us-east-1",
  appOrigin: origin,
})
await storage.ensureBucket()
const attachmentService = createAttachmentService(db, storage, {
  maxBytes: attachmentLimits.maxBytes,
  uploadUrlTtlSeconds: attachmentLimits.uploadUrlTtlSeconds,
  downloadUrlTtlSeconds: attachmentLimits.downloadUrlTtlSeconds,
})
const realtime = createRealtime({ auth, db, im, appOrigin: origin, limits })
const app = createApp(
  origin,
  async () => {},
  { auth, db },
  {
    im,
    realtime,
    limits,
    attachments: { service: attachmentService, limits: attachmentLimits },
  },
)
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: app.fetch,
  websocket,
})

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
)

const conversations = "/api/v1/conversations"

afterAll(async () => {
  realtime.stop()
  await server.stop(true)
  await Promise.all([close(), sql.close()])
})

type User = { cookie: string; actorId: string; userId: string }

function rawRequest(
  method: string,
  path: string,
  cookie?: string,
  body?: object,
  requestOrigin: string | null = origin,
) {
  const headers = new Headers()
  if (requestOrigin !== null) headers.set("Origin", requestOrigin)
  if (cookie) headers.set("Cookie", cookie)
  if (body) headers.set("Content-Type", "application/json")
  return app.request(
    new Request(new URL(path, origin), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    }),
  )
}

async function account(name: string): Promise<User> {
  const response = await auth.api.signUpEmail({
    body: {
      name,
      email: `${crypto.randomUUID()}@example.test`,
      password: "Isolated browser password!",
    },
    asResponse: true,
  })
  expect(response.status).toBe(200)
  const signed = response.headers
    .getSetCookie()
    .find((value) => value.includes("session_token="))
    ?.split(";")[0]
  if (!signed) throw new Error("Missing authentication cookie")
  const me = meSchema.parse(
    await (await rawRequest("GET", "/api/v1/me", signed)).json(),
  )
  return { cookie: signed, actorId: me.actor.id, userId: me.user.id }
}

async function direct(a: User, b: User) {
  const response = await rawRequest("POST", conversations, a.cookie, {
    peerActorId: b.actorId,
  })
  expect(response.status).toBe(200)
  return (await response.json()) as { id: string }
}

async function uploadReady(
  user: User,
  options: {
    bytes: Uint8Array
    contentType: AttachmentMime
    fileName?: string
    declareBytes?: Uint8Array
    declaredSize?: number
  },
): Promise<{ status: number; data: AttachmentInfo | Record<string, unknown> }> {
  const body = options.bytes
  const declaredSize =
    options.declaredSize ?? (options.declareBytes ?? body).length
  const reserve = await rawRequest(
    "POST",
    "/api/v1/attachments/upload",
    user.cookie,
    {
      fileName: options.fileName ?? "file.bin",
      contentType: options.contentType,
      sizeBytes: declaredSize,
    },
  )
  if (reserve.status !== 201) {
    return {
      status: reserve.status,
      data: (await reserve.json()) as Record<string, unknown>,
    }
  }
  const reservation = (await reserve.json()) as {
    id: string
    uploadUrl: string
  }
  const put = await fetch(reservation.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": options.contentType },
    body: new Uint8Array(options.declareBytes ?? body),
  })
  expect(put.status).toBe(200)
  const complete = await rawRequest(
    "POST",
    `/api/v1/attachments/${reservation.id}/complete`,
    user.cookie,
    {},
  )
  return {
    status: complete.status,
    data: (await complete.json()) as AttachmentInfo | Record<string, unknown>,
  }
}

async function uploadOk(
  user: User,
  bytes: Uint8Array,
  contentType: AttachmentMime,
  fileName: string,
): Promise<AttachmentInfo> {
  const result = await uploadReady(user, { bytes, contentType, fileName })
  expect(result.status).toBe(200)
  return attachmentInfoSchema.parse(result.data)
}

async function downloadResponse(user: User | null, id: string, suffix = "") {
  return rawRequest(
    "GET",
    `/api/v1/attachments/${id}/download${suffix}`,
    user?.cookie,
  )
}

async function makeFriends(a: User, b: User) {
  const req = await rawRequest("POST", "/api/v1/friendships", a.cookie, {
    actorId: b.actorId,
  })
  expect(req.status).toBe(200)
  const list = await rawRequest("GET", "/api/v1/friendships", b.cookie)
  const items = (
    (await list.json()) as {
      items: { id: string; status: string; peer: { actorId: string } }[]
    }
  ).items
  const pending = items.find(
    (item) => item.peer.actorId === a.actorId && item.status === "pending",
  )
  expect(pending).toBeDefined()
  const accepted = await rawRequest(
    "PATCH",
    `/api/v1/friendships/${pending?.id}`,
    b.cookie,
    { status: "accepted" },
  )
  expect(accepted.status).toBe(200)
}

const BunWebSocket = WebSocket as typeof WebSocket & {
  new (url: string, options: Bun.WebSocketOptions): WebSocket
}

function connectSocket(cookie: string) {
  const socket = new BunWebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`, {
    headers: { Origin: origin, Cookie: cookie },
  })
  const frames: SocketOutput[] = []
  socket.addEventListener("message", (event) => {
    frames.push(socketOutputSchema.parse(JSON.parse(String(event.data))))
  })
  return {
    socket,
    async waitFor(predicate: (frame: SocketOutput) => boolean) {
      for (let i = 0; i < 200; i++) {
        const found = frames.find(predicate)
        if (found) return found
        await Bun.sleep(10)
      }
      throw new Error("Expected WebSocket frame did not arrive")
    },
  }
}

describe("M7 attachments with RustFS and PostgreSQL", () => {
  test("uploads image and file, streams parts over WS, and serves authorized redirects", async () => {
    const [alice, bob] = await Promise.all([
      account("AliceAtt"),
      account("BobAtt"),
    ])
    const { id: conversationId } = await direct(alice, bob)

    const image = await uploadOk(alice, pngBytes, "image/png", "tiny.png")
    expect(image).toMatchObject({
      fileName: "tiny.png",
      mimeType: "image/png",
      sizeBytes: pngBytes.length,
      kind: "image",
    })
    const docText = new TextEncoder().encode("FlockAI attachment note\n")
    const doc = await uploadOk(alice, docText, "text/plain", "notes.txt")
    expect(doc.kind).toBe("file")

    const bobSocket = connectSocket(bob.cookie)
    try {
      await bobSocket.waitFor((frame) => frame.type === "ready")
      bobSocket.socket.send(
        JSON.stringify({
          type: "subscribe",
          conversationId,
          requestId: crypto.randomUUID(),
        }),
      )
      await bobSocket.waitFor((frame) => frame.type === "subscribed")

      const clientMessageId = crypto.randomUUID()
      const sent = await rawRequest(
        "POST",
        `${conversations}/${conversationId}/messages`,
        alice.cookie,
        {
          clientMessageId,
          text: "看图和文件",
          format: "markdown",
          attachmentIds: [image.id, doc.id],
        },
      )
      expect(sent.status).toBe(200)
      const message = await sent.json()
      expect(message.parts).toEqual([
        { type: "text", text: "看图和文件" },
        { type: "image", attachmentId: image.id },
        { type: "file", attachmentId: doc.id },
      ])
      expect(
        message.attachments.map((item: AttachmentInfo) => item.id),
      ).toEqual([image.id, doc.id])
      expect(sent.headers.get("x-content-type-options")).toBe("nosniff")

      await im.flushOutbox(realtime.publish)
      const wsEvent = await bobSocket.waitFor(
        (frame) =>
          frame.type === "event" &&
          frame.event.type === "message.created" &&
          frame.event.payload.id === message.id,
      )
      if (wsEvent.type !== "event" || wsEvent.event.type !== "message.created")
        throw new Error("Expected message.created frame")
      expect(wsEvent.event.payload.attachments?.length).toBe(2)

      const retry = await rawRequest(
        "POST",
        `${conversations}/${conversationId}/messages`,
        alice.cookie,
        {
          clientMessageId,
          text: "看图和文件",
          format: "markdown",
          attachmentIds: [image.id, doc.id],
        },
      )
      expect(retry.status).toBe(200)
      expect((await retry.json()).id).toBe(message.id)

      const conflict = await rawRequest(
        "POST",
        `${conversations}/${conversationId}/messages`,
        alice.cookie,
        {
          clientMessageId,
          text: "看图和文件",
          format: "markdown",
          attachmentIds: [image.id],
        },
      )
      expect(conflict.status).toBe(409)

      const history = await rawRequest(
        "GET",
        `${conversations}/${conversationId}/messages`,
        bob.cookie,
      )
      expect(history.status).toBe(200)
      const historyBody = (await history.json()) as {
        items: { id: string; attachments?: AttachmentInfo[] }[]
      }
      expect(historyBody.items.at(-1)?.attachments?.length).toBe(2)

      const imageDownload = await downloadResponse(bob, image.id)
      expect(imageDownload.status).toBe(302)
      expect(imageDownload.headers.get("cache-control")).toContain("no-store")
      const location = imageDownload.headers.get("location")
      expect(location?.startsWith(`${s3Endpoint}/`)).toBe(true)
      const imageResponse = await fetch(location as string)
      expect(imageResponse.status).toBe(200)
      expect(imageResponse.headers.get("content-type")).toBe("image/png")
      expect(new Uint8Array(await imageResponse.arrayBuffer())).toEqual(
        new Uint8Array(pngBytes),
      )

      const fileDownload = await downloadResponse(bob, doc.id, "?download=1")
      expect(fileDownload.status).toBe(302)
      const fileResponse = await fetch(
        fileDownload.headers.get("location") as string,
      )
      expect(fileResponse.headers.get("content-type")).toBe(
        "application/octet-stream",
      )
      expect(await fileResponse.text()).toBe("FlockAI attachment note\n")
    } finally {
      bobSocket.socket.close()
    }
  })

  test("rejects spoofed MIME, text control bytes, oversize payloads and missing uploads", async () => {
    const alice = await account("AliceSpoof")

    const spoofImage = await uploadReady(alice, {
      bytes: new TextEncoder().encode("<script>alert(1)</script>"),
      contentType: "image/png",
      fileName: "evil.png",
    })
    expect(spoofImage.status).toBe(400)
    expect((spoofImage.data as { code: string }).code).toBe(
      "ATTACHMENT_TYPE_MISMATCH",
    )

    const binaryText = await uploadReady(alice, {
      bytes: new Uint8Array([0x68, 0x00, 0x69]),
      contentType: "text/plain",
      fileName: "binary.txt",
    })
    expect(binaryText.status).toBe(400)
    expect((binaryText.data as { code: string }).code).toBe(
      "ATTACHMENT_TYPE_MISMATCH",
    )

    const wrongSize = await uploadReady(alice, {
      bytes: Buffer.concat([pngBytes, Buffer.from([1, 2, 3])]),
      contentType: "image/png",
      declaredSize: pngBytes.length,
      fileName: "declared-small.png",
    })
    expect(wrongSize.status).toBe(400)
    expect((wrongSize.data as { code: string }).code).toBe(
      "ATTACHMENT_SIZE_MISMATCH",
    )

    // Declared size fits the limit, but the actual PUT body exceeds maxBytes (2 MiB).
    const oversizedBody = new Uint8Array(2 * 1024 * 1024 + 16)
    oversizedBody.set(pngBytes, 0)
    const oversized = await uploadReady(alice, {
      bytes: oversizedBody,
      contentType: "image/png",
      declaredSize: pngBytes.length,
      fileName: "oversized.png",
    })
    expect(oversized.status).toBe(413)

    // Verify rejected objects were deleted from the bucket and rows marked rejected.
    const rejectedRows = await sql<
      { id: string; object_key: string; state: string }[]
    >`select id::text, object_key, state from flockai.attachments where uploader_actor_id = ${alice.actorId}::uuid and state = 'rejected'`
    expect(rejectedRows.length).toBe(4)
    for (const row of rejectedRows) {
      expect(await storage.stat(row.object_key)).toBeNull()
      const record = await getAttachmentRecord(db, row.id)
      expect(record?.state).toBe("rejected")
    }

    const traversalName = await uploadReady(alice, {
      bytes: pngBytes,
      contentType: "image/png",
      fileName: "../../private/secret.png",
    })
    expect(traversalName.status).toBe(200)
    expect((traversalName.data as AttachmentInfo).fileName).toBe("secret.png")

    // Presigning without completing leaves a pending row that cannot be sent.
    const reserve = await rawRequest(
      "POST",
      "/api/v1/attachments/upload",
      alice.cookie,
      {
        fileName: "pending.png",
        contentType: "image/png",
        sizeBytes: pngBytes.length,
      },
    )
    const pendingId = ((await reserve.json()) as { id: string }).id
    const notUploaded = await rawRequest(
      "POST",
      `/api/v1/attachments/${pendingId}/complete`,
      alice.cookie,
      {},
    )
    expect(notUploaded.status).toBe(409)

    const { id: conversationId } = await direct(
      alice,
      await account("BobPending"),
    )
    const attachPending = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "",
        attachmentIds: [pendingId],
      },
    )
    expect(attachPending.status).toBe(400)
    expect(((await attachPending.json()) as { code: string }).code).toBe(
      "ATTACHMENT_NOT_USABLE",
    )
  })

  test("enforces ownership, single-use binding, download IDOR and CSRF origin checks", async () => {
    const [alice, bob, outsider] = await Promise.all([
      account("OwnerA"),
      account("MemberB"),
      account("OutsiderC"),
    ])
    const { id: conversationId } = await direct(alice, bob)
    const image = await uploadOk(alice, pngBytes, "image/png", "owned.png")

    const otherComplete = await rawRequest(
      "POST",
      `/api/v1/attachments/${image.id}/complete`,
      outsider.cookie,
      {},
    )
    expect(otherComplete.status).toBe(404)

    expect((await downloadResponse(outsider, image.id)).status).toBe(404)
    expect((await downloadResponse(null, image.id)).status).toBe(401)
    // Uploader can download own unattached ready file; recipient cannot yet.
    expect((await downloadResponse(alice, image.id)).status).toBe(302)
    expect((await downloadResponse(bob, image.id)).status).toBe(404)

    const wrongOwner = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      bob.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "steal",
        attachmentIds: [image.id],
      },
    )
    expect(wrongOwner.status).toBe(400)
    expect(((await wrongOwner.json()) as { code: string }).code).toBe(
      "ATTACHMENT_NOT_USABLE",
    )

    const csrf = await rawRequest(
      "POST",
      "/api/v1/attachments/upload",
      alice.cookie,
      {
        fileName: "a.png",
        contentType: "image/png",
        sizeBytes: pngBytes.length,
      },
      "https://evil.example",
    )
    expect(csrf.status).toBe(403)

    const sent = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "",
        attachmentIds: [image.id],
      },
    )
    expect(sent.status).toBe(200)

    // Once bound to a message, the same attachment cannot be attached to a second message.
    const reuse = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "reuse",
        attachmentIds: [image.id],
      },
    )
    expect(reuse.status).toBe(400)

    expect((await downloadResponse(bob, image.id)).status).toBe(302)
    expect((await downloadResponse(outsider, image.id)).status).toBe(404)

    // Reply to an attachment-only message produces a safe excerpt.
    const sentBody = (await sent.json()) as { id: string }
    const reply = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      bob.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "收到图片",
        replyToMessageId: sentBody.id,
      },
    )
    expect(reply.status).toBe(200)
    expect(
      ((await reply.json()) as { reply: { excerpt: string } }).reply.excerpt,
    ).toBe("[附件消息]")
  })

  test("respects group join boundary and membership revocation on attachment downloads", async () => {
    const [owner, member, latecomer] = await Promise.all([
      account("GroupOwner"),
      account("GroupMember"),
      account("LateJoiner"),
    ])
    await makeFriends(owner, member)
    await makeFriends(owner, latecomer)
    const created = await rawRequest("POST", conversations, owner.cookie, {
      type: "group",
      title: "Attachment Group",
      peerActorIds: [member.actorId],
    })
    expect(created.status).toBe(201)
    const groupId = ((await created.json()) as { id: string }).id

    const before = await uploadOk(owner, pngBytes, "image/png", "before.png")
    const first = await rawRequest(
      "POST",
      `${conversations}/${groupId}/messages`,
      owner.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "first",
        attachmentIds: [before.id],
      },
    )
    expect(first.status).toBe(200)

    // Outsider cannot download from a group they do not belong to.
    expect((await downloadResponse(member, before.id)).status).toBe(302)

    // Invite a late member after the first message to establish visibleAfterSeq.
    const invite = await rawRequest(
      "POST",
      `${conversations}/${groupId}/members`,
      owner.cookie,
      { actorId: latecomer.actorId },
    )
    expect(invite.status).toBe(200)

    expect((await downloadResponse(latecomer, before.id)).status).toBe(404)

    const after = await uploadOk(owner, pngBytes, "image/png", "after.png")
    const second = await rawRequest(
      "POST",
      `${conversations}/${groupId}/messages`,
      owner.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "second",
        attachmentIds: [after.id],
      },
    )
    expect(second.status).toBe(200)
    expect((await downloadResponse(latecomer, after.id)).status).toBe(302)
    expect((await downloadResponse(latecomer, before.id)).status).toBe(404)

    // Removing a member revokes attachment downloads immediately.
    const removed = await rawRequest(
      "DELETE",
      `${conversations}/${groupId}/members/${member.actorId}`,
      owner.cookie,
    )
    expect(removed.status).toBe(200)
    expect((await downloadResponse(member, before.id)).status).toBe(404)
    expect((await downloadResponse(member, after.id)).status).toBe(404)
  })

  test("enforces upload request size limits and attachment count per message", async () => {
    const [alice, bob] = await Promise.all([
      account("LimitsAlice"),
      account("LimitsBob"),
    ])
    const { id: conversationId } = await direct(alice, bob)

    const tooBigRequest = await rawRequest(
      "POST",
      "/api/v1/attachments/upload",
      alice.cookie,
      {
        fileName: "huge.png",
        contentType: "image/png",
        sizeBytes: 2 * 1024 * 1024 + 1,
      },
    )
    expect(tooBigRequest.status).toBe(413)

    const unsupported = await rawRequest(
      "POST",
      "/api/v1/attachments/upload",
      alice.cookie,
      {
        fileName: "run.sh",
        contentType: "application/x-sh",
        sizeBytes: 10,
      },
    )
    expect(unsupported.status).toBe(400)

    const ids = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        uploadOk(alice, pngBytes, "image/png", `img-${i}.png`),
      ),
    )
    const tooMany = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "five images",
        attachmentIds: ids.map((item) => item.id),
      },
    )
    expect(tooMany.status).toBe(400)

    const empty = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      { clientMessageId: crypto.randomUUID(), text: "   " },
    )
    expect(empty.status).toBe(400)
  })

  test("sets bucket CORS to allow only the application origin", async () => {
    const alice = await account("CorsAlice")
    const reserve = await rawRequest(
      "POST",
      "/api/v1/attachments/upload",
      alice.cookie,
      {
        fileName: "cors.png",
        contentType: "image/png",
        sizeBytes: pngBytes.length,
      },
    )
    const uploadUrl = ((await reserve.json()) as { uploadUrl: string })
      .uploadUrl
    const allowed = await fetch(uploadUrl, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "content-type",
      },
    })
    expect(allowed.status).toBe(200)
    expect(allowed.headers.get("access-control-allow-origin")).toBe(origin)

    const denied = await fetch(uploadUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "https://evil.example",
        "Access-Control-Request-Method": "PUT",
      },
    })
    expect(denied.headers.get("access-control-allow-origin")).not.toBe(
      "https://evil.example",
    )
  })

  test("cleans up only expired unattached objects in storage before deleting rows", async () => {
    const alice = await account("CleanupAlice")
    const { id: conversationId } = await direct(
      alice,
      await account("CleanupBob"),
    )
    const bound = await uploadOk(alice, pngBytes, "image/png", "bound.png")
    const sent = await rawRequest(
      "POST",
      `${conversations}/${conversationId}/messages`,
      alice.cookie,
      {
        clientMessageId: crypto.randomUUID(),
        text: "keep",
        attachmentIds: [bound.id],
      },
    )
    expect(sent.status).toBe(200)
    const stale = await uploadOk(alice, pngBytes, "image/png", "stale.png")
    const fresh = await uploadOk(alice, pngBytes, "image/png", "fresh.png")

    await sql`update flockai.attachments set created_at = now() - interval '2 days' where id in (${bound.id}::uuid, ${stale.id}::uuid)`
    const staleRow = await getAttachmentRecord(db, stale.id)
    const boundRow = await getAttachmentRecord(db, bound.id)
    expect(await storage.stat(staleRow?.objectKey ?? "")).not.toBeNull()

    const result = await cleanupOrphanAttachments(db, storage, {
      olderThanMs: 24 * 3_600_000,
      batchSize: 50,
    })
    expect(result.failed).toBe(0)
    expect(result.deleted).toBeGreaterThanOrEqual(1)
    expect(await getAttachmentRecord(db, stale.id)).toBeUndefined()
    expect(await storage.stat(staleRow?.objectKey ?? "")).toBeNull()
    expect(await getAttachmentRecord(db, bound.id)).toBeDefined()
    expect(await storage.stat(boundRow?.objectKey ?? "")).not.toBeNull()
    expect(await getAttachmentRecord(db, fresh.id)).toBeDefined()
  })
})
