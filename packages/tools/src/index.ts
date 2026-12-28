import { z } from "zod"

export const textStatsName = "text_stats"
export const textStatsInput = z.strictObject({ text: z.string().max(2000) })
export const textStatsOutput = z.strictObject({
  characters: z.number().int().nonnegative(),
  lines: z.number().int().nonnegative(),
})

export function textStats(input: unknown) {
  const { text } = textStatsInput.parse(input)
  return textStatsOutput.parse({
    characters: Array.from(text).length,
    lines: text ? text.split(/\r\n|\n|\r/).length : 0,
  })
}
