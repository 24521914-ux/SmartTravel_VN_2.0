import { useState, type FormEvent } from 'react';
import { type ApiClient, type Resource } from '../../shared/api';
import { Button, RoundedSelect, ShortId } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';

export function AdminMediaPanel({ apiClient }: { apiClient: ApiClient }) {
  const { text } = useAppPreferences();
  const [media, setMedia] = useState<Resource | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>, upload: boolean) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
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
              body: { action: data.get('action'), reason: data.get('reason') },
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
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không xử lý được ảnh.', 'Could not process media.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="travel-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h2>{text('Ảnh địa điểm', 'Place Media Quarantine')}</h2>
      <p style={{ margin: 0, color: 'var(--color-text-secondary)' }}>
        {text(
          'Ảnh PNG/JPEG tối đa 10 MB. Ảnh được cách ly sau khi tải lên và chỉ hiển thị công khai sau khi máy quét an toàn và quản trị viên duyệt.',
          'PNG/JPEG up to 10 MB. Uploaded images stay quarantined until scanned and approved by an administrator.',
        )}
      </p>
      {error && <p role="alert">{error}</p>}
      <form className="clay-form" onSubmit={e => void submit(e, true)}>
        <label htmlFor="media-file">
          {text('Ảnh cần tải lên', 'Image to upload')}
          <input id="media-file" type="file" name="file" accept="image/png,image/jpeg" required />
        </label>
        <Button type="submit" disabled={busy}>
          {text('Tải ảnh lên', 'Upload image')}
        </Button>
      </form>
      <form className="clay-form" key={String(media?.media_id ?? 'review')} onSubmit={e => void submit(e, false)}>
        <label htmlFor="media-id">
          {text('Mã ảnh', 'Media ID')}
          <input
            id="media-id"
            name="media_id"
            required
            pattern="[0-9a-fA-F-]{36}"
            defaultValue={String(media?.media_id ?? '')}
          />
        </label>
        <div className="form-group">
          <label htmlFor="media-action">{text('Quyết định ảnh', 'Moderation Action')}</label>
          <RoundedSelect
            id="media-action"
            name="action"
            label={text('Quyết định ảnh', 'Moderation Action')}
            defaultValue="APPROVE"
            options={[
              { value: 'APPROVE', label: text('Duyệt sau khi quét', 'Approve after scan') },
              { value: 'REJECT', label: text('Từ chối', 'Reject') },
              { value: 'REVOKE', label: text('Thu hồi', 'Revoke') },
            ]}
          />
        </div>
        <label htmlFor="media-reason">
          {text('Lý do xử lý ảnh', 'Moderation Reason')}
          <input id="media-reason" name="reason" required maxLength={1024} />
        </label>
        <Button type="submit" disabled={busy}>
          {text('Lưu quyết định ảnh', 'Save media decision')}
        </Button>
      </form>
      {media && (
        <div role="status">
          <p style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span>{text('Mã ảnh:', 'Media ID:')}</span> <ShortId value={media.media_id} /> ·{' '}
            <span>{text('Trạng thái:', 'Status:')}</span> {String(media.moderation_status)} ·{' '}
            <span>{text('Mã tài nguyên:', 'Object key:')}</span> <ShortId value={media.object_key} prefixHash={false} />
          </p>
          {media.moderation_status === 'APPROVED' && (
            <img
              src={`/api/catalog/api/v1/media/${encodeURIComponent(String(media.media_id))}`}
              alt={text('Ảnh đã được duyệt', 'Approved media')}
              style={{ maxWidth: '100%', maxHeight: 320 }}
            />
          )}
        </div>
      )}
    </section>
  );
}
