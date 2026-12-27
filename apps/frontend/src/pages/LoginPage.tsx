import { useState, type FormEvent } from 'react';
import { LoginError } from '../api/auth';
import { useAuth, type LogoutReason } from '../auth/AuthContext';
import { ThemeToggle } from '../components/ThemeToggle';
import { BackgroundDecor } from '../components/BackgroundDecor';
import { HomeLink } from '../components/HomeLink';
import { Alert, Button, Input } from '../components/ui';
import { AwardIcon } from '../components/ui/icons';
import './LoginPage.css';

interface FieldErrors {
  login?: string;
  password?: string;
}

const logoutNotices: Record<LogoutReason, string> = {
  expired: 'Sesja wygasła. Zaloguj się ponownie.',
  manual: 'Wylogowano pomyślnie.',
};

export function LoginPage() {
  const { login, logoutReason } = useAuth();
  const [loginValue, setLoginValue] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [credentialsRejected, setCredentialsRejected] = useState(false);
  const [notice, setNotice] = useState(logoutReason ? logoutNotices[logoutReason] : null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    if (!loginValue.trim()) errors.login = 'Podaj login.';
    if (!password) errors.password = 'Podaj hasło.';
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setCredentialsRejected(false);
    setNotice(null);

    const errors = validate();
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsSubmitting(true);
    try {
      await login({ login: loginValue.trim(), password });
    } catch (error) {
      setFormError(
        error instanceof LoginError
          ? error.message
          : 'Wystąpił nieoczekiwany błąd. Spróbuj ponownie.',
      );
      setCredentialsRejected(error instanceof LoginError && error.status === 401);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="login">
      <BackgroundDecor />
      <aside className="login__panel">
        <BackgroundDecor variant="login" />
        <HomeLink className="login__brand">
          <span className="login__logo" aria-hidden="true">
            G
          </span>
          <span className="login__brand-name">Grywalizacja</span>
        </HomeLink>
        <div className="login__hero">
          <span className="login__pill">
            <AwardIcon aria-hidden="true" />
            Punkty i odznaki za aktywność
          </span>
          <h2 className="login__hero-title">
            Grywalizacja zajęć
            <br />
            na Wydziale Matematyki
            <br />i Informatyki UAM
          </h2>
          <p className="login__hero-text">
            Prowadzący przyznają punkty i odznaki za aktywności, a studenci na bieżąco widzą swoje
            wyniki i historię punktów.
          </p>
          <ul className="login__roles">
            <li className="login__role">
              <strong>Prowadzący</strong>
              <span>Grupy, aktywności, ocenianie</span>
            </li>
            <li className="login__role">
              <strong>Student</strong>
              <span>Punkty i historia</span>
            </li>
            <li className="login__role">
              <strong>Administrator</strong>
              <span>Grupy, przedmioty, import</span>
            </li>
          </ul>
        </div>
        <p className="login__panel-footer">
          Logowanie kontem LABS · Wydział Matematyki i Informatyki UAM
        </p>
      </aside>

      <div className="login__theme">
        <ThemeToggle />
      </div>
      <main className="login__card">
        <header className="login__header">
          <p className="login__eyebrow">LABS · WMI UAM</p>
          <h1 className="login__title">Zaloguj się</h1>
          <p className="login__subtitle">Użyj loginu i hasła do konta LABS.</p>
        </header>

        {formError && (
          <Alert id="login-form-error" type="error" className="login__alert">
            {formError}
          </Alert>
        )}

        {notice && (
          <Alert type="info" className="login__alert">
            {notice}
          </Alert>
        )}

        <form className="login__form" onSubmit={handleSubmit} noValidate>
          <Input
            id="login"
            label="Login"
            name="login"
            type="text"
            autoComplete="username"
            placeholder="np. s123456"
            value={loginValue}
            onChange={(e) => {
              setLoginValue(e.target.value);
              setFieldErrors((prev) => ({ ...prev, login: undefined }));
              setFormError(null);
              setCredentialsRejected(false);
              setNotice(null);
            }}
            error={fieldErrors.login}
            invalid={credentialsRejected}
            aria-describedby={credentialsRejected ? 'login-form-error password-error' : undefined}
            disabled={isSubmitting}
            autoFocus
          />

          <Input
            id="password"
            label="Hasło"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setFieldErrors((prev) => ({ ...prev, password: undefined }));
              setFormError(null);
              setCredentialsRejected(false);
              setNotice(null);
            }}
            error={
              fieldErrors.password ??
              (credentialsRejected
                ? 'Sprawdź login i hasło do konta LABS i spróbuj ponownie.'
                : undefined)
            }
            toggle={{
              label: showPassword ? 'Ukryj' : 'Pokaż',
              ariaLabel: showPassword ? 'Ukryj hasło' : 'Pokaż hasło',
              onToggle: () => setShowPassword((v) => !v),
            }}
            disabled={isSubmitting}
          />

          <Button type="submit" className="login__submit" loading={isSubmitting}>
            {isSubmitting ? 'Logowanie…' : 'Zaloguj się'}
          </Button>
        </form>

        <p className="login__footer">
          Problem z logowaniem?
          <br />
          Skontaktuj się z administratorem
        </p>
      </main>
    </div>
  );
}
