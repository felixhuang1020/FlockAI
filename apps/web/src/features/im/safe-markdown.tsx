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
    <div className="flex min-w-0 flex-col gap-2 wrap-anywhere leading-6 [&_blockquote]:rounded-r-lg [&_blockquote]:border-l-2 [&_blockquote]:border-primary/50 [&_blockquote]:bg-primary/5 [&_blockquote]:py-1 [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-black/5 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[13px] [&_li]:pl-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:leading-6 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-black/5 [&_pre]:p-3 dark:[&_code]:bg-white/10 dark:[&_pre]:bg-white/8 [&_strong]:font-bold [&_ul]:list-disc [&_ul]:pl-5">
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
                className="text-brand-text underline decoration-primary/40 underline-offset-2"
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
