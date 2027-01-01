/* Drives the installed Chrome (or Edge) with Node alone, so the project still has no packages to install.
   Clicks are real mouse clicks at the button's place on the screen: a covered or hidden button fails. */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PLACES = [process.env.BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const DEVICES = { computer: { width: 1366, height: 820, mobile: false }, phone: { width: 390, height: 844, mobile: true } };

export async function openChrome() {
  const exe = PLACES.find(p => p && existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found. Put its path in the BROWSER variable.');
  const home = mkdtempSync(path.join(tmpdir(), 'briefready-test-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + home, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((ok, no) => { let all = ''; child.stderr.on('data', d => { all += d; const m = /listening on (ws:\S+)/.exec(all); if (m) ok(m[1]); }); child.on('exit', () => no(new Error('The browser closed: ' + all.slice(0, 300)))); });
  const ws = new WebSocket(address), waiting = new Map(), heard = [];
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0;
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); } else heard.forEach(f => f(m)); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return {
    /* A new page. Without `beside` it gets its own storage, like another person's computer. */
    async page(url, device = 'computer', beside) {
      const context = beside ? beside.context : (await send('Target.createBrowserContext')).browserContextId;
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId: context });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const page = new Page((m, p) => send(m, p, sessionId), context, device);
      heard.push(m => { if (m.sessionId === sessionId) page.hear(m); });
      await page.begin(url);
      return page;
    },
    async close() { child.removeAllListeners('exit'); await send('Browser.close').catch(() => {}); await sleep(300); try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* still in use: the system clears it later */ } }
  };
}

/* Runs in the page before its own code: keeps what was copied, saved or printed, so a test can read it. */
function spy() {
  if (!/^http/.test(location.protocol)) return;
  const keep = window.__test = { copied: '', file: null, name: '', printed: 0, bad: [] };
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: t => { keep.copied = t; return Promise.resolve(); } } });
  const make = URL.createObjectURL; URL.createObjectURL = b => { keep.file = b; return make.call(URL, b); };
  addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[download]'); if (a) { keep.name = a.download; e.preventDefault(); } }, true);
  window.print = () => { keep.printed++; };
  if (localStorage.getItem('briefready-motion') === null) localStorage.setItem('briefready-motion', 'false');
  if (localStorage.getItem('briefready-ai') === null && !/ask-ai/.test(location.search)) localStorage.setItem('briefready-ai', 'false');
}

class Page {
  constructor(send, context, device) { Object.assign(this, { send, context, device, errors: [], requests: [], phone: device === 'phone' }); }
  hear(m) {
    if (m.method === 'Runtime.exceptionThrown') this.errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/Failed to load resource/.test(m.params.entry.text)) this.errors.push(m.params.entry.text);
    if (m.method === 'Network.requestWillBeSent') this.requests.push(m.params.request.url);
    if (m.method === 'Page.javascriptDialogOpening') { this.errors.push('A pop-up opened: ' + m.params.message); this.send('Page.handleJavaScriptDialog', { accept: true }); }
  }
  async begin(url) {
    for (const d of ['Page', 'Runtime', 'Log', 'Network', 'DOM']) await this.send(d + '.enable');
    await this.size(DEVICES[this.device]);
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + spy + ')()' });
    await this.go(url);
  }
  async size({ width, height, mobile }) { await this.send('Emulation.setDeviceMetricsOverride', { width, height, mobile: !!mobile, deviceScaleFactor: 1 }); await this.send('Emulation.setTouchEmulationEnabled', { enabled: !!mobile }); }
  /* Waits for the new page, not the old one, and for its first talk with the server. */
  async ready() { for (let i = 0; i < 200; i++) { await sleep(25); try { if (await this.run(() => !window.__old && document.readyState === 'complete')) { await sleep(150); return; } } catch { /* between pages */ } } throw new Error('The page did not load.'); }
  async go(url) { await this.run(() => { window.__old = true; }); await this.send('Page.navigate', { url: 'about:blank' }); await sleep(30); await this.send('Page.navigate', { url }); await this.ready(); }
  async reload() { await this.run(() => { window.__old = true; }); await this.send('Page.reload'); await this.ready(); }
  async run(fn, ...args) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text);
    return r.result.value;
  }
  async until(what, fn, ...args) { for (let i = 0; i < 160; i++) { if (await this.run(fn, ...args)) return; await sleep(50); } throw new Error('Waited 8 seconds, but it never happened: ' + what); }
  text(selector) { return this.run(s => { const n = document.querySelector(s); return n ? n.innerText.trim() : null; }, selector); }
  count(selector) { return this.run(s => [...document.querySelectorAll(s)].filter(n => n.getClientRects().length).length, selector); }

  /* target: the words on a button or its spoken name, or a selector when it starts with # . or [ */
  async place(target) {
    let why = '';
    for (let i = 0; i < 50; i++) {
      const r = await this.run(t => {
        const scope = document.querySelector('dialog[open]') || document;
        const list = /^[#.[]/.test(t) ? [...document.querySelectorAll(t)] : [...scope.querySelectorAll('button,a,summary,label,select')].filter(n => n.innerText.trim() === t || n.getAttribute('aria-label') === t);
        const n = list.find(x => x.getClientRects().length);
        if (!n) return { why: 'not on the screen' };
        n.scrollIntoView({ block: 'center', behavior: 'instant' });
        const b = n.getBoundingClientRect(), x = b.left + Math.min(b.width / 2, b.width - 1), y = b.top + b.height / 2, top = document.elementFromPoint(x, y);
        if (!top || !(n.contains(top) || top.contains(n) && top.tagName === 'LABEL')) return { why: 'covered by ' + (top ? top.tagName + '#' + top.id + '.' + top.className : 'nothing: it is off the screen') };
        return { x, y };
      }, target);
      if (r.x !== undefined) return r;
      why = r.why; await sleep(50);
    }
    throw new Error('“' + target + '” could not be clicked: ' + why);
  }
  async click(target, times = 1) {
    const { x, y } = await this.place(target);
    for (let i = 1; i <= times; i++) for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: i });
    await sleep(40);
  }
  async fill(selector, text) { await this.click(selector); await this.run(s => document.querySelector(s).select(), selector); if (text) await this.send('Input.insertText', { text }); else await this.key('Backspace'); await sleep(30); }
  async key(key, shift) {
    const code = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8 }[key], more = { key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, ...(key === 'Enter' && { text: '\r' }) };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...more }); await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...more }); await sleep(20);
  }
  choose(selector, value) { return this.run((s, v) => { const n = document.querySelector(s); n.value = v; if (n.value !== v) throw new Error('No such choice: ' + v); n.dispatchEvent(new Event('change', { bubbles: true })); }, selector, value); }
  async attach(selector, ...files) { const { root } = await this.send('DOM.getDocument'); const { nodeId } = await this.send('DOM.querySelector', { nodeId: root.nodeId, selector }); await this.send('DOM.setFileInputFiles', { nodeId, files }); await sleep(80); }
  offline(on) { return this.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); }
  copied() { return this.run(() => window.__test.copied); }
  saved() { return this.run(async () => ({ name: window.__test.name, bytes: window.__test.file.size, text: await window.__test.file.text() })); }
  async picture(file) { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, Buffer.from((await this.send('Page.captureScreenshot')).data, 'base64')); }
}
