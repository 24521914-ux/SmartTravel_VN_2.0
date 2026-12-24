import { useState } from 'react';
import { Button, Card, Icon } from '../../shared/ui';
import { Collapsible, CollapsibleContent } from '../../shared/ui/Collapsible';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../../shared/lib/cn';

export const PENDING_TRIP_TEMPLATE_KEY = 'smarttravel.pendingTripTemplate';

export interface TripTemplateDay {
  day: number;
  focusVi: string;
  focusEn: string;
  stopsVi: string[];
  stopsEn: string[];
}

export interface TripSuggestionTemplate {
  id: string;
  titleVi: string;
  titleEn: string;
  regionVi: string;
  regionEn: string;
  daysCount: number;
  summaryVi: string;
  summaryEn: string;
  image: string;
  altVi: string;
  altEn: string;
  matchKeywords: string[];
  days: TripTemplateDay[];
}

export const TRIP_SUGGESTION_TEMPLATES: TripSuggestionTemplate[] = [
  {
    id: 'ninh-binh-2d',
    titleVi: 'Ninh Bình 2 ngày — Tràng An & Tam Cốc',
    titleEn: '2 Days in Ninh Binh — Trang An & Tam Coc',
    regionVi: 'Ninh Bình · Miền Bắc',
    regionEn: 'Ninh Binh · Northern Vietnam',
    daysCount: 2,
    summaryVi: 'Kết hợp tuyến thuyền danh thắng Tràng An, đỉnh Hang Múa và không gian đồng lúa Tam Cốc.',
    summaryEn: 'Combine Trang An scenic river caves, Hang Mua viewpoint, and Tam Coc rice valleys.',
    image: '/images/editorial/ninh-binh.webp',
    altVi: 'Thung lũng núi đá vôi và dòng sông tại Ninh Bình',
    altEn: 'Limestone karst mountains and river valley in Ninh Binh',
    matchKeywords: ['ninh bình', 'ninh binh', 'tràng an', 'tam cốc'],
    days: [
      {
        day: 1,
        focusVi: 'Di sản Tràng An & Cố đô',
        focusEn: 'Trang An Heritage & Ancient Capital',
        stopsVi: ['Cố đô Hoa Lư', 'Quần thể danh thắng Tràng An', 'Đỉnh Hang Múa đón chiều'],
        stopsEn: ['Hoa Lu Ancient Capital', 'Trang An Landscape Complex', 'Hang Mua Viewpoint'],
      },
      {
        day: 2,
        focusVi: 'Sông nước Tam Cốc & chùa cổ',
        focusEn: 'Tam Coc River & Pagoda',
        stopsVi: ['Bến thuyền Tam Cốc', 'Chùa Bích Động', 'Dạo làng quê và đặc sản địa phương'],
        stopsEn: ['Tam Coc Boat Wharf', 'Bich Dong Pagoda', 'Village walk & local specialties'],
      },
    ],
  },
  {
    id: 'da-nang-hoi-an-3d',
    titleVi: 'Đà Nẵng – Hội An 3 ngày — Biển xanh & Phố cổ',
    titleEn: '3 Days in Da Nang & Hoi An — Coast & Old Town',
    regionVi: 'Đà Nẵng · Quảng Nam',
    regionEn: 'Da Nang · Quang Nam',
    daysCount: 3,
    summaryVi: 'Hành trình cân bằng giữa biển Mỹ Khê, bán đảo Sơn Trà, Ngũ Hành Sơn và phố cổ Hội An.',
    summaryEn: 'A balanced coastal and heritage route spanning My Khe Beach, Son Tra, Marble Mountains, and Hoi An.',
    image: '/images/editorial/hoi-an.webp',
    altVi: 'Phố cổ Hội An rực sáng đèn lồng bên sông Thu Bồn',
    altEn: 'Lantern-lit Hoi An Old Town along the Thu Bon River',
    matchKeywords: ['đà nẵng', 'da nang', 'hội an', 'hoi an'],
    days: [
      {
        day: 1,
        focusVi: 'Biển Mỹ Khê & bán đảo Sơn Trà',
        focusEn: 'My Khe Beach & Son Tra Peninsula',
        stopsVi: ['Bãi biển Mỹ Khê', 'Chùa Linh Ứng – Bán đảo Sơn Trà', 'Dạo bờ sông Hàn & Cầu Rồng'],
        stopsEn: ['My Khe Beach', 'Linh Ung Pagoda on Son Tra Peninsula', 'Han Riverfront & Dragon Bridge'],
      },
      {
        day: 2,
        focusVi: 'Ngũ Hành Sơn & đêm phố cổ Hội An',
        focusEn: 'Marble Mountains & Hoi An Evening',
        stopsVi: ['Danh thắng Ngũ Hành Sơn', 'Chùa Cầu & phố cổ Hội An', 'Dạo ven sông Hoài buổi tối'],
        stopsEn: ['Marble Mountains', 'Japanese Covered Bridge & Hoi An Old Town', 'Hoai River evening stroll'],
      },
      {
        day: 3,
        focusVi: 'Làng nghề & ẩm thực miền Trung',
        focusEn: 'Craft Villages & Central Cuisine',
        stopsVi: ['Biển An Bàng hoặc Làng rau Trà Quế', 'Chợ Hội An thưởng thức đặc sản', 'Quay về trung tâm Đà Nẵng'],
        stopsEn: ['An Bang Beach or Tra Que Vegetable Village', 'Hoi An Market local dishes', 'Return to central Da Nang'],
      },
    ],
  },
  {
    id: 'hue-2d',
    titleVi: 'Cố đô Huế 2 ngày — Di sản & Sông Hương',
    titleEn: '2 Days in Imperial Hue — Heritage & Perfume River',
    regionVi: 'Thừa Thiên Huế · Miền Trung',
    regionEn: 'Hue · Central Vietnam',
    daysCount: 2,
    summaryVi: 'Khám phá quần thể di tích triều Nguyễn, chùa Thiên Mụ, lăng tẩm và ẩm thực cố đô.',
    summaryEn: 'Explore the Imperial Citadel, Thien Mu Pagoda, royal tombs, and Hue culinary traditions.',
    image: '/images/editorial/hue.webp',
    altVi: 'Cổng thành cổ kính tại Đại Nội Huế',
    altEn: 'Historic gate of the Imperial City of Hue',
    matchKeywords: ['huế', 'hue'],
    days: [
      {
        day: 1,
        focusVi: 'Đại Nội & dòng Hương Giang',
        focusEn: 'Imperial Citadel & Perfume River',
        stopsVi: ['Hoàng thành Huế (Đại Nội)', 'Chùa Thiên Mụ', 'Dạo cầu Trường Tiền & phố đi bộ'],
        stopsEn: ['Imperial City of Hue', 'Thien Mu Pagoda', 'Truong Tien Bridge & riverside promenade'],
      },
      {
        day: 2,
        focusVi: 'Lăng tẩm & đồi Vọng Cảnh',
        focusEn: 'Royal Tombs & Scenic Hills',
        stopsVi: ['Lăng Tự Đức hoặc Lăng Minh Mạng', 'Làng hương Thủy Xuân', 'Chợ Đông Ba mua quà địa phương'],
        stopsEn: ['Tomb of Tu Duc or Minh Mang', 'Thuy Xuan Incense Village', 'Dong Ba Market'],
      },
    ],
  },
  {
    id: 'da-lat-3d',
    titleVi: 'Đà Lạt 3 ngày — Cao nguyên thông & Hồ sớm',
    titleEn: '3 Days in Da Lat — Pine Highlands & Lakes',
    regionVi: 'Lâm Đồng · Tây Nguyên',
    regionEn: 'Lam Dong · Central Highlands',
    daysCount: 3,
    summaryVi: 'Nhịp đi chậm giữa trung tâm hồ Xuân Hương, đồi chè Cầu Đất và không gian kiến trúc cao nguyên.',
    summaryEn: 'A relaxed highland itinerary around Xuan Huong Lake, Cau Dat tea hills, and historic villas.',
    image: '/images/editorial/da-lat.webp',
    altVi: 'Hồ nước và rừng thông trong sương tại Đà Lạt',
    altEn: 'Lake and pine forest in morning mist, Da Lat',
    matchKeywords: ['đà lạt', 'da lat', 'lâm đồng'],
    days: [
      {
        day: 1,
        focusVi: 'Trung tâm hồ Xuân Hương & phố dốc',
        focusEn: 'Xuan Huong Lake & Town Center',
        stopsVi: ['Hồ Xuân Hương & Quảng trường Lâm Viên', 'Ga Đà Lạt', 'Chợ đêm Đà Lạt'],
        stopsEn: ['Xuan Huong Lake & Lam Vien Square', 'Da Lat Railway Station', 'Da Lat Night Market'],
      },
      {
        day: 2,
        focusVi: 'Đồi chè & hồ Tuyền Lâm',
        focusEn: 'Tea Hills & Tuyen Lam Lake',
        stopsVi: ['Đồi chè Cầu Đất buổi sáng', 'Thiền viện Trúc Lâm & hồ Tuyền Lâm', 'Thưởng thức cà phê rang xay'],
        stopsEn: ['Cau Dat Tea Hills', 'Truc Lam Monastery & Tuyen Lam Lake', 'Local highland coffee stop'],
      },
      {
        day: 3,
        focusVi: 'Kiến trúc cổ & dạo vườn hoa',
        focusEn: 'Heritage Architecture & Gardens',
        stopsVi: ['Dinh Bảo Đại hoặc Nhà thờ Con Gà', 'Khu Hòa Bình & vườn hoa thành phố', 'Mua đặc sản nông sản cao nguyên'],
        stopsEn: ['Bao Dai Palace or Da Lat Cathedral', 'Hoa Binh quarter & city gardens', 'Highland produce market'],
      },
    ],
  },
];

