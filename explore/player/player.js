import { strings } from './strings.js';

const base = '/explore/moraine-lake';
const language = document.querySelector('#language');
const account = document.querySelector('#account');
const tools = [...document.querySelectorAll('[data-tool]')];
const panel = document.querySelector('#panel');
const primary = document.querySelector('#primary');
const secondary = document.querySelector('#secondary');
const dismiss = document.querySelector('#dismiss');
const audio = document.querySelector('#guide-audio');
const notice = document.querySelector('#notice');
const signIn = '/login';
const register = '/register';
const pricing = '/pricing';
const day = 86400000;

let access = { user: null, passExpiresAt: null };
let viewer;
let expiryTimer;
let hadPass = false;
let text;

function defaultLanguage() {
  const lang = document.cookie.split(';').map(cookie => cookie.trim()).find(cookie => cookie.startsWith('Lang='))?.slice(5);
  const requested = new URL(location.href).searchParams.get('lang') || lang || navigator.language;
  const short = requested.toLowerCase().slice(0, 2);
  return Object.hasOwn(strings, short) ? short : 'en';
}

function activePass() {
  return Boolean(access.user && Date.parse(access.passExpiresAt) > Date.now());
}

function signLink(label, href) {
  const link = document.createElement('a');
  link.textContent = label;
  link.href = href;
  return link;
}

function renderAccess() {
  const paid = activePass();
  if (hadPass && !paid) viewer?.resetHD();
  hadPass = paid;
  account.replaceChildren();
  if (!access.user) account.append(signLink(text.signIn, signIn), signLink(text.signUp, register));
  else {
    const name = access.user.name.trim();
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.setAttribute('aria-label', name || text.member);
    avatar.textContent = name ? [...name][0].toUpperCase() : 'V';
    account.append(avatar);
    const status = document.createElement('span');
    status.className = 'pass';
    status.textContent = paid ? text.active(Math.ceil((Date.parse(access.passExpiresAt) - Date.now()) / day)) : text.member;
    account.append(status);
  }
  for (const button of tools) {
    const isFree = ['save', 'guide'].includes(button.dataset.tool);
    const locked = !access.user || (!isFree && !paid);
    button.querySelector('.lock').hidden = !locked;
    button.dataset.locked = String(locked);
  }
  clearTimeout(expiryTimer);
  if (paid) {
    const remaining = Date.parse(access.passExpiresAt) - Date.now();
    expiryTimer = setTimeout(renderAccess, Math.max(10, remaining % day || day));
  }
}

function setLanguage(code) {
  text = strings[code];
  document.documentElement.lang = code === 'zh' ? 'zh-CN' : code;
  language.value = code;
  document.querySelectorAll('[data-text]').forEach(el => { el.textContent = text[el.dataset.text]; });
  renderAccess();
}

async function refreshAccess() {
  try {
    const response = await fetch(base + '/access', { cache: 'no-store' });
    if (!response.ok) throw new Error('Account status unavailable');
    access = await response.json();
  } catch {
    access = { user: null, passExpiresAt: null };
    notice.textContent = text.accessError;
  }
  renderAccess();
}

function showPanel(title, copy, options = {}) {
  document.querySelector('#panel-title').textContent = title;
  document.querySelector('#panel-copy').textContent = copy;
  dismiss.textContent = options.dismiss || text.close;
  primary.hidden = !options.primary;
  secondary.hidden = !options.secondary;
  if (options.primary) [primary.textContent, primary.href] = options.primary;
  if (options.secondary) [secondary.textContent, secondary.href] = options.secondary;
  audio.hidden = !options.audio;
  if (options.audio) audio.src = options.audio;
  if (!panel.open) panel.showModal();
}

