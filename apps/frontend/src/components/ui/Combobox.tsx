import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isComposingKey } from '../../keyboard';
import { normalizeSearchText } from '../../text';
import { ChevronDownIcon, CloseIcon } from './icons';
import './Input.css';
import './Combobox.css';

export interface ComboboxProps<T> {
  id: string;
  label: string;
  items: readonly T[];
  /** Selected item, or null. */
  value: T | null;
  onChange: (item: T | null) => void;
  getKey: (item: T) => string;
  /** Text shown in the input for the selected item (and searched by default). */
  getLabel: (item: T) => string;
  /** Content of one option; defaults to getLabel. */
  renderOption?: (item: T) => ReactNode;
  /** Whether an item matches the typed query; defaults to a diacritic-insensitive label search. */
  filter?: (item: T, query: string) => boolean;
  placeholder?: string;
  /** Shown in the open list when nothing matches. */
  emptyText?: string;
  hint?: ReactNode;
  error?: string;
  disabled?: boolean;
  required?: boolean;
}

function defaultFilter(label: string, query: string): boolean {
  return normalizeSearchText(label).includes(normalizeSearchText(query));
}

/**
 * Searchable single-select (WAI-ARIA combobox with a listbox popup). Typing filters the list,
 * ArrowUp/ArrowDown move, Enter selects, Escape closes the list (a second Escape clears the
 * typed text). Focus stays in the input; the highlighted option is aria-activedescendant.
 */
export function Combobox<T>({
  id,
  label,
  items,
  value,
  onChange,
  getKey,
  getLabel,
  renderOption,
  filter,
  placeholder,
  emptyText = 'Brak wyników',
  hint,
  error,
  disabled = false,
  required = false,
}: ComboboxProps<T>) {
  const listboxId = `${id}-listbox`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const optionPrefix = `${useId()}-option`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // Typed text while searching; null shows the selected item's label.
  const [query, setQuery] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const text = query ?? (value ? getLabel(value) : '');
  const matches =
    query === null || !query.trim()
      ? items
      : items.filter((item) =>
          filter ? filter(item, query) : defaultFilter(getLabel(item), query),
        );
  const active = open && activeIndex >= 0 && activeIndex < matches.length ? activeIndex : -1;

  function openList(index?: number) {
    if (disabled) return;
    setOpen(true);
    const selectedIndex = value ? matches.findIndex((item) => getKey(item) === getKey(value)) : -1;
    setActiveIndex(index ?? (selectedIndex >= 0 ? selectedIndex : matches.length > 0 ? 0 : -1));
  }

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function select(item: T) {
    onChange(item);
    setQuery(null);
    close();
  }

  function clear() {
    onChange(null);
    setQuery(null);
    close();
    inputRef.current?.focus();
  }

  function onInputChange(next: string) {
    setQuery(next);
    if (value) onChange(null);
    setOpen(true);
    setActiveIndex(next.trim() ? 0 : -1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (isComposingKey(event)) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) openList();
        else if (matches.length > 0) setActiveIndex((active + 1) % matches.length);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!open) openList(matches.length - 1);
        else if (matches.length > 0) {
          setActiveIndex(active <= 0 ? matches.length - 1 : active - 1);
        }
        break;
      case 'Enter':
        if (open && active >= 0) {
          // Selecting an option must not submit the surrounding form. preventDefault() alone is
          // not enough inside a Dialog, whose Enter handler confirms without checking it, so
          // the event also stays in the combobox (like Escape).
          event.preventDefault();
          event.stopPropagation();
          select(matches[active]);
        }
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (query) {
          event.preventDefault();
          setQuery(null);
        }
        break;
      case 'Tab':
        close();
        break;
    }
  }

  function onBlur() {
    close();
    // Leaving with unselected text drops it, so the field shows what is really selected.
    setQuery(null);
  }

  // Keep the active option visible in the scrollable listbox (also when ArrowUp opens the list
  // on its last option). Focus stays in the input; jsdom has no scrollIntoView.
  useEffect(() => {
    if (active < 0) return;
    const option = document.getElementById(`${optionPrefix}-${active}`);
    if (typeof option?.scrollIntoView === 'function') {
      option.scrollIntoView({ block: 'nearest' });
    }
  }, [active, optionPrefix]);

  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className="ui-input ui-combobox">
      <label className="ui-input__label" htmlFor={id}>
        {label}
      </label>
      <div className="ui-combobox__anchor">
        <div className={`ui-input__field${error ? ' ui-input__field--error' : ''}`}>
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            className="ui-input__control"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-activedescendant={active >= 0 ? `${optionPrefix}-${active}` : undefined}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            aria-required={required || undefined}
            placeholder={placeholder}
            value={text}
            disabled={disabled}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={onKeyDown}
            onClick={() => (open ? close() : openList())}
            onBlur={onBlur}
          />
          {value && !disabled && (
            <button
              type="button"
              className="ui-combobox__button"
              aria-label="Wyczyść wybór"
              onMouseDown={(event) => event.preventDefault()}
              onClick={clear}
            >
              <CloseIcon width={16} height={16} />
            </button>
          )}
          <button
            type="button"
            className="ui-combobox__button"
            tabIndex={-1}
            aria-label={open ? 'Zamknij listę' : 'Pokaż listę'}
            disabled={disabled}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              inputRef.current?.focus();
              if (open) close();
              else openList();
            }}
          >
            <ChevronDownIcon
              className={`ui-combobox__chevron${open ? ' ui-combobox__chevron--open' : ''}`}
            />
          </button>
        </div>
        <ul
          id={listboxId}
          role="listbox"
          aria-label={label}
          className="ui-combobox__listbox"
          hidden={!open}
        >
          {matches.map((item, index) => {
            const selected = value !== null && getKey(item) === getKey(value);
            return (
              <li
                key={getKey(item)}
                id={`${optionPrefix}-${index}`}
                role="option"
                aria-selected={selected}
                className={[
                  'ui-combobox__option',
                  index === active && 'ui-combobox__option--active',
                  selected && 'ui-combobox__option--selected',
                ]
                  .filter(Boolean)
                  .join(' ')}
                // mousedown would blur the input (and close the list) before the click.
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => select(item)}
              >
                {renderOption ? renderOption(item) : getLabel(item)}
              </li>
            );
          })}
          {matches.length === 0 && (
            <li className="ui-combobox__empty" role="presentation">
              {emptyText}
            </li>
          )}
        </ul>
      </div>
      {error ? (
        <span id={errorId} className="ui-input__message ui-input__message--error">
          {error}
        </span>
      ) : (
        hint && (
          <span id={hintId} className="ui-input__message">
            {hint}
          </span>
        )
      )}
    </div>
  );
}
