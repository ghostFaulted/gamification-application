import type {
  ActivityImportMappingFields,
  ActivityImportReport,
  ActivityAwardDto,
  BulkActivityAwardReport,
  BulkActivityAwardRequest,
  UpdateActivityAwardRequest,
  ActivityTemplateDto,
  CreateActivityTemplateRequest,
  CreateGroupActivityFromTemplateRequest,
  CreateGroupActivityRequest,
  GroupActivityDto,
  UpdateActivityTemplateRequest,
  UpdateGroupActivityRequest,
} from '@gamification/shared';
import { ApiError, apiFetch, userFacingApiError } from './client';

// Mirrors the backend limits in apps/backend/src/groups/activities.validation.ts and
// groups.validation.ts, so forms (SCRUM-144) can validate before sending a request.
export const MAX_ACTIVITY_NAME_LENGTH = 160;
export const MAX_BADGE_NAME_LENGTH = 120;
export const MAX_ACTIVITY_DESCRIPTION_LENGTH = 2000;
/** points must be greater than 0 and below this value, with at most 2 decimal places. */
export const MAX_ACTIVITY_POINTS = 100_000_000;

function groupActivitiesPath(groupId: string): string {
  return `/api/groups/${encodeURIComponent(groupId)}/activities`;
}

/** Activities of a group (GET /api/groups/:id/activities), oldest first; lecturer owner or admin. */
export function fetchGroupActivities(
  groupId: string,
  signal?: AbortSignal,
): Promise<GroupActivityDto[]> {
  return apiFetch<GroupActivityDto[]>(groupActivitiesPath(groupId), { signal });
}

/** POST /api/groups/:id/activities; 201 with the created activity. */
export function createGroupActivity(
  groupId: string,
  body: CreateGroupActivityRequest,
): Promise<GroupActivityDto> {
  return apiFetch<GroupActivityDto>(groupActivitiesPath(groupId), { method: 'POST', body });
}

/**
 * POST /api/groups/:id/activities/from-template; 201 with an independent copy of the template.
 * 404 when the template is missing, 403 when it belongs to another lecturer.
 */
export function createGroupActivityFromTemplate(
  groupId: string,
  body: CreateGroupActivityFromTemplateRequest,
): Promise<GroupActivityDto> {
  return apiFetch<GroupActivityDto>(`${groupActivitiesPath(groupId)}/from-template`, {
    method: 'POST',
    body,
  });
}

/**
 * PATCH /api/groups/:id/activities/:activityId; 404 for a missing activity,
 * 409 when rewardType changes and the activity already has awards.
 */
export function updateGroupActivity(
  groupId: string,
  activityId: string,
  body: UpdateGroupActivityRequest,
): Promise<GroupActivityDto> {
  return apiFetch<GroupActivityDto>(
    `${groupActivitiesPath(groupId)}/${encodeURIComponent(activityId)}`,
    { method: 'PATCH', body },
  );
}

/** DELETE /api/groups/:id/activities/:activityId; 204 on success, 404 if missing. */
export function deleteGroupActivity(groupId: string, activityId: string): Promise<void> {
  return apiFetch(`${groupActivitiesPath(groupId)}/${encodeURIComponent(activityId)}`, {
    method: 'DELETE',
  });
}

/** Templates visible to the signed-in user (GET /api/activity-templates): own ones, or all for an admin. */
export function fetchActivityTemplates(signal?: AbortSignal): Promise<ActivityTemplateDto[]> {
  return apiFetch<ActivityTemplateDto[]>('/api/activity-templates', { signal });
}

/** POST /api/activity-templates; 201 with the created template, owned by the signed-in user. */
export function createActivityTemplate(
  body: CreateActivityTemplateRequest,
): Promise<ActivityTemplateDto> {
  return apiFetch<ActivityTemplateDto>('/api/activity-templates', { method: 'POST', body });
}

/** PATCH /api/activity-templates/:id; 404 if missing, 403 for another lecturer's template. */
export function updateActivityTemplate(
  templateId: string,
  body: UpdateActivityTemplateRequest,
): Promise<ActivityTemplateDto> {
  return apiFetch<ActivityTemplateDto>(
    `/api/activity-templates/${encodeURIComponent(templateId)}`,
    {
      method: 'PATCH',
      body,
    },
  );
}

/** DELETE /api/activity-templates/:id; 204 on success. Activities created from it stay unchanged. */
export function deleteActivityTemplate(templateId: string): Promise<void> {
  return apiFetch(`/api/activity-templates/${encodeURIComponent(templateId)}`, {
    method: 'DELETE',
  });
}

