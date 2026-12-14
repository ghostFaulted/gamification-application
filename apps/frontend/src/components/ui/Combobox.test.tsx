// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Combobox } from './Combobox';

interface Item {
  id: string;
  name: string;
}

const items: Item[] = [
  { id: 'a', name: 'Algorytmy' },
  { id: 'b', name: 'Bazy danych' },
  { id: 'c', name: 'Systemy operacyjne – Łódź' },
];

function Harness({
  onChange = vi.fn(),
  disabled = false,
  initial = null,
}: {
  onChange?: (item: Item | null) => void;
  disabled?: boolean;
  initial?: Item | null;
}) {
  const [value, setValue] = useState<Item | null>(initial);
  return (
    <Combobox
      id="subject"
      label="Przedmiot"
      items={items}
      value={value}
      onChange={(item) => {
        setValue(item);
        onChange(item);
      }}
      getKey={(item) => item.id}
      getLabel={(item) => item.name}
      emptyText="Brak pasujących przedmiotów"
      hint="Szukaj po nazwie"
      disabled={disabled}
    />
  );
}

function input(): HTMLInputElement {
  return screen.getByRole('combobox', { name: 'Przedmiot' });
}

afterEach(() => {
  cleanup();
});

describe('Combobox', () => {
  it('is labelled and wired to its listbox', () => {
    render(<Harness />);
    const field = input();
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.getAttribute('aria-controls')).toBe('subject-listbox');
    expect(field.getAttribute('aria-describedby')).toBe('subject-hint');
    expect(screen.getByRole('listbox', { hidden: true }).id).toBe('subject-listbox');
  });

  it('filters ignoring case and Polish diacritics, with an empty state', () => {
    render(<Harness />);
    fireEvent.change(input(), { target: { value: 'lodz' } });
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Systemy operacyjne – Łódź',
    ]);

    fireEvent.change(input(), { target: { value: 'xyz' } });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Brak pasujących przedmiotów')).toBeTruthy();
  });

  it('moves with the arrow keys, selects with Enter and closes', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const field = input();

    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(field.getAttribute('aria-activedescendant')).toBe(options[0].id);
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field.getAttribute('aria-activedescendant')).toBe(options[1].id);
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    expect(field.getAttribute('aria-activedescendant')).toBe(options[2].id);

    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith(items[2]);
    expect(field.value).toBe('Systemy operacyjne – Łódź');
    expect(field.getAttribute('aria-expanded')).toBe('false');
    expect(field.getAttribute('aria-activedescendant')).toBeNull();
  });

  it('keeps Enter that selects an option from reaching a surrounding dialog', () => {
    const onParentKeyDown = vi.fn();
    render(
      <div onKeyDown={onParentKeyDown}>
        <Harness />
      </div>,
    );
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    onParentKeyDown.mockClear();
    expect(fireEvent.keyDown(input(), { key: 'Enter' })).toBe(false);
    expect(input().value).toBe('Algorytmy');
    expect(onParentKeyDown).not.toHaveBeenCalled();

    // With the list closed, Enter still reaches the parent (e.g. to confirm a dialog).
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onParentKeyDown).toHaveBeenCalledTimes(1);
  });

  it('closes on Escape and selects with a click', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);

    fireEvent.change(input(), { target: { value: 'baz' } });
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input().value).toBe('');

    fireEvent.click(input());
    fireEvent.click(screen.getByRole('option', { name: 'Bazy danych' }));
    expect(onChange).toHaveBeenLastCalledWith(items[1]);
    expect(input().value).toBe('Bazy danych');
  });

  it('clears the selection, also when the user types over it', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} initial={items[0]} />);
    expect(input().value).toBe('Algorytmy');

    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść wybór' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(input().value).toBe('');

    fireEvent.click(input());
    fireEvent.click(screen.getByRole('option', { name: 'Algorytmy' }));
    fireEvent.change(input(), { target: { value: 'Alg' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
    // Leaving the field drops the unselected text.
    fireEvent.blur(input());
    expect(input().value).toBe('');
  });

  it('cannot be opened when disabled', () => {
    render(<Harness disabled initial={items[0]} />);
    expect(input().disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Wyczyść wybór' })).toBeNull();
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Combobox active option scrolling', () => {
  const original = Element.prototype.scrollIntoView;

  afterEach(() => {
    if (original) Element.prototype.scrollIntoView = original;
    else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it('scrolls the newly active option into view, also when ArrowUp opens the list on the last one', () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(<Harness />);
    input().focus();

    fireEvent.keyDown(input(), { key: 'ArrowUp' });

    const options = screen.getAllByRole('option');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrollIntoView.mock.instances.at(-1)).toBe(options[options.length - 1]);
    expect(document.activeElement).toBe(input());

    scrollIntoView.mockClear();
    fireEvent.keyDown(input(), { key: 'ArrowDown' });
    expect(scrollIntoView.mock.instances.at(-1)).toBe(options[0]);
    expect(document.activeElement).toBe(input());
  });

  it('works when scrollIntoView is not implemented (jsdom)', () => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    render(<Harness />);

    expect(() => fireEvent.keyDown(input(), { key: 'ArrowDown' })).not.toThrow();
    expect(input().getAttribute('aria-expanded')).toBe('true');
  });
});
