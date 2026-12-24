import { type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { Resource } from '../../shared/api';
import { Button, FormField, Icon, Input, ProtectedImage, Textarea } from '../../shared/ui';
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

export interface QuickEditDraft {
  placeId: string;
  version: number;
  name: string;
  description: string;
  category: string;
  servicesText: string;
  geographicUnitId: string;
  latitude: string;
  longitude: string;
  googleMapsUrl: string;
  retainedImageUrls: string[];
}

export interface QuickEditApproveSheetProps {
  draft: QuickEditDraft | null;
  saving: boolean;
  error: string;
  geoUnits: Resource[];
  categories: Resource[];
  onChange: (next: QuickEditDraft | null) => void;
  onSubmit: (e: FormEvent) => void;
}

const NONE_SENTINEL = '__NONE__';

export function QuickEditApproveSheet({
  draft,
  saving,
  error,
  geoUnits,
  categories,
  onChange,
  onSubmit,
}: QuickEditApproveSheetProps) {
  const { text } = useAppPreferences();

  return (
    <Sheet open={Boolean(draft)} onOpenChange={open => { if (!open && !saving) onChange(null); }}>
      <SheetContent
        side="right"
        closeLabel={text('Đóng ngăn sửa nhanh', 'Close quick-edit drawer')}
        className="w-full max-w-[560px] overflow-y-auto"
      >
        <SheetHeader>
          <SheetTitle>{text('Sửa nhanh & Duyệt địa điểm', 'Quick-Edit & Approve Place')}</SheetTitle>
          <SheetDescription>
            {text(
              'Chuẩn hóa tên, mô tả, tỉnh/thành, tọa độ địa lý và loại bỏ ảnh chưa đạt chuẩn trước khi xuất bản.',
              'Refine title, description, province/city, coordinates, and remove unsuitable photos before publishing.',
            )}
          </SheetDescription>
        </SheetHeader>

        {draft && (
          <form onSubmit={onSubmit} className="mt-5 flex flex-col gap-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-3 py-2.5 text-[14px] font-medium text-[var(--status-error-fg)]"
              >
                <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <FormField id="qe-place-name" label={text('Tên địa điểm / cơ sở', 'Place / Branch Name')} required>
              <Input
                id="qe-place-name"
                required
                value={draft.name}
                onChange={e => onChange({ ...draft, name: e.target.value })}
              />
            </FormField>

            <FormField id="qe-place-geo" label={text('Tỉnh/Thành · Đơn vị hành chính', 'Province / Geographic Unit')} required>
              <Select
                value={draft.geographicUnitId || NONE_SENTINEL}
                onValueChange={val => onChange({ ...draft, geographicUnitId: val === NONE_SENTINEL ? '' : val })}
              >
                <SelectTrigger id="qe-place-geo" aria-label={text('Đơn vị hành chính', 'Geographic Unit')}>
                  <SelectValue placeholder={text('— Chọn Tỉnh/Thành / Đơn vị hành chính —', '— Select Province / Geographic Unit —')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL}>
                    {text('— Chọn Tỉnh/Thành / Đơn vị hành chính —', '— Select Province / Geographic Unit —')}
                  </SelectItem>
                  {geoUnits.map(g => {
                    const gid = String(g.id ?? g.geographic_unit_id ?? '');
                    return (
                      <SelectItem key={gid} value={gid}>
                        {`${String(g.name ?? '')}${g.level ? ` (${String(g.level)})` : ''}`}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField id="qe-place-lat" label={text('Vĩ độ', 'Latitude')} required>
                <Input
                  id="qe-place-lat"
                  type="number"
                  step="any"
                  required
                  value={draft.latitude}
                  onChange={e => onChange({ ...draft, latitude: e.target.value })}
                />
              </FormField>
              <FormField id="qe-place-lon" label={text('Kinh độ', 'Longitude')} required>
                <Input
                  id="qe-place-lon"
                  type="number"
                  step="any"
                  required
                  value={draft.longitude}
                  onChange={e => onChange({ ...draft, longitude: e.target.value })}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap gap-4 text-[13px]">
              {draft.latitude && draft.longitude && (
                <a
                  href={`https://www.google.com/maps?q=${encodeURIComponent(`${draft.latitude},${draft.longitude}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[var(--color-link)] underline underline-offset-2"
                >
                  {text('Kiểm tra tọa độ trên Google Maps ↗', 'Verify coordinates on Google Maps ↗')}
                </a>
              )}
              {draft.googleMapsUrl && (
                <a
                  href={draft.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[var(--color-text-secondary)] underline underline-offset-2"
                >
                  {text('Link Google Maps người đăng gửi ↗', 'Submitted Google Maps URL ↗')}
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField id="qe-place-category" label={text('Loại hình', 'Category')}>
                <Input
                  id="qe-place-category"
                  list="qe-category-suggestions"
                  value={draft.category}
                  onChange={e => onChange({ ...draft, category: e.target.value })}
                />
                <datalist id="qe-category-suggestions">
                  {categories.map(c => (
                    <option key={String(c.id ?? c.category_id)} value={String(c.name ?? '')} />
                  ))}
                </datalist>
              </FormField>
              <FormField id="qe-place-services" label={text('Dịch vụ (phân tách dấu phẩy)', 'Services (comma-separated)')}>
                <Input
                  id="qe-place-services"
                  value={draft.servicesText}
                  onChange={e => onChange({ ...draft, servicesText: e.target.value })}
                />
              </FormField>
            </div>

            <FormField id="qe-place-desc" label={text('Mô tả chi tiết', 'Description')} required>
              <Textarea
                id="qe-place-desc"
                rows={4}
                required
                value={draft.description}
                onChange={e => onChange({ ...draft, description: e.target.value })}
              />
            </FormField>

            <div className="flex flex-col gap-2">
              <span className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                {text(
                  `Ảnh được giữ lại (${draft.retainedImageUrls.length})`,
                  `Retained Photos (${draft.retainedImageUrls.length})`,
                )}
              </span>
              {draft.retainedImageUrls.length === 0 ? (
                <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                  {text('Không còn ảnh đính kèm nào.', 'No photos retained.')}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  {draft.retainedImageUrls.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="flex flex-col overflow-hidden rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)]"
                    >
                      <ProtectedImage
                        src={url}
                        alt={`Preview ${idx + 1}`}
                        className="h-28 w-full object-cover"
                      />
                      <Button
                        type="button"
                        variant="subtle"
                        size="sm"
                        className="w-full rounded-none text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                        onClick={() =>
                          onChange({
                            ...draft,
                            retainedImageUrls: draft.retainedImageUrls.filter((_, i) => i !== idx),
                          })
                        }
                      >
                        {text('Xóa ảnh', 'Remove')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-2 flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-4">
              <Button type="button" variant="outline" disabled={saving} onClick={() => onChange(null)}>
                {text('Hủy', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={saving} icon="check">
                {text('Lưu & Duyệt', 'Save & Approve')}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
