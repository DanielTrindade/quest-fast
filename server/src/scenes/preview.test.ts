import test from 'node:test';
import assert from 'node:assert/strict';
import type WebSocket from 'ws';
import { RULER_LIMITS, type SceneResponse, type SceneView, type SocketMessage } from '@quest-fast/shared';
import { body, createTestServer, signIn, testImageBytes } from '../testing.ts';
import { PROFILES, connect, send, setup, until, type Setup } from '../combat/test-setup.ts';

/** A 600 × 400 map; open for the table unless `open` is false. */
async function scene(s: Setup, open = true) {
  const form = new FormData();
  form.set('name', 'Clareira');
  form.set('image', new Blob([await testImageBytes('png', 600, 400)], { type: 'image/png' }), 'mapa.png');
  const response = await s.master(`${s.root}/scenes`, { method: 'POST', body: form });
  assert.equal(response.status, 201);
  const created: SceneView = (await body<SceneResponse>(response)).scene;
  if (open) assert.equal((await send(s.master, `${s.root}/scenes/active`, 'PUT', { sceneId: created.id })).status, 200);
  return { scene: created, path: `${s.root}/scenes/${created.id}` };
}

type Preview = Extract<SocketMessage, { type: 'area.previewing' }>;

function previews(socket: WebSocket): Preview[] {
  const received: Preview[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(data.toString()) as SocketMessage;
    if (message.type === 'area.previewing') received.push(message);
  });
  return received;
}

const sphere = (x: number, y: number) => ({ shape: 'sphere', size: 6, width: 1.5, x, y, angle: 0 });

/** A real server with the master's and two players' sockets, always closed at the end. */
async function withSockets(run: (s: Setup, sockets: { lia: WebSocket; rafael: WebSocket; bia: WebSocket; join: (code: keyof typeof PROFILES) => Promise<WebSocket> }) => Promise<void>) {
  const server = await createTestServer(PROFILES, {});
  const open: WebSocket[] = [];
  try {
    const s = await setup(server);
    const socketOf = async (code: keyof typeof PROFILES) => {
      const socket = connect(server.port, s.campaign.id, await signIn(server, code));
      open.push(socket);
      await new Promise((resolve) => socket.once('open', resolve));
      return socket;
    };
    await run(s, { lia: await socketOf('lia'), rafael: await socketOf('rafael'), bia: await socketOf('bia'), join: socketOf });
  } finally {
    for (const socket of open) socket.terminate();
    await server.close();
  }
}

test('a player draws a reference area and the table watches it, never the author', async () => {
  await withSockets(async (s, { lia, rafael, bia }) => {
    const { scene: opened } = await scene(s);
    const toMaster = previews(lia);
    const toOther = previews(bia);
    const toSelf = previews(rafael);
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(100, 100), done: false }));
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(900, 120), done: true }));
    await until(() => toMaster.length === 2 && toOther.length === 2);
    assert.deepEqual(toOther.map((preview) => [preview.area?.x, preview.area?.y, preview.done]), [[100, 100, false], [600, 120, true]], 'the origin is kept on the map');
    assert.deepEqual(toMaster[0]!.by, { userId: toMaster[0]!.by.userId, name: 'Rafael Costa' });
    assert.equal(toSelf.length, 0);
  });
});

test('a reference area only travels on the scene open for the table, and never one that breaks the rules', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: closed } = await scene(s, false);
    const { scene: opened } = await scene(s);
    const toMaster = previews(lia);
    // The master's other scene, a bad shape, a bad message: all dropped.
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: closed.id, area: sphere(100, 100), done: false }));
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: { ...sphere(100, 100), size: 2 }, done: false }));
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(100, 100), done: 'yes' }));
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(200, 200), done: false }));
    await until(() => toMaster.length === 1);
    assert.equal(toMaster[0]!.area?.x, 200);
  });
});

