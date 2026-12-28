import { describe, expect, test } from "bun:test"
import { z } from "zod"
import {
  admitMcpTools,
  assertPublicUrl,
  canExecuteTool,
  createToolRegistry,
  defaultToolRegistry,
  defineTool,
  fetchPublicUrl,
  isPublicIp,
  NetworkPolicyError,
  resolveAllowedTools,
  sanitizeConfirmedTools,
  SlidingWindowLimiter,
  textStatsName,
  textStatsTool,
  toolLabel,
  type ToolDefinition,
} from "./index"

const draftAction: ToolDefinition = defineTool({
  name: "draft_action",
  label: "草稿动作",
  description: "Records a side-effecting draft action for policy tests.",
  risk: "side-effect",
  timeoutMs: 500,
  idempotent: false,
  inputSchema: z.strictObject({ body: z.string().min(1) }),
  outputSchema: z.strictObject({ saved: z.boolean() }),
  execute: ({ body }) => ({ saved: body.length > 0 }),
})

const registry = createToolRegistry([textStatsTool, draftAction])

describe("tool allowlist and confirmation policy", () => {
  test("read-only tools need no confirmation while side-effect tools require explicit per-run confirmation", () => {
    const requested = [draftAction.name, textStatsName]
    expect(resolveAllowedTools({ requested, registry })).toEqual([
      textStatsName,
    ])
    expect(
      resolveAllowedTools({
        requested,
        confirmedTools: [draftAction.name],
        registry,
      }),
    ).toEqual([textStatsName, draftAction.name].sort())
    expect(
      canExecuteTool({
        name: draftAction.name,
        allowedTools: [draftAction.name],
        confirmedTools: [],
        registry,
      }),
    ).toBe(false)
    expect(
      canExecuteTool({
        name: draftAction.name,
        allowedTools: [textStatsName],
        confirmedTools: [draftAction.name],
        registry,
      }),
    ).toBe(false)
    expect(
      sanitizeConfirmedTools(
        [draftAction.name, textStatsName, "not_a_tool", draftAction.name],
        registry,
      ),
    ).toEqual([draftAction.name])
  })

  test("unregistered tools are never admitted by configuration alone", () => {
    expect(
      resolveAllowedTools({
        requested: ["shell_exec", "mcp__rogue__query"],
        confirmedTools: ["shell_exec"],
        registry: defaultToolRegistry,
      }),
    ).toEqual([])
    expect(toolLabel("draft_action", defaultToolRegistry)).toBe("受控工具")
    expect(toolLabel("mcp__other__thing")).toBe("MCP 工具")
    expect(() => createToolRegistry([textStatsTool, textStatsTool])).toThrow()
  })

  test("MCP candidates are admitted only for explicitly allowlisted server and tool pairs", () => {
    const mcpRead = { ...textStatsTool, name: "search", timeoutMs: 90_000 }
    const mcpWrite = { ...draftAction, name: "write_note" }
    const candidates = [
      { server: "docs", tool: "search", definition: mcpRead },
      { server: "docs", tool: "write_note", definition: mcpWrite },
      { server: "rogue", tool: "search", definition: mcpRead },
    ]
    expect(admitMcpTools(candidates)).toEqual([])
    const admitted = admitMcpTools(candidates, [
      { server: "docs", tools: ["search", "write_note"] },
    ])
    expect(admitted.map(({ name }) => name)).toEqual(["mcp__docs__search"])
    expect(admitted[0]?.timeoutMs).toBe(15_000)
    expect(admitted[0]?.label).toBe("MCP 只读工具")

    const withWrite = admitMcpTools(candidates, [
      {
        server: "docs",
        tools: ["search", "write_note"],
        allowSideEffects: true,
      },
    ])
    expect(withWrite.map(({ name }) => name)).toEqual([
      "mcp__docs__search",
      "mcp__docs__write_note",
    ])
    expect(withWrite[1]?.idempotent).toBe(false)
    expect(
      admitMcpTools(candidates, [{ server: "docs", tools: ["other"] }]),
    ).toEqual([])
    expect(() =>
      admitMcpTools(candidates, [
        { server: "docs", tools: ["search"] },
        { server: "docs", tools: ["write_note"] },
      ]),
    ).toThrow()
  })
})

