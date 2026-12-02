// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const alertVariants = cva('tw:relative tw:w-full tw:min-w-0 tw:rounded-lg tw:border tw:border-solid tw:p-4 tw:text-sm tw:leading-relaxed tw:[&>svg]:shrink-0', {
  variants: {
    variant: {
      default: 'tw:border-border tw:bg-card tw:text-foreground',
      destructive: 'tw:border-destructive tw:bg-danger-surface tw:text-destructive',
      success: 'tw:border-success tw:bg-success-surface tw:text-success',
      warning: 'tw:border-warning tw:bg-warning-surface tw:text-warning',
      info: 'tw:border-info tw:bg-info-surface tw:text-info',
    },
  },
  defaultVariants: { variant: 'default' },
});

const Alert = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>>(
  ({ className, variant, role = 'alert', ...props }, ref) => (
    <div ref={ref} role={role} data-slot="alert" data-variant={variant || 'default'} className={cn(alertVariants({ variant }), className)} {...props} />
  ),
);
Alert.displayName = 'Alert';
function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-title" className={cn('tw:mb-1 tw:font-semibold tw:leading-snug', className)} {...props} />;
}
function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="alert-description" className={cn('tw:text-sm tw:leading-relaxed', className)} {...props} />;
}
export { Alert, AlertTitle, AlertDescription };
