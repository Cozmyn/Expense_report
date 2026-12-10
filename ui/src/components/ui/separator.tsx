// Adapted from Tailwind Admin React New York components @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from "react"
import * as SeparatorPrimitive from "@radix-ui/react-separator"

import { cn } from '@/lib/cn'

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  ...props
}: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      data-slot="separator"
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "tw:bg-border tw:shrink-0 tw:data-[orientation=horizontal]:h-px tw:data-[orientation=horizontal]:w-full tw:data-[orientation=vertical]:h-full tw:data-[orientation=vertical]:w-px",
        className
      )}
      {...props}
    />
  )
}

export { Separator }
