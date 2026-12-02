# SCRUM-95: checklista ręcznego testu przyznawania punktów

Środowisko: `docker compose up --build`, konta `lecturer1`, `lecturer2`, `student1`.

## Scenariusze testowe

- [ ] **Kolumna punktów i przycisk w widoku grupy (`/lecturer/groups/:id`):** tabela studentów ma kolumny `Lp.`, `Login`, `Punkty`, `Akcje`; student bez transakcji ma `0` oraz przycisk `+ Przyznaj`.
- [ ] **Pusta grupa:** w grupie bez studentów nie ma przycisków przyznawania punktów.
- [ ] **Otwarcie modalu i walidacja formularza:** kliknięcie `+ Przyznaj` otwiera okno `Przyznaj punkty`; pusta wartość, `0`, tekst oraz wartość z więcej niż 2 miejscami po przecinku są blokowane przy polu bez wysłania żądania.
- [ ] **Przyznanie punktów całkowitych i ułamkowych:** wpisanie lub wybór np. `1,5` z komentarzem (do 500 znaków) i kliknięcie `Przyznaj` zamyka modal, pokazuje zielony toast (`Przyznano 1,5 pkt studentowi ...`) oraz od razu aktualizuje kolumnę `Punkty` na `1,5` bez przeładowania strony.
- [ ] **Sumowanie kolejnych wpisów i trwałość w bazie:** kolejne przyznanie punktów (np. `2` oraz korekta `-0,5`) sumuje się poprawnie z poprzednią wartością (`3`), a po odświeżeniu strony suma oraz historia w `GET /api/groups/:id/points` pozostają zachowane.
- [ ] **Kontrola uprawnień (`401`/`403`) i błędów (`404`):** brak sesji zwraca `401`; `lecturer2` (cudza grupa) oraz `student1` dostają `403`; próba przyznania punktów nieistniejącemu studentowi zwraca czytelny błąd w modalu.
