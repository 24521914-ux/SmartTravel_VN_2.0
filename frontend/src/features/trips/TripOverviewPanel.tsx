import type { Resource } from "../../shared/api";
import { Icon, SmoothCollapse } from "../../shared/ui";
import { placeName, rowId } from "./TripMap";
import { formatDateDayMonth, formatShortDayPillDate } from "./tripDateUtils";

export type DaySummaryStatus = "idle" | "loading" | "loaded" | "error";

export interface DaySummaryCacheEntry {
  status: DaySummaryStatus;
  items: Resource[];
  tripVersion: number;
  error?: string;
}

export interface BatchCreateState {
  runId: number;
  tripId: string;
  rangeKey: string;
  done: number;
  total: number;
  status: "idle" | "running" | "error" | "reconciling";
  message?: string;
}

interface TripOverviewPanelProps {
  trip: Resource;
  days: Resource[];
  daysStatus: "loading" | "error" | "ready";
  expectedDates: string[];
  missingDates: string[];
  activeDayId: string;
  activeDayItems: Resource[];
  daySummaries: Record<string, DaySummaryCacheEntry>;
  expanded: boolean;
  disabled: boolean;
  batchState: BatchCreateState | null;
  onToggleExpanded: () => void;
  onInitializeMissingDays: () => void;
  onCreateSingleDate: (isoDate: string) => void;
  onSelectDay: (day: Resource) => void;
  onRetryDaySummary: (day: Resource) => void;
}

function formatDurationKnown(minutes: number): string {
  if (minutes <= 0) return "0 phút";
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem ? `${hours}g ${rem}p` : `${hours} giờ`;
}

function summarizeDayItems(items: Resource[]) {
  let knownMinutes = 0;
  let unknownCount = 0;
  for (const item of items) {
    const raw = item.duration_minutes;
    const num = Number(raw);
    if (raw === null || raw === undefined || raw === "" || !Number.isFinite(num) || num < 0) {
      unknownCount += 1;
    } else {
      knownMinutes += num;
    }
  }
  return { count: items.length, knownMinutes, unknownCount };
}

