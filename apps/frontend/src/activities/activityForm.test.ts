// @vitest-environment jsdom
import type { GroupActivityDto } from '@gamification/shared';
import { describe, expect, it } from 'vitest';
import {
  activityFormValues,
  activityRewardLabel,
  awardCountLabel,
  parseActivityPoints,
  toCreateActivityRequest,
  toCreateFromTemplateRequest,
  toUpdateActivityRequest,
  validateActivityForm,
  EMPTY_ACTIVITY_FORM,
} from './activityForm';

const activity: GroupActivityDto = {
  id: 'a1',
  groupId: 'g1',
  name: 'Kolokwium 1',
  description: null,
  rewardType: 'points',
  points: 2.5,
  badgeName: null,
  awardCount: 1,
  createdAt: '',
  updatedAt: '',
};

describe('parseActivityPoints', () => {
  it('accepts a comma or a dot and rejects invalid values', () => {
    expect(parseActivityPoints('2,5')).toEqual({ ok: true, value: 2.5 });
    expect(parseActivityPoints(' 10 ')).toEqual({ ok: true, value: 10 });
    expect(parseActivityPoints('')).toMatchObject({ ok: false });
    expect(parseActivityPoints('0')).toMatchObject({ ok: false });
    expect(parseActivityPoints('-3')).toMatchObject({ ok: false });
    expect(parseActivityPoints('abc')).toMatchObject({ ok: false });
    expect(parseActivityPoints('1,234')).toMatchObject({
      ok: false,
      message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.',
    });
    expect(parseActivityPoints('100000000')).toMatchObject({ ok: false });
  });

  it('accepts the backend boundaries and rejects values just outside them', () => {
    expect(parseActivityPoints('0,01')).toEqual({ ok: true, value: 0.01 });
    expect(parseActivityPoints('99999999,99')).toEqual({ ok: true, value: 99999999.99 });
    expect(parseActivityPoints(',5')).toEqual({ ok: true, value: 0.5 });
    expect(parseActivityPoints('1 000')).toEqual({ ok: true, value: 1000 });
    expect(parseActivityPoints('0,00')).toEqual({
      ok: false,
      message: 'Liczba punktów musi być większa od zera.',
    });
    expect(parseActivityPoints('100000000')).toEqual({
      ok: false,
      // pl-PL groups digits with a non-breaking space.
      message: expect.stringMatching(/^Liczba punktów musi być mniejsza niż 100\s000\s000\.$/),
    });
    for (const raw of ['1e3', '1,2,3', '+5', '5,']) {
      expect(parseActivityPoints(raw)).toEqual({
        ok: false,
        message: 'Podaj dodatnią liczbę punktów, np. 5 lub 2,5.',
      });
    }
  });
});

describe('validateActivityForm', () => {
  it('requires a name and points from scratch, but only a template for templates', () => {
    expect(validateActivityForm(EMPTY_ACTIVITY_FORM, 'create')).toEqual({
      name: 'Podaj nazwę aktywności.',
      points: 'Podaj liczbę punktów.',
    });
    expect(validateActivityForm({ ...EMPTY_ACTIVITY_FORM, source: 'template' }, 'create')).toEqual({
      templateId: 'Wybierz szablon z listy.',
    });
    expect(
      validateActivityForm(
        { ...EMPTY_ACTIVITY_FORM, rewardType: 'badge', name: 'A', badgeName: ' ' },
        'create',
      ),
    ).toEqual({ badgeName: 'Podaj nazwę odznaki.' });
  });

  it('enforces the name, description and badge name length limits after trimming', () => {
    const valid = { ...EMPTY_ACTIVITY_FORM, name: 'A', points: '5' };
    expect(validateActivityForm({ ...valid, name: ' ' + 'a'.repeat(160) + ' ' }, 'create')).toEqual(
      {},
    );
    expect(validateActivityForm({ ...valid, name: 'a'.repeat(161) }, 'create')).toEqual({
      name: 'Nazwa może mieć maksymalnie 160 znaków.',
    });
    expect(validateActivityForm({ ...valid, description: 'a'.repeat(2001) }, 'edit')).toEqual({
      description: 'Opis może mieć maksymalnie 2000 znaków.',
    });
    const badge = { ...valid, rewardType: 'badge' as const, points: '' };
    expect(validateActivityForm({ ...badge, badgeName: 'a'.repeat(120) }, 'create')).toEqual({});
    expect(validateActivityForm({ ...badge, badgeName: 'a'.repeat(121) }, 'create')).toEqual({
      badgeName: 'Nazwa odznaki może mieć maksymalnie 120 znaków.',
    });
  });

  it('ignores reward fields from a template, but still limits the optional name', () => {
    const fromTemplate = {
      ...EMPTY_ACTIVITY_FORM,
      source: 'template' as const,
      templateId: 't1',
      points: 'abc',
    };
    expect(validateActivityForm(fromTemplate, 'create')).toEqual({});
    expect(validateActivityForm({ ...fromTemplate, name: 'a'.repeat(161) }, 'create')).toEqual({
      name: 'Nazwa może mieć maksymalnie 160 znaków.',
    });
    // Editing never uses a template, even when the source value is left over.
    expect(validateActivityForm(fromTemplate, 'edit')).toEqual({
      name: 'Podaj nazwę aktywności.',
      points: 'Podaj dodatnią liczbę punktów, np. 5 lub 2,5.',
    });
  });
});

describe('request bodies', () => {
  it('builds create bodies', () => {
    expect(toCreateActivityRequest({ ...EMPTY_ACTIVITY_FORM, name: ' K ', points: '3,5' })).toEqual(
      { name: 'K', description: null, rewardType: 'points', points: 3.5 },
    );
    expect(
      toCreateFromTemplateRequest({
        ...EMPTY_ACTIVITY_FORM,
        source: 'template',
        templateId: 't1',
      }),
    ).toEqual({ templateId: 't1' });
    expect(
      toCreateFromTemplateRequest({
        ...EMPTY_ACTIVITY_FORM,
        source: 'template',
        templateId: 't1',
        name: '  Projekt B ',
        description: ' Opis ',
      }),
    ).toEqual({ templateId: 't1', name: 'Projekt B', description: 'Opis' });
    expect(
      toCreateActivityRequest({
        ...EMPTY_ACTIVITY_FORM,
        name: 'Odznaka',
        description: '   ',
        rewardType: 'badge',
        points: '5',
        badgeName: ' Pionier ',
      }),
    ).toEqual({ name: 'Odznaka', description: null, rewardType: 'badge', badgeName: 'Pionier' });
  });

  it('sends points or the badge name only when they change, and switches to points', () => {
    const values = activityFormValues(activity);
    expect(toUpdateActivityRequest({ ...values, points: '2.50' }, activity)).toEqual({});
    expect(toUpdateActivityRequest({ ...values, points: '3' }, activity)).toEqual({ points: 3 });
    expect(toUpdateActivityRequest({ ...values, description: '  ' }, activity)).toEqual({});

    const badgeActivity: GroupActivityDto = {
      ...activity,
      rewardType: 'badge',
      points: null,
      badgeName: 'Pilny',
    };
    const badgeValues = activityFormValues(badgeActivity);
    expect(badgeValues.points).toBe('');
    expect(
      toUpdateActivityRequest({ ...badgeValues, badgeName: ' Pilny ' }, badgeActivity),
    ).toEqual({});
    expect(
      toUpdateActivityRequest({ ...badgeValues, badgeName: 'Wzorowy' }, badgeActivity),
    ).toEqual({ badgeName: 'Wzorowy' });
    expect(
      toUpdateActivityRequest(
        { ...badgeValues, rewardType: 'points', points: '4,5' },
        badgeActivity,
      ),
    ).toEqual({ rewardType: 'points', points: 4.5 });
  });

  it('sends only changed fields and rewardType only when it changes', () => {
    const values = activityFormValues(activity);
    expect(values.points).toBe('2,5');
    expect(toUpdateActivityRequest(values, activity)).toEqual({});
    expect(toUpdateActivityRequest({ ...values, description: 'Opis' }, activity)).toEqual({
      description: 'Opis',
    });
    expect(
      toUpdateActivityRequest({ ...values, rewardType: 'badge', badgeName: 'Pilny' }, activity),
    ).toEqual({ rewardType: 'badge', badgeName: 'Pilny' });
  });
});

describe('labels', () => {
  it('formats rewards and award counts in Polish', () => {
    expect(activityRewardLabel(activity)).toBe('2,5 pkt');
    expect(activityRewardLabel({ rewardType: 'badge', points: null, badgeName: 'X' })).toBe(
      'Odznaka: X',
    );
    expect([1, 2, 5, 12, 22, 25].map(awardCountLabel)).toEqual([
      '1 nagroda',
      '2 nagrody',
      '5 nagród',
      '12 nagród',
      '22 nagrody',
      '25 nagród',
    ]);
  });
});
