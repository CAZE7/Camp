import type { Metadata } from 'next';
import Link from 'next/link';

import { metadataForPage } from '@/app/seoMetadata';
import { STATIC_CONTENT_REVISIONS } from '@/lib/seo/staticRevisions';
import { ga4RetentionText, isGa4ReleaseConfigured } from '@/lib/sitePrivacy';
import { SITE_HOST } from '@/lib/site';

import { PageShell } from '@/components/brand/PageShell';
import { PageStructuredData } from '@/components/seo/PageStructuredData';

export const metadata: Metadata = metadataForPage('/datenschutz/');

export default function DatenschutzPage() {
  const ga4Released = isGa4ReleaseConfigured();
  const contentRevision = STATIC_CONTENT_REVISIONS['/datenschutz/'];

  return (
    <>
      <PageStructuredData path="/datenschutz/" />
      <PageShell variant="article" mainClassName="container-page prose-measure">
        <h1 className="font-display text-2xl font-semibold tracking-tight">Datenschutz</h1>
        <p className="caption-sm mt-2 text-ink-soft">
          Stand: <time dateTime={contentRevision}>{contentRevision}</time>.{' '}
          {`Diese Erklärung beschreibt die Datenverarbeitung beim Besuch von ${SITE_HOST}.`}
        </p>

        <section className="mt-8 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Verantwortlicher</h2>
          <p>
            Verantwortlich für die Datenverarbeitung ist der im{' '}
            <Link href="/impressum/" className="underline underline-offset-2 hover:text-ink">
              Impressum
            </Link>{' '}
            {`genannte Betreiber von ${SITE_HOST}. Dort stehen auch Anschrift und Kontaktweg.`}
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Hosting und Server-Logfiles</h2>
          <p>
            Die Seite wird als statischer Export über GitHub Pages ausgeliefert. Anbieter ist GitHub, Inc., 88
            Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA, ein Unternehmen der Microsoft-Gruppe.
          </p>
          <p>
            Beim Abruf einer Seite verarbeitet GitHub technisch notwendige Verbindungsdaten. Dazu können
            IP-Adresse, Datum und Uhrzeit, angeforderte Datei, übertragene Datenmenge, Browserkennung
            (User-Agent) und die zuvor besuchte Seite gehören. GitHub verarbeitet diese Daten auch zur
            Sicherheit und Stabilität des Dienstes. Rechtsgrundlage ist unser berechtigtes Interesse an der
            sicheren Auslieferung der Seite (Art. 6 Abs. 1 lit. f DSGVO).
          </p>
          <p>
            GitHub verarbeitet Daten auch außerhalb der EU. Nach eigenen Angaben stützt sich GitHub für
            Übermittlungen auf das EU-US Data Privacy Framework und auf Standardvertragsklauseln. Details
            stehen im{' '}
            <a
              href="https://docs.github.com/en/site-policy/privacy-policies/github-privacy-statement"
              className="underline underline-offset-2 hover:text-ink"
              rel="noopener noreferrer"
              target="_blank"
            >
              GitHub Privacy Statement
            </a>
            .
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Lokale Speicherung im Browser</h2>
          <p>
            Der 12V-Planer speichert Konfigurationen wie Schaltplan, Dachlayout oder Ausbau-Status im
            localStorage deines Browsers. Diese Daten bleiben auf deinem Gerät und werden nicht an einen
            Server übertragen. Die Speicherung ist für die Funktion des Planers erforderlich (§ 25 Abs. 2
            TDDDG). Du kannst sie jederzeit über die Einstellungen deines Browsers löschen; damit werden auch
            die gespeicherten Pläne entfernt.
          </p>
        </section>

        <section id="analytics" className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">
            {ga4Released
              ? 'Statistik mit Google Analytics (nur mit Einwilligung)'
              : 'Statistik mit Google Analytics (derzeit nicht aktiv)'}
          </h2>
          {ga4Released ? (
            <>
              <p>
                Wenn du im Hinweisbanner „Akzeptieren“ wählst, nutzt diese Seite Google Analytics 4 der Google
                Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland. Dabei können Cookies gesetzt
                und Nutzungsdaten — etwa aufgerufene Seiten, die Nutzung von Planer und Rechnern, Gerätetyp
                und ungefährer Standort — an Google übertragen werden. Google verarbeitet die IP-Adresse zur
                Standortableitung; sie wird laut Google nicht als Nutzungsmerkmal gespeichert. Eine
                Übermittlung in die USA ist möglich; Google ist nach dem EU-US Data Privacy Framework
                zertifiziert.
              </p>
              <p>
                Rechtsgrundlage ist deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO und § 25 Abs. 1 TDDDG).
                Ohne Einwilligung wird Google Analytics nicht geladen und es werden keine Nutzungsdaten an
                Google gesendet. Kampagnenparameter aus der Einstiegs-URL (<code>utm_source</code>,{' '}
                <code>utm_medium</code>, <code>utm_campaign</code>, <code>utm_content</code>,{' '}
                <code>utm_term</code>) können ohne personenbezogene Daten für die Dauer des Browser-Tabs im{' '}
                <code>sessionStorage</code> vorgehalten werden, damit eine spätere Einwilligung im selben
                Besuch korrekt zugeordnet werden kann; bei Ablehnung oder Widerruf werden sie sofort gelöscht.
                Du kannst deine Einwilligung jederzeit über „Cookie-Einstellungen“ im Fußbereich widerrufen.
              </p>
            </>
          ) : (
            <p>
              Google Analytics ist derzeit auf der Live-Domain nicht freigeschaltet. Es werden keine
              Nutzungsdaten an Google gesendet; der Consent-Modus bleibt ohne aktives Tag. Eine Aktivierung
              erfolgt erst nach Eintrag der Property-Einstellung und rechtlicher Prüfung dieses Abschnitts.
            </p>
          )}
          <p>Speicherdauer: {ga4RetentionText()}</p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Externe Schriften</h2>
          <p>
            Die verwendeten Schriften werden mit der Seite ausgeliefert; es werden keine Schriftarten von
            Google oder anderen Dritten geladen.
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Camper-Assistent</h2>
          <p>
            Der Camper-Assistent ist in der aktuellen GitHub-Pages-Auslieferung nicht aktiv: Der statische
            Export enthält keine Chat-API-Route, und der Pages-Workflow richtet keinen Reverse Proxy ein. Es
            werden daher derzeit keine Chat-Nachrichten an einen Assistenten-Dienst gesendet. Eine Aktivierung
            ist erst zulässig, nachdem ein Same-Origin-Proxy und das Backend eingerichtet sind und diese
            Erklärung die dann tatsächlich übertragenen Inhalte, Empfänger, Verarbeitung und Speicherdauer
            beschreibt.
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Kontakt per E-Mail</h2>
          <p>
            Wenn du per E-Mail Kontakt aufnimmst, verarbeiten wir deine E-Mail-Adresse und den Inhalt der
            Nachricht, um die Anfrage zu bearbeiten. Rechtsgrundlage ist die Bearbeitung deiner Anfrage (Art.
            6 Abs. 1 lit. b DSGVO) beziehungsweise unser berechtigtes Interesse an der Beantwortung (Art. 6
            Abs. 1 lit. f DSGVO). Die Daten werden gelöscht, sobald die Anfrage abschließend bearbeitet ist
            und keine gesetzlichen Aufbewahrungspflichten entgegenstehen.
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Deine Rechte</h2>
          <p>
            Du hast nach der DSGVO das Recht auf Auskunft (Art. 15), Berichtigung (Art. 16), Löschung (Art.
            17), Einschränkung der Verarbeitung (Art. 18), Datenübertragbarkeit (Art. 20) und Widerspruch
            (Art. 21). Außerdem kannst du dich bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77
            DSGVO). Zuständig ist die Behörde deines Wohnsitzes oder die für den Verantwortlichen zuständige
            Behörde.
          </p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Keine automatisierte Entscheidungsfindung</h2>
          <p>Es findet keine automatisierte Entscheidungsfindung mit rechtlicher Wirkung statt.</p>
        </section>

        <section className="mt-6 space-y-2 text-sm text-ink-soft">
          <h2 className="text-base font-semibold text-ink">Änderungen</h2>
          <p>
            Diese Erklärung wird angepasst, wenn sich die Datenverarbeitung ändert. Der Stand steht oben auf
            dieser Seite.
          </p>
        </section>
      </PageShell>
    </>
  );
}
