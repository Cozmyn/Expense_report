// Adapted from Tailwind Admin React New York (shadcn/ui) @ 383285f4d3d462d64fd54691d1356a7f2bc89aa5; MIT notice in ui/THIRD_PARTY_NOTICES.md.
import * as React from 'react';
import { cn } from '@/lib/cn';

type TableProps = React.ComponentProps<'table'> & {
  containerClassName?: string;
  containerProps?: React.ComponentPropsWithoutRef<'div'>;
};
function Table({ className, containerClassName, containerProps, ...props }: TableProps) {
  const { className: wrapperClass, ...wrapperProps } = containerProps ?? {};
  return (
    <div {...wrapperProps} data-slot="table-container" className={cn('tw:relative tw:w-full tw:overflow-x-auto', containerClassName, wrapperClass)}>
      <table data-slot="table" className={cn('tw:w-full tw:caption-bottom tw:text-sm', className)} {...props} />
    </div>
  );
}
function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={cn('tw:[&_tr]:border-b tw:[&_tr]:border-border', className)} {...props} />;
}
function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={cn(className)} {...props} />;
}
function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return <tfoot data-slot="table-footer" className={cn('tw:border-t tw:border-border tw:bg-muted tw:font-medium', className)} {...props} />;
}
function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return <tr data-slot="table-row" className={cn('tw:border-b tw:border-border tw:hover:bg-muted/50 tw:transition-colors tw:motion-reduce:transition-none', className)} {...props} />;
}
function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return <th data-slot="table-head" className={cn('tw:px-3 tw:py-2.5 tw:text-left tw:align-middle tw:font-medium tw:text-foreground', className)} {...props} />;
}
function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td data-slot="table-cell" className={cn('tw:px-3 tw:py-2.5 tw:align-middle', className)} {...props} />;
}
function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return <caption data-slot="table-caption" className={cn('tw:mt-4 tw:text-sm tw:text-muted-foreground', className)} {...props} />;
}
export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