describe("network SSRF and bounded fetch policy", () => {
  test("private, loopback, metadata, CGNAT and special-use IPs are rejected", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.0.1",
      "169.254.169.254",
      "100.64.1.1",
      "0.0.0.0",
      "192.0.2.5",
      "198.51.100.5",
      "203.0.113.5",
      "198.19.0.1",
      "224.0.0.1",
      "255.255.255.255",
    ])
      expect(isPublicIp(ip)).toBe(false)
    for (const ip of [
      "8.8.8.8",
      "1.1.1.1",
      "172.32.0.1",
      "172.15.0.1",
      "11.0.0.1",
    ])
      expect(isPublicIp(ip)).toBe(true)

    for (const ip of [
      "::1",
      "::",
      "fe80::1",
      "fd00::1234",
      "fc00::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "2001:db8::1",
      "2001::1",
      "2002:7f00:1::",
      "64:ff9b::7f00:1",
      "100::1",
    ])
      expect(isPublicIp(ip)).toBe(false)
    expect(isPublicIp("2606:4700:4700::1111")).toBe(true)
    expect(isPublicIp("::ffff:8.8.8.8")).toBe(true)
    expect(isPublicIp("64:ff9b::808:808")).toBe(true)
  })

  test("assertPublicUrl blocks credentials, local names, non-HTTP schemes and any private DNS answer", async () => {
    const publicLookup = async () => ["93.184.216.34"]
    for (const url of [
      "file:///etc/passwd",
      "ftp://example.com/a",
      "https://user:pass@example.com/",
      "https://localhost/",
      "https://service.local/",
      "https://metadata.google.internal/",
      "https://intranet/",
      "https://2130706433/",
      "https://127.0.0.1/",
      "http://[::1]/",
    ]) {
      await expect(
        assertPublicUrl(url, { lookup: publicLookup }),
      ).rejects.toBeInstanceOf(NetworkPolicyError)
    }
    await expect(
      assertPublicUrl("http://example.com/", { lookup: publicLookup }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_PROTOCOL" })
    await expect(
      assertPublicUrl("https://example.com/", {
        lookup: async () => ["93.184.216.34", "10.0.0.8"],
      }),
    ).rejects.toMatchObject({ code: "PRIVATE_ADDRESS" })
    await expect(
      assertPublicUrl("https://example.com/", {
        lookup: async () => {
          throw new Error("dns down")
        },
      }),
    ).rejects.toMatchObject({ code: "DNS_LOOKUP_FAILED" })
    expect(
      (
        await assertPublicUrl("https://example.com/path", {
          lookup: publicLookup,
        })
      ).addresses,
    ).toEqual(["93.184.216.34"])
  })

  test("fetchPublicUrl re-validates redirects, strips credentials and caps bodies and rate", async () => {
    const lookup = async () => ["93.184.216.34"]
    const seen: { url: string; headers: Headers }[] = []
    const fetchImpl = async (input: string, init?: RequestInit) => {
      const url = String(input)
      seen.push({ url, headers: new Headers(init?.headers) })
      if (url === "https://example.com/start")
        return new Response(null, {
          status: 302,
          headers: { location: "https://example.com/final" },
        })
      if (url === "https://example.com/private-redirect")
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data" },
        })
      if (url === "https://example.com/huge")
        return new Response("x".repeat(5000), {
          status: 200,
          headers: { "content-type": "text/plain" },
        })
      if (url === "https://example.com/binary")
        return new Response("png", {
          status: 200,
          headers: { "content-type": "application/octet-stream" },
        })
      return new Response('{"ok":true}', {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      })
    }
    const result = await fetchPublicUrl("https://example.com/start", {
      lookup,
      fetchImpl,
      maxBytes: 1024,
    })
    expect(result.text).toBe('{"ok":true}')
    expect(seen.map(({ url }) => url)).toEqual([
      "https://example.com/start",
      "https://example.com/final",
    ])
    expect(seen[0]?.headers.get("cookie")).toBeNull()
    expect(seen[0]?.headers.get("authorization")).toBeNull()

    await expect(
      fetchPublicUrl("https://example.com/private-redirect", {
        lookup,
        fetchImpl,
        allowHttp: true,
      }),
    ).rejects.toMatchObject({ code: "PRIVATE_ADDRESS" })
    expect(seen.at(-1)?.url).toBe("https://example.com/private-redirect")

    await expect(
      fetchPublicUrl("https://example.com/huge", {
        lookup,
        fetchImpl,
        maxBytes: 1024,
      }),
    ).rejects.toMatchObject({ code: "BODY_TOO_LARGE" })
    await expect(
      fetchPublicUrl("https://example.com/binary", { lookup, fetchImpl }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED_CONTENT_TYPE" })

    let now = 1000
    const limiter = new SlidingWindowLimiter(2, 1000, () => now)
    expect(limiter.allow("run-1")).toBe(true)
    expect(limiter.allow("run-1")).toBe(true)
    expect(limiter.allow("run-1")).toBe(false)
    expect(limiter.allow("run-2")).toBe(true)
    now += 1001
    expect(limiter.allow("run-1")).toBe(true)
  })
})
