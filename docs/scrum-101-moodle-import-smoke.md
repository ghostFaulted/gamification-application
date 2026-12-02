# SCRUM-101: checklista ręcznego testu importu CSV Moodle

Środowisko: `docker compose up --build`, konto `lecturer1` (hasło `lecturer1`), utworzony przedmiot i grupa testowa.

## Scenariusze testowe

- [ ] **Podpowiedź formatu (SCRUM-100):** na ekranie importu do grupy (`/lecturer/groups/:id/import`) oraz liście grup widoczna jest informacja o obsłudze pliku z kolumną `login` oraz eksportu Moodle (`Numer ID` i `E-mail`).
- [ ] **Import pliku Moodle bez kolumny `login`:** plik z kolumnami `Imię,Nazwisko,Numer ID,Instytucja,Wydział,E-mail,w całym kursie (Punkty),...` i adresami `student1@st.amu.edu.pl`, `student3@st.amu.edu.pl` kończy się statusem `200`, studenci pojawiają się w tabeli grupy, a toast jest zielony.
- [ ] **Ponowny import bez duplikatów (SCRUM-102):** ponowne wgranie tego samego pliku zwraca `added = 0`, wyświetla **czerwony** komunikat (`Nie dodano nowych studentów. Już w grupie: ...`), a lista studentów w grupie nie zawiera duplikatów.
- [ ] **Konto nie-studenckie w pliku:** wiersz z `lecturer1@amu.edu.pl` lub `admin1@amu.edu.pl` trafia do sekcji „Konta pracowników” (`notStudentLogins`) i nie jest dopisywany do listy studentów grupy.
- [ ] **Ignorowanie kolumn z punktami:** wartości z kolumn `w całym kursie (Punkty)`, `Wejściówka nr 1..13`, `KOLOKWIUM (Punkty)` (w tym `-0`) nie zapisują żadnych ocen/punktów w systemie.
- [ ] **Plik bez wymaganych kolumn / zanonimizowany e-mail:** plik bez `login` i bez pary (`Numer ID`, `E-mail`) pokazuje czerwony komunikat błędu walidacji; wiersz z `E-mail = anonymised` jest raportowany jako błędny (`E-mail nie jest poprawnym adresem.`) bez przerwania importu pozostałych wierszy.
- [ ] **Regresja formatu `login`:** plik CSV z samą kolumną `login` (separator `,` oraz `;`) nadal importuje studentów poprawnie.
- [ ] **Plik bez wymaganych kolumn / zanonimizowany e-mail:** plik bez `login` i bez pary (`Numer ID`, `E-mail`) pokazuje czerwony komunikat błędu walidacji; wiersz z `E-mail = anonymised` jest raportowany z backendu jako `E-mail is not a valid address` (na ekranie `/lecturer/groups/:id/import` przetłumaczone na `E-mail nie jest poprawnym adresem.`) bez przerwania importu pozostałych wierszy.
