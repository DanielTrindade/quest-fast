import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORLD_LIMITS,
  canViewEntry,
  compareWorldEntries,
  isSessionDate,
  parseWorldEntry,
  patchWorldEntry,
  toEntrySummary,
  toEntryView,
  type WorldEntryInput,
  type WorldEntryRecord,
  type WorldEntrySummary,
} from './world.ts';

const master = { userId: 'gm', role: 'master' as const };
const ana = { userId: 'ana', role: 'player' as const };
const caio = { userId: 'caio', role: 'player' as const };

const npc: WorldEntryInput = {
  type: 'npc',
  title: 'Mestre Gorvan',
  body: 'Ferreiro da vila.',
  gmNotes: 'É o cultista.',
  visibility: 'public',
  viewerIds: [],
  questStatus: null,
  sessionDate: null,
  imageAssetId: null,
};

const record = (fields: Partial<WorldEntryRecord> = {}): WorldEntryRecord => ({
  ...npc,
  id: 'e1',
  imageUrl: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...fields,
});

const parsed = (raw: unknown) => {
  const result = parseWorldEntry(raw);
  assert.ok('entry' in result, JSON.stringify(result));
  return result.entry;
};
const errorsOf = (raw: unknown) => {
  const result = parseWorldEntry(raw);
  assert.ok('errors' in result, 'expected errors');
  return result.errors;
};

test('an entry is stored with its texts normalized', () => {
  const entry = parsed({ ...npc, title: '  Mestre Gorvan ', body: 'linha 1\r\nlinha 2\n\n  ', gmNotes: undefined });
  assert.equal(entry.title, 'Mestre Gorvan');
  assert.equal(entry.body, 'linha 1\nlinha 2');
  assert.equal(entry.gmNotes, '');
});

test('type, title and visibility are required', () => {
  const errors = errorsOf({ title: '   ' });
  assert.ok(errors.type);
  assert.ok(errors.title);
  assert.ok(errors.visibility);
  assert.ok('errors' in parseWorldEntry(null));
});

test('title and texts have limits', () => {
  assert.ok(errorsOf({ ...npc, title: 'a'.repeat(WORLD_LIMITS.title + 1) }).title);
  assert.ok(errorsOf({ ...npc, body: 'a'.repeat(WORLD_LIMITS.text + 1) }).body);
  assert.ok(errorsOf({ ...npc, gmNotes: 'a'.repeat(WORLD_LIMITS.text + 1) }).gmNotes);
  assert.ok(errorsOf({ ...npc, body: 42 }).body);
  parsed({ ...npc, title: 'a'.repeat(WORLD_LIMITS.title), body: 'a'.repeat(WORLD_LIMITS.text) });
});

test('a quest needs a status and only a quest has one', () => {
  assert.ok(errorsOf({ ...npc, type: 'quest' }).questStatus);
  assert.ok(errorsOf({ ...npc, type: 'quest', questStatus: 'done' }).questStatus);
  assert.ok(errorsOf({ ...npc, questStatus: 'active' }).questStatus);
  assert.equal(parsed({ ...npc, type: 'quest', questStatus: 'failed' }).questStatus, 'failed');
});

test('a journal needs a real session date and only a journal has one', () => {
  assert.ok(errorsOf({ ...npc, type: 'journal' }).sessionDate);
  assert.ok(errorsOf({ ...npc, type: 'journal', sessionDate: '2026-02-30' }).sessionDate);
  assert.ok(errorsOf({ ...npc, type: 'location', sessionDate: '2026-12-01' }).sessionDate);
  assert.equal(parsed({ ...npc, type: 'journal', sessionDate: '2026-12-01' }).sessionDate, '2026-12-01');
});

test('a session date is a day of the calendar', () => {
  for (const value of ['2028-02-29', '2000-02-29', '0001-01-01', '0050-06-15', '0099-12-31', '0004-02-29']) {
    assert.ok(isSessionDate(value), value);
  }
  for (const value of ['2026-02-29', '1900-02-29', '0099-02-29', '0050-04-31', '2026-00-10', '2026-01-00', '2026-13-01', '2026-1-01', '01/12/2026', '', 20261201, null]) {
    assert.ok(!isSessionDate(value), String(value));
  }
});

test('the viewer list is kept only for "some", without repeats', () => {
  assert.deepEqual(parsed({ ...npc, visibility: 'some', viewerIds: ['ana', 'caio', 'ana'] }).viewerIds, ['ana', 'caio']);
  assert.deepEqual(parsed({ ...npc, visibility: 'public', viewerIds: ['ana'] }).viewerIds, []);
  assert.deepEqual(parsed({ ...npc, visibility: 'some', viewerIds: undefined }).viewerIds, []);
  assert.ok(errorsOf({ ...npc, visibility: 'some', viewerIds: [42] }).viewerIds);
  assert.ok(errorsOf({ ...npc, visibility: 'some', viewerIds: 'ana' }).viewerIds);
  const many = Array.from({ length: WORLD_LIMITS.viewers + 1 }, (_, i) => `u${i}`);
  assert.ok(errorsOf({ ...npc, visibility: 'some', viewerIds: many }).viewerIds);
});

