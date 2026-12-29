import { zhCN } from "@/lib/i18n/zh-cn"

export default function AccountLoading() {
  return (
    <main
      aria-busy="true"
      className="flex h-full min-h-48 items-center justify-center bg-panel"
    >
      <p role="status" className="text-sm text-subtle">
        {zhCN.pageState.loadingWorkspace}
      </p>
    </main>
  )
}
