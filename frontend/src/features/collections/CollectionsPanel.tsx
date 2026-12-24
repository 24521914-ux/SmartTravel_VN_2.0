import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useToast } from '../../app/providers/ToastProvider';
import type { Resource, TravelClient } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { ConfirmDialog, EmptyState, ErrorState, PageHeader } from '../../shared/patterns';
import { Badge, Button, Card, CardContent, FormField, Icon, Input, ShortId } from '../../shared/ui';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/Dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';

export interface CollectionsPanelProps {
  travel: TravelClient;
  busy?: boolean;
}

const COVER_IMAGES = [
  '/images/editorial/da-nang.webp',
  '/images/editorial/ninh-binh.webp',
  '/images/editorial/ho-chi-minh.webp',
  '/images/editorial/da-lat.webp',
  '/images/editorial/marble-mountains.webp',
  '/images/editorial/ha-long.webp',
];

const NONE_SENTINEL = '__NONE__';

function formatIndex(index: number): string {
  const n = index + 1;
  return n < 10 ? `0${n}` : `${n}`;
}

export function CollectionsPanel({ travel, busy = false }: CollectionsPanelProps) {
  const { text } = useAppPreferences();
  const { showToast } = useToast();

  const [collections, setCollections] = useState<Resource[]>([]);
  const [selected, setSelected] = useState<Resource | null>(null);
  const [items, setItems] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [places, setPlaces] = useState<Resource[]>([]);
  const [provinces, setProvinces] = useState<Resource[]>([]);
  const [provinceId, setProvinceId] = useState('');
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchRevision = useRef(0);
  const [placeId, setPlaceId] = useState('');
  const [note, setNote] = useState('');

  const [editingItem, setEditingItem] = useState<Resource | null>(null);
  const [publicCollection, setPublicCollection] = useState<Resource | null>(null);
  const [publicItems, setPublicItems] = useState<Resource[]>([]);
  const [placeNames, setPlaceNames] = useState<Record<string, string>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [sharedOpen, setSharedOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Resource | null>(null);

  const [name, setName] = useState('');
  const [visibility, setVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PRIVATE');
  const [editVisibility, setEditVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PRIVATE');
  const [visibilityFilter, setVisibilityFilter] = useState<'ALL' | 'PUBLIC' | 'PRIVATE'>('ALL');

  const detailRef = useRef<HTMLElement>(null);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const textRef = useRef(text);
  textRef.current = text;
  const rowId = (row: Resource) => String(row.id ?? row.collection_id ?? row.item_id ?? '');

  useEffect(() => {
    let active = true;
    const ids = [...new Set([...items, ...publicItems].map(item => String(item.place_id)))];
    if (ids.length === 0) return () => { active = false; };
    void Promise.allSettled(ids.map(async pid => [pid, String((await travel.place(pid)).name)] as const))
      .then(results => {
        if (!active) return;
        const names = Object.fromEntries(
          results.map((result, index) =>
            result.status === 'fulfilled'
              ? result.value
              : [ids[index], textRef.current('Địa điểm hiện không khả dụng', 'Place unavailable')],
          ),
        );
        setPlaceNames(previous => ({ ...previous, ...names }));
      });
    return () => { active = false; };
  }, [items, publicItems, travel]);

  useEffect(() => {
    let active = true;
    void travel.readAll('catalog', '/geographic-units').then(data => {
      if (active) {
        setProvinces(
          data.items
            .filter(row => row.level === 'PROVINCE')
            .sort((a, b) => String(a.name_vi ?? a.name).localeCompare(String(b.name_vi ?? b.name), 'vi')),
        );
      }
    }).catch(() => {
      if (active) {
        showToastRef.current(textRef.current('Không thể tải danh sách tỉnh/thành.', 'Unable to load provinces.'), 'error');
      }
    });
    return () => {
      active = false;
    };
  }, [travel]);

  useEffect(() => () => { searchRevision.current += 1; }, []);

  function resetPlaceSearch() {
    searchRevision.current += 1;
    setPlaces([]);
    setPlaceId('');
    setNote('');
    setSearched(false);
    setSearching(false);
    setSearchError('');
  }

  async function loadCollections() {
    setLoading(true);
    setError('');
    try {
      const data = await travel.readAll('community', '/me/collections');
      setCollections(data.items ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function loadCollectionItems(col: Resource) {
    if (!selected || rowId(selected) !== rowId(col)) {
      resetPlaceSearch();
      setProvinceId('');
    }
    setSelected(col);
    setEditVisibility(col.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE');
    setItems([]);
    setLoading(true);
    setError('');
    try {
      const colId = String(col.id ?? col.collection_id ?? '');
      const current = await travel.read<Resource>('community', `/me/collections/${encodeURIComponent(colId)}`);
      setSelected(current);
      setEditVisibility(current.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE');
      const data = await travel.readAll('community', `/collections/${encodeURIComponent(colId)}/items`);
      setItems(data.items ?? []);
      setCollections(previous => previous.map(row => String(row.id ?? row.collection_id) === colId ? current : row));
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCollections();
  }, [travel]);

  async function handleCreateCollection(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const newCol = await travel.mutate<Resource>('community', '/me/collections', {
        name: trimmed,
        visibility,
      });
      setCollections(prev => [newCol, ...prev]);
      setName('');
      setVisibility('PRIVATE');
      setCreateOpen(false);
      showToast(
        text(`Đã tạo bộ sưu tập "${trimmed}"`, `Created collection "${trimmed}"`),
        'success',
      );
    } catch (err) {
      showToast((err as Error).message || text('Không thể tạo bộ sưu tập.', 'Unable to create collection.'), 'error');
    } finally {
      setLoading(false);
    }
  }

  async function addPlace(event: FormEvent) {
    event.preventDefault();
    if (!selected || !provinceId || !searched || searching || !places.some(p => String(p.id ?? p.place_id) === placeId)) {
      return;
    }
    setLoading(true);
    try {
      await travel.mutate(
        'community',
        `/collections/${rowId(selected)}/items`,
        { place_id: placeId, note: note.trim() || text('Địa điểm yêu thích', 'Favorite place') },
        'POST',
        Number(selected.version),
      );
      await loadCollectionItems(selected);
      setNote('');
      showToast(text('Đã thêm địa điểm vào bộ sưu tập.', 'Place added to collection.'), 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function updateCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const form = new FormData(event.currentTarget);
    setLoading(true);
    try {
      const updated = await travel.mutate<Resource>(
        'community',
        `/me/collections/${rowId(selected)}`,
        { name: form.get('name'), visibility: editVisibility },
        'PATCH',
        Number(selected.version),
      );
      setSelected(updated);
      setEditVisibility(updated.visibility === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE');
      await loadCollections();
      showToast(text('Đã cập nhật bộ sưu tập.', 'Collection updated.'), 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function confirmDeleteCollection() {
    if (!deleteTarget) return;
    const col = deleteTarget;
    setLoading(true);
    try {
      await travel.mutate('community', `/me/collections/${rowId(col)}`, undefined, 'DELETE', Number(col.version));
      if (selected && rowId(selected) === rowId(col)) {
        setSelected(null);
      }
      setDeleteTarget(null);
      await loadCollections();
      showToast(text('Đã xóa bộ sưu tập.', 'Collection deleted.'), 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function changeItem(item: Resource, index: number, offset?: number) {
    if (!selected) return;
    setLoading(true);
    try {
      if (offset !== undefined) {
        const reordered = [...items];
        [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
        await travel.mutate(
          'community',
          `/collections/${rowId(selected)}/items/order`,
          { item_ids: reordered.map(rowId) },
          'PUT',
          Number(selected.version),
        );
      } else {
        await travel.mutate(
          'community',
          `/collections/${rowId(selected)}/items/${rowId(item)}`,
          undefined,
          'DELETE',
          Number(selected.version),
        );
      }
      await loadCollectionItems(selected);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function findPlaces() {
    if (!provinceId) return;
    const revision = ++searchRevision.current;
    setSearching(true);
    setSearched(false);
    setSearchError('');
    setPlaces([]);
    setPlaceId('');
    setNote('');
    try {
      const data = await travel.readAll('catalog', `/places?geographicUnitId=${encodeURIComponent(provinceId)}`);
      if (revision !== searchRevision.current) return;
      setPlaces(data.items);
      setSearched(true);
    } catch (err) {
      if (revision === searchRevision.current) {
        setSearchError((err as Error).message);
      }
    } finally {
      if (revision === searchRevision.current) {
        setSearching(false);
      }
    }
  }

  async function openItem(item: Resource) {
    if (!selected) return;
    try {
      setEditingItem(await travel.read('community', `/collections/${rowId(selected)}/items/${rowId(item)}`));
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  }

  async function editItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !editingItem) return;
    const nextNote = new FormData(event.currentTarget).get('note');
    setLoading(true);
    try {
      await travel.mutate(
        'community',
        `/collections/${rowId(selected)}/items/${rowId(editingItem)}`,
        { note: nextNote },
        'PATCH',
        Number(selected.version),
      );
      setEditingItem(null);
      await loadCollectionItems(selected);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function openPublic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const collectionId = String(new FormData(event.currentTarget).get('collection_id') ?? '').trim();
    if (!collectionId) return;
    setLoading(true);
    setPublicCollection(null);
    setPublicItems([]);
    try {
      const collection = await travel.read('community', `/collections/${encodeURIComponent(collectionId)}`);
      const list = await travel.readAll('community', `/collections/${encodeURIComponent(collectionId)}/items`);
      setPublicCollection(collection);
      setPublicItems(list.items);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  const publicCount = useMemo(
    () => collections.filter(c => c.visibility === 'PUBLIC').length,
    [collections],
  );
  const privateCount = collections.length - publicCount;

  const displayedCollections = useMemo(() => {
    if (visibilityFilter === 'ALL') return collections;
    return collections.filter(c => c.visibility === visibilityFilter);
  }, [collections, visibilityFilter]);

  return (
    <div className="collections-layout mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pt-8 pb-16 md:px-6 md:pt-10 lg:px-8">
      <PageHeader
        title={text('Bộ sưu tập', 'Collections')}
        description={text(
          'Quản lý các điểm đến yêu thích, sắp xếp ghi chú và chia sẻ danh sách công khai cùng bạn đồng hành.',
          'Organize your favorite places, keep notes, and share public lists with travel companions.',
        )}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              icon="share"
              onClick={() => setSharedOpen(true)}
            >
              {text('Mở bộ sưu tập chia sẻ', 'Open shared collection')}
            </Button>
            {(loading || collections.length > 0) && (
              <Button
                type="button"
                variant="primary"
                icon="plus"
                onClick={() => setCreateOpen(true)}
              >
                {text('Tạo bộ sưu tập', 'Create collection')}
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <ErrorState
          message={error}
          onRetry={() => (selected ? void loadCollectionItems(selected) : void loadCollections())}
        />
      )}

      {/* Filter & stats bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={text('Lọc theo chế độ hiển thị', 'Filter by visibility')}
        >
          {([
            { value: 'ALL', label: text(`Tất cả (${collections.length})`, `All (${collections.length})`) },
            { value: 'PUBLIC', label: text(`Công khai (${publicCount})`, `Public (${publicCount})`) },
            { value: 'PRIVATE', label: text(`Riêng tư (${privateCount})`, `Private (${privateCount})`) },
          ] as const).map(tab => {
            const active = visibilityFilter === tab.value;
            return (
              <Button
                key={tab.value}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={active}
                className={cn(
                  'rounded-full tabular-nums',
                  active &&
                    'border-[var(--selection-fg)] bg-[var(--selection-bg)] text-[var(--selection-fg)] hover:bg-[var(--selection-bg)]',
                )}
                onClick={() => setVisibilityFilter(tab.value)}
              >
                {tab.label}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Collection List First */}
      <section aria-label={text('Bộ sưu tập của bạn', 'Your collections')} className="flex flex-col gap-4">
        {displayedCollections.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {displayedCollections.map((col, idx) => {
              const colId = String(col.id ?? col.collection_id ?? idx);
              const colName = String(col.name ?? text('Bộ sưu tập', 'Collection'));
              const isPublic = col.visibility === 'PUBLIC';
              const isSelected = Boolean(selected && rowId(selected) === rowId(col));
              const coverSrc = COVER_IMAGES[idx % COVER_IMAGES.length];

              return (
                <Card
                  key={colId}
                  as="article"
                  kind="place"
                  className={cn(
                    'collection-card flex h-full flex-col overflow-hidden transition-colors',
                    isSelected && 'border-[var(--color-link)] ring-1 ring-[var(--color-link)]',
                  )}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--color-surface-subtle)]">
                    <img
                      src={coverSrc}
                      alt={colName}
                      width={640}
                      height={480}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <CardContent className="flex flex-1 flex-col gap-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="m-0 line-clamp-2 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
                        {colName}
                      </h2>
                      <Badge variant={isPublic ? 'success' : 'neutral'} className="shrink-0">
                        {isPublic ? text('Công khai', 'Public') : text('Riêng tư', 'Private')}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-[12px] leading-[18px] text-[var(--color-text-secondary)]">
                      <ShortId value={colId} />
                    </div>
                    <p className="m-0 line-clamp-2 flex-1 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                      {String(
                        col.description ??
                          text('Bộ sưu tập những địa điểm yêu thích của bạn.', 'A collection of your favorite places.'),
                      )}
                    </p>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        icon="arrow"
                        onClick={() => void loadCollectionItems(col)}
                      >
                        {text('Xem chi tiết', 'View details')}
                      </Button>
                      <Button
                        type="button"
                        variant="subtle"
                        size="sm"
                        icon="trash"
                        disabled={loading || busy}
                        className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                        onClick={() => setDeleteTarget(col)}
                      >
                        {text('Xóa bộ sưu tập', 'Delete collection')}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : !loading && collections.length === 0 ? (
          <EmptyState
            icon="layers"
            title={text('Bạn chưa tạo bộ sưu tập nào', 'No collections yet')}
            description={text(
              'Khởi tạo sổ tay đầu tiên để lưu các điểm đến bạn muốn ghé thăm.',
              'Create your first collection to keep track of places you want to visit.',
            )}
            action={
              <Button type="button" variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                {text('Tạo bộ sưu tập', 'Create collection')}
              </Button>
            }
          />
        ) : !loading ? (
          <EmptyState
            icon="layers"
            title={text('Không có bộ sưu tập phù hợp', 'No matching collections')}
            description={text(
              'Không có bộ sưu tập nào thuộc chế độ hiển thị này.',
              'No collections match the selected visibility filter.',
            )}
          />
        ) : (
          <p role="status" className="m-0 text-[14px] text-[var(--color-text-secondary)]">
            {text('Đang tải danh sách bộ sưu tập…', 'Loading collections…')}
          </p>
        )}
      </section>

      {/* Selected Collection Details */}
      {selected && (
        <section
          ref={detailRef}
          aria-label={text('Chi tiết bộ sưu tập', 'Collection details')}
          className="flex flex-col gap-6 rounded-[16px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 md:p-6"
        >
          <div className="flex flex-col gap-3 border-b border-[var(--color-border)] pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-[22px] leading-[30px] font-bold text-[var(--color-heading)]">
                  {String(selected.name)}
                </h2>
                <Badge variant={selected.visibility === 'PUBLIC' ? 'success' : 'neutral'}>
                  {selected.visibility === 'PUBLIC' ? text('Công khai', 'Public') : text('Riêng tư', 'Private')}
                </Badge>
              </div>
              <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)] tabular-nums">
                {text(
                  `${items.length} địa điểm trong bộ sưu tập`,
                  `${items.length} place${items.length === 1 ? '' : 's'} in collection`,
                )}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setSelected(null)}>
              {text('Đóng chi tiết', 'Close details')}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
            {/* Left: Items list */}
            <div className="flex flex-col gap-4">
              <h3 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                {text('Danh sách điểm đến', 'Saved places')}
              </h3>

              {editingItem && (
                <form
                  key={rowId(editingItem)}
                  onSubmit={editItem}
                  className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
                >
                  <FormField id="edit-collection-item-note" label={text('Sửa ghi chú địa điểm', 'Edit place note')}>
                    <Input
                      id="edit-collection-item-note"
                      name="note"
                      defaultValue={String(editingItem.note)}
                      required
                    />
                  </FormField>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" variant="primary" size="sm" disabled={loading || busy}>
                      {text('Lưu ghi chú địa điểm', 'Save place note')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingItem(null)}
                    >
                      {text('Hủy sửa ghi chú', 'Cancel edit')}
                    </Button>
                  </div>
                </form>
              )}

              {items.length > 0 ? (
                <div className="collection-items flex flex-col gap-3">
                  {items.map((item, idx) => (
                    <article
                      key={rowId(item)}
                      className="collection-item flex gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
                    >
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--selection-bg)] text-[12px] font-bold text-[var(--selection-fg)] tabular-nums">
                        {formatIndex(idx)}
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div>
                          <h4 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                            {placeNames[String(item.place_id)] ?? text('Đang tải tên địa điểm…', 'Loading place name…')}
                          </h4>
                          <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                            {String(item.note ?? '')}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={loading || busy}
                            onClick={() => void openItem(item)}
                          >
                            {text('Sửa ghi chú địa điểm', 'Edit place note')}
                          </Button>
                          <Button
                            type="button"
                            variant="subtle"
                            size="sm"
                            disabled={loading || busy}
                            className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                            onClick={() => void changeItem(item, idx)}
                          >
                            {text('Xóa khỏi bộ sưu tập', 'Remove')}
                          </Button>
                          <div className="ml-auto flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={loading || busy || idx === 0}
                              onClick={() => void changeItem(item, idx, -1)}
                            >
                              {text('Lên', 'Up')}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={loading || busy || idx === items.length - 1}
                              onClick={() => void changeItem(item, idx, 1)}
                            >
                              {text('Xuống', 'Down')}
                            </Button>
                          </div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon="layers"
                  title={text('Chưa có địa điểm nào', 'No places yet')}
                  description={text(
                    'Chọn tỉnh/thành ở cột bên phải để tìm và thêm địa điểm vào bộ sưu tập này.',
                    'Choose a province on the right to search and add places to this collection.',
                  )}
                />
              )}
            </div>

            {/* Right: Add Place + Collection Settings */}
            <aside className="flex flex-col gap-5">
              <div className="flex flex-col gap-4 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
                <div>
                  <h3 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                    {text('Thêm địa điểm vào bộ sưu tập', 'Add a place')}
                  </h3>
                  <p className="m-0 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {text('Chọn tỉnh/thành trước, sau đó tìm địa điểm.', 'Select a province first, then search for places.')}
                  </p>
                </div>

                <form
                  className="flex flex-col gap-3"
                  onSubmit={event => {
                    event.preventDefault();
                    void findPlaces();
                  }}
                >
                  <FormField id="collection-province-select" label={text('Tỉnh/thành cho bộ sưu tập', 'Province')}>
                    <Select
                      value={provinceId || NONE_SENTINEL}
                      disabled={loading || busy || searching}
                      onValueChange={val => {
                        resetPlaceSearch();
                        setProvinceId(val === NONE_SENTINEL ? '' : val);
                      }}
                    >
                      <SelectTrigger id="collection-province-select" aria-label={text('Tỉnh/thành cho bộ sưu tập', 'Province')}>
                        <SelectValue placeholder={text('Chọn tỉnh/thành', 'Select province')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_SENTINEL}>{text('Chọn tỉnh/thành', 'Select province')}</SelectItem>
                        {provinces.map(province => {
                          const pId = String(province.geographic_unit_id ?? province.id);
                          return (
                            <SelectItem key={pId} value={pId}>
                              {String(province.name_vi ?? province.name)}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={loading || busy || searching || !provinceId}
                  >
                    {searching ? text('Đang tìm địa điểm…', 'Searching places…') : text('Tìm địa điểm', 'Search places')}
                  </Button>
                </form>

                {searchError ? (
                  <p role="alert" className="m-0 text-[13px] leading-[18px] font-medium text-[var(--status-error-fg)]">
                    {searchError}
                  </p>
                ) : (
                  <p role="status" className="m-0 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {searching
                      ? text('Đang tải địa điểm trong tỉnh/thành đã chọn…', 'Loading places in the selected province…')
                      : searched
                        ? places.length > 0
                          ? text(
                            `Tìm thấy ${places.length} địa điểm trong tỉnh/thành đã chọn.`,
                            `Found ${places.length} places in the selected province.`,
                          )
                          : text(
                            'Chưa có địa điểm trong tỉnh/thành này. Vui lòng chọn tỉnh/thành khác.',
                            'No places in this province yet. Please choose another province.',
                          )
                        : provinceId
                          ? text(
                            'Bấm “Tìm địa điểm” để xem các địa điểm trong tỉnh/thành đã chọn.',
                            'Click “Search places” to load places in the selected province.',
                          )
                          : text(
                            'Vui lòng chọn tỉnh/thành trước khi chọn địa điểm.',
                            'Select a province before picking a place.',
                          )}
                  </p>
                )}

                <form onSubmit={addPlace} className="flex flex-col gap-3">
                  <FormField id="collection-place-select" label={text('Địa điểm', 'Place')}>
                    <Select
                      value={placeId || NONE_SENTINEL}
                      disabled={loading || busy || searching || !provinceId || !searched || !places.length}
                      onValueChange={val => {
                        setPlaceId(val === NONE_SENTINEL ? '' : val);
                        setNote('');
                      }}
                    >
                      <SelectTrigger id="collection-place-select" aria-label={text('Địa điểm', 'Place')}>
                        <SelectValue
                          placeholder={
                            !provinceId
                              ? text('Chọn tỉnh/thành trước', 'Choose province first')
                              : text('Chọn địa điểm', 'Select place')
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_SENTINEL}>
                          {!provinceId
                            ? text('Chọn tỉnh/thành trước', 'Choose province first')
                            : text('Chọn địa điểm', 'Select place')}
                        </SelectItem>
                        {places.map(place => {
                          const pid = String(place.id ?? place.place_id);
                          return (
                            <SelectItem key={pid} value={pid}>
                              {String(place.name)}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField id="collection-item-note" label={text('Ghi chú', 'Note')}>
                    <Input
                      id="collection-item-note"
                      value={note}
                      disabled={loading || busy || searching || !placeId}
                      onChange={event => setNote(event.target.value)}
                      placeholder={text('Gợi ý: ghé lúc hoàng hôn, quán quen...', 'Tip: visit at sunset, local spot...')}
                    />
                  </FormField>

                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={loading || busy || searching || !searched || !placeId}
                  >
                    {text('Thêm địa điểm vào bộ sưu tập', 'Add place to collection')}
                  </Button>
                </form>
              </div>

              <div className="flex flex-col gap-4 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
                <div>
                  <h3 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                    {text('Cập nhật bộ sưu tập', 'Update collection')}
                  </h3>
                  <p className="m-0 text-[13px] leading-[18px] text-[var(--color-text-secondary)]">
                    {text('Đổi tên hoặc chế độ chia sẻ.', 'Rename or change visibility.')}
                  </p>
                </div>

                <form key={rowId(selected)} onSubmit={updateCollection} className="flex flex-col gap-3">
                  <FormField id="collection-edit-name" label={text('Tên mới', 'New name')}>
                    <Input
                      id="collection-edit-name"
                      name="name"
                      defaultValue={String(selected.name)}
                      required
                    />
                  </FormField>
                  <FormField id="collection-edit-visibility" label={text('Chế độ hiển thị', 'Visibility')}>
                    <Select
                      value={editVisibility}
                      onValueChange={val => setEditVisibility(val as 'PUBLIC' | 'PRIVATE')}
                    >
                      <SelectTrigger id="collection-edit-visibility" aria-label={text('Chế độ hiển thị', 'Visibility')}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="PRIVATE">{text('Riêng tư', 'Private')}</SelectItem>
                        <SelectItem value="PUBLIC">{text('Công khai', 'Public')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <Button type="submit" variant="outline" disabled={loading || busy}>
                    {text('Lưu bộ sưu tập', 'Save collection')}
                  </Button>
                </form>
              </div>
            </aside>
          </div>
        </section>
      )}

      {/* Create Collection Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')}>
          <DialogHeader>
            <DialogTitle>{text('Tạo bộ sưu tập mới', 'Create new collection')}</DialogTitle>
            <DialogDescription>
              {text(
                'Đặt tên và chọn chế độ hiển thị cho sổ tay điểm đến của bạn.',
                'Name your collection and choose its visibility.',
              )}
            </DialogDescription>
          </DialogHeader>
          <form className="mt-4 flex flex-col gap-4" onSubmit={handleCreateCollection}>
            <FormField id="collection-name-input" label={text('Tên bộ sưu tập', 'Collection name')} required>
              <Input
                id="collection-name-input"
                aria-label={text('Tên bộ sưu tập', 'Collection name')}
                type="text"
                required
                placeholder={text('Ví dụ: Kỳ nghỉ hè Đà Nẵng, Quán cà phê đẹp Hà Nội...', 'e.g. Da Nang summer trip, Hanoi cafes...')}
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </FormField>

            <FormField id="collection-visibility-select" label={text('Chế độ hiển thị', 'Visibility')}>
              <Select
                value={visibility}
                onValueChange={val => setVisibility(val as 'PUBLIC' | 'PRIVATE')}
              >
                <SelectTrigger id="collection-visibility-select" aria-label={text('Chế độ hiển thị', 'Visibility')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PRIVATE">{text('Riêng tư', 'Private')}</SelectItem>
                  <SelectItem value="PUBLIC">{text('Công khai', 'Public')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>

            <DialogFooter className="mt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                {text('Hủy', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" disabled={loading || busy} icon="plus">
                {text('Tạo bộ sưu tập', 'Create collection')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Shared Collection Lookup Dialog */}
      <Dialog open={sharedOpen} onOpenChange={setSharedOpen}>
        <DialogContent closeLabel={text('Đóng hộp thoại', 'Close dialog')}>
          <DialogHeader>
            <DialogTitle>{text('Xem bộ sưu tập được chia sẻ', 'View a shared collection')}</DialogTitle>
            <DialogDescription>
              {text(
                'Nhập mã bộ sưu tập công khai để xem nhanh danh sách điểm đến.',
                'Enter a public collection ID to view its places.',
              )}
            </DialogDescription>
          </DialogHeader>
          <form className="mt-4 flex flex-col gap-4" onSubmit={openPublic}>
            <FormField id="shared-collection-id-input" label={text('Mã bộ sưu tập', 'Collection ID')} required>
              <Input
                id="shared-collection-id-input"
                aria-label={text('Mã bộ sưu tập', 'Collection ID')}
                name="collection_id"
                required
                placeholder={text('Nhập mã bộ sưu tập công khai...', 'Enter public collection ID...')}
              />
            </FormField>
            <DialogFooter className="mt-2">
              <Button type="button" variant="outline" onClick={() => setSharedOpen(false)}>
                {text('Đóng', 'Close')}
              </Button>
              <Button type="submit" variant="primary" disabled={loading || busy} icon="share">
                {text('Mở bộ sưu tập chia sẻ', 'Open shared collection')}
              </Button>
            </DialogFooter>
          </form>

          {publicCollection && (
            <div className="mt-4 flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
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
                      key={rowId(item)}
                      className="flex items-start gap-3 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2"
                    >
                      <span className="shrink-0 text-[12px] font-bold text-[var(--color-link)] tabular-nums">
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
        </DialogContent>
      </Dialog>

      {/* Delete Collection ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={open => { if (!open) setDeleteTarget(null); }}
        title={text('Xóa bộ sưu tập?', 'Delete collection?')}
        description={text(
          `Bộ sưu tập "${String(deleteTarget?.name ?? '')}" và toàn bộ ghi chú bên trong sẽ bị xóa vĩnh viễn.`,
          `Collection "${String(deleteTarget?.name ?? '')}" and all notes inside will be permanently deleted.`,
        )}
        confirmLabel={text('Xóa bộ sưu tập', 'Delete collection')}
        cancelLabel={text('Hủy', 'Cancel')}
        destructive
        loading={loading}
        onConfirm={() => void confirmDeleteCollection()}
      />
    </div>
  );
}
