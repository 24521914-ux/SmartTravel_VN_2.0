import { useAuth } from '../providers/AuthProvider';
import { useAppPreferences } from '../providers/AppPreferences';
import { Button, Icon } from '../../shared/ui';

export function AppFooter({ onNavigate }: { onNavigate: (section: string) => void }) {
  const { isAdmin, isBusiness } = useAuth();
  const { text } = useAppPreferences();

  const linkCls =
    'h-auto min-h-9 justify-start px-0 text-[14px] font-normal text-[var(--footer-fg)] opacity-90 hover:bg-transparent hover:opacity-100 hover:underline';

  return (
    <footer
      data-ui-v2
      role="contentinfo"
      className="mt-auto w-full bg-[var(--footer-bg)] text-[var(--footer-fg)]"
    >
      <div className="st-container flex flex-col gap-8 py-12">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          {/* Col 1: Brand */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 text-[var(--footer-fg)]"
                aria-hidden="true"
              >
                <Icon name="compass" size={18} weight="bold" />
              </span>
              <strong className="text-[16px] font-bold text-[var(--footer-fg)]">SmartTravel VN</strong>
            </div>
            <p className="m-0 text-[14px] leading-[22px] text-[var(--footer-fg)] opacity-85">
              {text(
                'Nền tảng du lịch Việt Nam thông minh. Khám phá vẻ đẹp từ Bắc chí Nam, lập lịch trình tối ưu và kết nối trải nghiệm bản địa đích thực.',
                'A smarter way to explore Vietnam. Discover destinations from north to south, plan your itinerary, and connect with authentic local experiences.',
              )}
            </p>
          </div>

          {/* Col 2: Explore */}
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-[14px] font-bold tracking-[0.02em] text-[var(--footer-fg)]">
              {text('Khám phá', 'Explore')}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Khám phá')}>
                  {text('Điểm đến nổi bật', 'Featured destinations')}
                </Button>
              </li>
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Gợi ý')}>
                  {text('Gợi ý theo nhu cầu', 'Recommendations')}
                </Button>
              </li>
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Bản đồ')}>
                  {text('Bản đồ du lịch', 'Travel map')}
                </Button>
              </li>
            </ul>
          </div>

          {/* Col 3: Planning */}
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-[14px] font-bold tracking-[0.02em] text-[var(--footer-fg)]">
              {text('Lên kế hoạch', 'Plan')}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Bộ sưu tập')}>
                  {text('Bộ sưu tập', 'Collections')}
                </Button>
              </li>
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Chuyến đi')}>
                  {text('Lập lịch trình', 'Plan a trip')}
                </Button>
              </li>
            </ul>
          </div>

          {/* Col 4: Partners & Account */}
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-[14px] font-bold tracking-[0.02em] text-[var(--footer-fg)]">
              {text('Dành cho đối tác', 'For partners')}
            </h2>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Tài khoản')}>
                  {text('Tài khoản của bạn', 'Your account')}
                </Button>
              </li>
              <li>
                <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Đóng góp')}>
                  {text('Đóng góp địa điểm', 'Contribute a place')}
                </Button>
              </li>
              {(isBusiness || isAdmin) && (
                <li>
                  <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Doanh nghiệp')}>
                    {text('Cổng thông tin doanh nghiệp', 'Business portal')}
                  </Button>
                </li>
              )}
              {isAdmin && (
                <li>
                  <Button variant="link" size="sm" pressGlass={false} className={linkCls} onClick={() => onNavigate('Quản trị')}>
                    {text('Quản trị hệ thống', 'System administration')}
                  </Button>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-white/15 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--footer-fg)] opacity-85">
            <span>
              © 2026 SmartTravel VN. {text('Bản quyền thuộc về Đồ án Tốt nghiệp UIT.', 'UIT Graduation Project.')}
            </span>
            <span>
              {text('Dữ liệu bản đồ & ảnh tuân thủ giấy phép nguồn mở.', 'Map data & media follow open licenses.')}
            </span>
          </div>
          <details className="photo-credits w-full text-[13px] leading-[20px] text-[var(--footer-fg)] opacity-90">
            <summary className="min-h-9 cursor-pointer py-1.5 font-medium text-[var(--footer-fg)] focus-visible:outline-2 focus-visible:outline-[var(--footer-fg)]">
              {text('Nguồn ảnh và giấy phép', 'Photo credits and licenses')}
            </summary>
            <ul className="m-0 grid list-none gap-1.5 p-0 pt-2 text-[12px] sm:grid-cols-2 lg:grid-cols-3">
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Tam_Coc_Panorama_(8604887215).jpg" target="_blank" rel="noreferrer">Tam Cốc: Jean-Marc Astesana</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noreferrer">CC BY-SA 2.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Boats_with_lanterns_on_the_Thu_Bon_river_IMG_3864.jpg" target="_blank" rel="noreferrer">Hội An: Kuroczynski</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Ha_Long_Bay,_Vietnam,_Islands.jpg" target="_blank" rel="noreferrer">Hạ Long: Vyacheslav Argenberg</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Hanoi,_Vietnam,_Hoan_Kiem_Lake.jpg" target="_blank" rel="noreferrer">Hà Nội: Vyacheslav Argenberg</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Da_Lat_-_Xuan_Huong_Lake.jpg" target="_blank" rel="noreferrer">Đà Lạt: P. Hughes</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:My_Khe_Beach_Da_Nang.jpg" target="_blank" rel="noreferrer">Đà Nẵng: Dragfyre</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Vietnam,_Hue,_Imperial_City_of_Hue,_Gate.jpg" target="_blank" rel="noreferrer">Huế: Vyacheslav Argenberg</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Marble_Mountains,_Vietnam.jpg" target="_blank" rel="noreferrer">Ngũ Hành Sơn: Bernard Gagnon</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer">CC BY-SA 3.0</a>)</li>
              <li><a className="text-[var(--footer-fg)] underline underline-offset-2 opacity-90 hover:opacity-100" href="https://commons.wikimedia.org/wiki/File:Ho_Chi_Minh_City_-_Independence_Palace.jpg" target="_blank" rel="noreferrer">TP. Hồ Chí Minh: P. Hughes</a> (<a className="text-[var(--footer-fg)] underline underline-offset-2" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)</li>
            </ul>
            <p className="m-0 pt-2 text-[12px] opacity-85">
              {text(
                'Ảnh được đổi sang WebP, thu nhỏ và cắt khung khi hiển thị. Giấy phép ảnh giữ nguyên.',
                'Images are resized, converted to WebP, and cropped for display. Original licenses remain in effect.',
              )}
            </p>
          </details>
        </div>
      </div>
    </footer>
  );
}
