// Adapted from Tailwind Admin React New York components @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { CheckIcon } from "lucide-react"

import { cn } from '@/lib/cn'

function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "tw:peer tw:border-input tw:bg-card tw:data-[state=checked]:bg-primary tw:data-[state=checked]:text-primary-foreground tw:data-[state=checked]:border-primary tw:focus-visible:border-ring tw:focus-visible:ring-ring/50 tw:aria-invalid:ring-destructive/20 tw:dark:aria-invalid:ring-destructive/40 tw:aria-invalid:border-destructive tw:size-6 tw:min-h-6 tw:min-w-6 tw:shrink-0 tw:rounded-[4px] tw:border tw:border-solid tw:shadow-xs tw:transition-shadow tw:outline-none tw:focus-visible:ring-[3px] tw:disabled:cursor-not-allowed tw:disabled:opacity-50",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="tw:flex tw:items-center tw:justify-center tw:text-current tw:transition-none"
      >
        <CheckIcon className="tw:size-3.5" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }

// Keep the native DOM event, required validation and label contract for financial forms.
export const NativeCheckbox = React.forwardRef<HTMLInputElement, Omit<React.ComponentPropsWithoutRef<'input'>, 'type'>>(
  ({ className, ...props }, ref) => <input ref={ref} type="checkbox" data-slot="native-checkbox" className={cn('tw:size-[18px] tw:min-h-[18px] tw:min-w-[18px] tw:shrink-0 tw:accent-brand-ink tw:focus-visible:ring-2 tw:focus-visible:ring-ring', className)} {...props} />
);
NativeCheckbox.displayName = 'NativeCheckbox';
