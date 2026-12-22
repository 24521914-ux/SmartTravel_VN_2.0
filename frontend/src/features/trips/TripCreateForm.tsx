import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Resource } from "../../shared/api";
import { Icon, RoundedSelect } from "../../shared/ui";
import { countInclusiveDays, todayInVietnam } from "./tripDateUtils";

export interface TemplateDraft {
  key: string;
  templateId: string;
  templateTitle: string;
  region?: string;
  name: string;
  startDate: string;
  endDate: string;
  destinationId: string;
}

export interface TripCreatePayload {
  name: string;
  start_date: string;
  end_date: string;
  budget: number;
  currency: "VND";
  timezone: "Asia/Ho_Chi_Minh";
  initialDestination: string;
}

interface TripCreateFormProps {
  templateDraft: TemplateDraft | null;
  focusToken?: number;
  destinations: Resource[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: TripCreatePayload) => void;
}

export function TripCreateForm({
  templateDraft,
  focusToken = 0,
  destinations,
  submitting,
  onClose,
  onSubmit,
}: TripCreateFormProps) {
  const defaultToday = todayInVietnam();
  const [name, setName] = useState(templateDraft?.name ?? "");
  const [startDate, setStartDate] = useState(templateDraft?.startDate ?? defaultToday);
  const [endDate, setEndDate] = useState(templateDraft?.endDate ?? defaultToday);
  const [budget, setBudget] = useState("");
  const [destinationId, setDestinationId] = useState(templateDraft?.destinationId ?? "");
  const [validationError, setValidationError] = useState("");
  const [highlighted, setHighlighted] = useState(false);
  const submitLockRef = useRef(false);
  const userChangedDestinationRef = useRef(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!submitting) {
      submitLockRef.current = false;
    }
  }, [submitting]);

  useEffect(() => {
    if (!templateDraft) return;
    userChangedDestinationRef.current = false;
    setName(templateDraft.name);
    setStartDate(templateDraft.startDate);
    setEndDate(templateDraft.endDate);
    setDestinationId(templateDraft.destinationId);
    setValidationError("");
  }, [templateDraft?.key]);

  useEffect(() => {
    if (
      !templateDraft?.destinationId ||
      userChangedDestinationRef.current ||
      destinationId
    ) {
      return;
    }
    setDestinationId(templateDraft.destinationId);
  }, [templateDraft?.destinationId, destinationId]);

  useEffect(() => {
    if (!templateDraft?.key && focusToken <= 0) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = prefersReduced ? "auto" : "smooth";

    const frame = window.requestAnimationFrame(() => {
      const section = sectionRef.current;
      const scrollHost = section?.closest(".tp-suggestions-scroll");
      const hasInnerScroll =
        scrollHost instanceof HTMLElement &&
        scrollHost.scrollHeight > scrollHost.clientHeight + 4;
      if (hasInnerScroll) {
        scrollHost.scrollTo({ top: 0, behavior });
      } else if (section) {
        const rect = section.getBoundingClientRect();
        if (rect.top < 72 || rect.top > window.innerHeight * 0.45) {
          section.scrollIntoView({ behavior, block: "start" });
        }
      }
      if (window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior });
      }
      nameInputRef.current?.focus({ preventScroll: true });
    });

    if (!templateDraft?.key || prefersReduced) {
      return () => window.cancelAnimationFrame(frame);
    }

    setHighlighted(true);
    const timer = window.setTimeout(() => setHighlighted(false), 950);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [templateDraft?.key, focusToken]);

  const dayCount = countInclusiveDays(startDate, endDate);
  const isInvalidRange = Boolean(startDate && endDate && dayCount === null);
  const parsedBudget = budget.trim() === "" ? 0 : Number(budget);
  const isInvalidBudget =
    budget.trim() !== "" && (!Number.isFinite(parsedBudget) || parsedBudget < 0);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || submitLockRef.current) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setValidationError("Nhập tên chuyến đi trước khi tạo.");
      return;
    }
    if (dayCount === null) {
      setValidationError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    if (isInvalidBudget) {
      setValidationError("Ngân sách dự kiến phải là số từ 0 trở lên.");
      return;
    }

    setValidationError("");
    submitLockRef.current = true;
    onSubmit({
      name: trimmedName,
      start_date: startDate,
      end_date: endDate,
      budget: parsedBudget,
      currency: "VND",
      timezone: "Asia/Ho_Chi_Minh",
      initialDestination: destinationId,
    });
  }

  const matchedDestinationName = destinationId
    ? String(
        destinations.find(
          (dest) => String(dest.destination_id ?? dest.id ?? "") === destinationId,
        )?.name ?? "",
      )
    : "";

  return (
    <section
      ref={sectionRef}
      className="tp-create"
      aria-label="Tạo chuyến đi mới"
    >
      <div
        className={`tp-create-card${highlighted ? " is-template-highlighted" : ""}`}
      >
        <div className="tp-section-heading">
          <div>
            <span className="tp-eyebrow">MỘT KHỞI ĐẦU MỚI</span>
            <h3>Kể về chuyến đi của bạn</h3>
            <p>
              Điền thông tin cơ bản để tạo chuyến đi, sau đó khởi tạo ngày và sắp xếp từng điểm dừng.
            </p>
          </div>
          <button
            type="button"
            className="tp-icon-close"
            onClick={onClose}
            disabled={submitting}
            aria-label="Đóng tạo chuyến đi"
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        {templateDraft && (
          <p className="tp-template-notice" role="status">
            Đã điền sẵn thông tin
            {matchedDestinationName || templateDraft.region ? (
              <>
                {" "}
                tại <strong>{matchedDestinationName || templateDraft.region}</strong>
              </>
            ) : null}{" "}
            từ mẫu tham khảo{" "}
            <strong>“{templateDraft.templateTitle}”</strong>. Bạn có thể chỉnh sửa trước khi bấm “Tạo chuyến đi” để lưu vào tài khoản.
          </p>
        )}

        <form onSubmit={handleSubmit} className="tp-form tp-create-grid" noValidate>
          <label className="tp-create-full">
            Tên chuyến đi
            <input
              ref={nameInputRef}
              name="name"
              required
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ví dụ: Đà Nẵng – Hội An cuối tuần"
            />
          </label>

          <label>
            Ngày bắt đầu
            <input
              name="start_date"
              type="date"
              required
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                setValidationError("");
              }}
            />
          </label>

          <label>
            <span className="tp-label-inline">
              <span>Ngày kết thúc</span>
              {dayCount !== null && (
                <span className="tp-date-count">(đang chọn {dayCount} ngày)</span>
              )}
            </span>
            <input
              name="end_date"
              type="date"
              required
              value={endDate}
              aria-invalid={isInvalidRange || undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                setValidationError("");
              }}
            />
          </label>

          <label>
            Ngân sách dự kiến
            <input
              name="budget"
              type="number"
              min="0"
              value={budget}
              aria-invalid={isInvalidBudget || undefined}
              onChange={(event) => {
                setBudget(event.target.value);
                setValidationError("");
              }}
              placeholder="Không bắt buộc · mặc định 0"
            />
          </label>

          <div className="tp-field">
            <span className="tp-field-label" id="tp-new-currency-label">
              Tiền tệ
            </span>
            <div
              className="tp-currency-fixed"
              role="note"
              aria-labelledby="tp-new-currency-label"
            >
              <strong>VND</strong>
              <span>Việt Nam đồng (cố định)</span>
            </div>
            <input type="hidden" name="currency" value="VND" />
          </div>

          <div className="tp-field tp-create-full">
            <label htmlFor="tp-new-destination">
              Điểm đến ban đầu (không bắt buộc)
            </label>
            <RoundedSelect
              id="tp-new-destination"
              name="destination"
              label="Điểm đến ban đầu (không bắt buộc)"
              value={destinationId}
              onChange={(nextValue) => {
                userChangedDestinationRef.current = true;
                setDestinationId(nextValue);
              }}
              placeholder="Chọn sau"
              options={[
                { value: "", label: "Chọn sau" },
                ...destinations.map((dest) => ({
                  value: String(dest.destination_id ?? dest.id),
                  label: String(dest.name),
                })),
              ]}
            />
          </div>

          {(validationError || isInvalidRange || isInvalidBudget) && (
            <p className="tp-create-error tp-create-full" role="alert">
              {validationError ||
                (isInvalidRange
                  ? "Ngày kết thúc phải từ ngày bắt đầu trở đi."
                  : "Ngân sách dự kiến phải là số từ 0 trở lên.")}
            </p>
          )}

          <button
            type="submit"
            className="tp-primary tp-create-submit tp-create-full"
            disabled={submitting}
          >
            {submitting ? "Đang tạo chuyến đi…" : "Tạo chuyến đi"}
          </button>
        </form>
      </div>
    </section>
  );
}
