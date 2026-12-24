import { Pool } from 'pg';

const pool = new Pool({
  ...(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {}),
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
  query_timeout: 10_000,
});

// Fehler an einem IDLE-Client (Verbindungsabbruch, DB-Restart, Idle-Timeout)
// erreichen den Pool als 'error'-Event — nicht als reject eines laufenden
// Aufrufs. Ohne Listener wirft Node das Event als unbehandelt und der GESAMTE
// Prozess fällt um, inklusive laufender Chat-Streams (Review-Fund4). Der Pool
// verwirft die tote Verbindung selbstständig und nimmt neue an; hier wird nur
// protokolliert, nie beendet und nie geschluckt.
pool.on('error', (error) => {
  console.error('[db] Pool-Fehler an idle Client (Verbindung wird verworfen):', error);
});

export default pool;