test('the image is an asset id or nothing', () => {
  assert.equal(parsed({ ...npc, imageAssetId: 'a1' }).imageAssetId, 'a1');
  assert.ok(errorsOf({ ...npc, imageAssetId: '' }).imageAssetId);
  assert.ok(errorsOf({ ...npc, imageAssetId: 7 }).imageAssetId);
});

test('an edit is checked over the stored entry and never changes the type', () => {
  const edited = patchWorldEntry(npc, { title: 'Gorvan, o ferreiro', viewerIds: undefined });
  assert.ok('entry' in edited);
  assert.equal(edited.entry.title, 'Gorvan, o ferreiro');
  assert.equal(edited.entry.body, npc.body);
  const retyped = patchWorldEntry(npc, { type: 'quest' });
  assert.ok('errors' in retyped && retyped.errors.type);
  assert.ok('entry' in patchWorldEntry(npc, { type: 'npc' }));
  const quest = { ...npc, type: 'quest' as const, questStatus: 'active' as const };
  const cleared = patchWorldEntry(quest, { questStatus: null });
  assert.ok('errors' in cleared && cleared.errors.questStatus);
});

test('the master sees every entry; a player sees public ones and those revealed to them', () => {
  const secret = { visibility: 'private' as const, viewerIds: [] };
  const revealed = { visibility: 'some' as const, viewerIds: ['ana'] };
  assert.ok(canViewEntry(secret, master));
  assert.ok(canViewEntry({ visibility: 'public', viewerIds: [] }, caio));
  assert.ok(!canViewEntry(secret, ana));
  assert.ok(canViewEntry(revealed, ana));
  assert.ok(!canViewEntry(revealed, caio));
  assert.ok(!canViewEntry({ visibility: 'some', viewerIds: [] }, ana));
  // A list left on an entry that is no longer "some" reveals nothing.
  assert.ok(!canViewEntry({ visibility: 'private', viewerIds: ['ana'] }, ana));
});

test('a player never receives the master notes nor who else sees the entry', () => {
  const entry = record({ visibility: 'some', viewerIds: ['ana', 'caio'], imageAssetId: 'a1', imageUrl: '/uploads/a.jpg' });
  const view = toEntryView(entry, ana);
  assert.ok(view);
  assert.equal(view.master, null);
  assert.equal(view.visibility, 'some');
  assert.equal(view.imageUrl, '/uploads/a.jpg');
  const text = JSON.stringify(view);
  assert.ok(!text.includes('cultista'));
  assert.ok(!text.includes('caio'));
  assert.ok(!text.includes('a1'));
  assert.equal(JSON.stringify(toEntrySummary(entry, ana)).includes('cultista'), false);
});

test('the master receives the notes and the viewer list', () => {
  const view = toEntryView(record({ visibility: 'some', viewerIds: ['ana'] }), master);
  assert.deepEqual(view?.master, { gmNotes: 'É o cultista.', viewerIds: ['ana'], imageAssetId: null });
});

test('an entry not for the viewer has no view and no summary', () => {
  const secret = record({ visibility: 'private' });
  assert.equal(toEntryView(secret, ana), null);
  assert.equal(toEntrySummary(secret, ana), null);
  assert.ok(toEntrySummary(secret, master));
});

test('the list keeps types apart, journals by date, quests by status, the rest by title', () => {
  const summary = (fields: Partial<WorldEntrySummary> & { id: string }): WorldEntrySummary => ({
    type: 'npc',
    title: fields.id,
    imageUrl: null,
    questStatus: null,
    sessionDate: null,
    visibility: 'public',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...fields,
  });
  const entries = [
    summary({ id: 'j3', type: 'journal', sessionDate: '2026-12-01', createdAt: '2026-12-02T00:00:00.000Z' }),
    summary({ id: 'j1', type: 'journal', sessionDate: '2026-11-13' }),
    summary({ id: 'j2', type: 'journal', sessionDate: '2026-12-01', createdAt: '2026-12-01T00:00:00.000Z' }),
    summary({ id: 'q-failed', type: 'quest', questStatus: 'failed', title: 'A' }),
    summary({ id: 'q-done', type: 'quest', questStatus: 'completed', title: 'A' }),
    summary({ id: 'q-b', type: 'quest', questStatus: 'active', title: 'B' }),
    summary({ id: 'q-a', type: 'quest', questStatus: 'active', title: 'a' }),
    summary({ id: 'l', type: 'location', title: 'Vila' }),
    summary({ id: 'n10', title: 'Guarda 10' }),
    summary({ id: 'n2', title: 'Guarda 2' }),
    summary({ id: 'nE', title: 'Élfa' }),
  ];
  assert.deepEqual(
    entries.sort(compareWorldEntries).map((entry) => entry.id),
    ['nE', 'n2', 'n10', 'l', 'q-a', 'q-b', 'q-done', 'q-failed', 'j1', 'j2', 'j3'],
  );
});
