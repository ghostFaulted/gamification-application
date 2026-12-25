import { useEffect, useState } from 'react';
import {
  AVATAR_IDS,
  NICKNAME_MIN_LENGTH,
  NICKNAME_MAX_LENGTH,
  NICKNAME_PATTERN,
  type StudentProfileDto,
  type UpdateStudentProfileRequest,
} from '@gamification/shared';
import { ApiError } from '../api/client';
import { fetchStudentProfile, updateStudentProfile } from '../api/studentProfile';
import { Alert, Dialog, Input } from './ui';
import { StudentAvatar } from './StudentAvatar';
import './StudentProfileDialog.css';

const avatarNames = {
  fox: 'Lis',
  owl: 'Sowa',
  cat: 'Kot',
  panda: 'Panda',
  penguin: 'Pingwin',
  koala: 'Koala',
  robot: 'Robot',
  rocket: 'Rakieta',
  wizard: 'Czarodziej',
  knight: 'Rycerz',
  dragon: 'Smok',
  unicorn: 'Jednorożec',
};

const hint = `${NICKNAME_MIN_LENGTH}–${NICKNAME_MAX_LENGTH} znaki. Użyj liter, cyfr, kropek, myślników, podkreśleń lub pojedynczych spacji między słowami.`;

export function StudentProfileDialog({ onClose }: { onClose: (saved: boolean) => void }) {
  const [profile, setProfile] = useState<StudentProfileDto | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [changes, setChanges] = useState<UpdateStudentProfileRequest>({});
  const [saving, setSaving] = useState(false);
  const [taken, setTaken] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    fetchStudentProfile(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setProfile(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  const nickname = (changes.nickname ?? profile?.nickname ?? '').normalize('NFC');
  const avatarId = changes.avatarId ?? profile?.avatarId;
  const patch: UpdateStudentProfileRequest = {};
  if (nickname !== (profile?.nickname ?? '')) patch.nickname = nickname;
  if (avatarId && avatarId !== profile?.avatarId) patch.avatarId = avatarId;

  const length = [...nickname].length;
  const invalid =
    patch.nickname !== undefined &&
    (length < NICKNAME_MIN_LENGTH ||
      length > NICKNAME_MAX_LENGTH ||
      !NICKNAME_PATTERN.test(nickname));
  const nicknameError = invalid
    ? 'Nieprawidłowy pseudonim. ' + hint
    : taken.has(nickname.toLowerCase())
      ? 'Ten pseudonim jest już zajęty. Wybierz inny.'
      : undefined;

  async function save() {
    if (failed) {
      setFailed(false);
      setAttempt((n) => n + 1);
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await updateStudentProfile(patch);
      onClose(true);
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError && err.status === 409)
        setTaken((prev) => new Set(prev).add(nickname.toLowerCase()));
      else
        setError(
          err instanceof ApiError && err.status === 400
            ? 'Sprawdź pseudonim i awatar. Dane profilu są nieprawidłowe.'
            : 'Nie udało się zapisać profilu. Spróbuj ponownie.',
        );
    }
  }

  return (
    <Dialog
      open
      title="Mój profil"
      confirmLabel={failed ? 'Spróbuj ponownie' : 'Zapisz zmiany'}
      confirmLoading={saving}
      confirmDisabled={!failed && (!profile || !!nicknameError || Object.keys(patch).length === 0)}
      onCancel={() => onClose(false)}
      onConfirm={save}
    >
      {failed ? (
        <Alert type="error">Nie udało się pobrać profilu.</Alert>
      ) : !profile ? (
        <p role="status">Ładowanie profilu…</p>
      ) : (
        <div className="student-profile">
          <p>Wybierz, jak zobaczą Cię inni w rankingu. Nie podawaj imienia i nazwiska.</p>
          <Input
            id="profile-nickname"
            label="Pseudonim"
            autoComplete="off"
            autoFocus
            disabled={saving}
            hint={hint}
            error={nicknameError}
            value={changes.nickname ?? profile.nickname ?? ''}
            onChange={(event) => {
              setChanges({ ...changes, nickname: event.target.value });
              setError(undefined);
            }}
          />
          <fieldset disabled={saving}>
            <legend>Awatar</legend>
            <div className="student-profile__avatars">
              {AVATAR_IDS.map((id) => (
                <label key={id} title={avatarNames[id]}>
                  <input
                    type="radio"
                    name="avatar"
                    aria-label={avatarNames[id]}
                    value={id}
                    checked={avatarId === id}
                    onChange={() => {
                      setChanges({ ...changes, avatarId: id });
                      setError(undefined);
                    }}
                  />
                  <StudentAvatar id={id} />
                </label>
              ))}
            </div>
          </fieldset>
          {error && <Alert type="error">{error}</Alert>}
        </div>
      )}
    </Dialog>
  );
}
