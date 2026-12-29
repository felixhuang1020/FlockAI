import { expect, test } from "bun:test"
import { markdownToPlainText, normalizePreviewNames } from "./preview"

test("strips markdown markers and links into clean one-line previews", () => {
  expect(
    markdownToPlainText(
      "好呀，**重点看下群聊 @智能体** 的交互是否顺手。\n\n- 提及目标要清楚\n- 取消重试",
    ),
  ).toBe("好呀，重点看下群聊 @智能体 的交互是否顺手。 提及目标要清楚 取消重试")
  expect(
    markdownToPlainText("## 标题\n> 引用内容 [链接](https://example.test)"),
  ).toBe("标题 引用内容 链接")
  expect(markdownToPlainText("![封面](https://example.test/a.png)")).toBe(
    "封面",
  )
})

test("normalizes preview member name payloads safely", () => {
  expect(normalizePreviewNames(["甲", "乙", "", 5, "丙", "丁", "戊"])).toEqual([
    "甲",
    "乙",
    "丙",
    "丁",
  ])
  expect(normalizePreviewNames('["甲","乙"]')).toEqual(["甲", "乙"])
  expect(normalizePreviewNames(null)).toEqual([])
  expect(normalizePreviewNames("not json")).toEqual([])
})
