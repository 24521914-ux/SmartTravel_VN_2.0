import { useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import type { ApiClient, Resource } from '../../shared/api';
import { StatusBadge } from '../../shared/patterns';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  ShortId,
} from '../../shared/ui';
import { FileUpload } from '../../shared/ui/FileUpload';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';

export function AdminMediaPanel({ apiClient }: { apiClient: ApiClient }) {
  const { text } = useAppPreferences();
  const [media, setMedia] = useState<Resource | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [action, setAction] = useState('APPROVE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>, upload: boolean) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (upload && uploadFile) {
      data.set('file', uploadFile);
    }
    setBusy(true);
    setError('');
    try {
      const result = upload
        ? await apiClient.request<Resource>('catalog', '/api/v1/admin/media', {
            method: 'POST',
            multipart: data,
            idempotencyKey: crypto.randomUUID(),
          })
        : await apiClient.request<Resource>(
            'catalog',
            `/api/v1/admin/media/${encodeURIComponent(String(data.get('media_id')))}/review`,
            {
              method: 'POST',
              body: { action, reason: data.get('reason') },
              idempotencyKey: crypto.randomUUID(),
            },
          );
      setMedia(
        upload
          ? result
          : await apiClient.request<Resource>(
              'catalog',
              `/api/v1/admin/media/${encodeURIComponent(String(data.get('media_id')))}`,
            ),
      );
      if (upload) setUploadFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không xử lý được ảnh.', 'Could not process media.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={text('Ảnh địa điểm', 'Place Media Quarantine')}>
      <Card kind="panel">
        <CardHeader>
          <CardTitle>{text('Ảnh địa điểm', 'Place Media Quarantine')}</CardTitle>
          <p className="m-0 text-[13px] leading-[19px] text-[var(--color-text-secondary)]">
            {text(
              'Ảnh PNG/JPEG tối đa 10 MB. Ảnh được cách ly sau khi tải lên và chỉ hiển thị công khai sau khi máy quét an toàn và quản trị viên duyệt (F-14).',
              'PNG/JPEG up to 10 MB. Uploaded images stay quarantined until scanned and approved by an administrator (F-14).',
            )}
          </p>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 font-medium text-[var(--status-error-fg)]"
            >
              <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={e => void submit(e, true)} className="flex max-w-[560px] flex-col gap-3">
            <FormField id="media-file" label={text('Ảnh cần tải lên', 'Image to upload')}>
              <FileUpload
                id="media-file"
                accept="image/png,image/jpeg"
                files={uploadFile ? [uploadFile] : []}
                buttonLabel={text('Chọn ảnh', 'Choose image')}
                changeLabel={text('Đổi ảnh', 'Change image')}
                removeLabel={text('Xóa', 'Remove')}
                emptyLabel={text('Chọn tệp PNG hoặc JPEG (tối đa 10 MB)', 'Choose PNG or JPEG (max 10 MB)')}
                onFilesChange={picked => setUploadFile(picked[0] ?? null)}
                onClear={() => setUploadFile(null)}
              />
            </FormField>
            <div>
              <Button type="submit" variant="primary" disabled={busy || !uploadFile} loading={busy} icon="uploadSimple">
                {text('Tải ảnh lên', 'Upload image')}
              </Button>
            </div>
          </form>

          <form
            key={String(media?.media_id ?? 'review')}
            onSubmit={e => void submit(e, false)}
            className="flex max-w-[560px] flex-col gap-4 border-t border-[var(--color-border)] pt-5"
          >
            <FormField id="media-id" label={text('Mã ảnh', 'Media ID')}>
              <Input
                id="media-id"
                name="media_id"
                required
                pattern="[0-9a-fA-F-]{36}"
                defaultValue={String(media?.media_id ?? '')}
              />
            </FormField>

            <FormField id="media-action" label={text('Quyết định ảnh', 'Moderation Action')}>
              <Select value={action} onValueChange={setAction}>
                <SelectTrigger id="media-action" aria-label={text('Quyết định ảnh', 'Moderation Action')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="APPROVE">{text('Duyệt sau khi quét', 'Approve after scan')}</SelectItem>
                  <SelectItem value="REJECT">{text('Từ chối', 'Reject')}</SelectItem>
                  <SelectItem value="REVOKE">{text('Thu hồi', 'Revoke')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <FormField id="media-reason" label={text('Lý do xử lý ảnh', 'Moderation Reason')}>
              <Input id="media-reason" name="reason" required maxLength={1024} />
            </FormField>

            <div>
              <Button type="submit" variant="secondary" disabled={busy} loading={busy}>
                {text('Lưu quyết định ảnh', 'Save media decision')}
              </Button>
            </div>
          </form>

          {media && (
            <div role="status" className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span>{text('Mã ảnh:', 'Media ID:')}</span>
                <ShortId value={media.media_id} />
                <span>·</span>
                <span>{text('Trạng thái:', 'Status:')}</span>
                <StatusBadge status={String(media.moderation_status)} />
                <span>·</span>
                <span>{text('Mã tài nguyên:', 'Object key:')}</span>
                <ShortId value={media.object_key} prefixHash={false} />
              </div>
              {media.moderation_status === 'APPROVED' && (
                <img
                  src={`/api/catalog/api/v1/media/${encodeURIComponent(String(media.media_id))}`}
                  alt={text('Ảnh đã được duyệt', 'Approved media')}
                  className="max-h-80 max-w-full rounded-[12px] object-contain"
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
