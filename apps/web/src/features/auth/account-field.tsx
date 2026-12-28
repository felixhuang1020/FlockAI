import type { ComponentProps } from "react"

type FieldProps = ComponentProps<"input"> & { id: string; label: string }

export function AccountField({ id, label, ...input }: FieldProps) {
  return (
    <label htmlFor={id} className="flex flex-col gap-2 text-sm font-medium">
      {label}
      <input
        id={id}
        className="h-11 w-full rounded-md border border-input bg-card px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        {...input}
      />
    </label>
  )
}
