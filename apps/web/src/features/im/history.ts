import { type History, mergeHistory, messageHistory } from "@flockai/sdk"

export { compareSeq, type History, mergeHistory } from "@flockai/sdk"

import { type QueryClient, queryOptions } from "@tanstack/react-query"

export const listKey = ["im", "conversations"] as const
export const detailPrefix = ["im", "detail"] as const
export const detailKey = (id: string) => [...detailPrefix, id] as const
export const historyKey = (id: string) => ["im", "history", id] as const

export function historyOptions(id: string) {
  return queryOptions({
    queryKey: historyKey(id),
    queryFn: async ({ signal }): Promise<History> => {
      const page = await messageHistory(id, {}, signal)
      return {
        items: page.items,
        hasOlder: page.hasMore,
        coveredThrough: page.items.at(-1)?.seq ?? page.visibleAfterSeq ?? "0",
        membershipVersion: page.membershipVersion ?? 1,
      }
    },
    staleTime: Infinity,
  })
}

export async function catchUp(
  client: QueryClient,
  id: string,
  signal: AbortSignal,
) {
  const current = await client.ensureQueryData(historyOptions(id))
  let cursor = current.coveredThrough
  for (;;) {
    signal.throwIfAborted()
    const page = await messageHistory(id, { afterSeq: cursor }, signal)
    signal.throwIfAborted()
    if ((page.membershipVersion ?? 1) !== current.membershipVersion) {
      await client.invalidateQueries({
        queryKey: historyKey(id),
        refetchType: "none",
      })
      await client.fetchQuery(historyOptions(id))
      return
    }
    client.setQueryData<History>(historyKey(id), (snapshot) =>
      snapshot ? mergeHistory(snapshot, page.items) : undefined,
    )
    const next = page.items.at(-1)?.seq
    if (!page.hasMore || !next) break
    cursor = next
  }
}
