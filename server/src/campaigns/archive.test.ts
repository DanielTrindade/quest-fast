import test from 'node:test';
import assert from 'node:assert/strict';
import type WebSocket from 'ws';
import type { CampaignDetail, CampaignsResponse, FeedResponse, MembersResponse, MyCharacterListResponse, SocketMessage } from '@quest-fast/shared';
import { body, createTestServer, signIn } from '../testing.ts';
import { PROFILES, connect, createEncounter, send, setup, until, type Request, type Setup } from '../combat/test-setup.ts';

const archive = (s: Setup, request = s.master) => send(request, `${s.root}/archive`, 'POST');
const unarchive = (s: Setup, request = s.master) => send(request, `${s.root}/unarchive`, 'POST');

async function detail(s: Setup, request = s.master) {
  return body<CampaignDetail>(await request(s.root));
}

test('only the master archives and reopens; a player gets 403 and an outsider 404', async () => {
  const s = await setup();
  assert.equal((await archive(s, s.player)).status, 403);
  assert.equal((await archive(s, s.outsider)).status, 404);
  assert.equal((await detail(s)).archivedAt, null);

  const archived = await archive(s);
  assert.equal(archived.status, 200);
  const { archivedAt } = await body<{ archivedAt: string | null }>(archived);
  assert.ok(archivedAt);
  assert.equal((await detail(s, s.player)).archivedAt, archivedAt, 'the player reads it archived');

  assert.equal((await unarchive(s, s.player)).status, 403);
  assert.equal((await unarchive(s, s.outsider)).status, 404);
  assert.equal((await unarchive(s)).status, 200);
  assert.equal((await detail(s)).archivedAt, null);
});

test('archiving twice answers the same and writes one feed event per change', async () => {
  const s = await setup();
  const first = await body<{ archivedAt: string }>(await archive(s));
  const second = await body<{ archivedAt: string }>(await archive(s));
  assert.equal(second.archivedAt, first.archivedAt);
  await unarchive(s);
  await unarchive(s);

  const { events } = await body<FeedResponse>(await s.player(`${s.root}/feed`));
  assert.deepEqual(
    events.filter((event) => event.type.startsWith('campaign.')).map((event) => [event.type, event.userName]),
    [['campaign.archived', 'Lia Martins'], ['campaign.unarchived', 'Lia Martins']],
  );
});

test('an archived campaign is read-only for everyone, but members still read it', async () => {
  const s = await setup();
  const encounter = await createEncounter(s);
  await archive(s);

  const writes: [Request, string, string][] = [
    [s.player, `${s.root}/characters`, 'POST'],
    [s.player, `${s.root}/characters/${s.kaelen.id}`, 'PATCH'],
    [s.player, `${s.root}/characters/${s.kaelen.id}`, 'DELETE'],
    [s.player, `${s.root}/rolls`, 'POST'],
    [s.player, `${s.root}/chat`, 'POST'],
    [s.master, `${s.root}/statblocks`, 'POST'],
    [s.master, `${s.root}/encounters`, 'POST'],
    [s.master, `${s.root}/encounters/${encounter.id}/start`, 'POST'],
    [s.master, `${s.root}/scenes`, 'POST'],
    [s.master, `${s.root}/world`, 'POST'],
    [s.master, `${s.root}/assets`, 'POST'],
    [s.master, `${s.root}/invite`, 'POST'],
  ];
  for (const [request, path, method] of writes) {
    const response = await send(request, path, method);
    assert.equal(response.status, 409, `${method} ${path}`);
    assert.deepEqual(await response.json(), { error: 'Esta mesa está arquivada.' });
  }

  for (const path of ['', '/members', '/characters', '/feed', '/chat', '/encounters', '/scenes', '/world', '/statblocks']) {
    assert.equal((await s.master(`${s.root}${path}`)).status, 200, `master GET ${path}`);
  }
  for (const path of ['', '/members', '/characters', '/feed', '/chat', '/world']) {
    assert.equal((await s.player(`${s.root}${path}`)).status, 200, `player GET ${path}`);
  }
  // Read-only says nothing to someone outside: still a 404.
  assert.equal((await send(s.outsider, `${s.root}/rolls`, 'POST')).status, 404);
});

