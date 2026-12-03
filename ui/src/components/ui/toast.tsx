// Adapted from shadcn/ui New York registry @ 84bd724d97005f98b54d064aed5883b79aac1fd3; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from "react"
import * as ToastPrimitives from "@radix-ui/react-toast"
import { cva, type VariantProps } from "class-variance-authority"
import { X } from "lucide-react"

import { cn } from '@/lib/cn'

const ToastProvider = ToastPrimitives.Provider

const ToastViewport = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Viewport>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Viewport>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Viewport
    ref={ref}
    className={cn(
      "tw:fixed tw:top-0 tw:z-[230] tw:flex tw:max-h-screen tw:w-full tw:flex-col-reverse tw:p-4 tw:sm:bottom-0 tw:sm:right-0 tw:sm:top-auto tw:sm:flex-col tw:md:max-w-[420px]",
      className
    )}
    {...props}
  />
))
ToastViewport.displayName = ToastPrimitives.Viewport.displayName

const toastVariants = cva(
  "tw:group tw:pointer-events-auto tw:relative tw:flex tw:w-full tw:items-center tw:justify-between tw:space-x-2 tw:overflow-hidden tw:rounded-md tw:border tw:p-4 tw:pr-14 tw:shadow-lg tw:transition-all tw:data-[swipe=cancel]:translate-x-0 tw:data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)] tw:data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)] tw:data-[swipe=move]:transition-none tw:data-[state=open]:animate-in tw:data-[state=closed]:animate-out tw:data-[swipe=end]:animate-out tw:data-[state=closed]:fade-out-80 tw:data-[state=closed]:slide-out-to-right-full tw:data-[state=open]:slide-in-from-top-full tw:data-[state=open]:sm:slide-in-from-bottom-full",
  {
    variants: {
      variant: {
        default: "tw:border-border tw:bg-card tw:text-foreground",
        destructive:
          "destructive tw:group tw:border-destructive tw:bg-destructive tw:text-destructive-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const Toast = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Root> &
    VariantProps<typeof toastVariants>
>(({ className, variant, ...props }, ref) => {
  return (
    <ToastPrimitives.Root
      ref={ref}
      className={cn(toastVariants({ variant }), className)}
      {...props}
    />
  )
})
Toast.displayName = ToastPrimitives.Root.displayName

const ToastAction = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Action>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Action>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Action
    ref={ref}
    className={cn(
      "tw:inline-flex tw:min-h-11 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-md tw:border tw:bg-transparent tw:px-3 tw:text-sm tw:font-medium tw:transition-colors tw:hover:bg-secondary tw:focus:outline-none tw:focus:ring-1 tw:focus:ring-ring tw:disabled:pointer-events-none tw:disabled:opacity-50 tw:group-[.destructive]:border-muted/40 tw:group-[.destructive]:hover:border-destructive/30 tw:group-[.destructive]:hover:bg-destructive tw:group-[.destructive]:hover:text-destructive-foreground tw:group-[.destructive]:focus:ring-destructive",
      className
    )}
    {...props}
  />
))
ToastAction.displayName = ToastPrimitives.Action.displayName

const ToastClose = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Close>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Close> & { 'aria-label': string }
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Close
    ref={ref}
    className={cn(
      "tw:absolute tw:right-1 tw:top-1 tw:size-11 tw:inline-flex tw:items-center tw:justify-center tw:rounded-md tw:p-1 tw:text-foreground tw:transition-opacity tw:hover:text-foreground tw:focus:opacity-100 tw:focus:outline-none tw:focus:ring-1 tw:group-hover:opacity-100 tw:group-[.destructive]:text-destructive-foreground tw:group-[.destructive]:hover:text-destructive-foreground tw:group-[.destructive]:focus:ring-ring tw:group-[.destructive]:focus:ring-offset-background",
      className
    )}
    {...props}
  >
    <X className="tw:h-4 tw:w-4" aria-hidden="true" />
  </ToastPrimitives.Close>
))
ToastClose.displayName = ToastPrimitives.Close.displayName

const ToastTitle = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Title>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Title>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Title
    ref={ref}
    className={cn("tw:text-sm tw:font-semibold tw:[&+div]:text-xs", className)}
    {...props}
  />
))
ToastTitle.displayName = ToastPrimitives.Title.displayName

const ToastDescription = React.forwardRef<
  React.ComponentRef<typeof ToastPrimitives.Description>,
  React.ComponentPropsWithoutRef<typeof ToastPrimitives.Description>
>(({ className, ...props }, ref) => (
  <ToastPrimitives.Description
    ref={ref}
    className={cn("tw:text-sm tw:opacity-90", className)}
    {...props}
  />
))
ToastDescription.displayName = ToastPrimitives.Description.displayName

type ToastProps = React.ComponentPropsWithoutRef<typeof Toast>

type ToastActionElement = React.ReactElement<typeof ToastAction>

export {
  type ToastProps,
  type ToastActionElement,
  ToastProvider,
  ToastViewport,
  Toast,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastAction,
}
