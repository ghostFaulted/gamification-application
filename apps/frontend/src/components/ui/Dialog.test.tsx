// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { polyfillDialog } from '../../test/dialog';
import { Dialog } from './Dialog';

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
});

function CancelHost({
  onCancel,
  confirmLoading = false,
}: {
  onCancel: () => void;
  confirmLoading?: boolean;
}) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <Dialog
      open
      title="Usuń grupę"
      confirmLabel="Usuń"
      confirmLoading={confirmLoading}
      onCancel={() => {
        onCancel();
        setOpen(false);
      }}
      onConfirm={() => undefined}
    >
      <p>Treść</p>
    </Dialog>
  );
}

function closeOrder(run: (dialog: HTMLDialogElement) => void): string[] {
  const order: string[] = [];
  const original = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    order.push('close');
    original.call(this);
  };
  try {
    const onCancel = () => {
      order.push('onCancel');
    };
    render(<CancelHost onCancel={onCancel} />);
    const dialog = document.querySelector('dialog');
    if (!dialog) throw new Error('dialog missing');
    run(dialog);
    return order;
  } finally {
    HTMLDialogElement.prototype.close = original;
  }
}

describe('Dialog', () => {
  it('closes the native dialog before onCancel when Anuluj is clicked', () => {
    expect(
      closeOrder(() => fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }))),
    ).toEqual(['close', 'onCancel']);
  });

  it('closes the native dialog before onCancel on Escape', () => {
    expect(
      closeOrder((dialog) => {
        fireEvent(dialog, new Event('cancel', { cancelable: true }));
      }),
    ).toEqual(['close', 'onCancel']);
  });

  it('closes the native dialog before onCancel on a backdrop click', () => {
    expect(
      closeOrder((dialog) => {
        fireEvent.click(dialog);
      }),
    ).toEqual(['close', 'onCancel']);
  });

  it('does not close or cancel while confirm is loading', () => {
    const order: string[] = [];
    const original = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      order.push('close');
      original.call(this);
    };
    try {
      render(<CancelHost onCancel={() => order.push('onCancel')} confirmLoading />);
      fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
      const dialog = document.querySelector('dialog');
      if (!dialog) throw new Error('dialog missing');
      fireEvent(dialog, new Event('cancel', { cancelable: true }));
      fireEvent.click(dialog);
      expect(order).toEqual([]);
      expect(dialog.open).toBe(true);
    } finally {
      HTMLDialogElement.prototype.close = original;
    }
  });
});

function FieldsHost({
  onConfirm,
  confirmDisabled = false,
}: {
  onConfirm: () => void;
  confirmDisabled?: boolean;
}) {
  return (
    <Dialog
      open
      title="Przyznaj punkty"
      confirmLabel="Przyznaj"
      confirmDisabled={confirmDisabled}
      onCancel={() => undefined}
      onConfirm={onConfirm}
    >
      <input aria-label="Pole" />
      <textarea aria-label="Notatka" />
    </Dialog>
  );
}

describe('Dialog Enter to confirm', () => {
  it('focuses Anuluj and requires explicit confirmation when focusCancel is set', () => {
    const onConfirm = vi.fn();
    render(
      <Dialog
        open
        focusCancel
        title="Usuń aktywność"
        confirmLabel="Usuń"
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      >
        <p>Tej operacji nie można cofnąć.</p>
      </Dialog>,
    );
    const cancel = screen.getByRole('button', { name: 'Anuluj' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: 'Enter' });
    fireEvent.keyDown(screen.getByText('Tej operacji nie można cofnąć.'), { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Usuń' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('confirms from an input and from the confirm button when valid', () => {
    const onConfirm = vi.fn();
    render(<FieldsHost onConfirm={onConfirm} />);
    fireEvent.keyDown(screen.getByLabelText('Pole'), { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(screen.getByRole('button', { name: 'Przyznaj' }), { key: 'Enter' });
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('does not confirm from a textarea on Enter, including with modifiers', () => {
    const onConfirm = vi.fn();
    render(<FieldsHost onConfirm={onConfirm} />);
    const note = screen.getByLabelText('Notatka');
    expect(fireEvent.keyDown(note, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(note, { key: 'Enter', shiftKey: true })).toBe(true);
    expect(fireEvent.keyDown(note, { key: 'Enter', metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(note, { key: 'Enter', ctrlKey: true })).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does not confirm while disabled, loading, or composing', () => {
    const onConfirm = vi.fn();
    render(<FieldsHost onConfirm={onConfirm} confirmDisabled />);
    fireEvent.keyDown(screen.getByLabelText('Pole'), { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    const note = screen.getByLabelText('Notatka');
    expect(fireEvent.keyDown(note, { key: 'Enter' })).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    cleanup();

    render(
      <Dialog
        open
        title="Usuń grupę"
        confirmLabel="Usuń"
        confirmLoading
        onCancel={() => undefined}
        onConfirm={onConfirm}
      >
        <p>Treść</p>
      </Dialog>,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Usuń' }), { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    cleanup();

    render(<FieldsHost onConfirm={onConfirm} />);
    fireEvent.keyDown(screen.getByLabelText('Pole'), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(screen.getByLabelText('Pole'), { key: 'Enter', keyCode: 229 });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('lets Enter on Anuluj cancel instead of confirming', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <Dialog open title="Usuń grupę" confirmLabel="Usuń" onCancel={onCancel} onConfirm={onConfirm}>
        <p>Treść</p>
      </Dialog>,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Anuluj' }), { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
    // jsdom does not synthesize a click from Enter; the handler must leave the button alone.
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('focuses the confirm button on a confirmation dialog', () => {
    render(
      <Dialog
        open
        title="Usuń grupę"
        confirmLabel="Usuń"
        onCancel={() => undefined}
        onConfirm={() => undefined}
      >
        <p>Treść</p>
      </Dialog>,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Usuń' }));
  });
});

describe('Dialog hideCancel', () => {
  it('omits the cancel button and keeps the confirm button', () => {
    render(
      <Dialog
        open
        hideCancel
        title="Historia"
        confirmLabel="Zamknij"
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      >
        <p>Treść</p>
      </Dialog>,
    );
    expect(screen.queryByRole('button', { name: 'Anuluj' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Zamknij' })).toBeTruthy();
  });
});

/** Parent that closes the dialog by unmounting it, also on confirm. */
function HistoryHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Historia</button>
      {open && (
        <Dialog
          open
          hideCancel
          title="Historia punktów"
          confirmLabel="Zamknij"
          onCancel={() => setOpen(false)}
          onConfirm={() => setOpen(false)}
        >
          <p>Treść</p>
        </Dialog>
      )}
    </>
  );
}

describe('Dialog focus after closing', () => {
  it('gives focus back to the opener when the parent unmounts it on confirm', () => {
    render(<HistoryHost />);
    const opener = screen.getByRole('button', { name: 'Historia' });
    const original = HTMLDialogElement.prototype.close;
    // Like the browser: closing returns focus, but only from a dialog still in the document.
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      original.call(this);
      if (this.isConnected) opener.focus();
    };
    try {
      fireEvent.click(opener);
      const confirm = screen.getByRole('button', { name: 'Zamknij' });
      expect(document.activeElement).toBe(confirm);

      fireEvent.click(confirm);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
    } finally {
      HTMLDialogElement.prototype.close = original;
    }
  });
});
