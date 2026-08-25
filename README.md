# Familiepenge PWA

Denne pakke er lavet til GitHub Pages + Supabase.

## Indeholder
- Individuelt login til hvert familiemedlem.
- Barn ser kun sine egne økonomidata og opgaver.
- Admin kan se alle børn.
- Fast ugentligt grundbeløb pr. barn.
- Sporadiske/engangsfradrag.
- Faste ugentlige fradrag.
- Faste månedlige fradrag.
- Bonusopgaver med stempel ind/ud.
- Før- og efterbilleder.
- Automatisk beregning: max(startpris, tid × timesats).
- Admin-godkendelse/afvisning af bonus.
- Redigering af startpris og timesats pr. opgave.
- PWA/offline shell og installation på hjemmeskærm.

## Sikkerhed
Data beskyttes i Supabase med Row Level Security (RLS). GitHub Pages indeholder kun frontend-koden.
Andre kan godt kende webadressen, men de kan ikke læse familiens data uden et gyldigt login.

## Opsætning i korte træk
1. Upload indholdet af denne ZIP til GitHub-repositoryets rod.
2. Aktivér GitHub Pages fra main branch / root.
3. Opret et gratis Supabase-projekt.
4. Kør `supabase-setup.sql` i Supabase SQL Editor.
5. Opret 4 Auth-brugere (Mikkel, Zander, Silja, Sigga) i Supabase.
6. Kør admin-linjen nederst i SQL-filen med Mikkels e-mail.
7. Deaktiver offentlige signups i Supabase Auth, når alle 4 brugere er oprettet.
8. Åbn appen. Første gang vises "Forbind appen". Indsæt Project URL og anon key.
9. Log ind.
10. Som admin kan du rette børnenes navne/grundbeløb samt opgavepriser.

## GitHub Pages
Filerne skal ligge direkte i repositoryets rod, så `index.html` ligger øverst.

## Billeder og privatliv
Bucket `task-photos` er privat. Børn kan kun læse billeder i deres egen mappe, og admin kan læse alle familiens opgavebilleder. Appen bruger tidsbegrænsede signed URLs til visning.
