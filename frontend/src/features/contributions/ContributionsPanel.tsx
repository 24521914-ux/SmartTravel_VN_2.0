import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { Badge, Button, ErrorState, Icon, ProtectedImage, RoundedSelect, ShortId, localizeModerationStatus } from '../../shared/ui';
import { normalizeImageForUpload } from '../../shared/media/normalizeImageForUpload';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/ToastProvider';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import {
  formatFileSize,
  isValidGoogleMapsUrl,
  MAX_CONTRIBUTE_IMAGES,
  parseGoogleMapsCoordinates,
  validateLicenseFile,
  validatePlaceImageFile,
} from '../../shared/validation/businessKycAndMaps';
import './contributions.css';

interface SelectedImageItem {
  id: string;
  file: File;
  previewUrl: string;
}

const PRESET_BUSINESS_SERVICES = [
  'Wi-Fi miễn phí',
  'Bãi đỗ xe',
  'Đặt chỗ / Đặt bàn trước',
  'Thanh toán thẻ & QR',
  'Điều hòa không khí',
  'Phòng riêng / VIP',
  'Đưa đón sân bay',
  'Hướng dẫn viên song ngữ',
  'Phù hợp gia đình & trẻ em',
  'Xuất hóa đơn VAT',
];

export function ContributionsPanel({ travel }: { travel: TravelClient }) {
  const { isBusiness, kycStatus, kycRejectionReason, refreshKycStatus, apiClient } = useAuth();
  const { showToast } = useToast();
  const { text } = useAppPreferences();

  // Shared taxonomy & user submissions
  const [categories, setCategories] = useState<Resource[]>([]);
  const [geographicUnits, setGeographicUnits] = useState<Resource[]>([]);
  const [myPlaces, setMyPlaces] = useState<Resource[]>([]);

  // Contribute form state
  const [placeName, setPlaceName] = useState('');
  const [address, setAddress] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [geographicUnitId, setGeographicUnitId] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [customServiceInput, setCustomServiceInput] = useState('');
  const [description, setDescription] = useState('');
  const [branchLicenseFile, setBranchLicenseFile] = useState<File | null>(null);
  const [images, setImages] = useState<SelectedImageItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Legacy community contribution state (kept for backward compatibility)
  const [rows, setRows] = useState<Resource[]>([]);
  const [places, setPlaces] = useState<Resource[]>([]);
  const [legacyType, setLegacyType] = useState('ADD');
  const [legacyTarget, setLegacyTarget] = useState('');
  const [editingLegacy, setEditingLegacy] = useState<Resource | null>(null);
  const [legacyName, setLegacyName] = useState('');
  const [legacyLat, setLegacyLat] = useState('');
  const [legacyLon, setLegacyLon] = useState('');
  const [legacyCategory, setLegacyCategory] = useState('');
  const [legacyPrice, setLegacyPrice] = useState('');
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [legacyError, setLegacyError] = useState('');
  const [legacyMessage, setLegacyMessage] = useState('');
  const [legacyCursor, setLegacyCursor] = useState<string | null>(null);

  const branchLicenseRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imagesRef = useRef<SelectedImageItem[]>(images);
  imagesRef.current = images;

  const isLockedBusiness = isBusiness && kycStatus !== 'APPROVED';
  const isApprovedBusiness = isBusiness && kycStatus === 'APPROVED';

  useEffect(() => {
    return () => {
      for (const item of imagesRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  async function loadMyContributedPlaces() {
    try {
      const page = await travel.read<Page>('catalog', '/places/contribute/mine?limit=50');
      setMyPlaces(page.items ?? []);
    } catch {
      // Non-fatal if catalog endpoint is still warming up
    }
  }

  async function loadLegacyContributions(next?: string) {
    const page = await travel.read<Page>('community', `/me/contributions${next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
    setRows(old => (next ? [...old, ...page.items] : page.items));
    setLegacyCursor(page.next_cursor ?? null);
  }

  useEffect(() => {
    void (async () => {
      await refreshKycStatus();
      const [catRes, geoRes] = await Promise.allSettled([
        travel.read<Page>('catalog', '/categories?limit=100'),
        travel.read<Page>('catalog', '/geographic-units?limit=100'),
        loadMyContributedPlaces(),
        loadLegacyContributions(),
      ]);
      if (catRes.status === 'fulfilled') setCategories(catRes.value.items ?? []);
      if (geoRes.status === 'fulfilled') setGeographicUnits(geoRes.value.items ?? []);
    })();
  }, [travel]);

  function handleGoogleMapsChange(nextUrl: string) {
    setGoogleMapsUrl(nextUrl);
    const parsed = parseGoogleMapsCoordinates(nextUrl);
    if (parsed) {
      setLatitude(String(parsed.latitude));
      setLongitude(String(parsed.longitude));
    }
  }

  function handleAddImages(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setFormError('');
    const incoming = Array.from(fileList);
    if (images.length + incoming.length > MAX_CONTRIBUTE_IMAGES) {
      setFormError(`Chỉ được phép tải lên tối đa ${MAX_CONTRIBUTE_IMAGES} hình ảnh (hiện đã chọn ${images.length} ảnh).`);
      if (imageInputRef.current) imageInputRef.current.value = '';
      return;
    }
    const validated: SelectedImageItem[] = [];
    for (const file of incoming) {
      const err = validatePlaceImageFile(file);
      if (err) {
        setFormError(err);
        if (imageInputRef.current) imageInputRef.current.value = '';
        return;
      }
      validated.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    setImages(prev => [...prev, ...validated]);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }

  function handleRemoveImage(id: string) {
    setImages(prev => {
      const target = prev.find(item => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(item => item.id !== id);
    });
  }

  function handleMoveImage(index: number, direction: -1 | 1) {
    setImages(prev => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  }

  function toggleService(serviceName: string) {
    setSelectedServices(prev =>
      prev.includes(serviceName) ? prev.filter(s => s !== serviceName) : [...prev, serviceName],
    );
  }

  function handleAddCustomService() {
    const trimmed = customServiceInput.trim();
    if (!trimmed) return;
    if (!selectedServices.includes(trimmed)) {
      setSelectedServices(prev => [...prev, trimmed]);
    }
    setCustomServiceInput('');
  }

  async function uploadContributeFile(file: File, kind: 'IMAGE' | 'LICENSE'): Promise<string> {
    const readyFile = await normalizeImageForUpload(file);
    const fd = new FormData();
    fd.append('file', readyFile);
    fd.append('kind', kind);
    const uploaded = await apiClient.request<{ url: string }>('catalog', '/api/v1/places/contribute/upload', {
      method: 'POST',
      multipart: fd,
      idempotencyKey: crypto.randomUUID(),
    });
    return uploaded.url;
  }

  async function handleContributeSubmit(event: FormEvent) {
    event.preventDefault();
    if (isLockedBusiness || submitting) return;
    setFormError('');
    setFormSuccess('');

    if (!placeName.trim()) {
      setFormError(isBusiness ? 'Vui lòng nhập Tên cơ sở kinh doanh / Chi nhánh.' : 'Vui lòng nhập Tên địa điểm.');
      return;
    }
    if (!googleMapsUrl.trim() || !isValidGoogleMapsUrl(googleMapsUrl)) {
      setFormError('Vui lòng nhập Link Google Maps hợp lệ (ví dụ: https://www.google.com/maps/place/...).');
      return;
    }
    const parsedCoords = parseGoogleMapsCoordinates(googleMapsUrl);
    const latNum = latitude.trim() !== '' ? Number(latitude) : parsedCoords?.latitude;
    const lonNum = longitude.trim() !== '' ? Number(longitude) : parsedCoords?.longitude;
    if (latNum == null || lonNum == null || !Number.isFinite(latNum) || !Number.isFinite(lonNum) || Math.abs(latNum) > 90 || Math.abs(lonNum) > 180) {
      setFormError('Không đọc được tọa độ từ Link Google Maps. Hãy dán link Google Maps đầy đủ có tọa độ (@lat,lng) hoặc nhập Vĩ độ & Kinh độ bên dưới.');
      return;
    }
    if (selectedCategories.length === 0) {
      setFormError('Vui lòng chọn ít nhất 1 Loại hình kinh doanh / Danh mục.');
      return;
    }
    if (!description.trim()) {
      setFormError('Vui lòng nhập Mô tả chi tiết.');
      return;
    }
    if (images.length > MAX_CONTRIBUTE_IMAGES) {
      setFormError(`Chỉ được phép tải lên tối đa ${MAX_CONTRIBUTE_IMAGES} hình ảnh.`);
      return;
    }
    if (isApprovedBusiness) {
      const licErr = validateLicenseFile(branchLicenseFile);
      if (licErr) {
        setFormError(licErr);
        return;
      }
      if (images.length < 1) {
        setFormError('Tài khoản Doanh nghiệp phải tải lên tối thiểu 1 hình ảnh cơ sở (tối đa 10 ảnh).');
        return;
      }
    }

    setSubmitting(true);
    try {
      let branchLicenseUrl: string | undefined;
      if (isApprovedBusiness && branchLicenseFile) {
        branchLicenseUrl = await uploadContributeFile(branchLicenseFile, 'LICENSE');
      }
      const uploadedImageUrls: string[] = [];
      for (const img of images) {
        uploadedImageUrls.push(await uploadContributeFile(img.file, 'IMAGE'));
      }

      const primaryCategoryObj = categories.find(
        c => String(c.category_id ?? c.id) === selectedCategories[0],
      );
      const businessCategoryLabel = String(primaryCategoryObj?.name ?? selectedCategories[0]);

      const payload: Record<string, unknown> = {
        name: placeName.trim(),
        address: address.trim() || placeName.trim(),
        google_maps_url: googleMapsUrl.trim(),
        latitude: latNum,
        longitude: lonNum,
        category_ids: selectedCategories,
        business_category: businessCategoryLabel,
        services: isApprovedBusiness ? selectedServices : [],
        description: description.trim(),
        image_urls: uploadedImageUrls,
      };
      if (geographicUnitId) {
        payload.geographic_unit_id = geographicUnitId;
      }
      if (branchLicenseUrl) {
        payload.branch_license_url = branchLicenseUrl;
      }

      const created = await travel.mutate<Resource>('catalog', '/places/contribute', payload);

      // Reset form
      for (const item of images) URL.revokeObjectURL(item.previewUrl);
      setImages([]);
      setBranchLicenseFile(null);
      if (branchLicenseRef.current) branchLicenseRef.current.value = '';
      setPlaceName('');
      setAddress('');
      setGoogleMapsUrl('');
      setLatitude('');
      setLongitude('');
      setDescription('');
      setSelectedServices([]);

      await loadMyContributedPlaces();
      if (created.status === 'PUBLISHED') {
        const msg = 'Cơ sở kinh doanh đã được xuất bản công khai ngay lập tức trên SmartTravel VN!';
        setFormSuccess(msg);
        showToast(msg, 'success');
      } else {
        const msg = 'Đã gửi bài đóng góp thành công! Địa điểm đang ở trạng thái Chờ Admin phê duyệt (PENDING_APPROVAL).';
        setFormSuccess(msg);
        showToast(msg, 'success');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể gửi bài đóng góp.');
    } finally {
      setSubmitting(false);
    }
  }

  async function runLegacy(action: () => Promise<void>) {
    setLegacyBusy(true); setLegacyError(''); setLegacyMessage('');
    try { await action(); } catch (e) { setLegacyError(e instanceof Error ? e.message : 'Không thể gửi đóng góp.'); }
    finally { setLegacyBusy(false); }
  }

  async function submitLegacy(event: FormEvent) {
    event.preventDefault();
    await runLegacy(async () => {
      const fields: Resource = { name: legacyName.trim() };
      if (legacyLat !== '') fields.latitude = Number(legacyLat);
      if (legacyLon !== '') fields.longitude = Number(legacyLon);
      if (legacyCategory) fields.category_ids = [legacyCategory];
      if (legacyPrice !== '') {
        fields.price = Number(legacyPrice);
        fields.currency = 'VND';
      }
      if (editingLegacy) {
        await travel.mutate('community', `/contributions/${encodeURIComponent(String(editingLegacy.contribution_id ?? editingLegacy.id))}`, { fields }, 'PATCH', Number(editingLegacy.version));
      } else {
        const place = legacyType === 'EDIT' ? await travel.place(legacyTarget) : null;
        await travel.mutate('community', '/contributions', { type: legacyType, target_id: place ? legacyTarget : null, expected_version: place ? Number(place.version) : 0, fields });
      }
      setEditingLegacy(null); setLegacyName(''); setLegacyLat(''); setLegacyLon(''); setLegacyPrice('');
      await loadLegacyContributions();
      setLegacyMessage('Đã gửi đóng góp, đang chờ kiểm duyệt. Dữ liệu địa điểm chỉ đổi sau khi được áp dụng.');
    });
  }

  return (
    <div className="contribute-studio">
      {/* 1. Role & KYC Status Banner */}
      {!isBusiness && (
        <div className="contribute-role-banner is-user" role="status">
          <div className="contribute-banner-main">
            <span className="contribute-banner-icon"><Icon name="user" size={20} /></span>
            <div className="contribute-banner-copy">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                <h2 style={{ margin: 0 }}>{text('Tài khoản Cá nhân', 'Personal Account')}</h2>
                <Badge variant="warning">{text('Kiểm duyệt trước khi hiển thị', 'Moderated before publishing')}</Badge>
              </div>
              <p>
                Bài đóng góp của tài khoản cá nhân sẽ được Admin hệ thống kiểm duyệt trước khi hiển thị công khai.
              </p>
            </div>
          </div>
        </div>
      )}

      {isLockedBusiness && (
        <div
          className={`contribute-role-banner ${kycStatus === 'REJECTED' ? 'is-rejected' : 'is-locked'}`}
          role="alert"
        >
          <div className="contribute-banner-main">
            <span className="contribute-banner-icon"><Icon name="alert" size={20} /></span>
            <div className="contribute-banner-copy">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                <h2 style={{ margin: 0 }}>
                  {kycStatus === 'REJECTED'
                    ? text('Hồ sơ KYC Doanh nghiệp bị từ chối', 'Business KYC Profile Rejected')
                    : text('Hồ sơ KYC Doanh nghiệp đang chờ duyệt', 'Business KYC Pending Review')}
                </h2>
                <Badge variant={kycStatus === 'REJECTED' ? 'danger' : 'warning'}>
                  {localizeModerationStatus(kycStatus, text)}
                </Badge>
              </div>
              <p>
                Hồ sơ doanh nghiệp của bạn đang chờ Admin phê duyệt (hoặc bị từ chối). Sau khi được duyệt KYC, bạn có thể đăng tải cơ sở kinh doanh tự do không cần chờ duyệt bài.
              </p>
              {kycStatus === 'REJECTED' && kycRejectionReason && (
                <p style={{ marginTop: 6, fontWeight: 600, color: 'var(--color-destructive)' }}>
                  Lý do từ chối: {kycRejectionReason}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void refreshKycStatus()}
          >
            <Icon name="refresh" size={14} /> Kiểm tra lại KYC
          </Button>
        </div>
      )}

      {isApprovedBusiness && (
        <div className="contribute-role-banner is-approved" role="status">
          <div className="contribute-banner-main">
            <span className="contribute-banner-icon"><Icon name="shield" size={20} /></span>
            <div className="contribute-banner-copy">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
                <h2 style={{ margin: 0 }}>{text('Đối tác Doanh nghiệp Đã xác thực', 'Verified Business Partner')}</h2>
                <Badge variant="success">{text('Xuất bản trực tiếp', 'Instant publishing')}</Badge>
              </div>
              <p>
                Tài khoản Doanh nghiệp đã xác thực – Bài đăng sẽ được xuất bản ngay lập tức.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 2. Primary Contribute Form (USER vs BUSINESS) */}
      <section className="travel-panel contribute-form-card" aria-label="Đăng tải cơ sở kinh doanh và địa điểm">
        <h2 style={{ marginTop: 0, marginBottom: 6 }}>
          {isBusiness ? 'Đăng tải Cơ sở kinh doanh / Chi nhánh mới' : 'Đóng góp Địa điểm du lịch mới'}
        </h2>
        <p style={{ marginTop: 0, marginBottom: 18, color: 'var(--color-text-secondary)', fontSize: '0.9rem' }}>
          {isBusiness
            ? 'Một doanh nghiệp có thể đăng tải nhiều cơ sở hoặc chi nhánh khác nhau kèm Giấy chứng nhận ĐKKD của từng cơ sở.'
            : 'Chia sẻ địa điểm đẹp, quán ăn bản địa hoặc điểm tham quan mới cùng cộng đồng SmartTravel VN.'}
        </p>

        {formError && (
          <div role="alert" style={{ padding: '12px 16px', borderRadius: 12, background: 'rgba(220,38,38,0.1)', color: 'var(--color-destructive)', marginBottom: 16, fontWeight: 600 }}>
            {formError}
          </div>
        )}
        {formSuccess && (
          <div role="status" style={{ padding: '12px 16px', borderRadius: 12, background: 'rgba(22,163,74,0.12)', color: 'var(--color-success, #15803d)', marginBottom: 16, fontWeight: 600 }}>
            {formSuccess}
          </div>
        )}

        <form onSubmit={e => void handleContributeSubmit(e)}>
          <fieldset className="contribute-fieldset" disabled={isLockedBusiness || submitting}>
            <div className="contribute-grid-2">
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-place-name">
                  {isBusiness ? 'Tên cơ sở kinh doanh / Chi nhánh *' : 'Tên địa điểm *'}
                </label>
                <input
                  id="contribute-place-name"
                  type="text"
                  required
                  maxLength={240}
                  placeholder={isBusiness ? 'VD: Khách sạn Biển Xanh – Chi nhánh Đà Nẵng' : 'VD: Đồi chè Cầu Đất'}
                  value={placeName}
                  onChange={e => setPlaceName(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-address">
                  {isBusiness ? 'Địa chỉ chi tiết của cơ sở *' : 'Địa chỉ hiển thị'}
                </label>
                <input
                  id="contribute-address"
                  type="text"
                  required={isBusiness}
                  maxLength={500}
                  placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố..."
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                />
              </div>
            </div>

            {isBusiness && (
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-branch-license">
                  Giấy chứng nhận đăng ký kinh doanh của cơ sở / chi nhánh (PDF/JPG/PNG, tối đa 10MB) *
                </label>
                <input
                  ref={branchLicenseRef}
                  id="contribute-branch-license"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={ev => {
                    const f = ev.target.files?.[0] ?? null;
                    if (!f) {
                      setBranchLicenseFile(null);
                      return;
                    }
                    const err = validateLicenseFile(f);
                    if (err) {
                      setFormError(err);
                      ev.target.value = '';
                      setBranchLicenseFile(null);
                      return;
                    }
                    setFormError('');
                    setBranchLicenseFile(f);
                  }}
                />
                {branchLicenseFile && (
                  <small style={{ display: 'block', marginTop: 4, color: 'var(--color-text-secondary)' }}>
                    Đã chọn: <strong>{branchLicenseFile.name}</strong> ({formatFileSize(branchLicenseFile.size)})
                  </small>
                )}
              </div>
            )}

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="contribute-gmaps-url">Link Google Maps của cơ sở / địa điểm *</label>
              <input
                id="contribute-gmaps-url"
                type="url"
                required
                placeholder="https://www.google.com/maps/place/.../@16.061102,108.227589,17z"
                value={googleMapsUrl}
                onChange={e => handleGoogleMapsChange(e.target.value)}
              />
              {googleMapsUrl.trim() !== '' && !isValidGoogleMapsUrl(googleMapsUrl) && (
                <small style={{ color: 'var(--color-destructive)', fontWeight: 600 }}>
                  URL phải thuộc Google Maps (google.com/maps, maps.google.com hoặc maps.app.goo.gl).
                </small>
              )}
            </div>

            <div className="contribute-coords-bar">
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-lat">Vĩ độ (Latitude) *</label>
                <input
                  id="contribute-lat"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  required
                  placeholder="Tự động tách từ link Google Maps"
                  value={latitude}
                  onChange={e => setLatitude(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-lon">Kinh độ (Longitude) *</label>
                <input
                  id="contribute-lon"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  required
                  placeholder="Tự động tách từ link Google Maps"
                  value={longitude}
                  onChange={e => setLongitude(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="contribute-geo-unit">Tỉnh / Khu vực</label>
                <RoundedSelect
                  id="contribute-geo-unit"
                  label="Tỉnh / Khu vực"
                  value={geographicUnitId}
                  onChange={setGeographicUnitId}
                  placeholder="Tự động xác định"
                  options={[
                    { value: '', label: 'Tự động xác định' },
                    ...geographicUnits.map(g => ({
                      value: String(g.id ?? g.geographic_unit_id),
                      label: String(g.name ?? g.name_vi),
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="contribute-categories">
                {isBusiness ? 'Loại hình kinh doanh (chọn một hoặc nhiều) *' : 'Loại hình địa điểm *'}
              </label>
              <RoundedSelect
                id="contribute-categories"
                label={isBusiness ? 'Loại hình kinh doanh' : 'Loại hình địa điểm'}
                multiple
                placeholder="Chọn loại hình..."
                value={selectedCategories}
                onChange={val => setSelectedCategories(val ? [val] : [])}
                onMultiChange={setSelectedCategories}
                options={categories.map(c => ({
                  value: String(c.category_id ?? c.id),
                  label: String(c.name ?? c.name_vi),
                }))}
              />
            </div>

            {isBusiness && (
              <div className="form-group" style={{ margin: 0 }}>
                <label>Danh sách dịch vụ cung cấp</label>
                <div className="contribute-chip-list">
                  {PRESET_BUSINESS_SERVICES.map(srv => {
                    const active = selectedServices.includes(srv);
                    return (
                      <button
                        key={srv}
                        type="button"
                        className={`contribute-service-chip ${active ? 'is-active' : ''}`}
                        onClick={() => toggleService(srv)}
                      >
                        <Icon name={active ? 'check' : 'plus'} size={13} />
                        <span>{srv}</span>
                      </button>
                    );
                  })}
                  {selectedServices
                    .filter(s => !PRESET_BUSINESS_SERVICES.includes(s))
                    .map(custom => (
                      <button
                        key={custom}
                        type="button"
                        className="contribute-service-chip is-active"
                        onClick={() => toggleService(custom)}
                      >
                        <Icon name="tag" size={13} />
                        <span>{custom} ×</span>
                      </button>
                    ))}
                </div>
                <div className="contribute-custom-tag-row">
                  <input
                    type="text"
                    maxLength={80}
                    placeholder="Nhập thêm dịch vụ khác (VD: Cho thuê xe máy, Buffet sáng...)"
                    value={customServiceInput}
                    onChange={e => setCustomServiceInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomService();
                      }
                    }}
                  />
                  <Button type="button" variant="secondary" onClick={handleAddCustomService}>
                    Thêm dịch vụ
                  </Button>
                </div>
              </div>
            )}

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="contribute-description">
                {isBusiness ? 'Mô tả chi tiết cơ sở kinh doanh *' : 'Mô tả địa điểm *'}
              </label>
              <textarea
                id="contribute-description"
                rows={4}
                required
                maxLength={5000}
                placeholder="Giới thiệu điểm nổi bật, không gian, giờ hoạt động, trải nghiệm thực tế..."
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </div>

            <div className="form-group" style={{ margin: 0 }}>
              <label htmlFor="contribute-images">
                {isBusiness
                  ? `Hình ảnh cơ sở kinh doanh (Bắt buộc 1–${MAX_CONTRIBUTE_IMAGES} ảnh, JPG/PNG ≤ 10MB, tự đổi WEBP → JPG) *`
                  : `Hình ảnh địa điểm (Tối đa ${MAX_CONTRIBUTE_IMAGES} ảnh, JPG/PNG ≤ 10MB, tự đổi WEBP → JPG)`}
              </label>
              <input
                ref={imageInputRef}
                id="contribute-images"
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                disabled={images.length >= MAX_CONTRIBUTE_IMAGES || isLockedBusiness || submitting}
                onChange={e => handleAddImages(e.target.files)}
              />
              <small style={{ color: 'var(--color-text-secondary)' }}>
                Đã chọn {images.length}/{MAX_CONTRIBUTE_IMAGES} ảnh. Ảnh đầu tiên sẽ được dùng làm ảnh đại diện chính.
              </small>

              {images.length > 0 && (
                <div className="contribute-image-grid">
                  {images.map((item, idx) => (
                    <div key={item.id} className="contribute-image-item">
                      <img src={item.previewUrl} alt={item.file.name} className="contribute-image-thumb" />
                      <div className="contribute-image-meta">
                        <span className="contribute-image-name" title={item.file.name}>
                          #{idx + 1} · {item.file.name}
                        </span>
                        <div className="contribute-image-actions">
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="contribute-img-btn"
                              disabled={idx === 0}
                              aria-label="Di chuyển ảnh sang trái"
                              onClick={() => handleMoveImage(idx, -1)}
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              className="contribute-img-btn"
                              disabled={idx === images.length - 1}
                              aria-label="Di chuyển ảnh sang phải"
                              onClick={() => handleMoveImage(idx, 1)}
                            >
                              →
                            </button>
                          </div>
                          <button
                            type="button"
                            className="contribute-img-btn is-danger"
                            onClick={() => handleRemoveImage(item.id)}
                          >
                            Xóa
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <Button
                type="submit"
                disabled={isLockedBusiness || submitting}
                icon={isApprovedBusiness ? 'check' : 'pin'}
              >
                {submitting
                  ? 'Đang tải lên & lưu...'
                  : isApprovedBusiness
                    ? 'Xuất bản cơ sở ngay lập tức'
                    : isLockedBusiness
                      ? 'Chờ Admin duyệt KYC để mở khóa'
                      : 'Gửi địa điểm chờ Admin duyệt'}
              </Button>
            </div>
          </fieldset>
        </form>
      </section>

      {/* 3. User's Submitted Places & Branches */}
      <section className="travel-panel" style={{ padding: 24 }} aria-label="Danh sách bài đóng góp của tôi">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
          <h3 style={{ margin: 0 }}>
            {isBusiness ? 'Cơ sở kinh doanh đã đăng tải' : 'Địa điểm tôi đã đóng góp'}
          </h3>
          <Button type="button" variant="secondary" size="sm" onClick={() => void loadMyContributedPlaces()}>
            <Icon name="refresh" size={14} /> Làm mới danh sách
          </Button>
        </div>

        {myPlaces.length === 0 ? (
          <p style={{ color: 'var(--color-text-secondary)', margin: 0 }}>
            Bạn chưa có bài đăng nào tại mục này.
          </p>
        ) : (
          <div className="contribute-submissions-grid">
            {myPlaces.map(place => {
              const status = String(place.status ?? 'PENDING_APPROVAL');
              const imgs = Array.isArray(place.image_urls) ? (place.image_urls as string[]) : [];
              return (
                <article key={String(place.place_id ?? place.id)} className="travel-panel contribute-submission-card">
                  {imgs[0] && (
                    <ProtectedImage
                      src={imgs[0]}
                      alt={String(place.name)}
                      style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 10 }}
                    />
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <h4 style={{ margin: 0, fontSize: '1.05rem' }}>{String(place.name)}</h4>
                    <Badge
                      variant={
                        status === 'PUBLISHED' ? 'success' : status === 'REJECTED' ? 'danger' : 'warning'
                      }
                    >
                      {localizeModerationStatus(status, text)}
                    </Badge>
                  </div>
                  {place.business_category != null && (
                    <small style={{ color: 'var(--color-text-secondary)' }}>
                      Loại hình: {String(place.business_category)}
                    </small>
                  )}
                  <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
                    {String(place.description ?? '')}
                  </p>
                  {status === 'REJECTED' && place.rejection_reason != null && (
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-destructive)', fontWeight: 600 }}>
                      Lý do từ chối: {String(place.rejection_reason)}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Legacy Community Data Edit/Proposal Section (kept accessible for P02/P03 integration suites) */}
      <section className="travel-panel" aria-label="Đóng góp dữ liệu" style={{ padding: 24 }}>
        <details>
          <summary style={{ fontWeight: 700, cursor: 'pointer' }}>
            Đề xuất chỉnh sửa thông tin địa điểm có sẵn (Cộng đồng)
          </summary>
          <div style={{ marginTop: 14 }}>
            {legacyError && <ErrorState message={legacyError} onRetry={() => void runLegacy(() => loadLegacyContributions())} />}
            {legacyMessage && <p role="status">{legacyMessage}</p>}
            <form onSubmit={e => void submitLegacy(e)} style={{ display: 'grid', gap: 12 }}>
              {!editingLegacy && (
                <div className="form-group">
                  <label htmlFor="contrib-type">Loại đóng góp</label>
                  <RoundedSelect
                    id="contrib-type"
                    label="Loại đóng góp"
                    value={legacyType}
                    onChange={setLegacyType}
                    options={[
                      { value: 'ADD', label: 'Thêm địa điểm' },
                      { value: 'EDIT', label: 'Sửa địa điểm' },
                    ]}
                  />
                </div>
              )}
              {!editingLegacy && legacyType === 'EDIT' && (
                <>
                  <label>
                    Tìm địa điểm cần sửa{' '}
                    <input
                      type="search"
                      onChange={() => setLegacyTarget('')}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const q = e.currentTarget.value;
                          void runLegacy(async () => {
                            const p = await travel.places(q);
                            setPlaces(p.items);
                          });
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={e => {
                      const input = e.currentTarget.parentElement?.querySelector<HTMLInputElement>('input[type="search"]');
                      void runLegacy(async () => {
                        const p = await travel.places(input?.value ?? '');
                        setPlaces(p.items);
                      });
                    }}
                  >
                    Tìm địa điểm đóng góp
                  </button>
                  <div className="form-group">
                    <label htmlFor="contrib-target">Địa điểm</label>
                    <RoundedSelect
                      id="contrib-target"
                      label="Địa điểm"
                      required
                      value={legacyTarget}
                      onChange={setLegacyTarget}
                      placeholder="Chọn địa điểm"
                      options={[
                        { value: '', label: 'Chọn địa điểm' },
                        ...places.map(p => ({ value: String(p.place_id ?? p.id), label: String(p.name) })),
                      ]}
                    />
                  </div>
                </>
              )}
              <label>
                Tên địa điểm đề xuất{' '}
                <input required maxLength={1024} value={legacyName} onChange={e => setLegacyName(e.target.value)} />
              </label>
              <label>
                Vĩ độ{' '}
                <input
                  required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                  type="number"
                  min={-90}
                  max={90}
                  step="any"
                  value={legacyLat}
                  onChange={e => setLegacyLat(e.target.value)}
                />
              </label>
              <label>
                Kinh độ{' '}
                <input
                  required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                  type="number"
                  min={-180}
                  max={180}
                  step="any"
                  value={legacyLon}
                  onChange={e => setLegacyLon(e.target.value)}
                />
              </label>
              <div className="form-group">
                <label htmlFor="contrib-category">Danh mục</label>
                <RoundedSelect
                  id="contrib-category"
                  label="Danh mục"
                  value={legacyCategory}
                  onChange={setLegacyCategory}
                  placeholder="Chưa chọn"
                  options={[
                    { value: '', label: 'Chưa chọn' },
                    ...categories.map(c => ({ value: String(c.category_id ?? c.id), label: String(c.name) })),
                  ]}
                />
              </div>
              <label>
                Giá tham khảo (VND, để trống nếu chưa biết){' '}
                <input
                  type="number"
                  min={0}
                  step={1000}
                  placeholder="Để trống nếu chưa có giá"
                  value={legacyPrice}
                  onChange={e => setLegacyPrice(e.target.value)}
                />
              </label>
              <button className="btn-primary" disabled={legacyBusy || (!editingLegacy && legacyType === 'EDIT' && !legacyTarget)}>
                {editingLegacy ? 'Lưu đóng góp' : 'Gửi đóng góp'}
              </button>
              {editingLegacy && (
                <button
                  type="button"
                  className="btn-subtle"
                  onClick={() => {
                    setEditingLegacy(null);
                    setLegacyName('');
                  }}
                >
                  Hủy chỉnh sửa
                </button>
              )}
            </form>

            <h4 style={{ marginTop: 18 }}>Đề xuất chỉnh sửa cộng đồng của tôi</h4>
            <button className="btn-secondary" disabled={legacyBusy} onClick={() => void runLegacy(() => loadLegacyContributions())}>
              Cập nhật trạng thái đóng góp
            </button>
            {legacyBusy && <p role="status">Đang xử lý đóng góp...</p>}
            {rows.map(row => {
              const fields = row.fields as Resource | undefined;
              return (
                <article className="travel-panel" key={String(row.contribution_id ?? row.id)} style={{ padding: 16, marginTop: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <h4 style={{ margin: 0 }}>
                      {String(fields?.name ?? text('Đề xuất chỉnh sửa thông tin địa điểm', 'Place edit suggestion'))}
                    </h4>
                    <ShortId value={row.contribution_id ?? row.id} />
                  </div>
                  <p>Trạng thái: {String(row.status)}</p>
                  {String(row.status) === 'PENDING' && (
                    <button
                      className="btn-secondary"
                      disabled={legacyBusy}
                      onClick={() => {
                        setEditingLegacy(row);
                        setLegacyName(String(fields?.name ?? ''));
                        setLegacyLat(String(fields?.latitude ?? ''));
                        setLegacyLon(String(fields?.longitude ?? ''));
                        setLegacyPrice(fields?.price == null ? '' : String(fields.price));
                        setLegacyCategory(String((fields?.category_ids as string[] | undefined)?.[0] ?? ''));
                      }}
                    >
                      Sửa đóng góp
                    </button>
                  )}
                  {String(row.status) === 'PENDING' && (
                    <button
                      className="btn-subtle"
                      disabled={legacyBusy}
                      onClick={() =>
                        void runLegacy(async () => {
                          await travel.mutate(
                            'community',
                            `/contributions/${encodeURIComponent(String(row.contribution_id ?? row.id))}/withdraw`,
                            undefined,
                            'POST',
                            Number(row.version),
                          );
                          await loadLegacyContributions();
                          setLegacyMessage('Đã rút đóng góp.');
                        })
                      }
                    >
                      Rút đóng góp
                    </button>
                  )}
                </article>
              );
            })}
            {legacyCursor && (
              <button className="btn-secondary" disabled={legacyBusy} onClick={() => void runLegacy(() => loadLegacyContributions(legacyCursor))}>
                Xem thêm đóng góp
              </button>
            )}
          </div>
        </details>
      </section>
    </div>
  );
}
