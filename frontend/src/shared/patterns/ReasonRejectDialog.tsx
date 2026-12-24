import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppPreferences } from '../../app/providers/AppPreferences';
import { Button } from '../ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/Dialog';
import { FormField } from '../ui/FormField';
import { Textarea } from '../ui/Textarea';

export interface ReasonRejectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  label?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  loading?: boolean;
  initialReason?: string;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function ReasonRejectDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  confirmLabel,
  cancelLabel,
  loading = false,
  initialReason = '',
  onConfirm,
}: ReasonRejectDialogProps) {
  const { text } = useAppPreferences();
  const [reason, setReason] = useState(initialReason);
  const [error, setError] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (open) {
      setReason(initialReason);
      setError('');
    }
  }, [open, initialReason]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(text('Vui lòng nhập lý do trước khi xác nhận.', 'Please provide a reason before confirming.'));
      textareaRef.current?.focus();
      return;
    }
    setError('');
    void onConfirm(trimmed);
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!loading) onOpenChange(next); }}>
      <DialogContent
        closeLabel={text('Đóng hộp thoại', 'Close dialog')}
        onOpenAutoFocus={event => {
          event.preventDefault();
          textareaRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4" noValidate>
          <FormField
            id="reject-reason-textarea"
            label={label ?? text('Lý do từ chối / xử lý', 'Reason')}
            required
            error={error}
          >
            <Textarea
              ref={textareaRef}
              id="reject-reason-textarea"
              value={reason}
              aria-invalid={Boolean(error) || undefined}
              placeholder={placeholder ?? text('Nhập lý do chi tiết...', 'Enter a clear reason...')}
              maxLength={1024}
              onChange={e => {
                setReason(e.target.value);
                if (error && e.target.value.trim()) setError('');
              }}
            />
          </FormField>

          <DialogFooter className="mt-2">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => onOpenChange(false)}
            >
              {cancelLabel ?? text('Hủy', 'Cancel')}
            </Button>
            <Button type="submit" variant="danger" loading={loading}>
              {confirmLabel ?? text('Xác nhận từ chối', 'Confirm rejection')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
