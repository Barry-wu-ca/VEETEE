import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const root = fileURLToPath(new URL('.', import.meta.url));
const scenePath = '/explore/moraine-lake';
const assets = new Map([
  ['/explore/player/player.css', ['player/player.css', 'text/css; charset=utf-8']],
  ['/explore/player/player.js', ['player/player.js', 'text/javascript; charset=utf-8']],
  ['/explore/player/scene.js', ['player/scene.js', 'text/javascript; charset=utf-8']],
  ['/explore/player/strings.js', ['player/strings.js', 'text/javascript; charset=utf-8']],
  ...['three.module.js', 'three.core.js'].map(name => [
    '/explore/player/vendor/' + name,
    ['node_modules/three/build/' + name, 'text/javascript; charset=utf-8'],
  ]),
  ['/explore/player/vendor/controls/OrbitControls.js', ['node_modules/three/examples/jsm/controls/OrbitControls.js', 'text/javascript; charset=utf-8']],
  ['/explore/player/vendor/spark.module.min.js', ['node_modules/@sparkjsdev/spark/dist/spark.module.min.js', 'text/javascript; charset=utf-8']],
]);

const passResources = {
  hd: ['moraine-lake-hd.spz', 'application/octet-stream'],
  offline: ['moraine-lake-offline.zip', 'application/zip'],
};

const guest = { user: null, passExpiresAt: null };

function readCookie(request, name) {
  const part = (request.headers.cookie || '').split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}

function accountToken(request) {
  try {
    const token = JSON.parse(readCookie(request, 'userInfo'))?.token;
    return typeof token === 'string' && /^[\x21-\x7e]{1,4096}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

async function accessFor(request, config) {
  const token = accountToken(request);
  if (!token) return guest;

  const upstream = await fetch(config.accountUrl, {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(4000),
    redirect: 'error',
  });
  if (upstream.status === 401 || upstream.status === 403) return guest;
  if (!upstream.ok) throw new Error('Account API unavailable');
  const account = await upstream.json();
  const user = account.data?.webUserInfo;
  if (String(account.code) !== '200' || typeof user?.id !== 'string' || !user.id) {
    throw new Error('Unexpected account response');
  }

  const grants = config.grantFile ? JSON.parse(await readFile(config.grantFile, 'utf8')) : [];
  if (!Array.isArray(grants)) throw new Error('Pass store must be an array');
  const now = Date.now();
  const expires = grants.filter(grant => grant?.product === 'single-trip-pass'
    && grant.memberId === user.id && grant.sceneId === 'moraine-lake'
    && grant.status === 'active' && Date.parse(grant.startsAt) <= now
    && Date.parse(grant.expiresAt) > now)
    .reduce((latest, grant) => Math.max(latest, Date.parse(grant.expiresAt)), 0);

  return {
    user: { name: typeof user.name === 'string' ? user.name : '', viewpointKey: user.id },
    passExpiresAt: expires ? new Date(expires).toISOString() : null,
  };
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function sendFile(response, path, type, options = {}) {
  const file = await stat(path).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!file?.isFile()) return json(response, 404, { error: 'Not available' });
  response.writeHead(200, {
    'Content-Type': type,
    'Content-Length': file.size,
    ...(options.download ? { 'Content-Disposition': 'attachment; filename="' + options.download + '"' } : {}),
  });
  if (options.head) return response.end();
  await pipeline(createReadStream(path), response);
}

export function playerServer(config) {
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (!['GET', 'HEAD'].includes(request.method)) return json(response, 405, { error: 'Method not allowed' });
      const head = request.method === 'HEAD';
      if (pathname === scenePath + '/') {
        response.writeHead(308, { Location: scenePath });
        return response.end();
      }
      if (pathname === scenePath) return await sendFile(response, join(root, 'player/index.html'), 'text/html; charset=utf-8', { head });
      if (assets.has(pathname)) {
        const [file, type] = assets.get(pathname);
        return await sendFile(response, join(root, file), type, { head });
      }

      const route = pathname.slice(scenePath.length + 1);
      if (!pathname.startsWith(scenePath + '/')) return json(response, 404, { error: 'Not found' });
      const guide = /^guide\/(en|fr|zh)$/.exec(route);
      const resource = Object.hasOwn(passResources, route) ? passResources[route] : null;
      if (route !== 'access' && route !== 'headset' && !guide && !resource) {
        return json(response, 404, { error: 'Not found' });
      }
      const access = await accessFor(request, config);
      if (route === 'access') return json(response, 200, access);
      if (!access.user) return json(response, 401, { error: 'Sign in required' });
      if (!guide && !access.passExpiresAt) return json(response, 403, { error: 'Active pass required' });
      if (route === 'headset') return json(response, 200, { allowed: true });
      if (!config.privateAssets) return json(response, 404, { error: 'Not available' });
      const [filename, type] = guide ? ['moraine-lake-guide-' + guide[1] + '.mp3', 'audio/mpeg'] : resource;
      return await sendFile(response, join(config.privateAssets, filename), type, {
        head,
        download: route === 'offline' ? filename : undefined,
      });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      console.error('Explore player request failed:', error.name, error.code || '');
      json(response, 503, { error: 'Temporarily unavailable' });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  playerServer({
    accountUrl: process.env.VEETEE_ACCOUNT_URL || 'https://veeteetravel.com/api/web/account/info',
    grantFile: process.env.VEETEE_PASS_FILE,
    privateAssets: process.env.VEETEE_PRIVATE_SCENES,
  }).listen(Number(process.env.PORT || 4173), '127.0.0.1');
}
