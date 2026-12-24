import { statSync } from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { formatFeedRetentionReport, measureFeedRetention } from '../server/src/feed/retention.ts';

const dbPath = process.argv[2];
if (!dbPath) {
  console.error('Uso: npm run measure:feed -- <copia-do-banco.db>');
  process.exit(2);
}

let sqlite;
try {
  sqlite = new Database(dbPath, { readonly: true, fileMustExist: true });
} catch (error) {
  console.error(`Não foi possível abrir o banco em modo somente leitura: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

try {
  const report = measureFeedRetention(drizzle({ client: sqlite }), { databaseBytes: statSync(dbPath).size });
  console.log(formatFeedRetentionReport(report));
} finally {
  sqlite.close();
}
