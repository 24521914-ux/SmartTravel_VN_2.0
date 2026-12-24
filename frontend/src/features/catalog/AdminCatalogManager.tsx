import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { ConfirmDialog, StatusBadge } from '../../shared/patterns';
import { DataTable, type DataTableColumnMeta } from '../../shared/patterns/DataTable';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  Textarea,
} from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '../../shared/ui/Popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '../../shared/ui/Sheet';
import { PlaceLocationEditor } from './PlaceLocationEditor';

type Field = {
  key: string;
  labelVi: string;
  labelEn: string;
  kind?: 'number' | 'boolean' | 'list' | 'reference';
  options?: string[];
  source?: string;
  multiple?: boolean;
  min?: number;
  max?: number;
};

const NONE_SENTINEL = '__NONE__';

const definitions: Record<string, { labelVi: string; labelEn: string; id: string; fields: Field[] }> = {
  places: {
    labelVi: 'Địa điểm',
    labelEn: 'Places',
    id: 'place_id',
    fields: [
      { key: 'name', labelVi: 'Tên địa điểm', labelEn: 'Place name' },
      { key: 'address', labelVi: 'Địa chỉ đầy đủ', labelEn: 'Full address' },
      { key: 'latitude', labelVi: 'Vĩ độ', labelEn: 'Latitude', kind: 'number', min: -90, max: 90 },
      { key: 'longitude', labelVi: 'Kinh độ', labelEn: 'Longitude', kind: 'number', min: -180, max: 180 },
      { key: 'category_ids', labelVi: 'Danh mục', labelEn: 'Categories', kind: 'reference', source: 'categories', multiple: true },
      { key: 'tag_ids', labelVi: 'Nhãn', labelEn: 'Tags', kind: 'reference', source: 'tags', multiple: true },
      { key: 'amenity_ids', labelVi: 'Tiện ích', labelEn: 'Amenities', kind: 'reference', source: 'amenities', multiple: true },
      { key: 'geographic_unit_id', labelVi: 'Đơn vị hành chính', labelEn: 'Geographic unit', kind: 'reference', source: 'geographic-units' },
      { key: 'destination_ids', labelVi: 'Điểm đến', labelEn: 'Destinations', kind: 'reference', source: 'destinations', multiple: true },
      { key: 'price', labelVi: 'Giá (VND; để trống nếu chưa biết)', labelEn: 'Price (VND; blank if unknown)', kind: 'number', min: 0 },
      { key: 'media_keys', labelVi: 'Mã tài nguyên ảnh đã duyệt (mỗi dòng một mã)', labelEn: 'Approved media keys (one per line)', kind: 'list' },
    ],
  },
  'geographic-units': {
    labelVi: 'Địa lý',
    labelEn: 'Geographic units',
    id: 'id',
    fields: [
      { key: 'name', labelVi: 'Tên đơn vị', labelEn: 'Unit name' },
      { key: 'level', labelVi: 'Cấp', labelEn: 'Level', options: ['COUNTRY', 'PROVINCE', 'DISTRICT', 'WARD'] },
      { key: 'parent_id', labelVi: 'Đơn vị cha', labelEn: 'Parent unit', kind: 'reference', source: 'geographic-units' },
      { key: 'aliases', labelVi: 'Tên gọi khác (mỗi dòng một tên)', labelEn: 'Aliases (one per line)', kind: 'list' },
    ],
  },
  destinations: {
    labelVi: 'Điểm đến',
    labelEn: 'Destinations',
    id: 'destination_id',
    fields: [
      { key: 'name', labelVi: 'Tên điểm đến', labelEn: 'Destination name' },
      { key: 'geographic_unit_ids', labelVi: 'Đơn vị hành chính', labelEn: 'Geographic units', kind: 'reference', source: 'geographic-units', multiple: true },
    ],
  },
  categories: {
    labelVi: 'Danh mục',
    labelEn: 'Categories',
    id: 'id',
    fields: [
      { key: 'name', labelVi: 'Tên danh mục', labelEn: 'Category name' },
      { key: 'active', labelVi: 'Đang hoạt động', labelEn: 'Active', kind: 'boolean' },
    ],
  },
  tags: {
    labelVi: 'Nhãn',
    labelEn: 'Tags',
    id: 'id',
    fields: [
      { key: 'name', labelVi: 'Tên nhãn', labelEn: 'Tag name' },
      { key: 'active', labelVi: 'Đang hoạt động', labelEn: 'Active', kind: 'boolean' },
    ],
  },
  amenities: {
    labelVi: 'Tiện ích',
    labelEn: 'Amenities',
    id: 'id',
    fields: [
      { key: 'name', labelVi: 'Tên tiện ích', labelEn: 'Amenity name' },
      { key: 'active', labelVi: 'Đang hoạt động', labelEn: 'Active', kind: 'boolean' },
    ],
  },
  offerings: {
    labelVi: 'Dịch vụ',
    labelEn: 'Offerings',
    id: 'offering_id',
    fields: [
      { key: 'name', labelVi: 'Tên dịch vụ', labelEn: 'Offering name' },
      { key: 'place_id', labelVi: 'Địa điểm', labelEn: 'Place', kind: 'reference', source: 'places' },
      { key: 'type', labelVi: 'Loại dịch vụ', labelEn: 'Type', options: ['SERVICE', 'TOUR', 'EVENT', 'ACTIVITY', 'EXPERIENCE'] },
      { key: 'price', labelVi: 'Giá (VND)', labelEn: 'Price (VND)', kind: 'number', min: 0 },
    ],
  },
};

