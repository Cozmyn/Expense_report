// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import * as LabelPrimitive from '@radix-ui/react-label';
import { cn } from '@/lib/cn';

function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn('tw:inline-flex tw:items-center tw:gap-2 tw:text-[length:var(--font-ui)] tw:leading-snug tw:font-medium tw:peer-disabled:cursor-not-allowed tw:peer-disabled:opacity-50', className)}
      {...props}
    />
  );
}
export { Label };
