import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { isComposingKey } from '../../keyboard';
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
  /** Hides the cancel button, for read-only dialogs closed with the confirm button. */
  hideCancel?: boolean;
  /** Focus Cancel and require explicit activation of the confirm button. */
  focusCancel?: boolean;
  /** Decorative icon shown in a tinted tile next to the title. */
  icon?: ReactNode;
  iconTone?: 'brand' | 'danger';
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
  hideCancel = false,
  focusCancel = false,
  icon,
  iconTone = 'brand',
  className,
  onCancel,
  onConfirm,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = 'ui-dialog-title';
  const bodyId = 'ui-dialog-body';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      if (!el.open) el.showModal();
      const body = el.querySelector('.ui-dialog__body');
      const autofocus = body
        ? Array.from(body.querySelectorAll<HTMLElement>('*')).find((node) =>
            node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
              ? node.autofocus
              : node.hasAttribute('autofocus'),
          )
        : undefined;
      if (focusCancel && cancelRef.current) {
        cancelRef.current.focus();
      } else if (autofocus) {
        autofocus.focus();
      } else if (!body?.contains(document.activeElement)) {
        confirmRef.current?.focus();
      }
    } else if (el.open) {
      el.close();
    }
  }, [open, focusCancel]);

  // Parents often close a dialog by unmounting it, e.g. after a save. Close it natively while it is
  // still in the document, so focus goes back to the element that opened it.
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);

  function requestCancel() {
    if (confirmLoading) return;
    const el = ref.current;
    // Close first so the native close algorithm can restore focus, then notify
    // the parent (which may unmount the dialog in the same turn).
    if (el?.open) el.close();
    onCancel();
  }

  function requestConfirm() {
    if (confirmLoading || confirmDisabled) return;
    onConfirm();
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (focusCancel) return;
    if (event.key !== 'Enter' || isComposingKey(event)) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    // Enter in a textarea or contenteditable must insert a newline, never confirm
    // (including Shift/Cmd/Ctrl+Enter — there is no keyboard shortcut to submit).
    if (target instanceof HTMLTextAreaElement || target.isContentEditable) return;

    const button = target.closest('button');
    if (button && button !== confirmRef.current) return;

    if (confirmLoading || confirmDisabled) return;

    event.preventDefault();
    requestConfirm();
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
      onKeyDown={onDialogKeyDown}
    >
      <div className="ui-dialog__header">
        {icon && (
          <span className={'icon-tile icon-tile--' + iconTone} aria-hidden="true">
            {icon}
          </span>
        )}
        <h2 id={titleId} className="ui-dialog__title">
          {title}
        </h2>
      </div>
      <div id={bodyId} className="ui-dialog__body">
        {children}
      </div>
      <div className="ui-dialog__actions">
        {!hideCancel && (
          <Button
            ref={cancelRef}
            variant={cancelVariant}
            onClick={requestCancel}
            disabled={confirmLoading}
          >
            Anuluj
          </Button>
        )}
        <Button
          ref={confirmRef}
          className="ui-dialog__confirm"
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
