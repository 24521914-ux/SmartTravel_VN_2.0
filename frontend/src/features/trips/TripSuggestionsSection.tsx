import { useState } from 'react';
import { Icon, SmoothCollapse } from '../../shared/ui';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import './trip-suggestions.css';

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
  const previewTemplate = TRIP_SUGGESTION_TEMPLATES.find(item => item.id === previewId) ?? null;
  const renderedTemplate =
    previewTemplate ?? TRIP_SUGGESTION_TEMPLATES.find(item => item.id === lastPreviewId) ?? null;

  const setActivePreview = (nextId: string | null) => {
    if (nextId) setLastPreviewId(nextId);
    setPreviewId(nextId);
  };

  return (
    <section
      id="goi-y-lich-trinh"
      className="ts-section"
      aria-labelledby="trip-suggestions-title"
      tabIndex={-1}
    >
      <div className="ts-header">
        <div className="ts-heading-group">
          <div className="ts-badges">
            <span className="ts-badge-ref">
              <Icon name="compass" size={13} />
              <span>{text('Mẫu tham khảo', 'Reference templates')}</span>
            </span>
            <span className="ts-badge-note">
              {text('Không phải chuyến đi đã lưu của bạn', 'Separate from your saved trips')}
            </span>
          </div>
          <h2 id="trip-suggestions-title">{text('Gợi ý lịch trình', 'Itinerary Suggestions')}</h2>
          <p className="ts-lead">
            {isEmptyTrips
              ? text(
                  'Chưa biết bắt đầu từ đâu? Xem trước khung hành trình tham khảo theo từng ngày, rồi mở biểu mẫu tạo chuyến đi với thông tin điền sẵn.',
                  'Not sure where to start? Preview day-by-day reference outlines, then open the trip form pre-filled with the basics.',
                )
              : text(
                  'Các khung hành trình tham khảo do biên tập tổng hợp để bạn tham chiếu nhịp tham quan từng ngày. Chuyến đi chỉ được tạo khi bạn xác nhận lưu.',
                  'Editorially curated reference outlines to help structure daily stops. Nothing is saved until you submit the create-trip form.',
                )}
          </p>
        </div>
      </div>

      <div className="ts-grid" role="list">
        {TRIP_SUGGESTION_TEMPLATES.map(template => {
          const title = locale === 'en' ? template.titleEn : template.titleVi;
          const region = locale === 'en' ? template.regionEn : template.regionVi;
          const summary = locale === 'en' ? template.summaryEn : template.summaryVi;
          const isPreviewing = previewId === template.id;

          return (
            <article key={template.id} role="listitem" className={`ts-card ${isPreviewing ? 'is-expanded' : ''}`}>
              <div className="ts-card-media">
                <img
                  src={template.image}
                  alt={locale === 'en' ? template.altEn : template.altVi}
                  width="640"
                  height="400"
                  loading="lazy"
                />
                <span className="ts-card-tag">{text('Mẫu tham khảo', 'Reference')}</span>
                <span className="ts-card-days">
                  {template.daysCount} {text('ngày', 'days')}
                </span>
              </div>

              <div className="ts-card-body">
                <span className="ts-card-region">
                  <Icon name="pin" size={12} />
                  <span>{region}</span>
                </span>
                <h3>{title}</h3>
                <p className="ts-card-summary">{summary}</p>

                <ol className="ts-day-preview" aria-label={text('Tóm tắt theo ngày', 'Daily summary')}>
                  {template.days.map(day => (
                    <li key={day.day}>
                      <strong>{text(`Ngày ${day.day}:`, `Day ${day.day}:`)}</strong>{' '}
                      <span>{locale === 'en' ? day.focusEn : day.focusVi}</span>
                    </li>
                  ))}
                </ol>

                <div className="ts-card-actions">
                  <button
                    type="button"
                    className="ts-btn-outline"
                    aria-expanded={isPreviewing}
                    onClick={() => setActivePreview(previewId === template.id ? null : template.id)}
                  >
                    <Icon name="calendar" size={15} />
                    <span>
                      {isPreviewing
                        ? text('Ẩn lịch trình', 'Hide outline')
                        : text('Xem lịch trình', 'View itinerary')}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ts-btn-primary"
                    onClick={() => {
                      setActivePreview(null);
                      onStartPlan(template);
                    }}
                  >
                    <span>{text('Bắt đầu lên kế hoạch', 'Start planning')}</span>
                    <Icon name="arrow" size={15} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <SmoothCollapse open={Boolean(previewTemplate)} unmountOnExit durationMs={260}>
        {renderedTemplate && (
          <aside
            className="ts-detail-panel"
            role="region"
            aria-labelledby="ts-preview-heading"
          >
            <div className="ts-detail-head">
              <div>
                <span className="ts-badge-ref">
                  {text('Xem trước · Mẫu tham khảo', 'Preview · Reference template')}
                </span>
                <h3 id="ts-preview-heading">
                  {locale === 'en' ? renderedTemplate.titleEn : renderedTemplate.titleVi}
                </h3>
                <p>
                  {locale === 'en' ? renderedTemplate.regionEn : renderedTemplate.regionVi} ·{' '}
                  {renderedTemplate.daysCount} {text('ngày', 'days')}
                </p>
              </div>
              <button
                type="button"
                className="ts-close-btn"
                aria-label={text('Đóng xem trước lịch trình', 'Close itinerary preview')}
                onClick={() => setActivePreview(null)}
              >
                ×
              </button>
            </div>

            <div className="ts-detail-days">
              {renderedTemplate.days.map(day => (
                <div key={day.day} className="ts-detail-day">
                  <div className="ts-detail-day-head">
                    <span className="ts-day-pill">{text(`Ngày ${day.day}`, `Day ${day.day}`)}</span>
                    <strong>{locale === 'en' ? day.focusEn : day.focusVi}</strong>
                  </div>
                  <ul>
                    {(locale === 'en' ? day.stopsEn : day.stopsVi).map(stop => (
                      <li key={stop}>
                        <Icon name="pin" size={13} />
                        <span>{stop}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="ts-detail-foot">
              <p>
                {isAuthenticated
                  ? text(
                      'Xem trước không làm thay đổi các chuyến đi hiện có của bạn. Chọn “Bắt đầu lên kế hoạch” để điền sẵn tên và số ngày vào biểu mẫu tạo chuyến đi.',
                      'Previewing does not alter your existing trips. Choose “Start planning” to pre-fill the create-trip form.',
                    )
                  : text(
                      'Đăng nhập để lưu lịch trình vào tài khoản. Lựa chọn mẫu của bạn sẽ được giữ lại khi chuyển sang trang đăng nhập.',
                      'Sign in to save trips to your account. Your chosen template will be kept when you sign in.',
                    )}
              </p>
              <div className="ts-detail-foot-actions">
                <button type="button" className="ts-btn-outline" onClick={() => setActivePreview(null)}>
                  {text('Đóng', 'Close')}
                </button>
                <button
                  type="button"
                  className="ts-btn-primary"
                  onClick={() => {
                    setActivePreview(null);
                    onStartPlan(renderedTemplate);
                  }}
                >
                  <span>{text('Bắt đầu lên kế hoạch', 'Start planning')}</span>
                  <Icon name="arrow" size={15} />
                </button>
              </div>
            </div>
          </aside>
        )}
      </SmoothCollapse>
    </section>
  );
}
