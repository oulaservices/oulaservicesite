// طبقة التخزين: ملفات محلية (تشغيل على جهازك) أو Vercel Blob (على Vercel)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const rid = () => crypto.randomBytes(6).toString('hex');
const seed = (n, def) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, n + '.json'), 'utf8')); } catch { return def; } };
const DEFAULTS = { products: [], services: [], settings: {} };

// ---------------- محلي ----------------
function fileStore() {
  const UP = path.join(ROOT, 'public', 'uploads');
  const cache = {}, queues = {};
  const f = n => path.join(DATA, n + '.json');
  const load = (n, def) => { if (cache[n] === undefined) { try { cache[n] = JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch { cache[n] = def; } } return cache[n]; };
  const save = n => (queues[n] = (queues[n] || Promise.resolve()).then(async () => {
    await fs.promises.mkdir(DATA, { recursive: true });
    await fs.promises.writeFile(f(n) + '.tmp', JSON.stringify(cache[n], null, 2));
    await fs.promises.rename(f(n) + '.tmp', f(n));
  }).catch(e => console.error('save', e)));
  return {
    name: 'file',
    async getDoc(n) { return load(n, DEFAULTS[n]); },
    async setDoc(n, v) { cache[n] = v; await save(n); },
    async listOrders() { return load('orders', []); },
    async addOrder(o) { const L = load('orders', []); o.id = L.reduce((m, x) => Math.max(m, x.id), 0) + 1; L.push(o); await save('orders'); return o; },
    async updateOrder(o) { const L = load('orders', []); const i = L.findIndex(x => x.id === o.id); if (i >= 0) L[i] = o; await save('orders'); },
    async deleteOrder(id) { const L = load('orders', []); const i = L.findIndex(x => x.id === id); if (i >= 0) L.splice(i, 1); await save('orders'); },
    async getAuth() { return (load('auth', null) || {}).hash || null; },
    async setAuth(hash) { cache.auth = { hash }; await save('auth'); },
    async upload(buf, ext) {
      await fs.promises.mkdir(UP, { recursive: true });
      const name = Date.now().toString(36) + rid() + '.' + ext;
      await fs.promises.writeFile(path.join(UP, name), buf); return '/uploads/' + name;
    }
  };
}

// ---------------- Vercel Blob ----------------
const TOKEN = process.env.BLOB_READ_WRITE_TOKEN || process.env[Object.keys(process.env).find(k => /_READ_WRITE_TOKEN$/.test(k)) || ''];
function blobStore() {
  const blob = require('@vercel/blob');
  const put = (p, b, o = {}) => blob.put(p, b, { ...o, token: TOKEN }), list = o => blob.list({ ...o, token: TOKEN }), del = u => blob.del(u, { token: TOKEN });
  const urls = {}, memo = {};
  const fetchJSON = async url => { const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('blob ' + r.status); return r.json(); };
  async function listAll(prefix) {
    const out = []; let cursor;
    do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
    return out;
  }
  const putJSON = (p, v, opts = {}) => put(p, JSON.stringify(v), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, ...opts });
  const orderId = p => +/^orders\/(\d+)-/.exec(p)?.[1];
  return {
    name: 'blob',
    async getDoc(n) {
      const p = `doc/${n}.json`;
      if (memo[n] && Date.now() - memo[n].t < 8000) return structuredClone(memo[n].v);
      try {
        if (!urls[n]) { const b = (await list({ prefix: p, limit: 5 })).blobs.find(x => x.pathname === p); if (b) urls[n] = b.url; }
        if (urls[n]) { const v = await fetchJSON(urls[n]); memo[n] = { t: Date.now(), v }; return structuredClone(v); }
      } catch (e) { console.error('getDoc', n, e.message); }
      return seed(n, DEFAULTS[n]); // لم تُحفظ بعد → البيانات الأولية المرفقة
    },
    async setDoc(n, v) { const r = await putJSON(`doc/${n}.json`, v); urls[n] = r.url; memo[n] = { t: Date.now(), v: structuredClone(v) }; },
    async listOrders() {
      const bl = (await listAll('orders/')).sort((a, b) => orderId(a.pathname) - orderId(b.pathname)).slice(-300);
      const all = await Promise.all(bl.map(b => fetchJSON(b.url).catch(() => null)));
      return all.filter(Boolean);
    },
    async addOrder(o) {
      const bl = await listAll('orders/'); o.id = bl.reduce((m, b) => Math.max(m, orderId(b.pathname) || 0), 0) + 1;
      await putJSON(`orders/${o.id}-${rid()}${rid()}.json`, o, { cacheControlMaxAge: 60 }); return o;
    },
    async updateOrder(o) {
      const b = (await listAll(`orders/${o.id}-`))[0]; if (b) await putJSON(b.pathname, o);
    },
    async deleteOrder(id) { const bl = await listAll(`orders/${id}-`); if (bl.length) await del(bl.map(b => b.url)); },
    async getAuth() {
      const b = (await listAll('secret/auth-'))[0]; if (!b) return null;
      try { return (await fetchJSON(b.url)).hash; } catch { return null; }
    },
    async setAuth(hash) {
      const old = await listAll('secret/auth-');
      await put(`secret/auth-${rid()}${rid()}.json`, JSON.stringify({ hash }), { access: 'public', contentType: 'application/json', addRandomSuffix: false });
      if (old.length) await del(old.map(b => b.url));
    },
    async upload(buf, ext, ct) {
      const r = await put(`uploads/${Date.now().toString(36)}${rid()}.${ext}`, buf, { access: 'public', contentType: ct, addRandomSuffix: false }); return r.url;
    }
  };
}

const onVercel = !!process.env.VERCEL;
module.exports = () => {
  if (onVercel) {
    if (!TOKEN) return { name: 'none', readonly: true,
      async getDoc(n) { return seed(n, DEFAULTS[n]); } };
    return blobStore();
  }
  return fileStore();
};
