import { useState, type FormEvent } from 'react';
import type { TravelClient } from '../../shared/api';
import { Button, RoundedSelect } from '../../shared/ui';
import { useToast } from '../../app/providers/ToastProvider';
import { useAppPreferences } from '../../app/providers/AppPreferences';

export interface CatalogBusinessReviewAccordionProps {
  travel: TravelClient;
  busy?: boolean;
}

export function CatalogBusinessReviewAccordion({
  travel,
  busy = false,
}: CatalogBusinessReviewAccordionProps) {
  const { showToast } = useToast();
  const { text } = useAppPreferences();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function reviewBusiness(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setError('');
    setLoading(true);
    try {
      await travel.mutate(
        'catalog',
        `/admin/${String(data.get('kind'))}/${encodeURIComponent(String(data.get('verification')))}/review`,
        { action: data.get('action'), reason: data.get('reason') },
        'POST',
        Number(data.get('version')),
      );
      showToast(text('Đã lưu quyết định xét duyệt.', 'Saved verification decision.'), 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : text('Không lưu được quyết định.', 'Could not save decision.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <details className="travel-panel kyc-review-accordion" style={{ padding: '18px 24px' }}>
      <summary style={{ fontWeight: 700, fontSize: '1.02rem', cursor: 'pointer', outline: 'none' }}>
        {text(
          'Xét duyệt hồ sơ xác minh doanh nghiệp & Yêu cầu quản lý địa điểm',
          'Business Verification & Place Claim Review',
        )}
      </summary>
      <p style={{ margin: '10px 0 0', fontSize: '0.86rem', color: 'var(--color-text-secondary)' }}>
        {text(
          'Dành riêng cho hồ sơ pháp nhân trong Catalog (business-verifications), yêu cầu nhận quyền quản lý địa điểm (claims) và đề nghị sửa địa điểm đã claim (change-requests) — tách biệt với duyệt KYC tài khoản doanh nghiệp ở phía trên.',
          'For Catalog business entity verifications (business-verifications), place ownership claims (claims), and claimed-place change requests (change-requests) — distinct from Identity Business Account KYC above.',
        )}
      </p>
      {error && (
        <p role="alert" className="travel-error" style={{ marginTop: 12, marginBottom: 0 }}>
          {error}
        </p>
      )}
      <form onSubmit={e => void reviewBusiness(e)} className="clay-form" style={{ marginTop: '16px', maxWidth: '520px' }}>
        <div className="form-group">
          <label htmlFor="verify-id">{text('Mã hồ sơ xác minh', 'Verification ID')}</label>
          <input id="verify-id" name="verification" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
        </div>
        <div className="form-group">
          <label htmlFor="verify-kind">{text('Loại hồ sơ', 'Record Type')}</label>
          <RoundedSelect
            id="verify-kind"
            name="kind"
            label={text('Loại hồ sơ', 'Record Type')}
            defaultValue="business-verifications"
            options={[
              { value: 'business-verifications', label: text('Xác minh doanh nghiệp', 'Business Verification') },
              { value: 'claims', label: text('Yêu cầu quản lý địa điểm', 'Place Claim') },
              { value: 'change-requests', label: text('Yêu cầu sửa địa điểm', 'Place Change Request') },
            ]}
          />
        </div>
        <div className="form-group">
          <label htmlFor="verify-version">{text('Phiên bản hồ sơ', 'Record Version')}</label>
          <input id="verify-version" name="version" type="number" min="1" step="1" required />
        </div>
        <div className="form-group">
          <label htmlFor="verify-action">{text('Quyết định', 'Decision')}</label>
          <RoundedSelect
            id="verify-action"
            name="action"
            label={text('Quyết định', 'Decision')}
            defaultValue="APPROVE"
            options={[
              { value: 'APPROVE', label: text('Chấp thuận hồ sơ', 'Approve') },
              { value: 'REJECT', label: text('Từ chối hồ sơ', 'Reject') },
            ]}
          />
        </div>
        <div className="form-group">
          <label htmlFor="verify-reason">{text('Lý do nhận xét', 'Review Reason')}</label>
          <input
            id="verify-reason"
            name="reason"
            required
            placeholder={text('Giấy tờ hợp lệ, đúng thông tin đăng ký...', 'Valid documentation...')}
          />
        </div>
        <Button type="submit" disabled={loading || busy} icon="check">
          {text('Lưu quyết định xác minh', 'Save Verification Decision')}
        </Button>
      </form>
    </details>
  );
}