test('in an archived campaign a player still leaves and the master still removes a member', async () => {
  const s = await setup();
  await archive(s);
  assert.equal((await send(s.player, `${s.root}/members/me`, 'DELETE')).status, 204);

  const { members } = await body<MembersResponse>(await s.master(`${s.root}/members`));
  const bia = members.find((member) => member.name === 'Bia Souza')!;
  assert.equal((await send(s.master, `${s.root}/members/${bia.id}`, 'DELETE')).status, 204);
  assert.deepEqual((await body<MembersResponse>(await s.master(`${s.root}/members`))).members.map((member) => member.role), ['master']);
});

test('the invite code of an archived campaign answers 409 and lets nobody in', async () => {
  const s = await setup();
  const { inviteCode } = await detail(s);
  await archive(s);
  const { outsider } = s;
  const response = await send(outsider, '/api/campaigns/join', 'POST', { code: inviteCode });
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'Esta mesa está arquivada.' });
  assert.equal((await outsider(s.root)).status, 404);

  await unarchive(s);
  assert.equal((await send(outsider, '/api/campaigns/join', 'POST', { code: inviteCode })).status, 201);
});

test('a member who rejoins with the code of an archived campaign is led to it', async () => {
  const s = await setup();
  const { inviteCode } = await detail(s);
  await archive(s);
  assert.equal((await send(s.player, '/api/campaigns/join', 'POST', { code: inviteCode })).status, 200);
});

test('the campaign list and the character gallery say which campaigns are archived', async () => {
  const s = await setup();
  await archive(s);
  for (const request of [s.master, s.player]) {
    const { campaigns } = await body<CampaignsResponse>(await request('/api/campaigns'));
    assert.equal(campaigns.length, 1);
    assert.ok(campaigns[0]!.archivedAt);
  }
  const { characters } = await body<MyCharacterListResponse>(await s.player('/api/me/characters'));
  assert.deepEqual(characters.map((character) => [character.name, Boolean(character.campaignArchivedAt)]), [['Kaelen', true]]);
});

test('every member socket is told when the campaign is archived and reopened', async () => {
  const server = await createTestServer(PROFILES);
  const sockets: WebSocket[] = [];
  try {
    const s = await setup(server);
    for (const code of ['lia', 'rafael'] as const) {
      const socket = connect(server.port, s.campaign.id, await signIn(server, code));
      sockets.push(socket);
      await new Promise((resolve) => socket.once('open', resolve));
    }
    const received = sockets.map((socket) => {
      const types: string[] = [];
      socket.on('message', (data) => {
        const message = JSON.parse(data.toString()) as SocketMessage;
        types.push(message.type === 'session.event' ? message.event.type : message.type);
      });
      return types;
    });
    await archive(s);
    await unarchive(s);
    await until(() => received.every((types) => types.filter((type) => type === 'campaign.changed').length === 2));
    for (const types of received) {
      assert.deepEqual(types.filter((type) => type.startsWith('campaign.')), ['campaign.archived', 'campaign.changed', 'campaign.unarchived', 'campaign.changed']);
    }
  } finally {
    for (const socket of sockets) socket.terminate();
    await server.close();
  }
});

/** A request whose body arrives only when `release` is called: a write held in the middle. */
function heldWrite(request: Request, path: string, method: string, payload: unknown) {
  let release!: () => void;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      release = () => {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(payload)));
        controller.close();
      };
    },
  });
  const response = request(path, { method, body: stream, duplex: 'half' } as RequestInit);
  return { response, release };
}

test('archiving waits for a write already under way and refuses new ones meanwhile; none lands after it', async () => {
  const s = await setup();
  const statePath = `${s.root}/characters/${s.kaelen.id}/state`;
  const held = heldWrite(s.player, statePath, 'PATCH', { hpCurrent: 1 });
  // Let the held write pass the middleware before archiving starts.
  await new Promise((resolve) => setTimeout(resolve, 20));

  let archived = false;
  const archiving = Promise.resolve(archive(s)).then((response) => { archived = true; return response; });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(archived, false, 'archiving waits');
  const meanwhile = await send(s.otherPlayer, `${s.root}/rolls`, 'POST', { expression: '1d20' });
  assert.equal(meanwhile.status, 409, 'a new write is refused while archiving');

  held.release();
  assert.equal((await held.response).status, 200, 'the write under way finishes before the archive');
  assert.equal((await archiving).status, 200);

  const late = await send(s.player, statePath, 'PATCH', { hpCurrent: 2 });
  assert.equal(late.status, 409);
  const { character } = await body<{ character: { hpCurrent: number } }>(await s.player(`${s.root}/characters/${s.kaelen.id}`));
  assert.equal(character.hpCurrent, 1);
});
