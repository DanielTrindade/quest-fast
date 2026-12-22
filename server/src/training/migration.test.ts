import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';

const MIGRATIONS = resolve(import.meta.dirname, '../../../db/migrations');

function apply(sqlite: Database.Database, migration: string) {
  const statements = readFileSync(resolve(MIGRATIONS, migration, 'migration.sql'), 'utf8').split(
    '--> statement-breakpoint',
  );
  for (const statement of statements) {
    if (statement.trim()) sqlite.exec(statement);
  }
}

test('the training migration keeps members and sessions of existing accounts', () => {
  const migrations = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const training = migrations.findIndex((name) => readFileSync(resolve(MIGRATIONS, name, 'migration.sql'), 'utf8').includes('campaigns_training_user_idx'));
  assert.ok(training > 0, 'the training migration exists');

  const sqlite = new Database(':memory:');
  sqlite.pragma('foreign_keys = ON');
  for (const file of migrations.slice(0, training)) apply(sqlite, file);

  sqlite.exec(`
    INSERT INTO users (id, discord_id, name) VALUES ('u1', '222', 'Rafael Costa');
    INSERT INTO campaigns (id, name, invite_code) VALUES ('c1', 'Ecos de Phandalin', 'ABC123');
    INSERT INTO campaign_members (id, campaign_id, user_id, role) VALUES ('m1', 'c1', 'u1', 'master');
    INSERT INTO sessions (id, user_id, expires_at) VALUES ('s1', 'u1', 4000000000);
  `);

  for (const file of migrations.slice(training)) apply(sqlite, file);

  const count = (table: string) => (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  assert.equal(count('users'), 1);
  assert.equal(count('campaigns'), 1);
  assert.equal(count('campaign_members'), 1);
  assert.equal(count('sessions'), 1);
  const columns = sqlite.prepare('PRAGMA table_info(campaigns)').all() as { name: string }[];
  assert.ok(columns.some((column) => column.name === 'training_user_id'));
  assert.ok(columns.some((column) => column.name === 'last_activity_at'));
  assert.deepEqual(sqlite.pragma('foreign_key_check'), []);
  sqlite.close();
});