export interface TripSuggestionsSectionProps {
  isAuthenticated: boolean;
  isEmptyTrips?: boolean;
  onStartPlan: (template: TripSuggestionTemplate) => void;
}

export function TripSuggestionsSection({
  isAuthenticated,
  isEmptyTrips = false,
  onStartPlan,
}: TripSuggestionsSectionProps) {
  const { locale, text } = useAppPreferences();
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [lastPreviewId, setLastPreviewId] = useState<string | null>(null);
  const previewTemplate = TRIP_SUGGESTION_TEMPLATES.find(t => t.id === previewId) ?? null;
  const renderedTemplate =
    previewTemplate ?? TRIP_SUGGESTION_TEMPLATES.find(t => t.id === lastPreviewId) ?? null;

  const setActivePreview = (nextId: string | null) => {
    if (nextId) setLastPreviewId(nextId);
    setPreviewId(nextId);
  };

  return (
    <section
      id="goi-y-lich-trinh"
      data-ui-v2
      aria-labelledby="trip-suggestions-title"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-[1240px] flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--status-info-bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--status-info-fg)]">
            <Icon name="compass" size={13} />
            <span>{text('Mẫu tham khảo', 'Sample templates')}</span>
          </span>
          <span className="text-[12px] text-[var(--color-text-secondary)]">
            {text('Không phải chuyến đi đã lưu của bạn', 'Separate from your saved trips')}
          </span>
        </div>
        <h2
          id="trip-suggestions-title"
          className="m-0 text-[24px] leading-[32px] font-bold text-[var(--color-heading)]"
        >
          {text('Mẫu tham khảo lịch trình', 'Sample itinerary templates')}
        </h2>
        <p className="m-0 max-w-[70ch] text-[15px] leading-[22px] text-[var(--color-text-secondary)]">
          {isEmptyTrips
            ? text(
                'Chưa biết bắt đầu từ đâu? Xem trước khung hành trình tham khảo theo từng ngày, rồi mở hộp thoại tạo chuyến đi với thông tin điền sẵn.',
                'Not sure where to start? Preview day-by-day sample outlines, then open the create-trip dialog pre-filled with the basics.',
              )
            : text(
                'Các khung hành trình tham khảo do biên tập tổng hợp. Chuyến đi chỉ được tạo khi bạn xác nhận lưu.',
                'Editorially curated reference outlines. Nothing is saved until you confirm in the create-trip dialog.',
              )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2" role="list">
        {TRIP_SUGGESTION_TEMPLATES.map(template => {
          const title = locale === 'en' ? template.titleEn : template.titleVi;
          const region = locale === 'en' ? template.regionEn : template.regionVi;
          const summary = locale === 'en' ? template.summaryEn : template.summaryVi;
          const isPreviewing = previewId === template.id;

          return (
            <article
              key={template.id}
              role="listitem"
              className={cn(
                'flex flex-col overflow-hidden rounded-[20px] border bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
                isPreviewing ? 'border-[var(--color-link)]' : 'border-[var(--color-border)]',
              )}
            >
              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
                <img
                  src={template.image}
                  alt={locale === 'en' ? template.altEn : template.altVi}
                  width="640"
                  height="360"
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="flex flex-1 flex-col gap-2 px-3 pb-3 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold">
                  <span className="inline-flex items-center gap-1 text-[var(--color-link)]">
                    <Icon name="pin" size={13} />
                    <span>{region}</span>
                  </span>
                  <span className="rounded-full bg-[var(--color-surface-subtle)] px-2.5 py-0.5 text-[var(--color-text-secondary)]">
                    {text('Mẫu tham khảo', 'Sample')} · {template.daysCount} {text('ngày', 'days')}
                  </span>
                </div>

                <h3 className="m-0 text-[18px] leading-[26px] font-bold text-[var(--color-heading)]">
                  {title}
                </h3>
                <p className="m-0 text-[14px] leading-[20px] text-[var(--color-text-secondary)]">
                  {summary}
                </p>

                <ol className="m-0 flex list-none flex-col gap-1 p-0 pt-1 text-[13px] text-[var(--color-text-primary)]">
                  {template.days.map(day => (
                    <li key={day.day}>
                      <strong>{text(`Ngày ${day.day}:`, `Day ${day.day}:`)}</strong>{' '}
                      <span>{locale === 'en' ? day.focusEn : day.focusVi}</span>
                    </li>
                  ))}
                </ol>

                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-expanded={isPreviewing}
                    onClick={() => setActivePreview(isPreviewing ? null : template.id)}
                  >
                    <Icon name="calendar" size={15} />
                    <span>
                      {isPreviewing
                        ? text('Ẩn lịch trình', 'Hide outline')
                        : text('Xem lịch trình', 'View itinerary')}
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActivePreview(null);
                      onStartPlan(template);
                    }}
                  >
                    <span>{text('Bắt đầu lên kế hoạch', 'Start planning')}</span>
                    <Icon name="arrow" size={15} />
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <Collapsible open={Boolean(previewTemplate)}>
        <CollapsibleContent>
          {renderedTemplate && (
            <Card
              role="region"
              aria-labelledby="ts-preview-heading"
              className="mt-1 flex flex-col gap-4 border-[var(--color-link)] p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="inline-flex items-center rounded-full bg-[var(--status-info-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--status-info-fg)]">
                    {text('Xem trước · Mẫu tham khảo', 'Preview · Sample template')}
                  </span>
                  <h3
                    id="ts-preview-heading"
                    className="m-0 mt-2 text-[20px] leading-[28px] font-bold text-[var(--color-heading)]"
                  >
                    {locale === 'en' ? renderedTemplate.titleEn : renderedTemplate.titleVi}
                  </h3>
                  <p className="m-0 text-[13px] text-[var(--color-text-secondary)]">
                    {locale === 'en' ? renderedTemplate.regionEn : renderedTemplate.regionVi} ·{' '}
                    {renderedTemplate.daysCount} {text('ngày', 'days')}
                  </p>
                </div>
                <Button
                  variant="subtle"
                  size="icon"
                  aria-label={text('Đóng xem trước lịch trình', 'Close itinerary preview')}
                  onClick={() => setActivePreview(null)}
                >
                  <Icon name="x" size={18} />
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {renderedTemplate.days.map(day => (
                  <div
                    key={day.day}
                    className="flex flex-col gap-2 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3.5"
                  >
                    <div className="flex flex-col gap-1">
                      <span className="w-fit rounded-full bg-[var(--selection-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--selection-fg)]">
                        {text(`Ngày ${day.day}`, `Day ${day.day}`)}
                      </span>
                      <strong className="text-[14px] text-[var(--color-heading)]">
                        {locale === 'en' ? day.focusEn : day.focusVi}
                      </strong>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px] text-[var(--color-text-primary)]">
                      {(locale === 'en' ? day.stopsEn : day.stopsVi).map(stop => (
                        <li key={stop} className="flex items-start gap-1.5">
                          <Icon name="pin" size={13} className="mt-0.5 shrink-0 text-[var(--color-link)]" />
                          <span>{stop}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
                <p className="m-0 max-w-[60ch] text-[13px] text-[var(--color-text-secondary)]">
                  {isAuthenticated
                    ? text(
                        'Xem trước không làm thay đổi các chuyến đi hiện có của bạn.',
                        'Previewing does not alter your existing trips.',
                      )
                    : text(
                        'Đăng nhập để lưu lịch trình vào tài khoản. Mẫu bạn chọn sẽ được giữ lại.',
                        'Sign in to save trips to your account. Your chosen template will be kept.',
                      )}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => setActivePreview(null)}>
                    {text('Đóng', 'Close')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActivePreview(null);
                      onStartPlan(renderedTemplate);
                    }}
                  >
                    <span>{text('Bắt đầu lên kế hoạch', 'Start planning')}</span>
                    <Icon name="arrow" size={15} />
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
