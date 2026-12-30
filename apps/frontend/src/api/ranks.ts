import {
  GROUP_RANK_DESCRIPTION_MAX_LENGTH,
  GROUP_RANK_NAME_MAX_LENGTH,
  type CreateGroupRankRequest,
  type GroupRankDto,
  type UpdateGroupRankRequest,
} from '@gamification/shared';
import { ApiError, apiFetch } from './client';

/** minPoints must be below this value; mirrors MAX_POINTS_AMOUNT_ABS in the backend. */
export const MAX_RANK_POINTS = 100_000_000;

function ranksPath(groupId: string): string {
  return `/api/groups/${encodeURIComponent(groupId)}/ranks`;
}

function rankPath(groupId: string, rankId: string): string {
  return `${ranksPath(groupId)}/${encodeURIComponent(rankId)}`;
}

/** Ranks of a group (GET /api/groups/:id/ranks); lecturer owner or admin. */
export function fetchGroupRanks(groupId: string, signal?: AbortSignal): Promise<GroupRankDto[]> {
  return apiFetch<GroupRankDto[]>(ranksPath(groupId), { signal });
}

/** POST /api/groups/:id/ranks; 409 when another rank in the group has the same minPoints. */
export function createGroupRank(
  groupId: string,
  body: CreateGroupRankRequest,
): Promise<GroupRankDto> {
  return apiFetch<GroupRankDto>(ranksPath(groupId), { method: 'POST', body });
}

/** PATCH /api/groups/:id/ranks/:rankId; 409 as in createGroupRank, 400 for an empty body. */
export function updateGroupRank(
  groupId: string,
  rankId: string,
  body: UpdateGroupRankRequest,
): Promise<GroupRankDto> {
  return apiFetch<GroupRankDto>(rankPath(groupId, rankId), { method: 'PATCH', body });
}

/**
 * DELETE /api/groups/:id/ranks/:rankId. The backend answers 404 both for a missing rank and for
 * a missing group, so after a 404 the group's rank list decides: when it loads without the rank,
 * the rank was already gone and the current list is returned; when it cannot be loaded, its own
 * error (404 = the group is gone) is thrown. Returns null after a normal delete (204).
 */
export async function deleteGroupRank(
  groupId: string,
  rankId: string,
): Promise<GroupRankDto[] | null> {
  try {
    await apiFetch<void>(rankPath(groupId, rankId), { method: 'DELETE' });
    return null;
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }
  const ranks = await fetchGroupRanks(groupId);
  if (ranks.some((rank) => rank.id === rankId)) {
    throw new Error('Rank still exists after its DELETE answered 404');
  }
  return ranks;
}

export type RankField = 'name' | 'minPoints' | 'didacticDescription';

/** A failed save: "field" is set when the message belongs next to one form field. */
export interface RankSaveError {
  field: RankField | null;
  message: string;
}

/** Polish message for a failed POST/PATCH of a rank. */
export function rankSaveError(error: unknown): RankSaveError {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return { field: null, message: error.message };
    if (error.status === 409) {
      return {
        field: 'minPoints',
        message: 'Inna ranga w tej grupie ma już taki próg punktowy. Podaj inną wartość.',
      };
    }
    if (error.status === 403) {
      return { field: null, message: 'Nie masz uprawnień do zarządzania rangami w tej grupie.' };
    }
    if (error.status === 404) {
      return {
        field: null,
        message: 'Ranga lub grupa nie istnieje albo została usunięta. Odśwież stronę.',
      };
    }
    if (error.status === 400) return badRequestError(error.message);
  }
  return { field: null, message: 'Nie udało się zapisać rangi. Spróbuj ponownie.' };
}

// Backend validation messages start with the field name, e.g. "minPoints must be a finite number".
function badRequestError(message: string): RankSaveError {
  if (message.startsWith('minPoints ')) {
    return {
      field: 'minPoints',
      message: 'Podaj liczbę punktów od 0, z maksymalnie 2 miejscami po przecinku.',
    };
  }
  if (message.startsWith('didacticDescription ')) {
    return {
      field: 'didacticDescription',
      message: `Opis może mieć maksymalnie ${GROUP_RANK_DESCRIPTION_MAX_LENGTH} znaków.`,
    };
  }
  if (message.startsWith('name ')) {
    return {
      field: 'name',
      message: `Podaj nazwę rangi (maksymalnie ${GROUP_RANK_NAME_MAX_LENGTH} znaków).`,
    };
  }
  return { field: null, message: 'Sprawdź poprawność danych w formularzu.' };
}

/** Polish message for a failed DELETE of a rank. */
export function deleteRankErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Nie masz uprawnień do usuwania rang w tej grupie.';
    if (error.status === 404) return 'Grupa nie istnieje lub została usunięta.';
  }
  return 'Nie udało się usunąć rangi. Spróbuj ponownie.';
}

/** Polish message for a failed GET of group ranks. */
export function ranksLoadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Nie masz dostępu do rang tej grupy.';
    if (error.status === 404) return 'Grupa nie istnieje lub została usunięta.';
  }
  return 'Nie udało się pobrać listy rang. Spróbuj ponownie.';
}
