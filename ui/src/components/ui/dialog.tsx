// Adapted from Tailwind Admin React New York components @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

import { cn } from '@/lib/cn';

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'tw:fixed tw:inset-0 tw:z-[200] tw:bg-black/70 tw:data-[state=open]:animate-in tw:data-[state=closed]:animate-out tw:data-[state=closed]:fade-out-0 tw:data-[state=open]:fade-in-0',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { closeLabel: string; showCloseButton?: boolean }
>(({ className, children, closeLabel, showCloseButton = true, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'tw:fixed tw:left-1/2 tw:top-1/2 tw:z-[201] tw:grid tw:w-[calc(100%_-_2rem)] tw:max-w-lg tw:max-h-[calc(100dvh_-_2rem)] tw:overflow-y-auto tw:-translate-x-1/2 tw:-translate-y-1/2 tw:gap-4 tw:bg-card tw:text-card-foreground tw:border tw:border-border tw:p-6 tw:shadow-lg tw:duration-200 tw:rounded-lg',
        'tw:data-[state=open]:animate-in tw:data-[state=closed]:animate-out',
        'tw:data-[state=closed]:fade-out-0 tw:data-[state=open]:fade-in-0',
        'tw:data-[state=closed]:zoom-out-95 tw:data-[state=open]:zoom-in-95',
        'tw:data-[state=closed]:slide-out-to-top-[48%] tw:data-[state=open]:slide-in-from-top-[48%]',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && <DialogPrimitive.Close aria-label={closeLabel} className="tw:absolute tw:right-3 tw:top-2 tw:inline-flex tw:items-center tw:justify-center tw:size-11 tw:bg-transparent tw:hover:bg-accent tw:hover:text-accent-foreground tw:rounded-md tw:focus-visible:ring-2 tw:focus-visible:ring-ring">
        <X className="tw:h-5 tw:w-5" aria-hidden="true" />
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('tw:flex tw:flex-col tw:space-y-1.5 tw:pr-12', className)}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('tw:flex tw:flex-wrap tw:gap-2 tw:sm:justify-end tw:mt-3', className)} {...props} />
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('tw:text-lg tw:font-semibold tw:leading-none tw:tracking-tight', className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('tw:text-sm tw:text-muted-foreground', className)} {...props} />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