test('under the fog a master reference area stops reaching the player, and its clear too', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'rect', x: 0, y: 0, width: 300, height: 400 } });
    const toPlayer = previews(rafael);
    const preview = (area: ReturnType<typeof sphere> | null, done = false) =>
      lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area, done }));

    preview(sphere(100, 100));
    preview(sphere(500, 100));
    preview(null);
    // Back in the revealed room, then cleared there.
    preview(sphere(200, 100));
    preview(null);
    await until(() => toPlayer.length === 3);
    assert.deepEqual(toPlayer.map((message) => message.area?.x ?? null), [100, 200, null]);

    // A player's area shows under the fog.
    const toMaster = previews(lia);
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(500, 100), done: false }));
    await until(() => toMaster.length === 1);
  });
});

test('a reference area let go can still be cleared for whoever sees it', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened } = await scene(s);
    const toMaster = previews(lia);
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(100, 100), done: true }));
    rafael.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: null, done: false }));
    await until(() => toMaster.length === 2);
    assert.deepEqual(toMaster.map((message) => [message.area?.x ?? null, message.done]), [[100, true], [null, false]]);
  });
});

test('revealing the fog, or opening another scene, never tells a player of the clear of an area they did not get', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: other } = await scene(s, false);
    const { scene: dark, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    const toPlayer = previews(rafael);
    const preview = (sceneId: string, area: ReturnType<typeof sphere> | null) =>
      lia.send(JSON.stringify({ type: 'area.preview', sceneId, area, done: false }));
    // The socket and the REST routes do not wait for each other: the pong says what came before it was read.
    const read = () => new Promise((resolve) => {
      lia.once('pong', resolve);
      lia.ping();
    });

    preview(dark.id, sphere(100, 100));
    await read();
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    preview(dark.id, null);
    // One the player does see: had the clear leaked, it would have come first.
    preview(dark.id, sphere(200, 100));
    await until(() => toPlayer.length > 0);
    assert.equal(toPlayer[0]!.area?.x, 200, 'revealed after');

    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    preview(dark.id, sphere(100, 100));
    await read();
    await send(s.master, `${s.root}/scenes/active`, 'PUT', { sceneId: other.id });
    preview(other.id, null);
    preview(other.id, sphere(300, 100));
    await until(() => toPlayer.length > 1);
    assert.equal(toPlayer[1]!.area?.x, 300, 'on another scene');
  });
});

test('hiding an area\'s place after it was seen still lets its clear through', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    const toPlayer = previews(rafael);
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(100, 100), done: true }));
    await until(() => toPlayer.length === 1);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: null, done: false }));
    await until(() => toPlayer.length === 2);
    assert.equal(toPlayer[1]!.area, null);
  });
});

test('clearing a reference area after its scene was closed tells nobody', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: next } = await scene(s, false);
    const { scene: closed } = await scene(s);
    const toPlayer = previews(rafael);
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: closed.id, area: sphere(100, 100), done: true }));
    await until(() => toPlayer.length === 1);
    await send(s.master, `${s.root}/scenes/active`, 'PUT', { sceneId: next.id });
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: closed.id, area: null, done: false }));
    // The next one the player gets: a leaked clear would have come first.
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: next.id, area: sphere(200, 200), done: false }));
    await until(() => toPlayer.length > 1);
    assert.equal(toPlayer[1]!.sceneId, next.id);
  });
});

test('whoever joins after an area was drawn is not told of its clear', async () => {
  await withSockets(async (s, { lia, rafael, join }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    const toPresent = previews(rafael);
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(100, 100), done: true }));
    await until(() => toPresent.length === 1);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    const toLate = previews(await join('bia'));
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: null, done: false }));
    await until(() => toPresent.length === 2);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(200, 100), done: false }));
    await until(() => toPresent.length === 3 && toLate.length > 0);
    assert.deepEqual(toPresent.map((message) => message.area?.x ?? null), [100, null, 200]);
    assert.deepEqual(toLate.map((message) => message.area?.x ?? null), [200]);
  });
});

