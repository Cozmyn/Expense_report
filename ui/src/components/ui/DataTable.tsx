import type { ComponentProps } from 'react';
import { Table } from './table';
import { cn } from '@/lib/cn';

type DataTableProps = ComponentProps<typeof Table> & {
  density?: 'comfort' | 'compact';
  regionLabel?: string;
};

// Native table structure and caller-owned sorting, filtering, headers/actions
// remain intact. Optional named scroll regions are keyboard reachable.
export function DataTable({ containerClassName, className, containerProps, density, regionLabel, ...props }: DataTableProps) {
  return <Table containerClassName={cn('table-wrap lm-data-table', density === 'compact' && 'lm-data-table-compact', containerClassName)}
    containerProps={{ ...containerProps, ...(regionLabel ? { role: 'region', 'aria-label': regionLabel, tabIndex: 0 } : {}) }}
    className={cn('tw:w-full', className)} {...props} />;
}
