import {
  GROUP_RANK_DESCRIPTION_MAX_LENGTH,
  GROUP_RANK_NAME_MAX_LENGTH,
  type CreateGroupRankRequest,
  type GroupRankDto,
  type UpdateGroupRankRequest,
} from '@gamification/shared';
import { formatActivityPoints, type PointsParseResult } from '../activities/activityForm';
import { MAX_RANK_POINTS, type RankField } from '../api/ranks';

export interface RankFormValues {
  name: string;
  /** Typed threshold; ',' or '.' is accepted as the decimal separator. */
  minPoints: string;
  didacticDescription: string;
}

export type RankFormErrors = Partial<Record<RankField, string>>;

export const EMPTY_RANK_FORM: RankFormValues = { name: '', minPoints: '', didacticDescription: '' };

/** Form values for editing an existing rank. */
export function rankFormValues(rank: GroupRankDto): RankFormValues {
  return {
    name: rank.name,
    minPoints: formatActivityPoints(rank.minPoints),
    didacticDescription: rank.didacticDescription ?? '',
  };
}

/** Parses a typed threshold with the backend rules: >= 0, < 100 000 000, at most 2 decimals. */
export function parseMinPoints(raw: string): PointsParseResult {
  const text = raw.replace(/\s/g, '');
  if (text === '') return { ok: false, message: 'Podaj próg punktowy.' };
  if (!/^-?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) {
    return { ok: false, message: 'Podaj liczbę punktów, np. 50 lub 12,5.' };
  }
  if (text.startsWith('-')) {
    return { ok: false, message: 'Próg punktowy nie może być ujemny.' };
  }
  if ((text.split(/[.,]/)[1] ?? '').length > 2) {
    return { ok: false, message: 'Próg punktowy może mieć maksymalnie 2 miejsca po przecinku.' };
  }
  const value = Number(text.replace(',', '.'));
  if (value >= MAX_RANK_POINTS) {
    return {
      ok: false,
      message: `Próg punktowy musi być mniejszy niż ${MAX_RANK_POINTS.toLocaleString('pl-PL')}.`,
    };
  }
  return { ok: true, value };
}

export type RankFormResult =
  { ok: true; body: Required<CreateGroupRankRequest> } | { ok: false; errors: RankFormErrors };

/** Validates the form like the backend does and returns the trimmed POST body. */
export function parseRankForm(values: RankFormValues): RankFormResult {
  const errors: RankFormErrors = {};
  const name = values.name.trim();
  if (name === '') {
    errors.name = 'Podaj nazwę rangi.';
  } else if (name.length > GROUP_RANK_NAME_MAX_LENGTH) {
    errors.name = `Nazwa może mieć maksymalnie ${GROUP_RANK_NAME_MAX_LENGTH} znaków.`;
  }

  const description = values.didacticDescription.trim();
  if (description.length > GROUP_RANK_DESCRIPTION_MAX_LENGTH) {
    errors.didacticDescription = `Opis może mieć maksymalnie ${GROUP_RANK_DESCRIPTION_MAX_LENGTH} znaków.`;
  }

  const points = parseMinPoints(values.minPoints);
  if (!points.ok) errors.minPoints = points.message;

  if (!points.ok || Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    body: { name, minPoints: points.value, didacticDescription: description || null },
  };
}

/** PATCH body with only the fields that changed; empty when nothing did. */
export function changedRankFields(
  body: Required<CreateGroupRankRequest>,
  rank: GroupRankDto,
): UpdateGroupRankRequest {
  const changes: UpdateGroupRankRequest = {};
  if (body.name !== rank.name) changes.name = body.name;
  if (body.minPoints !== rank.minPoints) changes.minPoints = body.minPoints;
  if (body.didacticDescription !== rank.didacticDescription) {
    changes.didacticDescription = body.didacticDescription;
  }
  return changes;
}

/** Copy of the list ordered by minPoints ascending. */
export function sortRanks(ranks: readonly GroupRankDto[]): GroupRankDto[] {
  return [...ranks].sort((a, b) => a.minPoints - b.minPoints);
}