export function TripOverviewPanel({
  trip,
  days,
  daysStatus,
  expectedDates,
  missingDates,
  activeDayId,
  activeDayItems,
  daySummaries,
  expanded,
  disabled,
  batchState,
  onToggleExpanded,
  onInitializeMissingDays,
  onCreateSingleDate,
  onSelectDay,
  onRetryDaySummary,
}: TripOverviewPanelProps) {
  const savedByDate = new Map<string, Resource>();
  for (const d of days) {
    savedByDate.set(String(d.date), d);
  }

  // Merge expected dates with any saved date that might fall outside (defensive)
  const timelineDates = Array.from(
    new Set([...expectedDates, ...days.map((d) => String(d.date))]),
  ).sort((a, b) => a.localeCompare(b));

  const isBatchRunning = batchState?.status === "running" || batchState?.status === "reconciling";
  const hasMissing = daysStatus === "ready" && missingDates.length > 0;
  const initButtonLabel = isBatchRunning
    ? batchState?.status === "reconciling"
      ? "Đang đối soát ngày…"
      : `Đã tạo ${batchState.done}/${batchState.total} ngày…`
    : days.length === 0
      ? `Khởi tạo đủ ${expectedDates.length} ngày`
      : `Tạo ${missingDates.length} ngày còn thiếu`;

  const tripBudget = Number(trip.budget ?? 0);
  const budgetLabel =
    trip.budget == null || !Number.isFinite(tripBudget) || tripBudget === 0
      ? "Chưa đặt ngân sách"
      : `${tripBudget.toLocaleString("vi-VN")} ${String(trip.currency ?? "VND")}`;

  return (
    <section className="tp-overview" aria-label="Tổng quan chuyến đi">
      <div className="tp-overview-head">
        <button
          type="button"
          className="tp-overview-toggle"
          aria-expanded={expanded}
          onClick={onToggleExpanded}
        >
          <span className="tp-overview-title-wrap">
            <strong>Tổng quan chuyến đi</strong>
            <span className="tp-overview-meta">
              {daysStatus === "loading"
                ? "Đang tải ngày…"
                : daysStatus === "error"
                  ? "Chưa tải được ngày"
                  : `${days.length}/${expectedDates.length || days.length} ngày đã tạo`}
              {" · "}
              {budgetLabel}
            </span>
          </span>
          <Icon
            name="chevronDown"
            size={16}
            className={`tp-overview-chevron ${expanded ? "is-open" : ""}`}
          />
        </button>

        {hasMissing && (
          <button
            type="button"
            className="tp-primary tp-overview-init-btn"
            disabled={disabled || isBatchRunning}
            onClick={onInitializeMissingDays}
          >
            {initButtonLabel}
          </button>
        )}
      </div>

      {batchState?.message && (
        <p
          className={`tp-overview-status ${batchState.status === "error" ? "is-error" : ""}`}
          role={batchState.status === "error" ? "alert" : "status"}
        >
          {batchState.message}
        </p>
      )}

      <SmoothCollapse open={expanded} durationMs={260}>
        <div className="tp-overview-body">
          {daysStatus === "loading" && (
            <p className="tp-overview-hint" role="status">
              Đang tải danh sách ngày đã lưu…
            </p>
          )}

          {daysStatus === "error" && (
            <p className="tp-overview-hint is-error" role="alert">
              Chưa tải được danh sách ngày. Dùng nút Thử lại bên dưới để tải lại trước khi khởi tạo ngày.
            </p>
          )}

          {daysStatus === "ready" && (
            <div className="tp-overview-grid">
              {timelineDates.map((isoDate, idx) => {
                const savedDay = savedByDate.get(isoDate);
                if (!savedDay) {
                  return (
                    <article
                      key={`planned-${isoDate}`}
                      className="tp-overview-card is-unsaved"
                      data-testid="overview-unsaved-day"
                      data-date={isoDate}
                    >
                      <div className="tp-overview-card-top">
                        <div>
                          <span className="tp-overview-day-label">
                            Ngày {idx + 1} · {formatDateDayMonth(isoDate)}
                          </span>
                          <small>{formatShortDayPillDate(isoDate)}</small>
                        </div>
                        <span className="tp-overview-badge is-unsaved">
                          Ngày dự kiến · Chưa tạo
                        </span>
                      </div>
                      <p className="tp-overview-card-empty">
                        Khung ngày chưa được lưu trên hệ thống. Tạo ngày trước khi thêm địa điểm.
                      </p>
                      <button
                        type="button"
                        className="tp-overview-create-single"
                        disabled={disabled || isBatchRunning}
                        onClick={() => onCreateSingleDate(isoDate)}
                      >
                        + Tạo ngày này
                      </button>
                    </article>
                  );
                }

                const id = rowId(savedDay);
                const isActive = id === activeDayId;
                const cached = daySummaries[id];
                const status: DaySummaryStatus = isActive
                  ? "loaded"
                  : cached?.status ?? "idle";
                const items = isActive ? activeDayItems : cached?.items ?? [];
                const summary = summarizeDayItems(items);

                return (
                  <article
                    key={id}
                    className={`tp-overview-card is-saved ${isActive ? "is-active" : ""}`}
                    data-testid="overview-saved-day"
                    data-day-id={id}
                    data-date={isoDate}
                  >
                    <button
                      type="button"
                      className="tp-overview-card-btn"
                      onClick={() => onSelectDay(savedDay)}
                    >
                      <div className="tp-overview-card-top">
                        <div>
                          <span className="tp-overview-day-label">
                            Ngày {idx + 1} · {formatDateDayMonth(isoDate)}
                          </span>
                          <small>{formatShortDayPillDate(isoDate)}</small>
                        </div>
                        <span className={`tp-overview-badge ${isActive ? "is-active" : "is-saved"}`}>
                          {isActive ? "Đang xem" : "Đã lưu"}
                        </span>
                      </div>

                      {status === "loading" && (
                        <p className="tp-overview-card-empty" role="status">
                          Đang tải điểm dừng…
                        </p>
                      )}

                      {status === "error" && (
                        <p className="tp-overview-card-empty is-error">
                          Không tải được điểm dừng ngày này.
                        </p>
                      )}

                      {status === "idle" && (
                        <p className="tp-overview-card-empty">
                          Chưa tải tóm tắt điểm dừng.
                        </p>
                      )}

                      {status === "loaded" && (
                        <div className="tp-overview-card-stats">
                          <span>
                            {summary.count} điểm dừng
                          </span>
                          <span>
                            {summary.count === 0
                              ? "Chưa có lịch trình"
                              : summary.unknownCount > 0 && summary.knownMinutes === 0
                                ? "Thời lượng: Chưa xác định"
                                : summary.unknownCount > 0
                                  ? `${formatDurationKnown(summary.knownMinutes)} (+${summary.unknownCount} chưa xác định)`
                                  : formatDurationKnown(summary.knownMinutes)}
                          </span>
                          {items.length > 0 && (
                            <ul className="tp-overview-stops">
                              {items.slice(0, 4).map((item) => (
                                <li key={rowId(item)}>{placeName(item)}</li>
                              ))}
                              {items.length > 4 && (
                                <li className="tp-overview-stops-more">
                                  +{items.length - 4} điểm nữa
                                </li>
                              )}
                            </ul>
                          )}
                        </div>
                      )}
                    </button>

                    {status === "error" && (
                      <button
                        type="button"
                        className="tp-overview-retry-btn"
                        onClick={() => onRetryDaySummary(savedDay)}
                      >
                        Thử lại
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </SmoothCollapse>
    </section>
  );
}
