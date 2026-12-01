# SCRUM-106: checklista ręcznego testu UI

Krótki smoke test listy grup dla studenta (SCRUM-103, strona `/student`). Środowisko: `docker compose up --build`, konto studenta i prowadzącego z lokalnego LDAP (hasło = login). Przed testem prowadzący tworzy co najmniej dwie grupy w dwóch przedmiotach (przedmiot trzeba dodać przez `POST /api/courses`).

## Nawigacja

- [ ] Po zalogowaniu student ląduje na `/student` z nagłówkiem „Grupy zajęciowe”.
- [ ] W nagłówku aplikacji jest odnośnik „Grupy” (nawigacja studenta), oznaczony jako aktywny.
- [ ] Prowadzący i administrator nie widzą odnośnika „Grupy” i są przekierowani z `/student` na swoją stronę startową.
- [ ] Niezalogowany użytkownik wchodzący na `/student` trafia na `/login`.

## Lista

- [ ] Grupy są pogrupowane według przedmiotu; nagłówek sekcji to nazwa przedmiotu z kodem w nawiasie (jeśli jest).
- [ ] Wiersz pokazuje nazwę grupy, semestr (jeśli jest) i „Prowadzący: login”.
- [ ] Widoczne są grupy wszystkich prowadzących, nie tylko te, do których student należy.
- [ ] Brak liczby studentów, listy studentów i przycisku dołączania.
- [ ] Licznik pod tytułem ma poprawną odmianę (1 grupa, 2–4 grupy, 5+ grup).
- [ ] Nowa grupa utworzona przez prowadzącego pojawia się po odświeżeniu strony; zmiana nazwy i usunięcie grupy też są widoczne.

## Stan pusty i błąd

- [ ] Bez grup: „Brak grup” i „Nie utworzono jeszcze żadnych grup zajęciowych.”
- [ ] Zatrzymany backend (`docker compose stop api`): alert z błędem i przycisk „Spróbuj ponownie”; po ponownym uruchomieniu API „Spróbuj ponownie” ładuje listę.
- [ ] Wygasła sesja (usunięte ciasteczko): użytkownik zostaje wylogowany z komunikatem „Sesja wygasła”.
