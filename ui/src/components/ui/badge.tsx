// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const badgeVariants = cva('tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:border tw:border-solid tw:border-transparent tw:px-2.5 tw:py-1 tw:text-sm tw:leading-snug tw:font-medium', {
  variants: {
    variant: {
      default: 'tw:bg-primary tw:text-primary-foreground',
      neutral: 'tw:bg-muted tw:text-muted-foreground',
      outline: 'tw:border-border tw:bg-card tw:text-foreground',
      success: 'tw:bg-success-surface tw:text-success',
      warning: 'tw:bg-warning-surface tw:text-warning',
      info: 'tw:bg-info-surface tw:text-info',
      review: 'tw:bg-review-surface tw:text-review',
      destructive: 'tw:bg-danger-surface tw:text-destructive',
    },
  },
  defaultVariants: { variant: 'neutral' },
});

function Badge({ className, variant, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}
export { Badge, badgeVariants };