/**
 * "Save activity as template": there is no dedicated endpoint, so this copies the activity's
 * fields into a new template with POST /api/activity-templates. Later edits of the activity
 * or the template do not affect each other.
 */
export function saveActivityAsTemplate(
  activity: Pick<GroupActivityDto, 'name' | 'description' | 'rewardType' | 'points' | 'badgeName'>,
): Promise<ActivityTemplateDto> {
  const body: CreateActivityTemplateRequest =
    activity.rewardType === 'points'
      ? {
          name: activity.name,
          description: activity.description,
          rewardType: 'points',
          points: activity.points ?? 0,
        }
      : {
          name: activity.name,
          description: activity.description,
          rewardType: 'badge',
          badgeName: activity.badgeName ?? '',
        };
  return createActivityTemplate(body);
}

/** The reward type cannot be changed once the activity has awards (the backend answers 409). */
export function activityTypeLocked(activity: Pick<GroupActivityDto, 'awardCount'>): boolean {
  return activity.awardCount > 0;
}

export const REWARD_TYPE_LOCKED_MESSAGE =
  'Nie można zmienić typu nagrody, ponieważ aktywność ma już przyznane nagrody.';

export type ActivityField =
  'name' | 'description' | 'rewardType' | 'points' | 'badgeName' | 'templateId';

/** A failed save: "field" is set when the message belongs next to one form field. */
export interface ActivitySaveError {
  field: ActivityField | null;
  message: string;
}

/**
 * Polish message for a failed POST/PATCH of an activity or template, including
 * POST /api/groups/:id/activities/from-template. 409 = rewardType change blocked by awards.
 */
export function activitySaveError(error: unknown): ActivitySaveError {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return { field: null, message: error.message };
    if (error.status === 409) return { field: 'rewardType', message: REWARD_TYPE_LOCKED_MESSAGE };
    if (error.status === 403) {
      return {
        field: null,
        message: 'Nie masz uprawnień do zarządzania aktywnościami w tej grupie.',
      };
    }
    if (error.status === 404) {
      return /template/i.test(error.message)
        ? {
            field: 'templateId',
            message: 'Szablon nie istnieje lub został usunięty. Odśwież listę.',
          }
        : {
            field: null,
            message: 'Aktywność lub grupa nie istnieje albo została usunięta. Odśwież listę.',
          };
    }
    if (error.status === 400) return badRequestError(error.message);
  }
  return { field: null, message: 'Nie udało się zapisać aktywności. Spróbuj ponownie.' };
}

// Backend validation messages start with the field name, e.g. "points must be greater than zero".
function badRequestError(message: string): ActivitySaveError {
  if (/\btemplateId\b/.test(message)) {
    return { field: 'templateId', message: 'Wybierz szablon z listy.' };
  }
  if (/\brewardType\b/.test(message) && /must be one of/i.test(message)) {
    return { field: 'rewardType', message: 'Wybierz typ nagrody: punkty lub odznaka.' };
  }
  if (/\bbadgeName\b/.test(message)) {
    if (/120 characters/.test(message)) {
      return {
        field: 'badgeName',
        message: `Nazwa odznaki może mieć maksymalnie ${MAX_BADGE_NAME_LENGTH} znaków.`,
      };
    }
    return { field: 'badgeName', message: 'Podaj nazwę odznaki.' };
  }
  if (/\bpoints\b/.test(message)) {
    if (/decimal places/.test(message)) {
      return {
        field: 'points',
        message: 'Liczba punktów może mieć maksymalnie 2 miejsca po przecinku.',
      };
    }
    if (/below/.test(message)) {
      return {
        field: 'points',
        message: `Liczba punktów musi być mniejsza niż ${MAX_ACTIVITY_POINTS.toLocaleString('pl-PL')}.`,
      };
    }
    return { field: 'points', message: 'Podaj dodatnią liczbę punktów.' };
  }
  if (/\bdescription\b/.test(message)) {
    return {
      field: 'description',
      message: `Opis może mieć maksymalnie ${MAX_ACTIVITY_DESCRIPTION_LENGTH} znaków.`,
    };
  }
  if (/\bname\b/.test(message)) {
    return {
      field: 'name',
      message: `Podaj nazwę aktywności (maksymalnie ${MAX_ACTIVITY_NAME_LENGTH} znaków).`,
    };
  }
  return { field: null, message: 'Sprawdź poprawność danych w formularzu.' };
}

