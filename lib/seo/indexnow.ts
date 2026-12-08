/**
 * Öffentlicher IndexNow-Schlüssel.
 *
 * Die Datei liegt unter `public/` und wird mit dem statischen Export
 * ausgeliefert (`https://12v-planer.de/<datei>`). Der Schlüssel ist absichtlich
 * öffentlich: IndexNow verlangt, dass er unter der genannten Adresse abrufbar
 * ist. Inhalt und Dateiname sind derselbe Schlüssel.
 */
export const INDEXNOW_KEY = '37ce9e92b31c0d6f334d4d4a57b4f225';

/** Dateiname unter `public/` und an der Site-Wurzel. */
export const INDEXNOW_KEY_FILE = `${INDEXNOW_KEY}.txt`;

/** Pfad, den `robots.txt` ausdrücklich erlaubt. */
export const INDEXNOW_KEY_PATH = `/${INDEXNOW_KEY_FILE}`;

export const INDEXNOW_HOST = '12v-planer.de';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

export const INDEXNOW_KEY_LOCATION = `https://${INDEXNOW_HOST}${INDEXNOW_KEY_PATH}`;
