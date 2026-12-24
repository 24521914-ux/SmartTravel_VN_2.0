import { useEffect, useRef, useState } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button, Input } from '../../shared/ui';
import { InteractiveMap, validCoordinates } from '../places/InteractiveMap';
import { addressAt, searchAddress, type GeocodedPlace } from '../places/geocoding';

export function PlaceLocationEditor({
  name,
  address,
  latitude,
  longitude,
  area,
  onChange,
}: {
  name: string;
  address: string;
  latitude: unknown;
  longitude: unknown;
  area: string;
  onChange: (location: { address?: string; latitude: number; longitude: number }) => void;
}) {
  const { text } = useAppPreferences();
  const [query, setQuery] = useState([name, area, 'Việt Nam'].filter(Boolean).join(', '));
  const [candidates, setCandidates] = useState<GeocodedPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const generation = useRef(0);

  useEffect(() => () => {
    generation.current++;
  }, []);

  const valid = validCoordinates(latitude, longitude);

  async function lookup(reverse = false) {
    const id = ++generation.current;
    setLoading(true);
    setCandidates([]);
    setMessage('');
    try {
      const items = reverse
        ? await addressAt(Number(latitude), Number(longitude))
        : await searchAddress(query);
      if (id !== generation.current) return;
      setCandidates(items);
      if (!items.length) {
        setMessage(
          text(
            'Chưa tìm thấy địa chỉ phù hợp. Thử thêm tỉnh/thành hoặc nhập địa chỉ thủ công.',
            'No matching address found. Try adding a province/city or enter it manually.',
          ),
        );
      }
    } catch (error) {
      if (id === generation.current) setMessage((error as Error).message);
    } finally {
      if (id === generation.current) setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
      <div>
        <strong className="text-[14px] text-[var(--color-heading)]">
          {text('Xác định địa chỉ và vị trí', 'Locate address & coordinates')}
        </strong>
        <p className="m-0 mt-0.5 text-[13px] text-[var(--color-text-secondary)]">
          {text(
            'Tìm theo tên kèm tỉnh/thành, chọn kết quả phù hợp rồi kiểm tra ghim trước khi lưu địa điểm.',
            'Search by name and province, pick a match, and verify the pin before saving.',
          )}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Input
          aria-label={text('Tên hoặc địa chỉ cần tra cứu', 'Name or address to search')}
          value={query}
          onChange={e => {
            generation.current++;
            setLoading(false);
            setQuery(e.target.value);
            setCandidates([]);
            setMessage('');
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void lookup();
            }
          }}
          className="flex-1 min-w-[200px]"
        />
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => void lookup()}>
          {text('Tra địa chỉ', 'Search address')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading || !valid}
          onClick={() => void lookup(true)}
        >
          {text('Tra từ tọa độ hiện tại', 'Reverse geocode')}
        </Button>
      </div>

      {loading && (
        <p role="status" className="m-0 text-[13px] text-[var(--color-text-secondary)]">
          {text('Đang tra địa chỉ…', 'Looking up address…')}
        </p>
      )}
      {message && (
        <p role="status" className="m-0 text-[13px] text-[var(--color-text-secondary)]">
          {message}
        </p>
      )}

      {candidates.length > 0 && (
        <div className="location-candidates flex flex-col gap-2">
          {candidates.map(item => (
            <Button
              key={item.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-auto w-full flex-col items-start justify-start py-2 text-left whitespace-normal"
              onClick={() => {
                onChange({ address: item.address, latitude: item.latitude, longitude: item.longitude });
                setMessage(
                  text(
                    'Đã điền địa chỉ và tọa độ. Kiểm tra ghim rồi bấm lưu.',
                    'Address and coordinates filled. Verify the pin and save.',
                  ),
                );
              }}
            >
              <strong className="text-[13px]">{item.name}</strong>
              <span className="text-[12px] font-normal text-[var(--color-text-secondary)]">{item.address}</span>
            </Button>
          ))}
        </div>
      )}

      {valid && (
        <div className="flex flex-col gap-2">
          <div className="h-[260px] overflow-hidden rounded-[12px] border border-[var(--color-border)]">
            <InteractiveMap
              points={[{ id: 'editing', name, address, latitude: Number(latitude), longitude: Number(longitude) }]}
              selectedId="editing"
              onMove={(lat, lon) => {
                generation.current++;
                setLoading(false);
                setCandidates([]);
                onChange({ latitude: lat, longitude: lon });
                setMessage(
                  text(
                    'Đã điều chỉnh ghim. Địa chỉ đang giữ nguyên; tra lại từ tọa độ nếu cần.',
                    'Pin moved. Address kept unchanged; reverse geocode if needed.',
                  ),
                );
              }}
            />
          </div>
          <p className="m-0 text-[12px] text-[var(--color-text-secondary)] tabular-nums">
            {text('Bấm vào bản đồ để điều chỉnh vị trí. Tọa độ:', 'Click map to adjust entrance pin. Coordinates:')}{' '}
            {Number(latitude).toFixed(6)}, {Number(longitude).toFixed(6)}.
          </p>
        </div>
      )}

      <p className="m-0 text-[12px] text-[var(--color-text-secondary)]">
        {text('Tra cứu bởi', 'Search by')}{' '}
        <a href="https://photon.komoot.io" target="_blank" rel="noreferrer" className="text-[var(--color-link)] underline">
          Photon
        </a>{' '}
        · {text('Dữ liệu ©', 'Data ©')}{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="text-[var(--color-link)] underline">
          OpenStreetMap
        </a>
        .{' '}
        {text(
          'Kết quả gợi ý cần được kiểm tra; chưa lưu cho đến khi bạn bấm lưu.',
          'Suggested results should be verified; nothing is saved until you click Save.',
        )}
      </p>
    </div>
  );
}
