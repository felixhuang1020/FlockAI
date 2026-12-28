import type { ComponentProps } from "react"

type FieldProps = ComponentProps<"input"> & { id: string; label: string }

export function AccountField({ id, label, ...input }: FieldProps) {
  return (
    <label htmlFor={id} className="flex flex-col gap-2 text-sm font-medium">
      {label}
      <input
        id={id}
        className="h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-[15px] text-ink transition-shadow outline-none placeholder:text-quiet focus:border-primary/40 focus:ring-4 focus:ring-ring/15"
        {...input}
      />
    </label>
  )
}
