import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Badge, type BadgeProps } from '../ui/Badge';
import { Icon } from '../ui/Icon';
import { localizeModerationStatus } from '../ui/ShortId';

export interface StatusBadgeProps {
  status: unknown;
  label?: string;
  className?: string;
}

function metaFor(rawStatus: unknown): { variant: BadgeProps['variant']; icon: string } {
  const code = String(rawStatus ?? '').trim().toUpperCase();
  if (['APPROVED', 'PUBLISHED', 'RESOLVED', 'APPLIED', 'ACTIVE', 'COMPLETED', 'SAVED'].includes(code)) {
    return { variant: 'success', icon: 'checkCircle' };
  }
  if (['REJECTED', 'DISMISSED', 'DISABLED', 'FAILED', 'CANCELLED', 'CONFLICT'].includes(code)) {
    return { variant: 'danger', icon: 'xCircle' };
  }
  if (['PENDING', 'PENDING_APPROVAL', 'OPEN', 'APPLYING', 'DRAFT', 'SAVING', 'UNSAVED'].includes(code)) {
    return { variant: 'warning', icon: 'warning' };
  }
  return { variant: 'info', icon: 'info' };
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const { text } = useAppPreferences();
  const { variant, icon } = metaFor(status);
  const displayLabel = label ?? localizeModerationStatus(status, text);

  return (
    <Badge variant={variant} className={className}>
      <Icon name={icon} size={14} weight="fill" />
      <span>{displayLabel}</span>
    </Badge>
  );
}
