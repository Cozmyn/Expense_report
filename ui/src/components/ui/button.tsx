// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/cn';

const buttonVariants = cva(
  'tw:inline-flex tw:items-center tw:justify-center tw:gap-2 tw:whitespace-normal tw:rounded-md tw:border tw:border-solid tw:border-transparent tw:text-[length:var(--font-ui)] tw:font-semibold tw:transition-colors tw:focus-visible:ring-2 tw:focus-visible:ring-ring tw:focus-visible:ring-offset-2 tw:focus-visible:ring-offset-background tw:disabled:pointer-events-none tw:disabled:opacity-50 tw:[&_svg]:pointer-events-none tw:[&_svg]:shrink-0 tw:motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default: 'tw:bg-primary tw:text-primary-foreground tw:hover:bg-primary-hover',
        destructive: 'tw:bg-destructive tw:text-destructive-foreground tw:hover:opacity-90',
        outline: 'tw:border-input tw:bg-card tw:text-brand-ink tw:hover:bg-accent',
        secondary: 'tw:bg-secondary tw:text-secondary-foreground tw:hover:bg-accent',
        ghost: 'tw:bg-transparent tw:text-foreground tw:hover:bg-accent tw:hover:text-accent-foreground',
        link: 'tw:bg-transparent tw:text-brand-ink tw:underline-offset-4 tw:hover:underline',
      },
      size: {
        default: 'tw:min-h-11 tw:px-4 tw:py-2',
        sm: 'tw:min-h-11 tw:px-3 tw:py-2',
        lg: 'tw:min-h-12 tw:px-6 tw:py-3',
        icon: 'tw:min-h-11 tw:min-w-11 tw:p-2',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

// Do not default the HTML type: callers retain native submit semantics.
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp ref={ref} data-slot="button" data-variant={variant ?? 'default'} data-size={size ?? 'default'} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
  },
);
Button.displayName = 'Button';
export { Button, buttonVariants };
