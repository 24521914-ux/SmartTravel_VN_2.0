import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/ToastProvider';
import type { Page, Resource, TravelClient } from '../../shared/api';
import { cn } from '../../shared/lib/cn';
import { normalizeImageForUpload } from '../../shared/media/normalizeImageForUpload';
import { EmptyState, ErrorState, PageHeader, StatusBadge } from '../../shared/patterns';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Icon,
  Input,
  ProtectedImage,
  ShortId,
  Textarea,
  localizeModerationStatus,
} from '../../shared/ui';
import { Checkbox } from '../../shared/ui/Checkbox';
import { FileUpload } from '../../shared/ui/FileUpload';
import { Popover, PopoverContent, PopoverTrigger } from '../../shared/ui/Popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../shared/ui/Select';
import {
  isValidGoogleMapsUrl,
  MAX_CONTRIBUTE_IMAGES,
  parseGoogleMapsCoordinates,
  validateLicenseFile,
  validatePlaceImageFile,
} from '../../shared/validation/businessKycAndMaps';

interface SelectedImageItem {
  id: string;
  file: File;
  previewUrl: string;
}

const AUTO_GEO_SENTINEL = '__AUTO__';
const NONE_SENTINEL = '__NONE__';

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

  const [categories, setCategories] = useState<Resource[]>([]);
  const [geographicUnits, setGeographicUnits] = useState<Resource[]>([]);
  const [myPlaces, setMyPlaces] = useState<Resource[]>([]);

  const [placeName, setPlaceName] = useState('');
  const [address, setAddress] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [geographicUnitId, setGeographicUnitId] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [customServiceInput, setCustomServiceInput] = useState('');
  const [description, setDescription] = useState('');
  const [branchLicenseFile, setBranchLicenseFile] = useState<File | null>(null);
  const [images, setImages] = useState<SelectedImageItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Legacy community contribution state (kept for P02/P03 integration suites)
  const [rows, setRows] = useState<Resource[]>([]);
  const [places, setPlaces] = useState<Resource[]>([]);
  const [legacyType, setLegacyType] = useState('ADD');
  const [legacyTarget, setLegacyTarget] = useState('');
  const [legacySearch, setLegacySearch] = useState('');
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
    const page = await travel.read<Page>(
      'community',
      `/me/contributions${next ? `?cursor=${encodeURIComponent(next)}` : ''}`,
    );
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

  function handleAddImages(incoming: File[]) {
    if (incoming.length === 0) return;
    setFormError('');
    if (images.length + incoming.length > MAX_CONTRIBUTE_IMAGES) {
      setFormError(
        text(
          `Chỉ được phép tải lên tối đa ${MAX_CONTRIBUTE_IMAGES} hình ảnh (hiện đã chọn ${images.length} ảnh).`,
          `You can upload at most ${MAX_CONTRIBUTE_IMAGES} images (currently ${images.length}).`,
        ),
      );
      return;
    }
    const validated: SelectedImageItem[] = [];
    for (const file of incoming) {
      const err = validatePlaceImageFile(file);
      if (err) {
        setFormError(err);
        return;
      }
      validated.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    setImages(prev => [...prev, ...validated]);
  }

  function handleRemoveImage(itemId: string) {
    setImages(prev => {
      const target = prev.find(item => item.id === itemId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(item => item.id !== itemId);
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

  function toggleCategory(catId: string) {
    setSelectedCategories(prev =>
      prev.includes(catId) ? prev.filter(id => id !== catId) : [...prev, catId],
    );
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
      setFormError(
        isBusiness
          ? text('Vui lòng nhập Tên cơ sở kinh doanh / Chi nhánh.', 'Please enter the business/branch name.')
          : text('Vui lòng nhập Tên địa điểm.', 'Please enter the place name.'),
      );
      return;
    }
    if (!googleMapsUrl.trim() || !isValidGoogleMapsUrl(googleMapsUrl)) {
      setFormError(
        text(
          'Vui lòng nhập Link Google Maps hợp lệ (ví dụ: https://www.google.com/maps/place/...).',
          'Please enter a valid Google Maps link (e.g. https://www.google.com/maps/place/...).',
        ),
      );
      return;
    }
    const parsedCoords = parseGoogleMapsCoordinates(googleMapsUrl);
    const latNum = latitude.trim() !== '' ? Number(latitude) : parsedCoords?.latitude;
    const lonNum = longitude.trim() !== '' ? Number(longitude) : parsedCoords?.longitude;
    if (
      latNum == null ||
      lonNum == null ||
      !Number.isFinite(latNum) ||
      !Number.isFinite(lonNum) ||
      Math.abs(latNum) > 90 ||
      Math.abs(lonNum) > 180
    ) {
      setFormError(
        text(
          'Không đọc được tọa độ từ Link Google Maps. Hãy dán link Google Maps đầy đủ có tọa độ (@lat,lng) hoặc nhập Vĩ độ & Kinh độ bên dưới.',
          'Unable to extract coordinates from Google Maps URL. Paste a full link containing (@lat,lng) or enter latitude and longitude below.',
        ),
      );
      return;
    }
    if (selectedCategories.length === 0) {
      setFormError(
        text(
          'Vui lòng chọn ít nhất 1 Loại hình kinh doanh / Danh mục.',
          'Please select at least 1 category.',
        ),
      );
      return;
    }
    if (!description.trim()) {
      setFormError(text('Vui lòng nhập Mô tả chi tiết.', 'Please enter a description.'));
      return;
    }
    if (images.length > MAX_CONTRIBUTE_IMAGES) {
      setFormError(
        text(
          `Chỉ được phép tải lên tối đa ${MAX_CONTRIBUTE_IMAGES} hình ảnh.`,
          `You can upload at most ${MAX_CONTRIBUTE_IMAGES} images.`,
        ),
      );
      return;
    }
    if (isApprovedBusiness) {
      const licErr = validateLicenseFile(branchLicenseFile);
      if (licErr) {
        setFormError(licErr);
        return;
      }
      if (images.length < 1) {
        setFormError(
          text(
            'Tài khoản Doanh nghiệp phải tải lên tối thiểu 1 hình ảnh cơ sở (tối đa 10 ảnh).',
            'Business accounts must upload at least 1 image (max 10).',
          ),
        );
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
      if (geographicUnitId) payload.geographic_unit_id = geographicUnitId;
      if (branchLicenseUrl) payload.branch_license_url = branchLicenseUrl;

      const created = await travel.mutate<Resource>('catalog', '/places/contribute', payload);

      for (const item of images) URL.revokeObjectURL(item.previewUrl);
      setImages([]);
      setBranchLicenseFile(null);
      setPlaceName('');
      setAddress('');
      setGoogleMapsUrl('');
      setLatitude('');
      setLongitude('');
      setDescription('');
      setSelectedServices([]);

      await loadMyContributedPlaces();
      if (created.status === 'PUBLISHED') {
        const msg = text(
          'Cơ sở kinh doanh đã được xuất bản công khai ngay lập tức trên SmartTravel VN!',
          'Business branch published publicly immediately on SmartTravel VN!',
        );
        setFormSuccess(msg);
        showToast(msg, 'success');
      } else {
        const msg = text(
          'Đã gửi bài đóng góp thành công! Địa điểm đang ở trạng thái Chờ Admin phê duyệt (PENDING_APPROVAL).',
          'Contribution submitted! Your place is pending Admin approval (PENDING_APPROVAL).',
        );
        setFormSuccess(msg);
        showToast(msg, 'success');
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : text('Không thể gửi bài đóng góp.', 'Unable to submit contribution.'),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function runLegacy(action: () => Promise<void>) {
    setLegacyBusy(true);
    setLegacyError('');
    setLegacyMessage('');
    try {
      await action();
    } catch (e) {
      setLegacyError(
        e instanceof Error ? e.message : text('Không thể gửi đóng góp.', 'Unable to submit contribution.'),
      );
    } finally {
      setLegacyBusy(false);
    }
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
        await travel.mutate(
          'community',
          `/contributions/${encodeURIComponent(String(editingLegacy.contribution_id ?? editingLegacy.id))}`,
          { fields },
          'PATCH',
          Number(editingLegacy.version),
        );
      } else {
        const place = legacyType === 'EDIT' ? await travel.place(legacyTarget) : null;
        await travel.mutate('community', '/contributions', {
          type: legacyType,
          target_id: place ? legacyTarget : null,
          expected_version: place ? Number(place.version) : 0,
          fields,
        });
      }
      setEditingLegacy(null);
      setLegacyName('');
      setLegacyLat('');
      setLegacyLon('');
      setLegacyPrice('');
      await loadLegacyContributions();
      setLegacyMessage(
        text(
          'Đã gửi đóng góp, đang chờ kiểm duyệt. Dữ liệu địa điểm chỉ đổi sau khi được áp dụng.',
          'Contribution submitted for moderation. Place data changes only after approval.',
        ),
      );
    });
  }

  const selectedCategoryLabels = selectedCategories
    .map(catId => {
      const found = categories.find(c => String(c.category_id ?? c.id) === catId);
      return found ? String(found.name ?? found.name_vi) : catId;
    })
    .join(', ');

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-4 pt-8 pb-16 md:px-6 md:pt-10 lg:px-8">
      <PageHeader
        title={text('Đóng góp', 'Contribute')}
        description={text(
          'Chia sẻ địa điểm du lịch, cơ sở kinh doanh mới hoặc đề xuất cập nhật thông tin trên SmartTravel VN.',
          'Share travel destinations, business branches, or propose updates on SmartTravel VN.',
        )}
      />

      {/* 1. Role & KYC 3-state Banner */}
      {!isBusiness && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[16px] border border-[var(--color-border)] bg-[var(--status-info-bg)] p-4 sm:flex-row sm:items-start"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface)] text-[var(--status-info-fg)]"
          >
            <Icon name="user" size={20} />
          </span>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                {text('Tài khoản Cá nhân', 'Personal Account')}
              </h2>
              <Badge variant="warning">
                {text('Kiểm duyệt trước khi hiển thị', 'Moderated before publishing')}
              </Badge>
            </div>
            <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-primary)]">
              {text(
                'Bài đóng góp của tài khoản cá nhân sẽ được Admin hệ thống kiểm duyệt trước khi hiển thị công khai.',
                'Personal submissions are reviewed by an Administrator before being published.',
              )}
            </p>
          </div>
        </div>
      )}

      {isLockedBusiness && (
        <div
          role="alert"
          className={cn(
            'flex flex-col gap-4 rounded-[16px] border p-4 sm:flex-row sm:items-center sm:justify-between',
            kycStatus === 'REJECTED'
              ? 'border-[var(--status-error-fg)] bg-[var(--status-error-bg)]'
              : 'border-[var(--status-warning-fg)] bg-[var(--status-warning-bg)]',
          )}
        >
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface)]',
                kycStatus === 'REJECTED'
                  ? 'text-[var(--status-error-fg)]'
                  : 'text-[var(--status-warning-fg)]',
              )}
            >
              <Icon name="alert" size={20} />
            </span>
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                  {kycStatus === 'REJECTED'
                    ? text('Hồ sơ KYC Doanh nghiệp bị từ chối', 'Business KYC Profile Rejected')
                    : text('Hồ sơ KYC Doanh nghiệp đang chờ duyệt', 'Business KYC Pending Review')}
                </h2>
                <StatusBadge status={kycStatus} />
              </div>
              <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-primary)]">
                {text(
                  'Hồ sơ doanh nghiệp của bạn đang chờ Admin phê duyệt (hoặc bị từ chối). Sau khi được duyệt KYC, bạn có thể đăng tải cơ sở kinh doanh tự do không cần chờ duyệt bài.',
                  'Your business profile is pending Admin review (or rejected). Once KYC is approved, you can publish branches directly.',
                )}
              </p>
              {kycStatus === 'REJECTED' && kycRejectionReason && (
                <p className="m-0 text-[14px] font-semibold text-[var(--status-error-fg)]">
                  {text('Lý do từ chối: ', 'Rejection reason: ')}
                  {kycRejectionReason}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            icon="refresh"
            className="shrink-0 bg-[var(--color-surface)]"
            onClick={() => void refreshKycStatus()}
          >
            {text('Kiểm tra lại KYC', 'Recheck KYC')}
          </Button>
        </div>
      )}

      {isApprovedBusiness && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-[16px] border border-[var(--status-success-fg)] bg-[var(--status-success-bg)] p-4 sm:flex-row sm:items-start"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface)] text-[var(--status-success-fg)]"
          >
            <Icon name="shield" size={20} />
          </span>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                {text('Đối tác Doanh nghiệp Đã xác thực', 'Verified Business Partner')}
              </h2>
              <Badge variant="success">{text('Xuất bản trực tiếp', 'Instant publishing')}</Badge>
            </div>
            <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-primary)]">
              {text(
                'Tài khoản Doanh nghiệp đã xác thực – Bài đăng sẽ được xuất bản ngay lập tức.',
                'Verified business account – posts are published immediately.',
              )}
            </p>
          </div>
        </div>
      )}

      {/* 2. Primary Single-Column Contribute Form */}
      <section aria-label={text('Đăng tải cơ sở kinh doanh và địa điểm', 'Submit a place or business branch')}>
        <Card kind="panel">
          <CardHeader>
            <CardTitle>
              {isBusiness
                ? text('Đăng tải Cơ sở kinh doanh / Chi nhánh mới', 'Publish New Business / Branch')
                : text('Đóng góp Địa điểm du lịch mới', 'Contribute a New Place')}
            </CardTitle>
            <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
              {isBusiness
                ? text(
                  'Một doanh nghiệp có thể đăng tải nhiều cơ sở hoặc chi nhánh khác nhau kèm Giấy chứng nhận ĐKKD của từng cơ sở.',
                  'A business can publish multiple branches with each branch license.',
                )
                : text(
                  'Chia sẻ địa điểm đẹp, quán ăn bản địa hoặc điểm tham quan mới cùng cộng đồng SmartTravel VN.',
                  'Share hidden gems, local eateries, or attractions with the SmartTravel VN community.',
                )}
            </p>
          </CardHeader>

          <CardContent className="flex flex-col gap-5">
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[12px] border border-[var(--status-error-fg)] bg-[var(--status-error-bg)] px-4 py-3 text-[14px] font-medium text-[var(--status-error-fg)]"
              >
                <Icon name="alert" size={18} className="mt-0.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[12px] border border-[var(--status-success-fg)] bg-[var(--status-success-bg)] px-4 py-3 text-[14px] font-medium text-[var(--status-success-fg)]"
              >
                <Icon name="checkCircle" size={18} className="mt-0.5 shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            <form onSubmit={e => void handleContributeSubmit(e)}>
              <fieldset
                className="contribute-fieldset m-0 flex min-w-0 flex-col gap-5 border-0 p-0"
                disabled={isLockedBusiness || submitting}
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField
                    id="contribute-place-name"
                    label={
                      isBusiness
                        ? text('Tên cơ sở kinh doanh / Chi nhánh', 'Business / Branch name')
                        : text('Tên địa điểm', 'Place name')
                    }
                    required
                  >
                    <Input
                      id="contribute-place-name"
                      type="text"
                      required
                      maxLength={240}
                      placeholder={
                        isBusiness
                          ? text('VD: Khách sạn Biển Xanh – Chi nhánh Đà Nẵng', 'e.g. Blue Sea Hotel – Da Nang Branch')
                          : text('VD: Đồi chè Cầu Đất', 'e.g. Cau Dat Tea Hill')
                      }
                      value={placeName}
                      onChange={e => setPlaceName(e.target.value)}
                    />
                  </FormField>

                  <FormField
                    id="contribute-address"
                    label={
                      isBusiness
                        ? text('Địa chỉ chi tiết của cơ sở', 'Branch street address')
                        : text('Địa chỉ hiển thị', 'Display address')
                    }
                    required={isBusiness}
                  >
                    <Input
                      id="contribute-address"
                      type="text"
                      required={isBusiness}
                      maxLength={500}
                      placeholder={text(
                        'Số nhà, đường, phường/xã, tỉnh/thành phố...',
                        'Street, ward, province/city...',
                      )}
                      value={address}
                      onChange={e => setAddress(e.target.value)}
                    />
                  </FormField>
                </div>

                {isBusiness && (
                  <FormField
                    id="contribute-branch-license"
                    label={text(
                      'Giấy chứng nhận đăng ký kinh doanh của cơ sở / chi nhánh (PDF/JPG/PNG, tối đa 10MB)',
                      'Branch business license (PDF/JPG/PNG, max 10MB)',
                    )}
                    required
                  >
                    <FileUpload
                      id="contribute-branch-license"
                      accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                      disabled={isLockedBusiness || submitting}
                      files={branchLicenseFile ? [branchLicenseFile] : []}
                      buttonLabel={text('Chọn giấy phép', 'Choose license')}
                      changeLabel={text('Đổi tệp', 'Change file')}
                      removeLabel={text('Xóa', 'Remove')}
                      emptyLabel={text('Chọn tệp PDF, JPG hoặc PNG (tối đa 10MB)', 'Choose PDF, JPG, or PNG (max 10MB)')}
                      onFilesChange={picked => {
                        const f = picked[0] ?? null;
                        if (!f) {
                          setBranchLicenseFile(null);
                          return;
                        }
                        const err = validateLicenseFile(f);
                        if (err) {
                          setFormError(err);
                          setBranchLicenseFile(null);
                          return;
                        }
                        setFormError('');
                        setBranchLicenseFile(f);
                      }}
                      onClear={() => setBranchLicenseFile(null)}
                    />
                  </FormField>
                )}

                <FormField
                  id="contribute-gmaps-url"
                  label={text('Link Google Maps của cơ sở / địa điểm', 'Google Maps link')}
                  required
                  error={
                    googleMapsUrl.trim() !== '' && !isValidGoogleMapsUrl(googleMapsUrl)
                      ? text(
                        'URL phải thuộc Google Maps (google.com/maps, maps.google.com hoặc maps.app.goo.gl).',
                        'URL must belong to Google Maps (google.com/maps, maps.google.com, or maps.app.goo.gl).',
                      )
                      : undefined
                  }
                >
                  <Input
                    id="contribute-gmaps-url"
                    type="url"
                    required
                    placeholder="https://www.google.com/maps/place/.../@16.061102,108.227589,17z"
                    value={googleMapsUrl}
                    onChange={e => handleGoogleMapsChange(e.target.value)}
                  />
                </FormField>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <FormField id="contribute-lat" label={text('Vĩ độ (Latitude)', 'Latitude')} required>
                    <Input
                      id="contribute-lat"
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      required
                      placeholder={text('Tự động tách từ link Google Maps', 'Auto-parsed from Google Maps')}
                      value={latitude}
                      onChange={e => setLatitude(e.target.value)}
                    />
                  </FormField>
                  <FormField id="contribute-lon" label={text('Kinh độ (Longitude)', 'Longitude')} required>
                    <Input
                      id="contribute-lon"
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      required
                      placeholder={text('Tự động tách từ link Google Maps', 'Auto-parsed from Google Maps')}
                      value={longitude}
                      onChange={e => setLongitude(e.target.value)}
                    />
                  </FormField>
                  <FormField id="contribute-geo-unit" label={text('Tỉnh / Khu vực', 'Province / Area')}>
                    <Select
                      value={geographicUnitId || AUTO_GEO_SENTINEL}
                      disabled={isLockedBusiness || submitting}
                      onValueChange={val => setGeographicUnitId(val === AUTO_GEO_SENTINEL ? '' : val)}
                    >
                      <SelectTrigger id="contribute-geo-unit" aria-label={text('Tỉnh / Khu vực', 'Province / Area')}>
                        <SelectValue placeholder={text('Tự động xác định', 'Auto detect')} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_GEO_SENTINEL}>{text('Tự động xác định', 'Auto detect')}</SelectItem>
                        {geographicUnits.map(g => {
                          const gid = String(g.id ?? g.geographic_unit_id);
                          return (
                            <SelectItem key={gid} value={gid}>
                              {String(g.name ?? g.name_vi)}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>

                {/* Multi-select Categories Popover preserving role="listbox" & role="option" */}
                <FormField
                  id="contribute-categories"
                  label={
                    isBusiness
                      ? text('Loại hình kinh doanh (chọn một hoặc nhiều)', 'Business categories (select one or more)')
                      : text('Loại hình địa điểm', 'Place categories')
                  }
                  required
                >
                  <Popover open={categoriesOpen} onOpenChange={setCategoriesOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="contribute-categories"
                        type="button"
                        variant="outline"
                        disabled={isLockedBusiness || submitting}
                        aria-haspopup="listbox"
                        aria-expanded={categoriesOpen}
                        className="w-full justify-between font-normal"
                      >
                        <span
                          className={cn(
                            'truncate text-left',
                            selectedCategories.length === 0 && 'text-[var(--color-text-secondary)]',
                          )}
                        >
                          {selectedCategories.length > 0
                            ? selectedCategoryLabels
                            : text('Chọn loại hình...', 'Select categories...')}
                        </span>
                        <Icon name="chevronDown" size={16} className="shrink-0 text-[var(--color-text-secondary)]" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="start"
                      className="w-[var(--radix-popover-trigger-width)] max-h-72 overflow-y-auto p-1.5"
                    >
                      <div
                        role="listbox"
                        aria-multiselectable="true"
                        aria-label={isBusiness ? text('Loại hình kinh doanh', 'Business categories') : text('Loại hình địa điểm', 'Place categories')}
                        className="flex flex-col gap-1"
                      >
                        {categories.map(c => {
                          const cid = String(c.category_id ?? c.id);
                          const label = String(c.name ?? c.name_vi);
                          const checked = selectedCategories.includes(cid);
                          return (
                            <Button
                              key={cid}
                              type="button"
                              variant="subtle"
                              size="sm"
                              role="option"
                              aria-selected={checked}
                              data-value={cid}
                              onClick={() => toggleCategory(cid)}
                              className={cn(
                                'w-full justify-start gap-2 rounded-[10px] font-normal',
                                checked &&
                                  'bg-[var(--selection-bg)] text-[var(--selection-fg)] font-semibold hover:bg-[var(--selection-bg)]',
                              )}
                            >
                              <Checkbox checked={checked} tabIndex={-1} aria-hidden="true" className="pointer-events-none" />
                              <span className="truncate">{label}</span>
                            </Button>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                </FormField>

                {isBusiness && (
                  <div className="flex flex-col gap-3">
                    <span className="text-[14px] leading-[20px] font-semibold text-[var(--color-text-primary)]">
                      {text('Danh sách dịch vụ cung cấp', 'Available services')}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {PRESET_BUSINESS_SERVICES.map(srv => {
                        const active = selectedServices.includes(srv);
                        return (
                          <Button
                            key={srv}
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-pressed={active}
                            icon={active ? 'check' : 'plus'}
                            onClick={() => toggleService(srv)}
                            className={cn(
                              'rounded-full',
                              active &&
                                'border-[var(--selection-border)] bg-[var(--selection-bg)] text-[var(--selection-fg)] hover:bg-[var(--selection-bg)]',
                            )}
                          >
                            {srv}
                          </Button>
                        );
                      })}
                      {selectedServices
                        .filter(s => !PRESET_BUSINESS_SERVICES.includes(s))
                        .map(custom => (
                          <Button
                            key={custom}
                            type="button"
                            variant="outline"
                            size="sm"
                            aria-pressed="true"
                            icon="tag"
                            onClick={() => toggleService(custom)}
                            className="rounded-full border-[var(--selection-border)] bg-[var(--selection-bg)] text-[var(--selection-fg)] hover:bg-[var(--selection-bg)]"
                          >
                            {custom} ×
                          </Button>
                        ))}
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        type="text"
                        maxLength={80}
                        placeholder={text(
                          'Nhập thêm dịch vụ khác (VD: Cho thuê xe máy, Buffet sáng...)',
                          'Add custom service (e.g. Motorbike rental, Breakfast buffet...)',
                        )}
                        value={customServiceInput}
                        onChange={e => setCustomServiceInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomService();
                          }
                        }}
                        className="flex-1"
                      />
                      <Button type="button" variant="outline" onClick={handleAddCustomService} className="shrink-0">
                        {text('Thêm dịch vụ', 'Add service')}
                      </Button>
                    </div>
                  </div>
                )}

                <FormField
                  id="contribute-description"
                  label={
                    isBusiness
                      ? text('Mô tả chi tiết cơ sở kinh doanh', 'Detailed business description')
                      : text('Mô tả địa điểm', 'Place description')
                  }
                  required
                >
                  <Textarea
                    id="contribute-description"
                    rows={4}
                    required
                    maxLength={5000}
                    placeholder={text(
                      'Giới thiệu điểm nổi bật, không gian, giờ hoạt động, trải nghiệm thực tế...',
                      'Highlight atmosphere, opening hours, tips, and visitor experience...',
                    )}
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                  />
                </FormField>

                <FormField
                  id="contribute-images"
                  label={
                    isBusiness
                      ? text(
                        `Hình ảnh cơ sở kinh doanh (Bắt buộc 1–${MAX_CONTRIBUTE_IMAGES} ảnh, JPG/PNG ≤ 10MB, tự đổi WEBP → JPG)`,
                        `Business images (Required 1–${MAX_CONTRIBUTE_IMAGES}, JPG/PNG ≤ 10MB, auto WEBP → JPG)`,
                      )
                      : text(
                        `Hình ảnh địa điểm (Tối đa ${MAX_CONTRIBUTE_IMAGES} ảnh, JPG/PNG ≤ 10MB, tự đổi WEBP → JPG)`,
                        `Place images (Max ${MAX_CONTRIBUTE_IMAGES}, JPG/PNG ≤ 10MB, auto WEBP → JPG)`,
                      )
                  }
                  required={isBusiness}
                  helperText={text(
                    `Đã chọn ${images.length}/${MAX_CONTRIBUTE_IMAGES} ảnh. Ảnh đầu tiên sẽ được dùng làm ảnh đại diện chính.`,
                    `Selected ${images.length}/${MAX_CONTRIBUTE_IMAGES} images. The first image is used as the cover.`,
                  )}
                >
                  <FileUpload
                    id="contribute-images"
                    multiple
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    disabled={images.length >= MAX_CONTRIBUTE_IMAGES || isLockedBusiness || submitting}
                    files={images.map(i => i.file)}
                    buttonLabel={text('Thêm hình ảnh', 'Add images')}
                    emptyLabel={text('Chọn ảnh JPG, PNG hoặc WEBP (tối đa 10MB/ảnh)', 'Choose JPG, PNG, or WEBP (max 10MB each)')}
                    onFilesChange={handleAddImages}
                  />
                </FormField>

                {images.length > 0 && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                    {images.map((item, idx) => (
                      <div
                        key={item.id}
                        className="flex flex-col overflow-hidden rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)]"
                      >
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="h-36 w-full object-cover"
                        />
                        <div className="flex flex-col gap-2 p-2.5">
                          <span className="truncate text-[12px] font-medium text-[var(--color-text-primary)]" title={item.file.name}>
                            #{idx + 1} · {item.file.name}
                          </span>
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex gap-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={idx === 0}
                                aria-label={text('Di chuyển ảnh sang trái', 'Move image left')}
                                onClick={() => handleMoveImage(idx, -1)}
                                className="min-h-9 px-2.5"
                              >
                                ←
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={idx === images.length - 1}
                                aria-label={text('Di chuyển ảnh sang phải', 'Move image right')}
                                onClick={() => handleMoveImage(idx, 1)}
                                className="min-h-9 px-2.5"
                              >
                                →
                              </Button>
                            </div>
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              onClick={() => handleRemoveImage(item.id)}
                              className="min-h-9 px-2.5 text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
                            >
                              {text('Xóa', 'Remove')}
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    disabled={isLockedBusiness || submitting}
                    icon={isApprovedBusiness ? 'check' : 'pin'}
                  >
                    {submitting
                      ? text('Đang tải lên & lưu...', 'Uploading & saving...')
                      : isApprovedBusiness
                        ? text('Xuất bản cơ sở ngay lập tức', 'Publish branch immediately')
                        : isLockedBusiness
                          ? text('Chờ Admin duyệt KYC để mở khóa', 'Waiting for KYC approval')
                          : text('Gửi địa điểm chờ Admin duyệt', 'Submit place for review')}
                  </Button>
                </div>
              </fieldset>
            </form>
          </CardContent>
        </Card>
      </section>

      {/* 3. User's Submitted Places */}
      <section aria-label={text('Danh sách bài đóng góp của tôi', 'My contributed places')}>
        <Card kind="panel">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>
              {isBusiness
                ? text('Cơ sở kinh doanh đã đăng tải', 'Published business branches')
                : text('Địa điểm tôi đã đóng góp', 'Places I contributed')}
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon="refresh"
              onClick={() => void loadMyContributedPlaces()}
            >
              {text('Làm mới danh sách', 'Refresh list')}
            </Button>
          </CardHeader>
          <CardContent>
            {myPlaces.length === 0 ? (
              <EmptyState
                icon="pin"
                title={text('Chưa có bài đăng nào', 'No submissions yet')}
                description={text(
                  'Bạn chưa có bài đăng nào tại mục này.',
                  'You have not submitted any places yet.',
                )}
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {myPlaces.map(place => {
                  const status = String(place.status ?? 'PENDING_APPROVAL');
                  const imgs = Array.isArray(place.image_urls) ? (place.image_urls as string[]) : [];
                  return (
                    <article
                      key={String(place.place_id ?? place.id)}
                      className="flex flex-col gap-3 overflow-hidden rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
                    >
                      {imgs[0] && (
                        <ProtectedImage
                          src={imgs[0]}
                          alt={String(place.name)}
                          className="h-36 w-full rounded-[10px] object-cover"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="m-0 text-[16px] leading-[24px] font-bold text-[var(--color-heading)]">
                          {String(place.name)}
                        </h4>
                        <StatusBadge status={status} />
                      </div>
                      {place.business_category != null && (
                        <span className="text-[12px] text-[var(--color-text-secondary)]">
                          {text('Loại hình:', 'Category:')} {String(place.business_category)}
                        </span>
                      )}
                      <p className="m-0 line-clamp-3 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                        {String(place.description ?? '')}
                      </p>
                      {status === 'REJECTED' && place.rejection_reason != null && (
                        <p className="m-0 rounded-[8px] bg-[var(--status-error-bg)] px-3 py-2 text-[13px] font-medium text-[var(--status-error-fg)]">
                          {text('Lý do từ chối: ', 'Rejection reason: ')}
                          {String(place.rejection_reason)}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* 4. Legacy Community Data Edit/Proposal Section */}
      <section aria-label={text('Đóng góp dữ liệu', 'Data contributions')}>
        <Card kind="panel">
          <CardContent className="p-5">
            <details className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-bold text-[var(--color-heading)]">
                <span>
                  {text(
                    'Đề xuất chỉnh sửa thông tin địa điểm có sẵn (Cộng đồng)',
                    'Propose edits to existing places (Community)',
                  )}
                </span>
                <Icon name="chevronDown" size={18} className="shrink-0 text-[var(--color-text-secondary)] transition-transform group-open:rotate-180" />
              </summary>

              <div className="mt-4 flex flex-col gap-4 border-t border-[var(--color-border)] pt-4">
                {legacyError && (
                  <ErrorState
                    message={legacyError}
                    onRetry={() => void runLegacy(() => loadLegacyContributions())}
                  />
                )}
                {legacyMessage && (
                  <p
                    role="status"
                    className="m-0 rounded-[10px] bg-[var(--status-success-bg)] px-3 py-2 text-[14px] text-[var(--status-success-fg)]"
                  >
                    {legacyMessage}
                  </p>
                )}

                <form onSubmit={e => void submitLegacy(e)} className="flex flex-col gap-4">
                  {!editingLegacy && (
                    <FormField id="contrib-type" label={text('Loại đóng góp', 'Contribution type')}>
                      <Select value={legacyType} onValueChange={setLegacyType}>
                        <SelectTrigger id="contrib-type" aria-label={text('Loại đóng góp', 'Contribution type')}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ADD">{text('Thêm địa điểm', 'Add place')}</SelectItem>
                          <SelectItem value="EDIT">{text('Sửa địa điểm', 'Edit place')}</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormField>
                  )}

                  {!editingLegacy && legacyType === 'EDIT' && (
                    <div className="flex flex-col gap-3 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4">
                      <FormField id="contrib-search-place" label={text('Tìm địa điểm cần sửa', 'Find place to edit')}>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Input
                            id="contrib-search-place"
                            type="search"
                            value={legacySearch}
                            onChange={e => {
                              setLegacySearch(e.target.value);
                              setLegacyTarget('');
                            }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void runLegacy(async () => {
                                  const p = await travel.places(legacySearch);
                                  setPlaces(p.items);
                                });
                              }
                            }}
                            className="flex-1"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              void runLegacy(async () => {
                                const p = await travel.places(legacySearch);
                                setPlaces(p.items);
                              })
                            }
                          >
                            {text('Tìm địa điểm đóng góp', 'Search places')}
                          </Button>
                        </div>
                      </FormField>

                      <FormField id="contrib-target" label={text('Địa điểm', 'Place')} required>
                        <Select
                          value={legacyTarget || NONE_SENTINEL}
                          onValueChange={val => setLegacyTarget(val === NONE_SENTINEL ? '' : val)}
                        >
                          <SelectTrigger id="contrib-target" aria-label={text('Địa điểm', 'Place')}>
                            <SelectValue placeholder={text('Chọn địa điểm', 'Select place')} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SENTINEL}>{text('Chọn địa điểm', 'Select place')}</SelectItem>
                            {places.map(p => {
                              const pid = String(p.place_id ?? p.id);
                              return (
                                <SelectItem key={pid} value={pid}>
                                  {String(p.name)}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      </FormField>
                    </div>
                  )}

                  <FormField id="contrib-name" label={text('Tên địa điểm đề xuất', 'Proposed place name')} required>
                    <Input
                      id="contrib-name"
                      required
                      maxLength={1024}
                      value={legacyName}
                      onChange={e => setLegacyName(e.target.value)}
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField
                      id="contrib-lat"
                      label={text('Vĩ độ', 'Latitude')}
                      required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                    >
                      <Input
                        id="contrib-lat"
                        required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                        type="number"
                        min={-90}
                        max={90}
                        step="any"
                        value={legacyLat}
                        onChange={e => setLegacyLat(e.target.value)}
                      />
                    </FormField>
                    <FormField
                      id="contrib-lon"
                      label={text('Kinh độ', 'Longitude')}
                      required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                    >
                      <Input
                        id="contrib-lon"
                        required={(editingLegacy?.type ?? legacyType) === 'ADD'}
                        type="number"
                        min={-180}
                        max={180}
                        step="any"
                        value={legacyLon}
                        onChange={e => setLegacyLon(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <FormField id="contrib-category" label={text('Danh mục', 'Category')}>
                      <Select
                        value={legacyCategory || NONE_SENTINEL}
                        onValueChange={val => setLegacyCategory(val === NONE_SENTINEL ? '' : val)}
                      >
                        <SelectTrigger id="contrib-category" aria-label={text('Danh mục', 'Category')}>
                          <SelectValue placeholder={text('Chưa chọn', 'None')} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SENTINEL}>{text('Chưa chọn', 'None')}</SelectItem>
                          {categories.map(c => {
                            const cid = String(c.category_id ?? c.id);
                            return (
                              <SelectItem key={cid} value={cid}>
                                {String(c.name)}
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </FormField>

                    <FormField
                      id="contrib-price"
                      label={text('Giá tham khảo (VND, để trống nếu chưa biết)', 'Reference price (VND, optional)')}
                    >
                      <Input
                        id="contrib-price"
                        type="number"
                        min={0}
                        step={1000}
                        placeholder={text('Để trống nếu chưa có giá', 'Leave blank if unknown')}
                        value={legacyPrice}
                        onChange={e => setLegacyPrice(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={legacyBusy || (!editingLegacy && legacyType === 'EDIT' && !legacyTarget)}
                    >
                      {editingLegacy
                        ? text('Lưu đóng góp', 'Save contribution')
                        : text('Gửi đóng góp', 'Submit contribution')}
                    </Button>
                    {editingLegacy && (
                      <Button
                        type="button"
                        variant="subtle"
                        onClick={() => {
                          setEditingLegacy(null);
                          setLegacyName('');
                        }}
                      >
                        {text('Hủy chỉnh sửa', 'Cancel edit')}
                      </Button>
                    )}
                  </div>
                </form>

                <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                      {text('Đề xuất chỉnh sửa cộng đồng của tôi', 'My community edit proposals')}
                    </h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={legacyBusy}
                      onClick={() => void runLegacy(() => loadLegacyContributions())}
                    >
                      {text('Cập nhật trạng thái đóng góp', 'Refresh contribution status')}
                    </Button>
                  </div>

                  {legacyBusy && (
                    <p role="status" className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                      {text('Đang xử lý đóng góp...', 'Processing contributions...')}
                    </p>
                  )}

                  {rows.map(row => {
                    const fields = row.fields as Resource | undefined;
                    const statusText = String(row.status);
                    return (
                      <article
                        key={String(row.contribution_id ?? row.id)}
                        className="flex flex-col gap-2 rounded-[12px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="m-0 text-[15px] font-bold text-[var(--color-heading)]">
                            {String(
                              fields?.name ??
                                text('Đề xuất chỉnh sửa thông tin địa điểm', 'Place edit suggestion'),
                            )}
                          </h4>
                          <ShortId value={row.contribution_id ?? row.id} />
                          <StatusBadge status={statusText} />
                        </div>
                        <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                          {text('Trạng thái:', 'Status:')} {localizeModerationStatus(statusText, text)}
                        </p>
                        {statusText === 'PENDING' && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={legacyBusy}
                              onClick={() => {
                                setEditingLegacy(row);
                                setLegacyName(String(fields?.name ?? ''));
                                setLegacyLat(String(fields?.latitude ?? ''));
                                setLegacyLon(String(fields?.longitude ?? ''));
                                setLegacyPrice(fields?.price == null ? '' : String(fields.price));
                                setLegacyCategory(
                                  String((fields?.category_ids as string[] | undefined)?.[0] ?? ''),
                                );
                              }}
                            >
                              {text('Sửa đóng góp', 'Edit contribution')}
                            </Button>
                            <Button
                              type="button"
                              variant="subtle"
                              size="sm"
                              disabled={legacyBusy}
                              className="text-[var(--status-error-fg)] hover:bg-[var(--status-error-bg)]"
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
                                  setLegacyMessage(text('Đã rút đóng góp.', 'Contribution withdrawn.'));
                                })
                              }
                            >
                              {text('Rút đóng góp', 'Withdraw')}
                            </Button>
                          </div>
                        )}
                      </article>
                    );
                  })}

                  {legacyCursor && (
                    <div>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={legacyBusy}
                        onClick={() => void runLegacy(() => loadLegacyContributions(legacyCursor))}
                      >
                        {text('Xem thêm đóng góp', 'Load more contributions')}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </details>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
