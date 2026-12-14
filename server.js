// خادم متجر الأولى — بدون أي مكتبات خارجية (Node.js فقط)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const ROOT = __dirname, DATA = path.join(ROOT, 'data'), UPLOADS = path.join(ROOT, 'uploads');
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(UPLOADS, { recursive: true });

// ---------- تخزين JSON (كتابة آمنة ومتسلسلة) ----------
const cache = {}; const queues = {};
const file = n => path.join(DATA, n + '.json');
function load(n, def) {
  if (cache[n]) return cache[n];
  try { cache[n] = JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { cache[n] = def; }
  return cache[n];
}
function save(n) {
  queues[n] = (queues[n] || Promise.resolve()).then(async () => {
    const tmp = file(n) + '.tmp';
    await fs.promises.writeFile(tmp, JSON.stringify(cache[n], null, 2));
    await fs.promises.rename(tmp, file(n));
  }).catch(e => console.error('save error', e));
  return queues[n];
}
const products = () => load('products', []);
const services = () => load('services', []);
const settings = () => load('settings', {});
const orders = () => load('orders', []);
const nextId = list => list.reduce((m, x) => Math.max(m, +x.id || 0), 0) + 1;

// ---------- كلمة المرور والجلسات ----------
function hash(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
}
function check(pw, stored) {
  const [salt, h] = String(stored || '').split(':'); if (!salt) return false;
  const a = Buffer.from(hash(pw, salt).split(':')[1], 'hex'), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const auth = load('auth', null);
if (!auth || !auth.hash) {
  cache.auth = { hash: hash(process.env.ADMIN_PASSWORD || 'admin123') }; save('auth');
  console.log('كلمة مرور لوحة التحكم الافتراضية: ' + (process.env.ADMIN_PASSWORD ? '(من ADMIN_PASSWORD)' : 'admin123 — غيّرها من الإعدادات'));
}
const sessions = new Map(); // token -> expiry
const fails = new Map();    // ip -> {n, until}
function authed(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, '');
  const e = sessions.get(t); if (!e) return false;
  if (e < Date.now()) { sessions.delete(t); return false; }
  return true;
}

// ---------- أدوات ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const send = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(b); };
function body(req, limit = 1e6) {
  return new Promise((ok, no) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { no(Object.assign(new Error('كبير جداً'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', no);
  });
}
const json = async req => { try { return JSON.parse((await body(req)).toString() || '{}'); } catch (e) { throw Object.assign(new Error(e.code === 413 ? 'كبير جداً' : 'JSON غير صالح'), { code: e.code || 400 }); } };
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const num = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
const bool = (v, d = true) => v === undefined ? d : !!v;
const imgUrl = v => { v = str(v, 300); return /^\/uploads\/[\w.\-]+$/.test(v) || /^https?:\/\//.test(v) ? v : ''; };

function cleanProduct(b, old = {}) {
  return {
    id: old.id, name: str(b.name, 120) || old.name || 'منتج جديد', cat: str(b.cat, 60) || 'عام', desc: str(b.desc, 400),
    image: b.image !== undefined ? imgUrl(b.image) : old.image || '', price: num(b.price), discount: num(b.discount),
    colors: str(b.colors, 200), sizes: str(b.sizes, 200), note: str(b.note, 300), internalNote: str(b.internalNote, 1000),
    visible: bool(b.visible), inStock: bool(b.inStock)
  };
}
function cleanService(b, old = {}) {
  return { id: old.id, name: str(b.name, 100) || 'خدمة جديدة', desc: str(b.desc, 300), image: b.image !== undefined ? imgUrl(b.image) : old.image || '',
    link: str(b.link, 100).startsWith('#') ? str(b.link, 100) : '', message: str(b.message, 300), visible: bool(b.visible) };
}
const effective = p => p.price == null ? null : (p.discount != null && p.discount < p.price ? p.discount : p.price);

// ---------- الواجهة العامة ----------
const publicProduct = p => ({ id: p.id, name: p.name, cat: p.cat, desc: p.desc, image: p.image, price: p.price, discount: p.discount,
  colors: p.colors, sizes: p.sizes, note: p.note, inStock: p.inStock });
const orderRate = new Map();

async function api(req, res, url) {
  const m = req.method, p = url.pathname;

  if (m === 'GET' && p === '/api/store') {
    return send(res, 200, { settings: settings(), services: services().filter(s => s.visible !== false),
      products: products().filter(x => x.visible !== false).map(publicProduct) });
  }

  if (m === 'POST' && p === '/api/orders') {
    const ip = req.socket.remoteAddress, now = Date.now();
    const r = (orderRate.get(ip) || []).filter(t => now - t < 600000);
    if (r.length >= 10) return send(res, 429, { error: 'طلبات كثيرة، حاول لاحقاً' });
    orderRate.set(ip, [...r, now]);
    const b = await json(req);
    const c = b.customer || {};
    const customer = { name: str(c.name, 80), phone: str(c.phone, 30), city: str(c.city, 60), address: str(c.address, 300) };
    if (!customer.name || !customer.phone) return send(res, 400, { error: 'الاسم ورقم الجوال مطلوبان' });
    const items = [];
    for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
      const pr = products().find(x => x.id === +it.id && x.visible !== false);
      if (!pr || !pr.inStock) continue;
      const qty = Math.min(999, Math.max(1, parseInt(it.qty) || 1));
      items.push({ id: pr.id, name: pr.name, image: pr.image, qty, unitPrice: effective(pr), color: str(it.color, 60), size: str(it.size, 60), note: str(it.note, 300) });
    }
    if (!items.length) return send(res, 400, { error: 'السلة فارغة أو المنتجات غير متوفرة' });
    const total = items.reduce((s, i) => s + (i.unitPrice || 0) * i.qty, 0);
    const o = { id: nextId(orders()), createdAt: new Date().toISOString(), status: 'new', customer, items, total,
      hasUnpriced: items.some(i => i.unitPrice == null), note: str(b.note, 500), adminNote: '' };
    orders().push(o); await save('orders');
    return send(res, 201, { order: o });
  }

  // ----- الإدارة -----
  if (m === 'POST' && p === '/api/admin/login') {
    const ip = req.socket.remoteAddress, f = fails.get(ip);
    if (f && f.until > Date.now()) return send(res, 429, { error: 'محاولات كثيرة، انتظر قليلاً' });
    const b = await json(req);
    if (!check(str(b.password, 200), load('auth').hash)) {
      const n = (f ? f.n : 0) + 1; fails.set(ip, { n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
      return send(res, 401, { error: 'كلمة المرور غير صحيحة' });
    }
    fails.delete(ip);
    const t = crypto.randomBytes(24).toString('hex'); sessions.set(t, Date.now() + 12 * 3600e3);
    return send(res, 200, { token: t });
  }
  if (!p.startsWith('/api/admin/')) return send(res, 404, { error: 'غير موجود' });
  if (!authed(req)) return send(res, 401, { error: 'غير مصرح' });

  if (m === 'GET' && p === '/api/admin/data') return send(res, 200, { settings: settings(), services: services(), products: products(), orders: orders() });

  if (m === 'POST' && p === '/api/admin/logout') { sessions.delete((req.headers.authorization || '').replace(/^Bearer /, '')); return send(res, 200, { ok: true }); }

  if (m === 'POST' && p === '/api/admin/password') {
    const b = await json(req);
    if (!check(str(b.current, 200), load('auth').hash)) return send(res, 400, { error: 'كلمة المرور الحالية غير صحيحة' });
    if (str(b.next, 200).length < 6) return send(res, 400, { error: 'كلمة المرور الجديدة قصيرة (6 أحرف على الأقل)' });
    cache.auth = { hash: hash(str(b.next, 200)) }; await save('auth'); return send(res, 200, { ok: true });
  }

  if (m === 'PUT' && p === '/api/admin/settings') {
    const b = await json(req), s = settings();
    for (const k of ['storeName', 'storeNameEn', 'currency', 'email', 'city', 'heroTitle1', 'heroTitle2', 'heroText', 'deliveryText', 'storeSub', 'orderGreeting'])
      if (b[k] !== undefined) s[k] = str(b[k], 300);
    if (b.whatsapp !== undefined) s.whatsapp = str(b.whatsapp, 30).replace(/\D/g, '');
    if (b.logo !== undefined) s.logo = imgUrl(b.logo);
    await save('settings'); return send(res, 200, s);
  }

  if (m === 'POST' && p === '/api/admin/upload') {
    const ct = (req.headers['content-type'] || '').split(';')[0];
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[ct];
    if (!ext) return send(res, 400, { error: 'نوع الصورة غير مدعوم' });
    const buf = await body(req, 10e6);
    const name = Date.now().toString(36) + crypto.randomBytes(4).toString('hex') + '.' + ext;
    await fs.promises.writeFile(path.join(UPLOADS, name), buf);
    return send(res, 201, { url: '/uploads/' + name });
  }

  // CRUD عام للمنتجات والخدمات
  const col = { products: [products, cleanProduct], services: [services, cleanService] };
  let mm = /^\/api\/admin\/(products|services)(?:\/(\d+|reorder|bulk-price))?$/.exec(p);
  if (mm) {
    const [list, clean] = col[mm[1]], L = list(), id = mm[2];
    if (m === 'POST' && !id) { const b = await json(req); const x = clean(b); x.id = nextId(L); L.push(x); await save(mm[1]); return send(res, 201, x); }
    if (m === 'POST' && id === 'reorder') {
      const ids = (await json(req)).ids || []; const pos = new Map(ids.map((v, i) => [+v, i]));
      L.sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6)); await save(mm[1]); return send(res, 200, L);
    }
    if (m === 'POST' && id === 'bulk-price' && mm[1] === 'products') {
      const b = await json(req), pct = Number(b.percent);
      if (!Number.isFinite(pct) || pct <= -100 || pct > 1000) return send(res, 400, { error: 'نسبة غير صالحة' });
      let n = 0; const f = v => Math.round(v * (1 + pct / 100) * 100) / 100;
      for (const x of L) if ((!b.cat || x.cat === b.cat) && x.price != null) { x.price = f(x.price); if (x.discount != null) x.discount = f(x.discount); n++; }
      await save('products'); return send(res, 200, { updated: n, products: L });
    }
    const i = L.findIndex(x => x.id === +id);
    if (id && i < 0) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PUT' && id) {
      const b = await json(req), old = L[i];
      L[i] = clean({ ...old, ...b, image: b.image !== undefined ? b.image : old.image }, old); L[i].id = old.id;
      await save(mm[1]); return send(res, 200, L[i]);
    }
    if (m === 'DELETE' && id) { L.splice(i, 1); await save(mm[1]); return send(res, 200, { ok: true }); }
  }

  mm = /^\/api\/admin\/orders\/(\d+)$/.exec(p);
  if (mm) {
    const L = orders(), i = L.findIndex(x => x.id === +mm[1]);
    if (i < 0) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PATCH') {
      const b = await json(req);
      if (['new', 'confirmed', 'delivered', 'cancelled'].includes(b.status)) L[i].status = b.status;
      if (b.adminNote !== undefined) L[i].adminNote = str(b.adminNote, 1000);
      await save('orders'); return send(res, 200, L[i]);
    }
    if (m === 'DELETE') { L.splice(i, 1); await save('orders'); return send(res, 200, { ok: true }); }
  }
  return send(res, 404, { error: 'غير موجود' });
}

// ---------- الملفات الثابتة ----------
function serve(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/admin') { res.writeHead(302, { Location: '/admin/' }); return res.end(); }
  let base = PUB;
  if (p.startsWith('/uploads/')) { base = UPLOADS; p = p.slice(8); }
  else if (p.startsWith('/admin/')) { base = path.join(ROOT, 'admin'); p = p.slice(6); }
  if (p.endsWith('/')) p += 'index.html';
  const full = path.join(base, p);
  if (!full.startsWith(base + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': base === UPLOADS ? 'public, max-age=86400' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}
const PUB = path.join(ROOT, 'public');

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    serve(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, e.code >= 400 && e.code < 500 ? e.code : 500, { error: e.message || 'خطأ في الخادم' });
  }
}).listen(PORT, () => console.log(`المتجر:  http://localhost:${PORT}\nالإدارة: http://localhost:${PORT}/admin/`));