test('the fog is checked where the area goes out, kept on the map', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    const toPlayer = previews(rafael);
    // Past the right edge: it goes out at (600, 100), which is revealed.
    lia.send(JSON.stringify({ type: 'area.preview', sceneId: opened.id, area: sphere(900, 100), done: false }));
    await until(() => toPlayer.length === 1);
    assert.equal(toPlayer[0]!.area?.x, 600);
  });
});

// --- The ruler (#193) ----------------------------------------------------------

type Ruler = Extract<SocketMessage, { type: 'ruler.previewing' }>;

function rulers(socket: WebSocket): Ruler[] {
  const received: Ruler[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(data.toString()) as SocketMessage;
    if (message.type === 'ruler.previewing') received.push(message);
  });
  return received;
}

const ruler = (sceneId: string, points: { x: number; y: number }[] | null, done = false) =>
  JSON.stringify({ type: 'ruler.preview', sceneId, points, done });

test('a player measures and the table watches the path, never the author', async () => {
  await withSockets(async (s, { lia, rafael, bia }) => {
    const { scene: opened } = await scene(s);
    const toMaster = rulers(lia);
    const toOther = rulers(bia);
    const toSelf = rulers(rafael);
    rafael.send(ruler(opened.id, [{ x: 100, y: 100 }, { x: 900, y: -20 }]));
    rafael.send(ruler(opened.id, [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }], true));
    await until(() => toMaster.length === 2 && toOther.length === 2);
    assert.deepEqual(toOther[0]!.points, [{ x: 100, y: 100 }, { x: 600, y: 0 }], 'every point is kept on the map');
    assert.deepEqual([toOther[1]!.points?.length, toOther[1]!.done], [3, true]);
    assert.equal(toMaster[0]!.by.name, 'Rafael Costa');
    assert.equal(toSelf.length, 0);
  });
});

test('a ruler only travels on the scene open for the table', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: closed } = await scene(s, false);
    const { scene: opened } = await scene(s);
    const toPlayer = rulers(rafael);
    lia.send(ruler(closed.id, [{ x: 100, y: 100 }]));
    lia.send(ruler(opened.id, []));
    lia.send(ruler(opened.id, [{ x: 200, y: 200 }]));
    await until(() => toPlayer.length === 1);
    assert.deepEqual([toPlayer[0]!.sceneId, toPlayer[0]!.points], [opened.id, [{ x: 200, y: 200 }]]);
  });
});

test('the master\'s ruler with any point under the fog never reaches a player, nor does its clear', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'rect', x: 0, y: 0, width: 300, height: 400 } });
    const toPlayer = rulers(rafael);
    const lit = { x: 100, y: 100 };
    const dark = { x: 500, y: 100 };
    lia.send(ruler(opened.id, [lit, dark]));
    lia.send(ruler(opened.id, null));
    // A corner in the dark counts, even when both ends are lit.
    lia.send(ruler(opened.id, [lit, dark, { x: 200, y: 300 }], true));
    lia.send(ruler(opened.id, null));
    lia.send(ruler(opened.id, [lit, { x: 200, y: 300 }]));
    lia.send(ruler(opened.id, null));
    await until(() => toPlayer.length === 2);
    assert.deepEqual(toPlayer.map((message) => message.points?.length ?? null), [2, null]);

    // A player's ruler shows to the table wherever it goes.
    const toMaster = rulers(lia);
    rafael.send(ruler(opened.id, [lit, dark]));
    await until(() => toMaster.length === 1);
  });
});

