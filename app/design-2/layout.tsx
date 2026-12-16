import './ds2.css';

/**
 * Die Studie trägt ein eigenes Stylesheet und keine Produktklassen:
 * `app/design-2/ds2.css` definiert ausschließlich --d2-*-Tokens im Namespace
 * `.d2`. Produkt-Tokens aus `app/globals.css` werden hier weder gelesen noch
 * überschrieben — deshalb bleibt der Bestand bei jedem Stand dieser Seite grün.
 */
export default function Design2Layout({ children }: { children: React.ReactNode }) {
  return children;
}
