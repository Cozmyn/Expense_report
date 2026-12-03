import type { ComponentProps } from 'react';
import { Table } from './table';
import { cn } from '@/lib/cn';

// This wrapper is visual only: callers continue to supply their existing rows,
// sorting, filtering, headers, actions and native table semantics.
export function DataTable({ containerClassName, className, ...props }: ComponentProps<typeof Table>) {
  return <Table containerClassName={cn('table-wrap lm-data-table', containerClassName)}
    className={cn('tw:w-full', className)} {...props} />;
}
