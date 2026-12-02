import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import './Dialog.css';

export interface DialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  confirmVariant?: 'primary' | 'danger';
  cancelVariant?: 'secondary' | 'danger-secondary';
  className?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Small modal dialog. Uses the native <dialog> element so focus and Escape work,
 * including a click on the backdrop to cancel.
 */
export function Dialog({
  open,
  title,
  children,
  confirmLabel,
  confirmLoading = false,
  confirmDisabled = false,
  confirmVariant = 'primary',
  cancelVariant = 'secondary',
  className,
  onCancel,
  onConfirm,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = 'ui-dialog-title';
  const bodyId = 'ui-dialog-body';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
    } else if (el.open) {
      el.close();
    }
  }, [open]);

  function requestCancel() {
    if (confirmLoading) return;
    const el = ref.current;
    // Close first so the native close algorithm can restore focus, then notify
    // the parent (which may unmount the dialog in the same turn).
    if (el?.open) el.close();
    onCancel();
  }

  return (
    <dialog
      ref={ref}
      className={['ui-dialog', className].filter(Boolean).join(' ')}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        event.preventDefault();
        requestCancel();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestCancel();
      }}
    >
      <h2 id={titleId} className="ui-dialog__title">
        {title}
      </h2>
      <div id={bodyId} className="ui-dialog__body">
        {children}
      </div>
      <div className="ui-dialog__actions">
        <Button variant={cancelVariant} onClick={requestCancel} disabled={confirmLoading}>
          Anuluj
        </Button>
        <Button
          variant={confirmVariant}
          loading={confirmLoading}
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
