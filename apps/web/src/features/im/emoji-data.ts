export type EmojiItem = { char: string; keywords: string }
export type EmojiCategory = { id: string; label: string; items: EmojiItem[] }

export const emojiCategories: EmojiCategory[] = [
  {
    id: "smileys",
    label: "笑脸",
    items: [
      { char: "😀", keywords: "微笑 开心 高兴 smile" },
      { char: "😃", keywords: "大笑 开心 happy" },
      { char: "😄", keywords: "笑 眯眼 开心" },
      { char: "😁", keywords: "咧嘴 笑 开心" },
      { char: "😆", keywords: "大笑 哈哈" },
      { char: "😅", keywords: "尴尬 汗 笑" },
      { char: "😂", keywords: "笑哭 好笑 哈哈" },
      { char: "🥹", keywords: "感动 想哭 泪目" },
      { char: "😊", keywords: "腼腆 微笑 温暖" },
      { char: "😍", keywords: "喜欢 爱心 好看" },
      { char: "🥰", keywords: "爱 喜欢 温馨" },
      { char: "😘", keywords: "飞吻 亲亲" },
      { char: "😎", keywords: "酷 墨镜 帅" },
      { char: "🤔", keywords: "思考 疑惑 嗯" },
      { char: "🤨", keywords: "疑问 挑眉" },
      { char: "😮", keywords: "惊讶 吃惊 哇" },
      { char: "😲", keywords: "震惊 惊讶" },
      { char: "🥳", keywords: "庆祝 派对 开心" },
      { char: "😭", keywords: "哭 伤心 流泪" },
      { char: "😢", keywords: "难过 哭 泪" },
      { char: "😤", keywords: "生气 哼" },
      { char: "😡", keywords: "愤怒 生气" },
      { char: "😴", keywords: "困 睡觉 晚安" },
      { char: "🤗", keywords: "拥抱 抱抱" },
    ],
  },
  {
    id: "gestures",
    label: "手势",
    items: [
      { char: "👍", keywords: "赞 好 同意 棒" },
      { char: "👎", keywords: "踩 差 反对" },
      { char: "👌", keywords: "好 没问题 ok" },
      { char: "✌️", keywords: "耶 胜利 剪刀手" },
      { char: "🤞", keywords: "保佑 祝好运" },
      { char: "🤝", keywords: "握手 合作 成交" },
      { char: "👏", keywords: "鼓掌 赞 厉害" },
      { char: "🙌", keywords: "万岁 举手 庆祝" },
      { char: "🙏", keywords: "拜托 谢谢 祈祷" },
      { char: "💪", keywords: "加油 力量 肌肉" },
      { char: "✍️", keywords: "写 记录 签名" },
      { char: "👀", keywords: "看 围观 眼睛" },
      { char: "❤️", keywords: "心 爱 喜欢" },
      { char: "🧡", keywords: "橙心 喜欢" },
      { char: "💛", keywords: "黄心 温暖" },
      { char: "💚", keywords: "绿心 生机" },
      { char: "💙", keywords: "蓝心 信任" },
      { char: "💜", keywords: "紫心 浪漫" },
      { char: "🖤", keywords: "黑心 酷" },
      { char: "💔", keywords: "心碎 伤心" },
      { char: "💯", keywords: "满分 一百 完美" },
      { char: "💥", keywords: "爆炸 碰撞" },
      { char: "✨", keywords: "闪光 闪亮 星星" },
      { char: "🔥", keywords: "火 热门 厉害" },
    ],
  },
  {
    id: "life",
    label: "日常",
    items: [
      { char: "🎉", keywords: "庆祝 彩带 派对" },
      { char: "🎊", keywords: "彩球 庆祝 祝贺" },
      { char: "🎁", keywords: "礼物 惊喜" },
      { char: "🏆", keywords: "奖杯 第一 冠军" },
      { char: "🎯", keywords: "目标 命中 靶心" },
      { char: "✅", keywords: "完成 对勾 正确" },
      { char: "❌", keywords: "错误 叉 取消" },
      { char: "❗", keywords: "感叹 注意 重要" },
      { char: "❓", keywords: "问号 疑问" },
      { char: "📌", keywords: "图钉 置顶 标记" },
      { char: "📎", keywords: "回形针 附件" },
      { char: "📝", keywords: "笔记 记录 备忘" },
      { char: "📅", keywords: "日历 日期 安排" },
      { char: "⏰", keywords: "闹钟 时间 提醒" },
      { char: "☕", keywords: "咖啡 休息" },
      { char: "🍵", keywords: "茶 喝茶" },
      { char: "🍰", keywords: "蛋糕 甜点" },
      { char: "🍕", keywords: "披萨 美食" },
      { char: "🌞", keywords: "太阳 晴天 早安" },
      { char: "🌙", keywords: "月亮 晚安" },
      { char: "⭐", keywords: "星星 收藏 推荐" },
      { char: "🌈", keywords: "彩虹 美好" },
      { char: "🚀", keywords: "火箭 上线 起飞" },
      { char: "💡", keywords: "灯泡 想法 灵感" },
    ],
  },
]

export function filterEmojis(query: string, categoryId: string): EmojiItem[] {
  const q = query.trim().toLowerCase()
  if (q) {
    const all = emojiCategories.flatMap((c) => c.items)
    return all.filter(
      (item) => item.keywords.toLowerCase().includes(q) || item.char === q,
    )
  }
  const category =
    emojiCategories.find((c) => c.id === categoryId) ?? emojiCategories[0]
  return category?.items ?? []
}

const recentStorageKey = "flockai.recentEmojis"

export function pushRecentEmoji(
  list: readonly string[],
  char: string,
  max = 12,
): string[] {
  if (!char) return [...list].slice(0, max)
  return [char, ...list.filter((item) => item !== char)].slice(0, max)
}

export function readRecentEmojis(): string[] {
  if (typeof window === "undefined") return []
  try {
    const raw = window.localStorage.getItem(recentStorageKey)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      )
      .slice(0, 12)
  } catch {
    return []
  }
}

export function writeRecentEmojis(list: readonly string[]) {
  try {
    window.localStorage.setItem(recentStorageKey, JSON.stringify([...list]))
  } catch {
    // Storage optional; recent emojis just stay in memory for this session.
  }
}
