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
2. Den nackten Token-Wert aus dem Meta-Tag `<meta name="p:domain_verify" content="<TOKEN>" />` kopieren.
3. Im GitHub-Repository `CAZE7/Camp` unter **Settings → Secrets and variables → Actions → Variables** die Repository-Variable anlegen:
   - Name: `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY`
   - Wert: `<TOKEN>` (**nur der nackte Token-Wert** `[A-Za-z0-9_-]+` — kein komplettes `<meta>`-Tag, keine Anführungszeichen und keine Leerzeichen; falsch formatierte Werte werden vom Deploy-Wächter abgelehnt)
4. Einen regulären Deploy auf `main` auslösen (oder per `workflow_dispatch` starten). Der Post-Deploy-Smoke-Check prüft dabei automatisch, dass `<meta name="p:domain_verify" content="<TOKEN>">` im Live-HTML von `https://12v-planer.de/` ausgeliefert wird.
5. Nach grünem Deploy die Domain-Beanspruchung in Pinterest abschließen.

## 3. Pinterest-Profil auf `12v-planer.de` umstellen

Auf `https://www.pinterest.com/elektroplanercamper/` (Pinterest Business-Account `1126181587978405923`):

1. Website-URL im Profil von `http://elektroplaner-camper.de` auf `https://12v-planer.de/` ändern.
2. Anzeigenamen auf **12V-Planer** umstellen und eine deutschsprachige Bio eintragen, die `12V-Planer` und `12v-planer.de` nennt (statt der früheren Domain `elektroplaner-camper.de`).
3. Das Standard-Profilbild (`default_600.png`) durch den Marken-Avatar von **12V-Planer** ersetzen.

## 4. Reddit-Profil manuell prüfen

Auf `https://www.reddit.com/user/12V-Planer/` manuell prüfen, dass Beschreibung und Profil-Link auf `https://12v-planer.de/` verweisen. Automatisierte Abrufe erhalten von Reddit regelmäßig HTTP 403 und werden vom Deploy-Wächter (`scripts/ci/verifySameAsReciprocity.ts`) daher bewusst als nicht prüfbarer Hinweis (`inconclusive`) behandelt.

## Automatisierte Wächter im Repository

- **Offline-Exportprüfung (`npm run build` / `scripts/seo/checks.ts`):** Prüft `Organization.sameAs` auf nicht-leeres Array eindeutiger `https://`-URLs und blockiert die eigene Domain (`12v-planer.de`) sowie die veraltete Domain (`elektroplaner-camper.de`).
- **Deploy-Reziprozitätswächter (`npm run ci:verify-sameas-reciprocity`):** Läuft im `build`-Job von `.github/workflows/deploy.yml` (bytegenau gespiegelt in `docs/ci/workflows/deploy.yml`) vor `npm run build` im Modus `SAMEAS_RECIPROCITY_GATE: block` (lokaler Skript-Standard ohne Variable bleibt `warn`). Prüft sowohl das Vorhandensein als auch das nackte Token-Format (`[A-Za-z0-9_-]+`, ohne `<meta>`-Tag, Anführungszeichen oder Leerzeichen) von `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` sowie die Übereinstimmung der GitHub-Metadaten von `CAZE7/Camp` mit `package.json`. Jede leere oder falsch formatierte Token-Konfiguration sowie jede Metadaten-Drift stoppt den Deploy mit `::error::` und Exit-Code `1` noch vor `npm run build`; externe HTTP-403-/429-, Netzwerkfehler sowie manuelle Profilprüfungen (`inconclusive`) bleiben stets bei Exit-Code `0`.
- **Live-HTML-Smoke-Check (`.github/workflows/deploy.yml`, Job `deploy`):** Erzwingt eine nicht-leere Repository-Variable `NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` (`PINTEREST_DOMAIN_VERIFY`): Ist die Variable leer, meldet der Smoke-Check `::error::` und bricht mit Exit-Code `1` ab statt die Prüfung zu überspringen. Bei gesetztem Token prüft der Schritt im ausgelieferten HTML von `https://12v-planer.de/` (unabhängig von der Attributreihenfolge), dass ein `<meta>`-Tag mit `name="p:domain_verify"` und passendem `content`-Attribut vorhanden ist, und bricht bei Abweichung ebenfalls mit Exit-Code `1` ab.
- **Voraussetzungen für grüne Deploys im `block`-Modus:** Vor einem Deploy auf `main` müssen die Betreiber-Schritte 1–3 oben abgeschlossen sein (`NEXT_PUBLIC_PINTEREST_DOMAIN_VERIFY` als gültiger nackter Token in den Repository-Variablen, GitHub-Metadaten von `CAZE7/Camp` mit `package.json` synchronisiert, Pinterest-Profil `@elektroplanercamper` aktualisiert).