test('revealing the fog, or opening another scene, never tells a player of the clear of a ruler they did not get', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: other } = await scene(s, false);
    const { scene: dark, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    const toPlayer = rulers(rafael);
    // The socket and the REST routes do not wait for each other: the pong says what came before it was read.
    const read = () => new Promise((resolve) => {
      lia.once('pong', resolve);
      lia.ping();
    });
    // An area the player does see, sent after the clear: once it arrives, a leaked clear would have too.
    const handled = previews(rafael);
    const settle = async (sceneId: string) => {
      const before = handled.length;
      lia.send(JSON.stringify({ type: 'area.preview', sceneId, area: sphere(10, 10), done: false }));
      await until(() => handled.length > before);
    };

    lia.send(ruler(dark.id, [{ x: 100, y: 100 }]));
    await read();
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    lia.send(ruler(dark.id, null));
    await settle(dark.id);
    assert.equal(toPlayer.length, 0, 'revealed after');

    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    lia.send(ruler(dark.id, [{ x: 100, y: 100 }]));
    await read();
    await send(s.master, `${s.root}/scenes/active`, 'PUT', { sceneId: other.id });
    lia.send(ruler(other.id, null));
    await settle(other.id);
    assert.equal(toPlayer.length, 0, 'on another scene');
  });
});

test('hiding a ruler\'s place after it was seen still lets its clear through', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    const toPlayer = rulers(rafael);
    lia.send(ruler(opened.id, [{ x: 100, y: 100 }], true));
    await until(() => toPlayer.length === 1);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    lia.send(ruler(opened.id, null));
    await until(() => toPlayer.length === 2);
    assert.equal(toPlayer[1]!.points, null);
  });
});

test('clearing a ruler after its scene was closed tells nobody', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: next } = await scene(s, false);
    const { scene: closed } = await scene(s);
    const toPlayer = rulers(rafael);
    lia.send(ruler(closed.id, [{ x: 100, y: 100 }], true));
    await until(() => toPlayer.length === 1);
    await send(s.master, `${s.root}/scenes/active`, 'PUT', { sceneId: next.id });
    lia.send(ruler(closed.id, null));
    // The next one the player gets: a leaked clear would have come first.
    lia.send(ruler(next.id, [{ x: 200, y: 200 }]));
    await until(() => toPlayer.length > 1);
    assert.equal(toPlayer[1]!.sceneId, next.id);
  });
});

test('whoever joins after a ruler was drawn is not told of its clear', async () => {
  await withSockets(async (s, { lia, rafael, join }) => {
    const { scene: opened, path } = await scene(s);
    await send(s.master, path, 'PATCH', { fogEnabled: true });
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    const toPresent = rulers(rafael);
    lia.send(ruler(opened.id, [{ x: 100, y: 100 }], true));
    await until(() => toPresent.length === 1);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'hide', shape: { kind: 'all' } });
    const toLate = rulers(await join('bia'));
    lia.send(ruler(opened.id, null, false));
    await until(() => toPresent.length === 2);
    await send(s.master, `${path}/fog`, 'POST', { mode: 'reveal', shape: { kind: 'all' } });
    lia.send(ruler(opened.id, [{ x: 200, y: 100 }], false));
    await until(() => toPresent.length === 3 && toLate.length > 0);
    assert.deepEqual(toPresent.map((message) => message.points?.[0]?.x ?? null), [100, null, 200]);
    assert.deepEqual(toLate.map((message) => message.points?.[0]?.x ?? null), [200]);
  });
});

test('the longest path is delivered, and the socket stays open', async () => {
  await withSockets(async (s, { lia, rafael }) => {
    const { scene: opened } = await scene(s);
    const toMaster = rulers(lia);
    const far = RULER_LIMITS.maxCoordinate;
    rafael.send(ruler(opened.id, Array.from({ length: RULER_LIMITS.maxPoints }, () => ({ x: -far, y: -far }))));
    await until(() => toMaster.length === 1);
    assert.equal(toMaster[0]!.points?.length, RULER_LIMITS.maxPoints);
    rafael.send(ruler(opened.id, null));
    await until(() => toMaster.length === 2);
  });
});
