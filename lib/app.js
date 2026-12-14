// منطق واجهة API — يعمل محلياً (server.js) وعلى Vercel (api/[...path].js)
const crypto = require('crypto');
const store = require('./store')();

// ---------- كلمة المرور والجلسات (بدون حالة في الذاكرة) ----------
const INIT_PW = process.env.ADMIN_PASSWORD || 'admin123';
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
function check(pw, stored) {
  const [salt, h] = String(stored || '').split(':'); if (!salt) return false;
  const a = Buffer.from(hash(pw, salt).split(':')[1], 'hex'), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const secret = stored => crypto.createHash('sha256').update((stored || 'init:' + INIT_PW) + (process.env.SESSION_SECRET || '')).digest();
const sign = (exp, stored) => crypto.createHmac('sha256', secret(stored)).update(String(exp)).digest('hex');
async function authed(req) {
  const t = (req.headers.authorization || '').replace(/^Bearer /, ''), [exp, sig] = t.split('.');
  if (!exp || !sig || +exp < Date.now()) return false;
  return eq(sig, sign(exp, await store.getAuth()));
}
const fails = new Map(), orderRate = new Map();

// ---------- أدوات ----------
const send = (res, code, obj, cache) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache || 'no-store' }); res.end(JSON.stringify(obj)); };
function body(req, limit = 1e6) {
  return new Promise((ok, no) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > limit) { no(Object.assign(new Error('الحجم كبير جداً'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', no);
  });
}
const json = async req => { const b = await body(req); try { return JSON.parse(b.toString() || '{}'); } catch { throw Object.assign(new Error('JSON غير صالح'), { code: 400 }); } };
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const num = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
const bool = (v, d = true) => v === undefined ? d : !!v;
const imgUrl = v => { v = str(v, 400); return /^\/(uploads|api\/img)\/[\w.\-]+$/.test(v) || /^https:\/\//.test(v) ? v : ''; };
const nextId = list => list.reduce((m, x) => Math.max(m, +x.id || 0), 0) + 1;
const effective = p => p.price == null ? null : (p.discount != null && p.discount < p.price ? p.discount : p.price);

function cleanProduct(b, old = {}) {
  return { id: old.id, name: str(b.name, 120) || old.name || 'منتج جديد', cat: str(b.cat, 60) || 'عام', desc: str(b.desc, 400),
    image: b.image !== undefined ? imgUrl(b.image) : old.image || '', price: num(b.price), discount: num(b.discount),
    colors: str(b.colors, 200), sizes: str(b.sizes, 200), note: str(b.note, 300), internalNote: str(b.internalNote, 1000),
    visible: bool(b.visible), inStock: bool(b.inStock) };
}
function cleanService(b, old = {}) {
  return { id: old.id, name: str(b.name, 100) || 'خدمة جديدة', desc: str(b.desc, 300), image: b.image !== undefined ? imgUrl(b.image) : old.image || '',
    link: str(b.link, 100).startsWith('#') ? str(b.link, 100) : '', message: str(b.message, 300), visible: bool(b.visible) };
}
const publicProduct = p => ({ id: p.id, name: p.name, cat: p.cat, desc: p.desc, image: p.image, price: p.price, discount: p.discount,
  colors: p.colors, sizes: p.sizes, note: p.note, inStock: p.inStock });
const COL = { products: cleanProduct, services: cleanService };

async function api(req, res) {
  const url = new URL(req.url, 'http://x'), m = req.method;
  let p = url.pathname.replace(/\/+$/, '');
  if (p === '/api/index') p = '/api/' + (url.searchParams.get('p') || '').replace(/^\/+|\/+$/g, ''); // على Vercel
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

  if (m === 'GET' && p === '/api/store') {
    const [settings, services, products] = await Promise.all([store.getDoc('settings'), store.getDoc('services'), store.getDoc('products')]);
    return send(res, 200, { settings, services: services.filter(s => s.visible !== false), products: products.filter(x => x.visible !== false).map(publicProduct) }, 'public, max-age=10, s-maxage=20, stale-while-revalidate=300');
  }
  if (m === 'GET' && p.startsWith('/api/img/') && store.image) { // صور المخزن الخاص
    const name = p.slice(9);
    if (!/^[\w.\-]+$/.test(name)) return send(res, 400, { error: 'اسم غير صالح' });
    const img = await store.image(name); if (!img) return send(res, 404, { error: 'غير موجود' });
    res.writeHead(200, { 'Content-Type': img.type || 'image/webp', 'Cache-Control': 'public, max-age=86400, immutable', 'X-Content-Type-Options': 'nosniff' });
    return require('stream').Readable.fromWeb(img.stream).pipe(res);
  }
  if (store.readonly) return send(res, 503, { error: 'التخزين غير مفعّل: أنشئ Blob Store في Vercel واربطه بالمشروع ثم أعد النشر' });

  if (m === 'POST' && p === '/api/orders') {
    const now = Date.now(), r = (orderRate.get(ip) || []).filter(t => now - t < 600000);
    if (r.length >= 10) return send(res, 429, { error: 'طلبات كثيرة، حاول لاحقاً' });
    orderRate.set(ip, [...r, now]);
    const b = await json(req), c = b.customer || {};
    const customer = { name: str(c.name, 80), phone: str(c.phone, 30), city: str(c.city, 60), address: str(c.address, 300) };
    if (!customer.name || !customer.phone) return send(res, 400, { error: 'الاسم ورقم الجوال مطلوبان' });
    const prods = await store.getDoc('products'), items = [];
    for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
      const pr = prods.find(x => x.id === +it.id && x.visible !== false); if (!pr || !pr.inStock) continue;
      items.push({ id: pr.id, name: pr.name, image: pr.image, qty: Math.min(999, Math.max(1, parseInt(it.qty) || 1)), unitPrice: effective(pr),
        color: str(it.color, 60), size: str(it.size, 60), note: str(it.note, 300) });
    }
    if (!items.length) return send(res, 400, { error: 'السلة فارغة أو المنتجات غير متوفرة' });
    const o = { id: 0, createdAt: new Date().toISOString(), status: 'new', customer, items, total: items.reduce((s, i) => s + (i.unitPrice || 0) * i.qty, 0),
      hasUnpriced: items.some(i => i.unitPrice == null), note: str(b.note, 500), adminNote: '' };
    await store.addOrder(o); return send(res, 201, { order: o });
  }

  if (m === 'POST' && p === '/api/admin/login') {
    const f = fails.get(ip); if (f && f.until > Date.now()) return send(res, 429, { error: 'محاولات كثيرة، انتظر قليلاً' });
    const pw = str((await json(req)).password, 200), stored = await store.getAuth();
    if (!(stored ? check(pw, stored) : eq(pw, INIT_PW))) {
      const n = (f ? f.n : 0) + 1; fails.set(ip, { n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
      return send(res, 401, { error: 'كلمة المرور غير صحيحة' });
    }
    fails.delete(ip); const exp = Date.now() + 12 * 3600e3;
    return send(res, 200, { token: exp + '.' + sign(exp, stored) });
  }
  if (!p.startsWith('/api/admin/')) return send(res, 404, { error: 'غير موجود' });
  if (!(await authed(req))) return send(res, 401, { error: 'غير مصرح' });

  if (m === 'GET' && p === '/api/admin/data') {
    const [settings, services, products, orders] = await Promise.all([store.getDoc('settings'), store.getDoc('services'), store.getDoc('products'), store.listOrders()]);
    return send(res, 200, { settings, services, products, orders });
  }
  if (m === 'POST' && p === '/api/admin/logout') return send(res, 200, { ok: true });

  if (m === 'POST' && p === '/api/admin/password') {
    const b = await json(req), stored = await store.getAuth();
    if (!(stored ? check(str(b.current, 200), stored) : eq(str(b.current, 200), INIT_PW))) return send(res, 400, { error: 'كلمة المرور الحالية غير صحيحة' });
    if (str(b.next, 200).length < 6) return send(res, 400, { error: 'كلمة المرور الجديدة قصيرة (6 أحرف على الأقل)' });
    await store.setAuth(hash(str(b.next, 200))); return send(res, 200, { ok: true });
  }

  if (m === 'PUT' && p === '/api/admin/settings') {
    const b = await json(req), s = await store.getDoc('settings');
    for (const k of ['storeName', 'storeNameEn', 'currency', 'email', 'city', 'heroTitle1', 'heroTitle2', 'heroText', 'deliveryText', 'storeSub', 'orderGreeting'])
      if (b[k] !== undefined) s[k] = str(b[k], 300);
    if (b.whatsapp !== undefined) s.whatsapp = str(b.whatsapp, 30).replace(/\D/g, '');
    if (b.logo !== undefined) s.logo = imgUrl(b.logo);
    await store.setDoc('settings', s); return send(res, 200, s);
  }

  if (m === 'POST' && p === '/api/admin/upload') {
    const ct = (req.headers['content-type'] || '').split(';')[0];
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }[ct];
    if (!ext) return send(res, 400, { error: 'نوع الصورة غير مدعوم' });
    return send(res, 201, { url: await store.upload(await body(req, 4e6), ext, ct) });
  }

  let mm = /^\/api\/admin\/(products|services)(?:\/(\d+|reorder|bulk-price))?$/.exec(p);
  if (mm) {
    const kind = mm[1], clean = COL[kind], id = mm[2], L = await store.getDoc(kind);
    if (m === 'POST' && !id) { const x = clean(await json(req)); x.id = nextId(L); L.push(x); await store.setDoc(kind, L); return send(res, 201, x); }
    if (m === 'POST' && id === 'reorder') {
      const pos = new Map(((await json(req)).ids || []).map((v, i) => [+v, i]));
      L.sort((a, b) => (pos.get(a.id) ?? 1e6) - (pos.get(b.id) ?? 1e6)); await store.setDoc(kind, L); return send(res, 200, L);
    }
    if (m === 'POST' && id === 'bulk-price' && kind === 'products') {
      const b = await json(req), pct = Number(b.percent);
      if (!Number.isFinite(pct) || pct <= -100 || pct > 1000) return send(res, 400, { error: 'نسبة غير صالحة' });
      let n = 0; const f = v => Math.round(v * (1 + pct / 100) * 100) / 100;
      for (const x of L) if ((!b.cat || x.cat === b.cat) && x.price != null) { x.price = f(x.price); if (x.discount != null) x.discount = f(x.discount); n++; }
      await store.setDoc('products', L); return send(res, 200, { updated: n, products: L });
    }
    const i = L.findIndex(x => x.id === +id);
    if (id && i < 0) return send(res, 404, { error: 'غير موجود' });
    if (m === 'PUT' && id) { const b = await json(req), old = L[i]; L[i] = clean({ ...old, ...b }, old); L[i].id = old.id; await store.setDoc(kind, L); return send(res, 200, L[i]); }
    if (m === 'DELETE' && id) { L.splice(i, 1); await store.setDoc(kind, L); return send(res, 200, { ok: true }); }
  }

  mm = /^\/api\/admin\/orders\/(\d+)$/.exec(p);
  if (mm) {
    const id = +mm[1];
    if (m === 'PATCH') {
      const o = (await store.listOrders()).find(x => x.id === id); if (!o) return send(res, 404, { error: 'غير موجود' });
      const b = await json(req);
      if (['new', 'confirmed', 'delivered', 'cancelled'].includes(b.status)) o.status = b.status;
      if (b.adminNote !== undefined) o.adminNote = str(b.adminNote, 1000);
      await store.updateOrder(o); return send(res, 200, o);
    }
    if (m === 'DELETE') { await store.deleteOrder(id); return send(res, 200, { ok: true }); }
  }
  return send(res, 404, { error: 'غير موجود' });
}

async function handler(req, res) {
  try { await api(req, res); }
  catch (e) { console.error(e); if (!res.headersSent) send(res, e.code >= 400 && e.code < 500 ? e.code : 500, { error: e.message || 'خطأ في الخادم' }); }
}
module.exports = { handler };
