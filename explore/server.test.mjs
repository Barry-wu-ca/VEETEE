import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { playerServer } from './server.mjs';

async function listen(server, context) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('public player and resources enforce the three access states', async context => {
  const dir = await mkdtemp(join(tmpdir(), 'veetee-pass-test-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const grantFile = join(dir, 'grants.json');
  await writeFile(join(dir, 'moraine-lake-offline.zip'), 'test archive');
  const start = new Date(Date.now() - 86400000).toISOString();
  const end = new Date(Date.now() + 86400000).toISOString();
  const baseGrant = { product: 'single-trip-pass', sceneId: 'moraine-lake', startsAt: start, expiresAt: end, status: 'active' };
  await writeFile(grantFile, JSON.stringify([
    { ...baseGrant, memberId: 'paid' },
    { ...baseGrant, memberId: 'free', sceneId: 'wrong-scene' },
    { ...baseGrant, memberId: 'free', expiresAt: start },
    { ...baseGrant, memberId: 'free', status: 'refunded' },
    { ...baseGrant, memberId: 'free', startsAt: end },
  ]));
  const accountUrl = await listen(createServer((request, response) => {
    const token = (request.headers.authorization || '').slice(7);
    response.setHeader('Content-Type', 'application/json');
    if (!['free', 'paid'].includes(token)) {
      response.statusCode = 401;
      return response.end('{}');
    }
    response.end(JSON.stringify({ code: '200', data: { webUserInfo: { id: token, name: 'Explorer' } } }));
  }), context);
  const base = await listen(playerServer({ accountUrl, grantFile, privateAssets: dir }), context);
  const path = base + '/explore/moraine-lake';

  function get(suffix = '', token, method = 'GET') {
    const cookie = token ? 'userInfo=' + encodeURIComponent(JSON.stringify({ token, id: 'paid' })) : '';
    return fetch(path + suffix, { method, headers: { cookie }, redirect: 'manual' });
  }
  const page = await get();
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Moraine Lake/);
  assert.equal((await get('/')).status, 308);
  assert.deepEqual(await (await get('/access')).json(), { user: null, passExpiresAt: null });
  assert.equal((await get('/offline')).status, 401);
  assert.equal((await get('/guide/en')).status, 401);
  assert.equal((await get('/hd', 'invalid')).status, 401);

  const free = await (await get('/access', 'free')).json();
  assert.equal(free.user.viewpointKey, 'free');
  assert.equal(free.passExpiresAt, null);
  assert.equal((await get('/guide/en', 'free', 'HEAD')).status, 404);
  assert.equal((await get('/offline', 'free')).status, 403);
  assert.equal((await get('/headset', 'free')).status, 403);

  const paid = await (await get('/access', 'paid')).json();
  assert.equal(paid.passExpiresAt, end);
  const pack = await get('/offline', 'paid');
  assert.equal(pack.status, 200);
  assert.equal(pack.headers.get('cache-control'), 'private, no-store');
  assert.equal(await pack.text(), 'test archive');
  assert.equal((await get('/headset', 'paid')).status, 200);
  assert.equal((await get('/hd', 'paid')).status, 404);
  await writeFile(grantFile, '[]');
  assert.equal((await get('/offline', 'paid')).status, 403);
});
