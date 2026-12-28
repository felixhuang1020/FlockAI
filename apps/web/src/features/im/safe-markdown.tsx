import Markdown from "react-markdown"

export function safeMessageLink(value: string) {
  const url = URL.parse(value)
  return url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    !url.username &&
    !url.password
    ? url.href
    : undefined
}

const allowed = [
  "p",
  "strong",
  "em",
  "ul",
  "ol",
  "li",
  "blockquote",
  "pre",
  "code",
  "a",
  "br",
]

export function SafeMarkdown({ text }: { text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 wrap-anywhere [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5">
      <Markdown
        skipHtml
        allowedElements={allowed}
        unwrapDisallowed
        urlTransform={safeMessageLink}
        components={{
          a: ({ href, children }) =>
            href ? (
              <a
                href={href}
                rel="noreferrer noopener"
                referrerPolicy="no-referrer"
                target="_blank"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {text}
      </Markdown>
    </div>
  )
}