const rowId = (row: Resource, key: string) =>
  String(row[key] ?? row.id ?? row.place_id ?? row.category_id ?? row.tag_id ?? row.amenity_id ?? row.geographic_unit_id ?? row.destination_id ?? row.offering_id ?? '');

export function AdminCatalogManager({ travel }: { travel: TravelClient }) {
  const { text } = useAppPreferences();
  const [kind, setKind] = useState('places');
  const [rows, setRows] = useState<Resource[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Resource>({});
  const [references, setReferences] = useState<Record<string, Resource[]>>({});
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const generation = useRef(0);
  const definition = definitions[kind];
  const base = `/admin/${kind}`;

  async function load(next?: string) {
    const current = generation.current;
    const page = await travel.read<Page>('catalog', `${base}${next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
    if (current !== generation.current) return;
    setRows(old => (next ? [...old, ...page.items] : page.items));
    setCursor(page.next_cursor ?? null);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : text('Không thể lưu thay đổi.', 'Could not save changes.'));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    ++generation.current;
    setRows([]);
    setSelected(null);
    setEditing(false);
    setCursor(null);
    void run(() => load());
  }, [kind, travel]);

  async function edit(row?: Resource) {
    const detail = row
      ? await travel.read<Resource>('catalog', `${base}/${encodeURIComponent(rowId(row, definition.id))}`)
      : null;
    const sources = [...new Set(definition.fields.flatMap(f => (f.source ? [f.source] : [])))];
    const entries = await Promise.all(
      sources.map(async source => {
        const all: Resource[] = [];
        let next: string | null | undefined;
        do {
          const page = await travel.read<Page>(
            'catalog',
            `/admin/${source}?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`,
          );
          all.push(...page.items);
          next = page.next_cursor;
        } while (next);
        return [source, all] as const;
      }),
    );
    setReferences(Object.fromEntries(entries));
    setSelected(detail);
    setValues(detail ?? { name: '', active: true, currency: 'VND' });
    setEditing(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const body: Resource = {};
      for (const field of definition.fields) {
        const value = values[field.key];
        if (value !== undefined && value !== '') body[field.key] = value;
        else if (field.key === 'price' && kind === 'places') body.price = null;
        else if (field.key === 'parent_id') body.parent_id = null;
      }
      if (kind === 'places' || kind === 'offerings') body.currency = 'VND';
      if (selected) {
        await travel.mutate('catalog', `${base}/${encodeURIComponent(rowId(selected, definition.id))}`, body, 'PATCH', Number(selected.version));
      } else {
        await travel.mutate('catalog', base, body);
      }
      setEditing(false);
      await load();
      setMessage(text('Đã lưu dữ liệu.', 'Record saved.'));
    });
  }

  const columns = useMemo(
    () => [
      {
        accessorKey: 'name',
        header: text('Tên bản ghi', 'Name'),
        cell: ({ row }: { row: { original: Resource } }) => (
          <span className="font-semibold text-[var(--color-heading)]">{String(row.original.name ?? '—')}</span>
        ),
      },
      {
        id: 'status',
        header: text('Trạng thái', 'Status'),
        cell: ({ row }: { row: { original: Resource } }) => {
          const r = row.original;
          const st = r.status ?? (r.active === false ? 'DISABLED' : r.active === true ? 'ACTIVE' : null);
          return st ? <StatusBadge status={st} /> : <span className="text-[var(--color-text-secondary)]">—</span>;
        },
      },
      {
        id: 'actions',
        header: text('Thao tác', 'Actions'),
        enableSorting: false,
        meta: { align: 'right', stickyRight: true } satisfies DataTableColumnMeta,
        cell: ({ row }: { row: { original: Resource } }) => {
          const r = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void run(() => edit(r))}>
                {text(`Chi tiết / sửa`, `Edit`)}
              </Button>
              {kind === 'offerings' && (
                <>
                  {(['PUBLISHED', 'HIDDEN'] as const).map(status => (
                    <Button
                      key={status}
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const id = rowId(r, definition.id);
                          const current = await travel.read<Resource>('catalog', `${base}/${encodeURIComponent(id)}`);
                          await travel.mutate('catalog', `${base}/${encodeURIComponent(id)}`, { status }, 'PATCH', Number(current.version));
                          await load();
                          setMessage(
                            status === 'PUBLISHED'
                              ? text('Đã công khai dịch vụ.', 'Offering published.')
                              : text('Đã ẩn dịch vụ.', 'Offering hidden.'),
                          );
                        })
                      }
                    >
                      {status === 'PUBLISHED' ? text('Công khai', 'Publish') : text('Ẩn', 'Hide')}
                    </Button>
                  ))}
                </>
              )}
              <Button
                type="button"
                variant="subtle"
                size="sm"
                disabled={busy}
                className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                onClick={() => setDeleteTarget(r)}
              >
                {text('Xóa', 'Delete')}
              </Button>
            </div>
          );
        },
      },
    ],
    [base, busy, definition.id, kind, text, travel],
  );

  return (
    <section aria-label={text('Quản lý danh mục du lịch', 'Tourism Catalog Management')}>
      <Card kind="panel">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>{text('Danh mục du lịch', 'Tourism Catalog')}</CardTitle>
            <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
              {text(
                'Quản lý 7 nhóm tài nguyên: địa điểm, đơn vị địa lý, điểm đến, danh mục, nhãn, tiện ích và dịch vụ.',
                'Manage 7 resource groups: places, geographic units, destinations, categories, tags, amenities, and offerings.',
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={kind} disabled={busy} onValueChange={setKind}>
              <SelectTrigger
                id="admin-catalog-kind"
                aria-label={text('Nhóm dữ liệu', 'Resource Group')}
                className="h-10 min-h-10 w-[180px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(definitions).map(([key, d]) => (
                  <SelectItem key={key} value={key}>{text(d.labelVi, d.labelEn)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="primary" size="sm" icon="plus" disabled={busy} onClick={() => void run(() => edit())}>
              {text(`Thêm ${definition.labelVi.toLowerCase()}`, `Add ${definition.labelEn.toLowerCase()}`)}
            </Button>
            <Button type="button" variant="outline" size="sm" icon="refresh" disabled={busy} onClick={() => void run(() => load())}>
              {text('Tải lại danh mục', 'Reload catalog')}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {message && (
            <p role="status" className="m-0 rounded-[10px] bg-[var(--status-success-bg)] px-3 py-2 text-[14px] text-[var(--status-success-fg)]">
              {message}
            </p>
          )}

          <DataTable
            ariaLabel={text('Bảng danh mục du lịch', 'Catalog table')}
            data={rows}
            columns={columns}
            getRowId={r => rowId(r, definition.id)}
            loading={busy}
            error={error}
            onRetry={() => void run(() => load())}
            paginationMode="cursor"
            hasMore={Boolean(cursor)}
            loadingMore={busy}
            onLoadMore={() => { if (cursor) void run(() => load(cursor)); }}
            selectionResetKey={kind}
            emptyTitle={text('Chưa có dữ liệu', 'No records yet')}
            emptyDescription={text('Chưa có dữ liệu trong nhóm này.', 'No data in this group yet.')}
          />
        </CardContent>
      </Card>

      {/* Edit / Create Right Sheet */}
      <Sheet open={editing} onOpenChange={open => { if (!open && !busy) setEditing(false); }}>
        <SheetContent side="right" closeLabel={text('Đóng ngăn chỉnh sửa', 'Close editor')} className="w-full max-w-[600px] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>
              {selected
                ? text(`Sửa ${definition.labelVi.toLowerCase()}`, `Edit ${definition.labelEn.toLowerCase()}`)
                : text(`Thêm ${definition.labelVi.toLowerCase()}`, `Add ${definition.labelEn.toLowerCase()}`)}
            </SheetTitle>
            <SheetDescription>
              {text('Cập nhật thông tin và bấm Lưu danh mục để áp dụng.', 'Update fields and click Save to persist.')}
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={e => void save(e)} className="mt-5 flex flex-col gap-4">
            {kind === 'places' && (
              <PlaceLocationEditor
                key={selected ? rowId(selected, definition.id) : 'new-place'}
                name={String(values.name ?? '')}
                address={String(values.address ?? '')}
                latitude={values.latitude}
                longitude={values.longitude}
                area={String(references['geographic-units']?.find(row => rowId(row, 'id') === values.geographic_unit_id)?.name ?? '')}
                onChange={location => setValues(previous => ({ ...previous, ...location }))}
              />
            )}

            {definition.fields.map(field => {
              const fieldId = `catalog-field-${field.key}`;
              const fieldLabel = text(field.labelVi, field.labelEn);

              if (field.options || field.source) {
                if (field.multiple) {
                  const selectedIds = Array.isArray(values[field.key]) ? (values[field.key] as string[]) : [];
                  const allOpts = (references[field.source!] ?? []).map(r => ({
                    value: rowId(r, definitions[field.source!].id),
                    label: String(r.name ?? rowId(r, definitions[field.source!].id)),
                  }));
                  return (
                    <FormField key={field.key} id={fieldId} label={fieldLabel}>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button id={fieldId} type="button" variant="outline" className="w-full justify-between font-normal">
                            <span className="truncate">
                              {selectedIds.length > 0
                                ? text(`Đã chọn ${selectedIds.length}`, `${selectedIds.length} selected`)
                                : text('Chưa chọn', 'None selected')}
                            </span>
                            <Icon name="chevronDown" size={16} />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="max-h-64 w-[var(--radix-popover-trigger-width)] overflow-y-auto p-1.5">
                          <div className="flex flex-col gap-1">
                            {allOpts.map(opt => {
                              const checked = selectedIds.includes(opt.value);
                              return (
                                <label
                                  key={opt.value}
                                  className={cn(
                                    'flex min-h-9 cursor-pointer items-center gap-2 rounded-[8px] px-2 py-1.5 text-[14px]',
                                    checked && 'bg-[var(--selection-bg)] font-semibold text-[var(--selection-fg)]',
                                  )}
                                >
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={val => {
                                      setValues(v => {
                                        const cur = Array.isArray(v[field.key]) ? (v[field.key] as string[]) : [];
                                        return {
                                          ...v,
                                          [field.key]: val === true ? [...cur, opt.value] : cur.filter(x => x !== opt.value),
                                        };
                                      });
                                    }}
                                  />
                                  <span className="truncate">{opt.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </FormField>
                  );
                }

                const refOptions = field.options
                  ? field.options.map(o => ({ value: o, label: o }))
                  : (references[field.source!] ?? [])
                      .filter(r => !(field.key === 'parent_id' && selected && rowId(r, definitions[field.source!].id) === rowId(selected, definition.id)))
                      .map(r => {
                        const id = rowId(r, definitions[field.source!].id);
                        return { value: id, label: String(r.name ?? id) };
                      });

                return (
                  <FormField key={field.key} id={fieldId} label={fieldLabel}>
                    <Select
                      value={String(values[field.key] ?? '') || NONE_SENTINEL}
                      onValueChange={val => setValues(v => ({ ...v, [field.key]: val === NONE_SENTINEL ? '' : val }))}
                    >
                      <SelectTrigger id={fieldId} aria-label={fieldLabel}>
                        <SelectValue placeholder={text('Chưa chọn', 'None')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_SENTINEL}>{text('Chưa chọn', 'None')}</SelectItem>
                        {refOptions.map(opt => (
                          <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                );
              }

              if (field.kind === 'boolean') {
                return (
                  <label key={field.key} className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] font-medium">
                    <Checkbox
                      checked={Boolean(values[field.key])}
                      onCheckedChange={val => setValues(v => ({ ...v, [field.key]: val === true }))}
                    />
                    <span>{fieldLabel}</span>
                  </label>
                );
              }

              if (field.kind === 'list') {
                return (
                  <FormField key={field.key} id={fieldId} label={fieldLabel}>
                    <Textarea
                      id={fieldId}
                      value={(Array.isArray(values[field.key]) ? (values[field.key] as string[]) : []).join('\n')}
                      onChange={e => setValues(v => ({ ...v, [field.key]: e.target.value.split('\n').filter(Boolean) }))}
                    />
                  </FormField>
                );
              }

              return (
                <FormField key={field.key} id={fieldId} label={fieldLabel}>
                  <Input
                    id={fieldId}
                    required={field.key === 'name'}
                    type={field.kind === 'number' ? 'number' : 'text'}
                    step="any"
                    min={field.min}
                    max={field.max}
                    maxLength={1024}
                    value={String(values[field.key] ?? '')}
                    onChange={e => {
                      const nextVal = field.kind === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value;
                      setValues(v => ({ ...v, [field.key]: nextVal }));
                    }}
                  />
                </FormField>
              );
            })}

            <div className="mt-2 flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(false)}>
                {text('Hủy chỉnh sửa', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={busy}>
                {text('Lưu danh mục', 'Save')}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null); }}
        title={text(`Ngừng sử dụng "${String(deleteTarget?.name ?? '')}"?`, `Deactivate "${String(deleteTarget?.name ?? '')}"?`)}
        description={text('Bản ghi được lưu lại để bảo toàn lịch sử.', 'The record will be retained for audit history.')}
        confirmLabel={text('Xác nhận xóa', 'Confirm delete')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={busy}
        onConfirm={() => {
          if (!deleteTarget) return;
          const row = deleteTarget;
          setDeleteTarget(null);
          void run(async () => {
            const id = rowId(row, definition.id);
            const detail = await travel.read<Resource>('catalog', `${base}/${encodeURIComponent(id)}`);
            await travel.mutate('catalog', `${base}/${encodeURIComponent(id)}`, undefined, 'DELETE', Number(detail.version));
            await load();
            setMessage(text('Đã ngừng sử dụng bản ghi; dữ liệu lịch sử vẫn được giữ lại.', 'Record deactivated; history preserved.'));
          });
        }}
      />
    </section>
  );
}