/** Polish message for a failed DELETE of an activity or activity template. */
export function deleteActivityErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) {
      return /template/i.test(error.message)
        ? 'Możesz usuwać tylko szablony utworzone przez siebie.'
        : 'Nie masz uprawnień do usuwania aktywności w tej grupie.';
    }
    if (error.status === 404) {
      return /template/i.test(error.message)
        ? 'Szablon nie istnieje lub został już usunięty.'
        : 'Aktywność nie istnieje lub została już usunięta.';
    }
    if (error.status === 400) return 'Nieprawidłowy identyfikator aktywności lub szablonu.';
  }
  return 'Nie udało się usunąć. Spróbuj ponownie.';
}

/** Polish message for a failed GET of group activities or activity templates. */
export function activitiesLoadErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Nie masz dostępu do aktywności tej grupy.';
    if (error.status === 404) return 'Grupa nie istnieje lub została usunięta.';
  }
  return userFacingApiError(error, 'Nie udało się pobrać listy aktywności. Spróbuj ponownie.');
}

/**
 * Sends a CSV with the column mapping to POST /api/groups/:id/activities/:activityId/import
 * (SCRUM-147) and returns the import report.
 */
export function importActivityResults(
  groupId: string,
  activityId: string,
  file: File,
  mapping: ActivityImportMappingFields,
): Promise<ActivityImportReport> {
  const body = new FormData();
  body.append('file', file);
  body.append('studentColumn', mapping.studentColumn);
  body.append('studentIdentifier', mapping.studentIdentifier);
  body.append('resultColumn', mapping.resultColumn);
  return apiFetch<ActivityImportReport>(
    `${groupActivitiesPath(groupId)}/${encodeURIComponent(activityId)}/import`,
    { method: 'POST', body },
  );
}

/** Polish message for a failed activity results import. */
export function activityImportErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) {
      return 'Nie masz uprawnień do importowania wyników w tej grupie.';
    }
    if (error.status === 409) {
      return 'Typ nagrody aktywności zmienił się w trakcie importu. Wgraj plik ponownie.';
    }
    if (error.status === 404) {
      return 'Aktywność lub grupa nie istnieje albo została usunięta. Odśwież listę.';
    }
    if (error.status === 413) return 'Plik CSV jest za duży (maksymalnie 5 MB).';
    if (error.status === 400) {
      const message = error.message;
      if (/studentColumn and resultColumn must be different/.test(message)) {
        return 'Kolumna studenta i kolumna wyniku muszą być różne.';
      }
      if (/matches more than one header/.test(message)) {
        return 'Wybrana kolumna występuje w pliku więcej niż raz. Zmień nazwy nagłówków w pliku.';
      }
      if (/is not a header/.test(message)) {
        return 'Wybrana kolumna nie występuje w pliku. Wybierz plik ponownie.';
      }
      if (/studentIdentifier|studentColumn is required|resultColumn is required/.test(message)) {
        return 'Wybierz kolumnę studenta, sposób identyfikacji i kolumnę wyniku.';
      }
      if (/extension|MIME/i.test(message)) return 'Dozwolone są tylko pliki .csv.';
      if (/too large|maximum allowed size/i.test(message)) {
        return 'Plik CSV jest za duży (maksymalnie 5 MB).';
      }
      if (/UTF-8|Invalid file content/.test(message)) {
        return 'Plik nie jest poprawnym plikiem CSV w kodowaniu UTF-8.';
      }
      if (/empty/i.test(message)) return 'Plik CSV jest pusty.';
      if (/line breaks/.test(message))
        return 'Wartości w pliku CSV nie mogą zawierać znaków nowej linii.';
      if (/Malformed/i.test(message)) return 'Nie można odczytać pliku CSV. Sprawdź jego format.';
      if (/required/i.test(message)) return 'Wybierz plik CSV.';
    }
  }
  return 'Nie udało się zaimportować wyników. Spróbuj ponownie.';
}

const IMPORT_REASON_TRANSLATIONS: ReadonlyArray<[RegExp, string]> = [
  [/^Login is empty$/, 'Brak loginu'],
  [/^E-mail is empty$/, 'Brak adresu e-mail'],
  [/^E-mail is not a valid address$/, 'Nieprawidłowy adres e-mail'],
  [/^Login exceeds \d+ characters$/, 'Login jest za długi'],
  [/^Login contains invalid characters$/, 'Login zawiera niedozwolone znaki'],
  [/^Result is negative$/, 'Ujemny wynik'],
  [/^Result is not a number of points$/, 'Wynik nie jest liczbą punktów'],
  [/^Result has more than 2 decimal places$/, 'Wynik ma więcej niż 2 miejsca po przecinku'],
  [/^Result exceeds /, 'Wynik jest za duży'],
];

