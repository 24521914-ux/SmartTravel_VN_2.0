import { useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import { travelClient } from '../../api/session';
import type { Resource } from '../../shared/api';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, FormField, Icon, Input } from '../../shared/ui';

function formatIndex(index: number): string {
  const n = index + 1;
  return n < 10 ? `0${n}` : `${n}`;
}

export function GuestPublicCollectionLookup() {
  const { text } = useAppPreferences();
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [publicCollection, setPublicCollection] = useState<Resource | null>(null);
  const [publicItems, setPublicItems] = useState<Resource[]>([]);
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});

  async function openPublic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const collectionId = String(new FormData(event.currentTarget).get('collection_id') ?? '').trim();
    if (!collectionId) return;
    setLoading(true);
    setPublicCollection(null);
    setPublicItems([]);
    try {
      const collection = await travelClient.read('community', `/collections/${encodeURIComponent(collectionId)}`);
      const list = await travelClient.readAll('community', `/collections/${encodeURIComponent(collectionId)}/items`);
      setPublicCollection(collection);
      setPublicItems(list.items);
      const ids = [...new Set(list.items.map(item => String(item.place_id)))];
      if (ids.length > 0) {
        const results = await Promise.allSettled(
          ids.map(async pid => [pid, String((await travelClient.place(pid)).name)] as const),
        );
        setPlaceNames(
          Object.fromEntries(
            results.map((r, i) =>
              r.status === 'fulfilled'
                ? r.value
                : [ids[i], text('Địa điểm hiện không khả dụng', 'Place unavailable')],
            ),
          ),
        );
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section
      aria-label={text('Xem bộ sưu tập được chia sẻ', 'View a shared collection')}
      className="mx-auto w-full max-w-[720px]"
    >
      <Card kind="panel">
        <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
          <Icon name="share" size={18} className="text-[var(--color-link)]" />
          <CardTitle className="text-[18px] leading-[26px]">
            {text('Xem bộ sưu tập được chia sẻ', 'View a shared collection')}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={e => void openPublic(e)}>
            <FormField
              id="guest-shared-collection-id"
              label={text('Mã bộ sưu tập', 'Collection ID')}
              className="flex-1"
            >
              <Input
                id="guest-shared-collection-id"
                name="collection_id"
                required
                placeholder={text('Nhập mã bộ sưu tập công khai...', 'Enter public collection ID...')}
              />
            </FormField>
            <Button type="submit" variant="outline" loading={loading} icon="share" className="shrink-0">
              {text('Mở bộ sưu tập chia sẻ', 'Open shared collection')}
            </Button>
          </form>

          {publicCollection && (
            <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                  {String(publicCollection.name)}
                </h3>
                <Badge variant="success">{text('Công khai', 'Public')}</Badge>
              </div>
              {publicItems.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {publicItems.map((item, idx) => (
                    <li
                      key={String(item.id ?? item.item_id ?? idx)}
                      className="flex items-start gap-3 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                    >
                      <span className="shrink-0 text-[12px] leading-[20px] font-bold text-[var(--color-link)] tabular-nums">
                        {formatIndex(idx)}
                      </span>
                      <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-primary)]">
                        <span className="font-semibold">
                          {placeNames[String(item.place_id)] ?? text('Đang tải tên địa điểm…', 'Loading place name…')}
                        </span>
                        {item.note ? ` · ${String(item.note)}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {text('Bộ sưu tập chia sẻ này hiện chưa có địa điểm nào.', 'This shared collection has no places yet.')}
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
