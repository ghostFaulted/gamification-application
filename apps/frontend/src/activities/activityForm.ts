import type {
  ActivityRewardType,
  CreateGroupActivityFromTemplateRequest,
  CreateGroupActivityRequest,
  GroupActivityDto,
  UpdateGroupActivityRequest,
} from '@gamification/shared';
import {
  MAX_ACTIVITY_DESCRIPTION_LENGTH,
  MAX_ACTIVITY_NAME_LENGTH,
  MAX_ACTIVITY_POINTS,
  MAX_BADGE_NAME_LENGTH,
} from '../api/activities';

/** "scratch" creates a new activity, "template" copies one of the lecturer's templates. */
export type ActivitySource = 'scratch' | 'template';

export interface ActivityFormValues {
  source: ActivitySource;
  templateId: string;
  name: string;
  description: string;
  rewardType: ActivityRewardType;
  /** Typed points; ',' or '.' is accepted as the decimal separator. */
  points: string;
  badgeName: string;
}

export type ActivityFormField =
  'templateId' | 'name' | 'description' | 'rewardType' | 'points' | 'badgeName';
export type ActivityFormErrors = Partial<Record<ActivityFormField, string>>;

export const EMPTY_ACTIVITY_FORM: ActivityFormValues = {
  source: 'scratch',
  templateId: '',
  name: '',
  description: '',
  rewardType: 'points',
  points: '',
  badgeName: '',
};

const pointsFormat = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
  useGrouping: false,
});

/** 10 → "10", 2.5 → "2,5". */
export function formatActivityPoints(value: number): string {
  return pointsFormat.format(value);
}

/** Form values for editing an existing activity. */
export function activityFormValues(activity: GroupActivityDto): ActivityFormValues {
  return {
    source: 'scratch',
    templateId: '',
    name: activity.name,
    description: activity.description ?? '',
    rewardType: activity.rewardType,
    points: activity.points === null ? '' : formatActivityPoints(activity.points),
    badgeName: activity.badgeName ?? '',
  };
}

export type PointsParseResult = { ok: true; value: number } | { ok: false; message: string };

