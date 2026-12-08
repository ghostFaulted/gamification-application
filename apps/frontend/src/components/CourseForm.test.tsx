// @vitest-environment jsdom
import type { CourseDto } from '@gamification/shared';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jsonResponse, mockApi } from '../test/api';
import { polyfillDialog } from '../test/dialog';
import { CourseForm } from './CourseForm';

const po: CourseDto = {
  id: 'c1',
  name: 'Programowanie obiektowe',
  code: 'PO',
  academicYear: '2026/27',
  semester: 'winter',
  degreeLevel: 'bachelor',
  studyForm: 'full_time',
  description: 'Wykład i laboratoria',
  createdBy: 'u1',
  groupCount: 2,
  createdAt: '2026-11-18T10:00:00.000Z',
  updatedAt: '2026-11-18T10:00:00.000Z',
};

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label);
}

beforeAll(() => {
  polyfillDialog();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('CourseForm', () => {
  it('validates the fields before sending anything', async () => {
    const fetchMock = mockApi({});
    render(<CourseForm courses={[]} onCancel={vi.fn()} onSaved={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Nowy przedmiot' })).toBeTruthy();
    fireEvent.change(field('Rok akademicki'), { target: { value: '2026/28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj przedmiot' }));

    expect(await screen.findByText('Podaj nazwę przedmiotu.')).toBeTruthy();
    expect(
      screen.getByText('Rok akademicki musi obejmować dwa kolejne lata, np. 2026/27.'),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a course and passes the saved course to onSaved', async () => {
    const created = { ...po, id: 'c9', name: 'Sieci komputerowe', code: 'SK', groupCount: 0 };
    const fetchMock = mockApi({ 'POST /api/courses': [() => jsonResponse(201, created)] });
    const onSaved = vi.fn();
    render(<CourseForm courses={[po]} onCancel={vi.fn()} onSaved={onSaved} />);

    fireEvent.change(field('Nazwa przedmiotu'), { target: { value: ' Sieci komputerowe ' } });
    fireEvent.change(field('Kod (opcjonalnie)'), { target: { value: 'SK' } });
    fireEvent.change(field('Rok akademicki'), { target: { value: '2026/27' } });
    fireEvent.change(field('Semestr'), { target: { value: 'summer' } });
    fireEvent.change(field('Stopień studiów'), { target: { value: 'engineer' } });
    fireEvent.change(field('Forma studiów'), { target: { value: 'part_time' } });
    // Enter in a text field submits, like in a regular form.
    fireEvent.keyDown(field('Kod (opcjonalnie)'), { key: 'Enter' });

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(created));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      name: 'Sieci komputerowe',
      code: 'SK',
      academicYear: '2026/27',
      semester: 'summer',
      degreeLevel: 'engineer',
      studyForm: 'part_time',
      description: null,
    });
  });

  it('warns about a repeated code without blocking, and shows a 409 at the code field', async () => {
    mockApi({
      'POST /api/courses': [
        () =>
          jsonResponse(409, { statusCode: 409, message: 'A course with this code already exists' }),
      ],
    });
    const onSaved = vi.fn();
    render(<CourseForm courses={[po]} onCancel={vi.fn()} onSaved={onSaved} />);

    fireEvent.change(field('Nazwa przedmiotu'), { target: { value: 'Programowanie obiektowe' } });
    fireEvent.change(field('Kod (opcjonalnie)'), { target: { value: 'po' } });
    expect(screen.getByTestId('course-duplicate').textContent).toContain(
      'Kod „po” ma już Programowanie obiektowe (PO), 2026/27',
    );

    const submit = screen.getByRole('button', { name: 'Dodaj przedmiot' });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);

    expect(await screen.findByText('Przedmiot o tym kodzie już istnieje.')).toBeTruthy();
    expect(field('Kod (opcjonalnie)').getAttribute('aria-invalid')).toBe('true');
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('edits a course with PATCH and does not flag its own code as a duplicate', async () => {
    const fetchMock = mockApi({
      'PATCH /api/courses/c1': [() => jsonResponse(200, { ...po, name: 'PO (nowa nazwa)' })],
    });
    const onSaved = vi.fn();
    render(<CourseForm course={po} courses={[po]} onCancel={vi.fn()} onSaved={onSaved} />);

    expect(screen.getByRole('heading', { name: 'Edycja przedmiotu' })).toBeTruthy();
    expect(field('Nazwa przedmiotu').value).toBe('Programowanie obiektowe');
    expect(field('Opis (opcjonalnie)').value).toBe('Wykład i laboratoria');
    expect(screen.queryByTestId('course-duplicate')).toBeNull();

    fireEvent.change(field('Nazwa przedmiotu'), { target: { value: 'PO (nowa nazwa)' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zapisz zmiany' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][0]).toBe('/api/courses/c1');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      name: 'PO (nowa nazwa)',
      code: 'PO',
    });
  });

  it('shows a general error for a failed save and lets the user cancel', async () => {
    mockApi({ 'POST /api/courses': [() => jsonResponse(500, { message: 'Internal' })] });
    const onCancel = vi.fn();
    render(<CourseForm courses={[]} onCancel={onCancel} onSaved={vi.fn()} />);

    fireEvent.change(field('Nazwa przedmiotu'), { target: { value: 'Bazy danych' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj przedmiot' }));
    expect(
      await screen.findByText('Nie udało się zapisać przedmiotu. Spróbuj ponownie.'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
