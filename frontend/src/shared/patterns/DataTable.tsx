import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../lib/cn';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Icon } from '../ui/Icon';
import { Skeleton } from '../ui/Skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/Select';
import { EmptyState } from './EmptyState';
import { ErrorState } from './ErrorState';

export interface DataTableColumnMeta {
  align?: 'left' | 'right';
  numeric?: boolean;
  stickyRight?: boolean;
  headerClassName?: string;
  cellClassName?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  ariaLabel: string;
  getRowId?: (row: T, index: number) => string;
  comfortable?: boolean;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  enableRowSelection?: boolean;
  isRowSelectable?: (row: T) => boolean;
  rowSelectionLabel?: (row: T) => string;
  bulkActions?: (selectedRows: T[], clearSelection: () => void) => ReactNode;
  selectionResetKey?: string | number;
  paginationMode?: 'none' | 'client' | 'cursor';
  initialPageSize?: number;
  pageSizeOptions?: number[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  rowClassName?: (row: T) => string;
  testId?: string;
}

export function DataTable<T>({
  data,
  columns,
  ariaLabel,
  getRowId,
  comfortable = false,
  loading = false,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  enableRowSelection = false,
  isRowSelectable,
  rowSelectionLabel,
  bulkActions,
  selectionResetKey,
  paginationMode = 'client',
  initialPageSize = 20,
  pageSizeOptions = [10, 20, 50],
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  rowClassName,
  testId,
}: DataTableProps<T>) {
  const { text } = useAppPreferences();
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: initialPageSize });

  // Clear selection whenever caller filter/tab key changes
  useEffect(() => {
    setRowSelection({});
    setPagination(prev => (prev.pageIndex === 0 ? prev : { ...prev, pageIndex: 0 }));
  }, [selectionResetKey]);

  const tableColumns = useMemo<ColumnDef<T, unknown>[]>(() => {
    if (!enableRowSelection) return columns;
    const selectCol: ColumnDef<T, unknown> = {
      id: '__select__',
      enableSorting: false,
      header: ({ table }) => {
        const selectableRows = table.getRowModel().rows.filter(r => r.getCanSelect());
        const selectedCount = selectableRows.filter(r => r.getIsSelected()).length;
        const allSelected = selectableRows.length > 0 && selectedCount === selectableRows.length;
        const someSelected = selectedCount > 0 && !allSelected;
        return (
          <Checkbox
            aria-label={text('Chọn tất cả dòng trên trang này', 'Select all rows on this page')}
            checked={allSelected ? true : someSelected ? 'indeterminate' : false}
            disabled={selectableRows.length === 0}
            onCheckedChange={val => {
              const shouldSelect = val === true;
              setRowSelection(prev => {
                const next = { ...prev };
                for (const row of selectableRows) {
                  if (shouldSelect) next[row.id] = true;
                  else delete next[row.id];
                }
                return next;
              });
            }}
          />
        );
      },
      cell: ({ row }) => (
        <Checkbox
          aria-label={
            rowSelectionLabel
              ? rowSelectionLabel(row.original)
              : text(`Chọn dòng ${row.index + 1}`, `Select row ${row.index + 1}`)
          }
          checked={row.getIsSelected()}
          disabled={!row.getCanSelect()}
          onCheckedChange={row.getToggleSelectedHandler()}
        />
      ),
      meta: { headerClassName: 'w-11', cellClassName: 'w-11' } satisfies DataTableColumnMeta,
    };
    return [selectCol, ...columns];
  }, [columns, enableRowSelection, rowSelectionLabel, text]);

  const table = useReactTable({
    data,
    columns: tableColumns,
    state: {
      sorting,
      rowSelection,
      ...(paginationMode === 'client' ? { pagination } : {}),
    },
    getRowId,
    enableRowSelection: enableRowSelection
      ? row => (isRowSelectable ? isRowSelectable(row.original) : true)
      : false,
    onSortingChange: updater => {
      setSorting(updater);
      setRowSelection({});
      setPagination(prev => ({ ...prev, pageIndex: 0 }));
    },
    onRowSelectionChange: setRowSelection,
    onPaginationChange: updater => {
      setPagination(updater);
      setRowSelection({});
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    ...(paginationMode === 'client' ? { getPaginationRowModel: getPaginationRowModel() } : {}),
  });

  const rows = table.getRowModel().rows;
  const selectedRows = table
    .getSelectedRowModel()
    .rows.map(r => r.original);
  const clearSelection = () => setRowSelection({});

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  const totalRows = data.length;
  const rangeStart = paginationMode === 'client' && totalRows > 0
    ? pagination.pageIndex * pagination.pageSize + 1
    : 0;
  const rangeEnd = paginationMode === 'client'
    ? Math.min(totalRows, (pagination.pageIndex + 1) * pagination.pageSize)
    : totalRows;

  return (
    <div className="flex w-full flex-col gap-3" data-testid={testId}>
      {enableRowSelection && selectedRows.length > 0 && (
        <div
          role="region"
          aria-label={text('Thao tác hàng loạt', 'Bulk actions')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--selection-border)] bg-[var(--selection-bg)] px-4 py-2.5 text-[14px] leading-[20px] text-[var(--selection-fg)]"
        >
          <span className="font-semibold tabular-nums">
            {text(`Đã chọn ${selectedRows.length} dòng`, `${selectedRows.length} selected`)}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {bulkActions?.(selectedRows, clearSelection)}
            <Button type="button" variant="outline" size="sm" onClick={clearSelection}>
              {text('Bỏ chọn', 'Clear selection')}
            </Button>
          </div>
        </div>
      )}

      <div className="w-full overflow-x-auto rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)]">
        <table
          aria-label={ariaLabel}
          className="w-full min-w-[640px] border-collapse text-[14px] leading-[20px] text-[var(--color-text-primary)]"
        >
          <thead className="bg-[var(--color-surface-subtle)]">
            {table.getHeaderGroups().map(headerGroup => (
              <tr key={headerGroup.id} className="border-b border-[var(--color-border)]">
                {headerGroup.headers.map(header => {
                  const meta = (header.column.columnDef.meta ?? {}) as DataTableColumnMeta;
                  const isRight = meta.numeric || meta.align === 'right';
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  const ariaSort = !canSort
                    ? undefined
                    : sortDir === 'asc'
                      ? 'ascending'
                      : sortDir === 'desc'
                        ? 'descending'
                        : 'none';

                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={ariaSort}
                      className={cn(
                        'min-h-12 px-3 py-3 text-[13px] leading-[18px] font-semibold text-[var(--color-text-secondary)] whitespace-nowrap',
                        isRight ? 'text-right tabular-nums' : 'text-left',
                        meta.stickyRight &&
                          'sticky right-0 z-[var(--z-table-sticky)] border-l border-[var(--color-border)] bg-[var(--color-surface-subtle)]',
                        meta.headerClassName,
                      )}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <Button
                          type="button"
                          variant="subtle"
                          size="sm"
                          onClick={header.column.getToggleSortingHandler()}
                          className={cn(
                            'h-auto min-h-8 gap-1 px-1.5 py-1 text-[13px] font-semibold text-[var(--color-text-secondary)] hover:text-[var(--color-heading)]',
                            isRight && 'ml-auto',
                          )}
                        >
                          <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                          <Icon
                            name={sortDir === 'asc' ? 'arrowUp' : sortDir === 'desc' ? 'arrowDown' : 'chevronDown'}
                            size={14}
                            className={cn(!sortDir && 'opacity-40')}
                          />
                        </Button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`} className="border-b border-[var(--color-border)] last:border-b-0">
                  {table.getAllColumns().map(col => (
                    <td key={col.id} className="px-3 py-3.5">
                      <Skeleton className="h-4 w-full max-w-[160px]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={table.getAllColumns().length} className="p-6">
                  <EmptyState
                    title={emptyTitle ?? text('Chưa có dữ liệu', 'No records yet')}
                    description={emptyDescription ?? text('Không có bản ghi nào phù hợp với bộ lọc hiện tại.', 'No records match the current filters.')}
                    action={emptyAction}
                  />
                </td>
              </tr>
            ) : (
              rows.map(row => {
                const isSelected = row.getIsSelected();
                return (
                  <tr
                    key={row.id}
                    data-state={isSelected ? 'selected' : undefined}
                    className={cn(
                      'border-b border-[var(--color-border)] last:border-b-0 transition-colors',
                      comfortable ? 'min-h-14' : 'min-h-12',
                      isSelected ? 'bg-[var(--selection-bg)]' : 'bg-[var(--color-surface)] hover:bg-[var(--color-surface-subtle)]',
                      rowClassName?.(row.original),
                    )}
                  >
                    {row.getVisibleCells().map(cell => {
                      const meta = (cell.column.columnDef.meta ?? {}) as DataTableColumnMeta;
                      const isRight = meta.numeric || meta.align === 'right';
                      return (
                        <td
                          key={cell.id}
                          className={cn(
                            'px-3 align-middle text-[14px] leading-[20px] text-[var(--color-text-primary)]',
                            comfortable ? 'py-3.5' : 'py-2.5',
                            isRight ? 'text-right tabular-nums' : 'text-left',
                            meta.stickyRight &&
                              cn(
                                'sticky right-0 z-[var(--z-table-sticky)] border-l border-[var(--color-border)] whitespace-nowrap',
                                isSelected ? 'bg-[var(--selection-bg)]' : 'bg-[var(--color-surface)]',
                              ),
                            meta.cellClassName,
                          )}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {paginationMode === 'client' && totalRows > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="tabular-nums">
              {text(
                `Hiển thị ${rangeStart}–${rangeEnd} / ${totalRows} bản ghi`,
                `Showing ${rangeStart}–${rangeEnd} of ${totalRows}`,
              )}
            </span>
            <div className="flex items-center gap-2">
              <span>{text('Số dòng:', 'Rows:')}</span>
              <Select
                value={String(pagination.pageSize)}
                onValueChange={val => {
                  setRowSelection({});
                  setPagination({ pageIndex: 0, pageSize: Number(val) });
                }}
              >
                <SelectTrigger
                  aria-label={text('Số dòng mỗi trang', 'Rows per page')}
                  className="h-9 min-h-9 w-[76px] px-2.5 text-[13px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pageSizeOptions.map(opt => (
                    <SelectItem key={opt} value={String(opt)}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              {text('Trước', 'Previous')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              {text('Sau', 'Next')}
            </Button>
          </div>
        </div>
      )}

      {paginationMode === 'cursor' && hasMore && onLoadMore && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-[var(--color-text-secondary)] tabular-nums">
            {text(`Đang hiển thị ${totalRows} bản ghi`, `Showing ${totalRows} records`)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={loadingMore}
            disabled={loadingMore || loading}
            onClick={onLoadMore}
          >
            {text('Xem thêm', 'Load more')}
          </Button>
        </div>
      )}
    </div>
  );
}