function showLock(tool) {
  if (!access.user && ['save', 'guide'].includes(tool)) {
    showPanel(text.guestTitle, text.guestCopy, {
      primary: [text.register, register], secondary: [text.signIn, signIn], dismiss: text.browse,
    });
  } else if (!access.user) {
    showPanel(text.guestPremium, text.guestCopy, {
      primary: [text.passes, pricing], secondary: [text.signIn, signIn], dismiss: text.browse,
    });
  } else {
    showPanel(text.freeTitle, text.freeCopy, { primary: [text.passes, pricing], dismiss: text.later });
  }
}

async function activate(tool) {
  notice.textContent = '';
  const free = ['save', 'guide'].includes(tool);
  if (!access.user || (!free && !activePass())) return showLock(tool);
  if (tool === 'save') {
    if (!viewer) return showPanel(text.save, text.webgl);
    try {
      localStorage.setItem('veetee:scene:' + base + ':' + access.user.viewpointKey, JSON.stringify(viewer.getView()));
      notice.textContent = text.saved;
      restore.hidden = false;
    } catch { notice.textContent = text.unavailable; }
    return;
  }

  const path = base + '/' + tool + (tool === 'guide' ? '/' + language.value : '');
  const response = await fetch(path, { method: tool === 'hd' || tool === 'headset' ? 'GET' : 'HEAD' });
  if (response.status === 401 || response.status === 403) {
    await refreshAccess();
    return showLock(tool);
  }
  if (tool === 'guide') {
    const copy = response.ok ? text.guideText : text.guideUnavailable + ' ' + text.guideText;
    return showPanel(text.guide, copy, { audio: response.ok ? path : undefined });
  }
  if (!response.ok) return showPanel(text[tool], text.unavailable);
  if (tool === 'offline') return showPanel(text.offline, '', { primary: [text.download, path] });
  if (tool === 'headset') {
    if (!viewer || !await viewer.enterHeadset()) showPanel(text.headset, text.headsetHint);
    return;
  }
  if (!viewer) return showPanel(text.hd, text.webgl);
  const bytes = await response.blob();
  if (!activePass()) return showLock(tool);
  await viewer.loadHD(bytes);
  if (activePass()) notice.textContent = text.hdLoaded;
}

const restore = document.createElement('button');
restore.hidden = true;
restore.dataset.text = 'restore';
restore.addEventListener('click', () => {
  if (!access.user || !viewer) return;
  try {
    const position = JSON.parse(localStorage.getItem('veetee:scene:' + base + ':' + access.user.viewpointKey));
    if (Array.isArray(position) && position.length === 3 && position.every(Number.isFinite)) {
      viewer.setView(position);
      notice.textContent = text.restored;
    }
  } catch { notice.textContent = text.unavailable; }
});
document.querySelector('.tools').append(restore);

setLanguage(defaultLanguage());
language.addEventListener('change', () => setLanguage(language.value));
dismiss.addEventListener('click', () => panel.close());
panel.addEventListener('close', () => {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
});
for (const button of tools) {
  button.addEventListener('click', () => activate(button.dataset.tool)
    .catch(() => showPanel(text[button.dataset.tool], text.unavailable)));
}

function syncAccess() {
  refreshAccess().then(() => {
    try {
      restore.hidden = !access.user || !localStorage.getItem('veetee:scene:' + base + ':' + access.user.viewpointKey);
    } catch { restore.hidden = true; }
  });
}
syncAccess();
window.addEventListener('pageshow', event => { if (event.persisted) syncAccess(); });

const motion = document.querySelector('#motion');
import('./scene.js').then(({ makeViewer }) => {
  viewer = makeViewer(document.querySelector('#scene'));
  if ('DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches) {
    motion.hidden = false;
    motion.addEventListener('click', async () => {
      try {
        if (await viewer.startMotion()) motion.hidden = true;
        else notice.textContent = text.unavailable;
      } catch { notice.textContent = text.unavailable; }
    });
  }
}).catch(error => {
  console.warn('The 3D viewer could not start.', error);
  document.querySelector('#scene-warning').hidden = false;
});
