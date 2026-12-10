// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/cn';

// asChild preserves an existing section/article and its semantic identity.
function Card({ className, asChild = false, ...props }: React.ComponentPropsWithoutRef<'div'> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'div';
  return <Comp data-slot="card" className={cn('tw:flex tw:flex-col tw:min-w-0 tw:gap-4 tw:rounded-lg tw:border tw:border-solid tw:border-border tw:bg-card tw:p-4 tw:text-card-foreground tw:shadow-sm', className)} {...props} />;
}
function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('tw:flex tw:flex-col tw:gap-1.5', className)} {...props} />;
}
function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-title" className={cn('tw:text-lg tw:font-semibold tw:leading-snug tw:tracking-tight', className)} {...props} />;
}
function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-description" className={cn('tw:text-sm tw:text-muted-foreground', className)} {...props} />;
}
function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-action" className={cn('tw:self-start', className)} {...props} />;
}
function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('tw:min-w-0', className)} {...props} />;
}
function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('tw:flex tw:flex-wrap tw:items-center tw:gap-2', className)} {...props} />;
}
export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent };
