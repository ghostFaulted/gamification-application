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