const ROW_FIELDS_REASON = /^Row has (\d+) fields, expected (\d+)$/;

/** Polish text for a row error reason from the import report. */
export function translateActivityImportReason(reason: string): string {
  for (const [pattern, polish] of IMPORT_REASON_TRANSLATIONS) {
    if (pattern.test(reason)) return polish;
  }
  const rowFields = ROW_FIELDS_REASON.exec(reason);
  if (rowFields) {
    return `Liczba pól w wierszu: ${rowFields[1]}, w nagłówku: ${rowFields[2]} – sprawdź separator i cudzysłowy`;
  }
  const unknownBadge = /^Unknown badge result "(.*)"$/.exec(reason);
  if (unknownBadge) return `Nierozpoznany wynik odznaki „${unknownBadge[1]}”`;
  const duplicate = /^Duplicate student in file \(first in row (\d+)\)$/.exec(reason);
  if (duplicate)
    return `Student występuje w pliku ponownie (pierwszy raz w wierszu ${duplicate[1]})`;
  return reason;
}

function activityAwardsPath(groupId: string, activityId: string): string {
  return groupActivitiesPath(groupId) + '/' + encodeURIComponent(activityId) + '/awards';
}

/**
 * Awards of one activity (GET /api/groups/:id/activities/:activityId/awards), ordered by login;
 * overridePoints is null when the award uses the activity's base points. 404 if the activity
 * is missing or belongs to another group.
 */
export function fetchActivityAwards(
  groupId: string,
  activityId: string,
  signal?: AbortSignal,
): Promise<ActivityAwardDto[]> {
  return apiFetch<ActivityAwardDto[]>(activityAwardsPath(groupId, activityId), { signal });
}

/**
 * POST /api/groups/:id/activities/:activityId/awards: gives the same award to the listed
 * students; returns which logins were awarded, overwritten, skipped or not in the group.
 */
export function awardActivity(
  groupId: string,
  activityId: string,
  body: BulkActivityAwardRequest,
): Promise<BulkActivityAwardReport> {
  return apiFetch<BulkActivityAwardReport>(activityAwardsPath(groupId, activityId), {
    method: 'POST',
    body,
  });
}

/**
 * PATCH /api/groups/:id/activities/:activityId/awards/:studentId; overridePoints null resets
 * the award to the base points. 404 if the student has no award, 409 for a badge activity.
 */
export function updateActivityAward(
  groupId: string,
  activityId: string,
  studentId: string,
  body: UpdateActivityAwardRequest,
): Promise<ActivityAwardDto> {
  return apiFetch<ActivityAwardDto>(
    activityAwardsPath(groupId, activityId) + '/' + encodeURIComponent(studentId),
    { method: 'PATCH', body },
  );
}

/** DELETE /api/groups/:id/activities/:activityId/awards/:studentId; 204, 404 if no award. */
export function deleteActivityAward(
  groupId: string,
  activityId: string,
  studentId: string,
): Promise<void> {
  return apiFetch(activityAwardsPath(groupId, activityId) + '/' + encodeURIComponent(studentId), {
    method: 'DELETE',
  });
}

export type AwardOperation = 'load' | 'award' | 'update' | 'delete';

/** Polish message for a failed awards request. */
export function activityAwardErrorMessage(error: unknown, operation: AwardOperation): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === 401) return error.message;
    if (error.status === 403) return 'Nie masz uprawnień do oceniania w tej grupie.';
    if (error.status === 404) {
      return operation === 'load'
        ? 'Aktywność nie istnieje lub została usunięta.'
        : 'Nagroda lub aktywność nie istnieje. Odśwież okno i spróbuj ponownie.';
    }
    if (error.status === 409) return 'Dla odznaki nie można ustawić punktów.';
    if (error.status === 400 && operation === 'award') {
      return 'Nie udało się przyznać nagrody. Sprawdź wybranych studentów i liczbę punktów.';
    }
  }
  const fallback = {
    load: 'Nie udało się pobrać nagród aktywności. Spróbuj ponownie.',
    award: 'Nie udało się przyznać nagrody. Spróbuj ponownie.',
    update: 'Nie udało się zapisać oceny. Spróbuj ponownie.',
    delete: 'Nie udało się cofnąć nagrody. Spróbuj ponownie.',
  }[operation];
  return userFacingApiError(error, fallback);
}
