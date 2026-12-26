# Organization.sameAs — Reziprozitäts-Checkliste (Betreiber)

`app/layout.tsx` veröffentlicht im JSON-LD-Knoten `Organization` (`https://12v-planer.de/#organization`) die offiziellen externen Profile aus `ORGANIZATION_SAME_AS` (`lib/site.ts`):

- GitHub: `https://github.com/CAZE7/Camp`
- Reddit: `https://www.reddit.com/user/12V-Planer/`
- Pinterest: `https://www.pinterest.com/elektroplanercamper/`

Damit Suchmaschinen und KI-Assistenten diese Profile eindeutig `12v-planer.de` zuordnen können, müssen die externen Profile zurück auf `https://12v-planer.de/` verweisen. Die folgenden Schritte erfordern Betreiber-/Eigentümer-Rechte und werden bewusst nicht im CI automatisiert.

## 1. GitHub-Repository-Metadaten (`CAZE7/Camp`) synchronisieren

Die kanonischen Werte stehen in `package.json` (`description`, `homepage`, `keywords`).

1. Vorschau ohne Änderungen prüfen (`--dry-run` ist Standard):

   ```bash
   npm run maintenance:sync-github-metadata
   ```

2. Änderungen mit authentifizierter GitHub CLI (`gh auth status`) anwenden:

   ```bash
   npm run maintenance:sync-github-metadata -- --execute
   ```

3. Ergebnis auf GitHub verifizieren:

   ```bash
   gh repo view CAZE7/Camp --json name,description,homepageUrl,repositoryTopics
   ```

## 2. Domain `12v-planer.de` bei Pinterest verifizieren

1. In den Pinterest-Einstellungen unter **Beanspruchte Konten / Websites** (`Claimed accounts → Websites`) die Domain `https://12v-planer.de/` hinzufügen und die Methode **HTML-Tag hinzufügen** wählen.
2. Den Hex-Token aus dem Meta-Tag `<meta name="p:domain_verify" content="<TOKEN>" />` kopieren.
3. Im GitHub-Repository `CAZE7/Camp` unter **Settings → Secrets and variables → Actions → Variables** die Repository-Variable anlegen:
   - Name: `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY`
   - Wert: `<TOKEN>` (nur der Token-Wert, nicht das komplette `<meta>`-Tag)
4. Einen regulären Deploy auf `main` auslösen (oder per `workflow_dispatch` starten).
5. Prüfen, dass im ausgelieferten HTML von `https://12v-planer.de/` das Tag `<meta name="p:domain_verify" content="<TOKEN>" />` erscheint, und die Verifizierung anschließend in Pinterest abschließen.

## 3. Pinterest-Profil auf `12v-planer.de` umstellen

Auf `https://www.pinterest.com/elektroplanercamper/`:

1. Website-URL im Profil von `elektroplaner-camper.de` auf `https://12v-planer.de/` ändern.
2. Profilnamen und Bio aktualisieren, sodass **12V-Planer** und `12v-planer.de` genannt werden (statt der früheren Domain `elektroplaner-camper.de`).

## 4. Reddit-Profil manuell prüfen

Auf `https://www.reddit.com/user/12V-Planer/` manuell prüfen, dass Beschreibung und Profil-Link auf `https://12v-planer.de/` verweisen. Automatisierte Abrufe erhalten von Reddit regelmäßig HTTP 403 und werden vom Deploy-Wächter (`scripts/ci/verifySameAsReciprocity.ts`) daher bewusst als nicht prüfbarer Hinweis (`inconclusive`) behandelt.

## Automatisierte Wächter im Repository

- **Offline-Exportprüfung (`npm run build` / `scripts/seo/checks.ts`):** Prüft `Organization.sameAs` auf nicht-leeres Array eindeutiger `https://`-URLs und blockiert die eigene Domain (`12v-planer.de`) sowie die veraltete Domain (`elektroplaner-camper.de`).
- **Deploy-Reziprozitätswächter (`npm run ci:verify-sameas-reciprocity`):** Läuft im `build`-Job von `.github/workflows/deploy.yml` mit `SAMEAS_RECIPROCITY_GATE` (`warn` oder `block`, Standard `warn`). Im Modus `warn` meldet der Wächter bestätigte Abweichungen (fehlende `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` oder Drift zwischen `CAZE7/Camp` und `package.json`) über `::warning::` und `$GITHUB_STEP_SUMMARY` mit Exit-Code `0`. Sobald die einmalige Synchronisierung und Pinterest-Verifizierung live sind, kann `SAMEAS_RECIPROCITY_GATE` in `.github/workflows/deploy.yml` (und gespiegelt in `docs/ci/workflows/deploy.yml`) auf `block` umgestellt werden, sodass bestätigte Drift den Deploy mit Exit-Code `1` stoppt; externe HTTP-403-/429-, Netzwerkfehler sowie manuelle Profilprüfungen (`inconclusive`) bleiben stets bei Exit-Code `0`.
