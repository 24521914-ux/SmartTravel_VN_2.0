import { useState } from 'react';
import { Button, Card, Icon } from '../../shared/ui';
import { Collapsible, CollapsibleContent } from '../../shared/ui/Collapsible';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { cn } from '../../shared/lib/cn';
import type { ActivityType } from './tripDateUtils';
import templateStopsRaw from './template-stops.json';

export const PENDING_TRIP_TEMPLATE_KEY = 'smarttravel.pendingTripTemplate';

export interface TemplateStopSpec {
  id: string;
  name_vi: string;
  name_en: string;
  province: string;
  region_key: string;
  latitude: number;
  longitude: number;
  category_code: string;
  duration_minutes: number;
  planned_start: string;
  activity_type: ActivityType;
}

export interface TripTemplateDay {
  day: number;
  focusVi: string;
  focusEn: string;
  startTime: string;
  stops: TemplateStopSpec[];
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

interface RawTemplateDay {
  day_no: number;
  title_vi: string;
  title_en: string;
  start_time: string;
  stops: TemplateStopSpec[];
}

interface RawTemplate {
  id: string;
  title_vi: string;
  title_en: string;
  match_keywords: string[];
  region_key: string;
  days: RawTemplateDay[];
}

const TEMPLATE_UI_META: Record<
  string,
  {
    regionVi: string;
    regionEn: string;
    summaryVi: string;
    summaryEn: string;
    image: string;
    altVi: string;
    altEn: string;
  }
> = {
  'ninh-binh-2d': {
    regionVi: 'Ninh Bình · Miền Bắc',
    regionEn: 'Ninh Binh · Northern Vietnam',
    summaryVi: 'Kết hợp tuyến thuyền danh thắng Tràng An, cố đô Hoa Lư và sông nước Tam Cốc.',
    summaryEn: 'Combine Trang An scenic river caves, Hoa Lu Ancient Capital, and Tam Coc river valleys.',
    image: '/images/editorial/ninh-binh.webp',
    altVi: 'Thung lũng núi đá vôi và dòng sông tại Ninh Bình',
    altEn: 'Limestone karst mountains and river valley in Ninh Binh',
  },
  'da-nang-hoi-an-3d': {
    regionVi: 'Đà Nẵng · Quảng Nam',
    regionEn: 'Da Nang · Quang Nam',
    summaryVi: 'Hành trình cân bằng giữa biển Mỹ Khê, Cầu Rồng, Ngũ Hành Sơn và phố cổ Hội An.',
    summaryEn: 'A balanced coastal and heritage route spanning My Khe Beach, Dragon Bridge, Marble Mountains, and Hoi An.',
    image: '/images/editorial/hoi-an.webp',
    altVi: 'Phố cổ Hội An rực sáng đèn lồng bên sông Thu Bồn',
    altEn: 'Lantern-lit Hoi An Old Town along the Thu Bon River',
  },
  'hue-2d': {
    regionVi: 'Thừa Thiên Huế · Miền Trung',
    regionEn: 'Hue · Central Vietnam',
    summaryVi: 'Khám phá quần thể di tích triều Nguyễn, chùa Thiên Mụ, lăng tẩm và ẩm thực cố đô.',
    summaryEn: 'Explore the Imperial Citadel, Thien Mu Pagoda, royal tombs, and Hue culinary traditions.',
    image: '/images/editorial/hue.webp',
    altVi: 'Cổng thành cổ kính tại Đại Nội Huế',
    altEn: 'Historic gate of the Imperial City of Hue',
  },
  'da-lat-3d': {
    regionVi: 'Lâm Đồng · Tây Nguyên',
    regionEn: 'Lam Dong · Central Highlands',
    summaryVi: 'Nhịp đi chậm giữa hồ Xuân Hương, đồi chè Cầu Đất và không gian kiến trúc cao nguyên.',
    summaryEn: 'A relaxed highland itinerary around Xuan Huong Lake, Cau Dat tea hills, and historic villas.',
    image: '/images/editorial/da-lat.webp',
    altVi: 'Hồ nước và rừng thông trong sương tại Đà Lạt',
    altEn: 'Lake and pine forest in morning mist, Da Lat',
  },
};

export const TRIP_SUGGESTION_TEMPLATES: TripSuggestionTemplate[] = (templateStopsRaw as RawTemplate[]).map(raw => {
  const meta = TEMPLATE_UI_META[raw.id] ?? {
    regionVi: raw.title_vi,
    regionEn: raw.title_en,
    summaryVi: '',
    summaryEn: '',
    image: '/images/editorial/ninh-binh.webp',
    altVi: raw.title_vi,
    altEn: raw.title_en,
  };
  return {
    id: raw.id,
    titleVi: raw.title_vi,
    titleEn: raw.title_en,
    regionVi: meta.regionVi,
    regionEn: meta.regionEn,
    daysCount: raw.days.length,
    summaryVi: meta.summaryVi,
    summaryEn: meta.summaryEn,
    image: meta.image,
    altVi: meta.altVi,
    altEn: meta.altEn,
    matchKeywords: raw.match_keywords,
    days: raw.days.map(day => ({
      day: day.day_no,
      focusVi: day.title_vi,
      focusEn: day.title_en,
      startTime: day.start_time || '08:00',
      stops: day.stops,
      stopsVi: day.stops.map(s => s.name_vi),
      stopsEn: day.stops.map(s => s.name_en),
    })),
  };
});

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
      className={cn('flex w-full flex-col gap-5', isAuthenticated ? 'pt-4' : 'st-container pt-4 pb-2')}
    >
      <div className="flex flex-col gap-1">
        <h2
          id="trip-suggestions-title"
          className="m-0 text-[22px] leading-[30px] font-bold tracking-[-0.02em] sm:text-[28px] sm:leading-[36px] text-[var(--color-heading)]"
        >
          {text('Mẫu tham khảo', 'Sample itineraries')}
        </h2>
        <p className="m-0 text-[16px] leading-[24px] text-[var(--color-text-secondary)]">
          {isEmptyTrips
            ? text(
                'Chưa biết bắt đầu từ đâu? Xem trước khung hành trình tham khảo theo từng ngày, rồi chọn ngày khởi hành để tạo lịch trình sẵn điểm dừng.',
                'Not sure where to start? Preview day-by-day sample outlines, then pick a start date to create a seeded itinerary.',
              )
            : text(
                'Các khung hành trình tham khảo do biên tập tổng hợp. Chuyến đi chỉ được tạo khi bạn chọn ngày bắt đầu và xác nhận.',
                'Editorially curated reference outlines. Nothing is saved until you choose a start date and confirm.',
              )}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6" role="list">
        {TRIP_SUGGESTION_TEMPLATES.map(template => {
          const title = locale === 'en' ? template.titleEn : template.titleVi;
          const region = locale === 'en' ? template.regionEn : template.regionVi;
          const isPreviewing = previewId === template.id;

          return (
            <article
              key={template.id}
              role="listitem"
              data-testid={`trip-template-card-${template.id}`}
              className={cn(
                'flex flex-col overflow-hidden rounded-[20px] border bg-[var(--color-surface)] p-2 shadow-[var(--shadow-card)]',
                isPreviewing ? 'border-[var(--color-link)]' : 'border-[var(--color-border)]',
              )}
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[12px] bg-[var(--color-surface-subtle)]">
                <img
                  src={template.image}
                  alt={locale === 'en' ? template.altEn : template.altVi}
                  width="640"
                  height="480"
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2 pt-3">
                <span className="text-[12px] leading-[18px] font-semibold text-[var(--color-link)]">
                  {template.daysCount} {text('ngày', 'days')} · {region}
                </span>
                <h3 className="m-0 text-[18px] leading-[26px] font-semibold text-[var(--color-heading)]">
                  {title}
                </h3>

                <div className="mt-auto flex flex-col gap-1 pt-3">
                  <Button
                    variant="secondary"
                    className="w-full"
                    onClick={() => {
                      setActivePreview(null);
                      onStartPlan(template);
                    }}
                  >
                    {text('Dùng mẫu này', 'Use this template')}
                  </Button>
                  <Button
                    variant="subtle"
                    className="w-full"
                    aria-expanded={isPreviewing}
                    onClick={() => setActivePreview(isPreviewing ? null : template.id)}
                  >
                    {isPreviewing
                      ? text('Ẩn lịch trình', 'Hide outline')
                      : text('Xem lịch trình', 'View itinerary')}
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
                  <p className="m-0 mt-1 max-w-[70ch] text-[14px] leading-[20px] text-[var(--color-text-primary)]">
                    {locale === 'en' ? renderedTemplate.summaryEn : renderedTemplate.summaryVi}
                  </p>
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
                      {day.stops.map(stop => (
                        <li key={stop.id} className="flex items-start gap-1.5">
                          <Icon name="pin" size={13} className="mt-0.5 shrink-0 text-[var(--color-link)]" />
                          <span>{locale === 'en' ? stop.name_en : stop.name_vi}</span>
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
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActivePreview(null);
                      onStartPlan(renderedTemplate);
                    }}
                  >
                    {text('Dùng mẫu này', 'Use this template')}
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