/** Parses typed base points with the same rules as the backend: > 0, < 100 000 000, ≤ 2 decimals. */
export function parseActivityPoints(raw: string): PointsParseResult {
  const text = raw.trim().replace(/[\s\u00A0\u202F]/g, '');
  if (text === '') return { ok: false, message: 'Podaj liczbę punktów.' };
  if (!/^\d+(?:[.,]\d+)?$|^[.,]\d+$/.test(text)) {
    return { ok: false, message: 'Podaj dodatnią liczbę punktów, np. 5 lub 2,5.' };
  }
  const decimals = text.split(/[.,]/)[1] ?? '';
  if (decimals.length > 2) {
    return { ok: false, message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.' };
  }
  const value = Math.round(Number(text.replace(',', '.')) * 100) / 100;
  if (value <= 0) return { ok: false, message: 'Liczba punktów musi być większa od zera.' };
  if (value >= MAX_ACTIVITY_POINTS) {
    return {
      ok: false,
      message:
        'Liczba punktów musi być mniejsza niż ' + MAX_ACTIVITY_POINTS.toLocaleString('pl-PL') + '.',
    };
  }
  return { ok: true, value };
}

/** Client-side validation mirroring the backend limits. */
export function validateActivityForm(
  values: ActivityFormValues,
  mode: 'create' | 'edit',
): ActivityFormErrors {
  const errors: ActivityFormErrors = {};
  const fromTemplate = mode === 'create' && values.source === 'template';

  if (fromTemplate && !values.templateId) {
    errors.templateId = 'Wybierz szablon z listy.';
  }

  const name = values.name.trim();
  if (!fromTemplate && name === '') {
    errors.name = 'Podaj nazwę aktywności.';
  } else if (name.length > MAX_ACTIVITY_NAME_LENGTH) {
    errors.name = 'Nazwa może mieć maksymalnie ' + MAX_ACTIVITY_NAME_LENGTH + ' znaków.';
  }

  if (values.description.trim().length > MAX_ACTIVITY_DESCRIPTION_LENGTH) {
    errors.description =
      'Opis może mieć maksymalnie ' + MAX_ACTIVITY_DESCRIPTION_LENGTH + ' znaków.';
  }

  if (!fromTemplate) {
    if (values.rewardType === 'points') {
      const parsed = parseActivityPoints(values.points);
      if (!parsed.ok) errors.points = parsed.message;
    } else {
      const badgeName = values.badgeName.trim();
      if (badgeName === '') errors.badgeName = 'Podaj nazwę odznaki.';
      else if (badgeName.length > MAX_BADGE_NAME_LENGTH) {
        errors.badgeName =
          'Nazwa odznaki może mieć maksymalnie ' + MAX_BADGE_NAME_LENGTH + ' znaków.';
      }
    }
  }
  return errors;
}

function descriptionOrNull(description: string): string | null {
  const trimmed = description.trim();
  return trimmed === '' ? null : trimmed;
}

/** Body of POST /api/groups/:id/activities. Call only after validateActivityForm passed. */
export function toCreateActivityRequest(values: ActivityFormValues): CreateGroupActivityRequest {
  const base = { name: values.name.trim(), description: descriptionOrNull(values.description) };
  if (values.rewardType === 'points') {
    const parsed = parseActivityPoints(values.points);
    return { ...base, rewardType: 'points', points: parsed.ok ? parsed.value : 0 };
  }
  return { ...base, rewardType: 'badge', badgeName: values.badgeName.trim() };
}

/**
 * Body of POST /api/groups/:id/activities/from-template. An empty name or description is
 * omitted, so the new activity keeps the template's value.
 */
export function toCreateFromTemplateRequest(
  values: ActivityFormValues,
): CreateGroupActivityFromTemplateRequest {
  const body: CreateGroupActivityFromTemplateRequest = { templateId: values.templateId };
  const name = values.name.trim();
  const description = values.description.trim();
  if (name !== '') body.name = name;
  if (description !== '') body.description = description;
  return body;
}

/**
 * Body of PATCH /api/groups/:id/activities/:activityId with the fields that changed.
 * rewardType is sent only when it really changes, so an activity with awards (locked type)
 * can still be renamed or have its points or badge name edited.
 */
export function toUpdateActivityRequest(
  values: ActivityFormValues,
  activity: GroupActivityDto,
): UpdateGroupActivityRequest {
  const body: UpdateGroupActivityRequest = {};
  const name = values.name.trim();
  if (name !== activity.name) body.name = name;
  const description = descriptionOrNull(values.description);
  if (description !== activity.description) body.description = description;

  if (values.rewardType !== activity.rewardType) {
    body.rewardType = values.rewardType;
    if (values.rewardType === 'points') {
      const parsed = parseActivityPoints(values.points);
      body.points = parsed.ok ? parsed.value : 0;
    } else {
      body.badgeName = values.badgeName.trim();
    }
    return body;
  }

  if (values.rewardType === 'points') {
    const parsed = parseActivityPoints(values.points);
    if (parsed.ok && parsed.value !== activity.points) body.points = parsed.value;
  } else {
    const badgeName = values.badgeName.trim();
    if (badgeName !== activity.badgeName) body.badgeName = badgeName;
  }
  return body;
}

/** Reward shown in the list: "10 pkt" or "Odznaka: Aktywny student". */
export function activityRewardLabel(
  activity: Pick<GroupActivityDto, 'rewardType' | 'points' | 'badgeName'>,
): string {
  if (activity.rewardType === 'badge') return 'Odznaka: ' + (activity.badgeName ?? '');
  return formatActivityPoints(activity.points ?? 0) + ' pkt';
}

/** "1 nagroda", "3 nagrody", "5 nagród", "22 nagrody". */
export function awardCountLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (count === 1) return '1 nagroda';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return count + ' nagrody';
  return count + ' nagród';
}
