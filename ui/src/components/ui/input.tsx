// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { cn } from '@/lib/cn';

const Input = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<'input'>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      data-slot="input"
      className={cn(
        'tw:min-h-[46px] tw:w-full tw:min-w-0 tw:max-w-full tw:rounded-md tw:border tw:border-solid tw:border-input tw:bg-card tw:px-3 tw:py-2 tw:text-[length:var(--font-ui)] tw:text-foreground tw:placeholder:text-muted-foreground tw:transition-colors tw:focus-visible:border-ring tw:focus-visible:ring-2 tw:focus-visible:ring-ring tw:aria-invalid:border-destructive tw:disabled:cursor-not-allowed tw:disabled:opacity-50 tw:motion-reduce:transition-none',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
export { Input };
