// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { cn } from '@/lib/cn';

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="skeleton" aria-hidden="true" className={cn('tw:animate-pulse tw:rounded-md tw:bg-muted tw:motion-reduce:animate-none', className)} {...props} />;
}
export { Skeleton };
