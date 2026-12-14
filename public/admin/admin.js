const $ = id => document.getElementById(id);
const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let token = sessionStorage.getItem('oula_t') || '', D = { products: [], services: [], orders: [], settings: {} }, tab = 'products', q = '', catF = '';
const ST = { new: 'جديد', confirmed: 'مؤكد', delivered: 'تم التسليم', cancelled: 'ملغي' };
const cur = () => D.settings.currency || '₺';

async function api(method, url, body, raw) {
  const r = await fetch('/api/admin/' + url, { method, headers: { Authorization: 'Bearer ' + token, ...(raw ? { 'Content-Type': raw.type } : { 'Content-Type': 'application/json' }) },
    body: raw ? raw.blob : body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== 'login') { logoutUI(); throw new Error('انتهت الجلسة'); }
  if (!r.ok) throw new Error(d.error || 'خطأ');
  return d;
}
function toast(m) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 1800); }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { alert(e.message); } };

// ----- الدخول -----
async function login() {
  try { token = (await api('POST', 'login', { password: $('pw').value })).token; sessionStorage.setItem('oula_t', token); await boot(); }
  catch (e) { $('lerr').textContent = e.message; }
}
$('login').onsubmit = e => { e.preventDefault(); login(); };
$('eye').onclick = () => { const p = $('pw'); p.type = p.type === 'password' ? 'text' : 'password'; $('eye').textContent = p.type === 'password' ? 'إظهار' : 'إخفاء'; };
function logoutUI() { token = ''; sessionStorage.removeItem('oula_t'); $('app').hidden = true; $('login').hidden = false; $('pw').value = ''; }
$('logout').onclick = () => { api('POST', 'logout').catch(() => { }); logoutUI(); };
async function boot() { D = await api('GET', 'data'); $('login').hidden = true; $('app').hidden = false; $('hname').textContent = 'لوحة تحكم ' + (D.settings.storeName || ''); render(); }

// ----- التبويبات -----
function render() {
  const nw = D.orders.filter(o => o.status === 'new').length;
  $('tabs').innerHTML = [['products', '📦 المنتجات'], ['orders', '🧾 الطلبات' + (nw ? `<i>${nw}</i>` : '')], ['services', '🛎 الخدمات'], ['settings', '⚙️ الإعدادات']]
    .map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('');
  ({ products: vProducts, orders: vOrders, services: vServices, settings: vSettings })[tab]();
}
$('tabs').onclick = e => { const b = e.target.closest('button'); if (b) { tab = b.dataset.t; render(); } };

// ----- المنتجات -----
function vProducts() {
  const cats = [...new Set(D.products.map(p => p.cat))];
  const L = D.products.filter(p => (!catF || p.cat === catF) && (!q || (p.name + p.desc + p.cat).includes(q)));
  $('view').innerHTML = `<div class="bar"><button class="btn" id="add">+ منتج جديد</button><button class="btn sec" id="bulk">% تعديل الأسعار دفعة واحدة</button><span class="sp"></span>
    <select id="catF" style="width:auto"><option value="">كل التصنيفات</option>${cats.map(c => `<option ${c === catF ? 'selected' : ''}>${E(c)}</option>`).join('')}</select>
    <input id="q" placeholder="بحث..." value="${E(q)}" style="width:160px"></div>
    <p class="help">عدّل السعر أو سعر الخصم مباشرة في الحقول — يُحفظ تلقائياً عند الخروج من الحقل. اترك السعر فارغاً ليظهر «السعر عند الاستفسار».</p>
    ${L.map(p => `<div class="card row ${p.visible ? '' : 'hid'}" data-id="${p.id}">
      <div class="ar"><button data-mv="-1">▲</button><button data-mv="1">▼</button></div>
      <img src="${E(p.image)}" alt=""><div class="nm"><b>${E(p.name)}</b><small>${E(p.cat)}</small>
      ${p.note ? `<div><span class="tag">📌 ${E(p.note)}</span></div>` : ''}${p.internalNote ? `<div><span class="tag" style="background:#e6eef0;color:#15474b">🔒 ${E(p.internalNote.slice(0, 40))}</span></div>` : ''}</div>
      <div class="num"><small>السعر (${cur()})</small><input data-f="price" type="number" min="0" step="any" value="${p.price ?? ''}"></div>
      <div class="num"><small>بعد الخصم</small><input data-f="discount" type="number" min="0" step="any" value="${p.discount ?? ''}"></div>
      <label class="tg">ظاهر<input type="checkbox" data-f="visible" ${p.visible ? 'checked' : ''}></label>
      <label class="tg">متوفر<input type="checkbox" data-f="inStock" ${p.inStock ? 'checked' : ''}></label>
      <button class="btn sec sm" data-edit>✏️ تعديل</button><button class="btn dng sm" data-del>حذف</button></div>`).join('') || '<div class="card">لا توجد منتجات.</div>'}`;
  $('add').onclick = () => editProduct({ visible: true, inStock: true, cat: catF });
  $('bulk').onclick = bulk;
  $('catF').onchange = e => { catF = e.target.value; vProducts(); };
  $('q').oninput = e => { q = e.target.value; const p = e.target.selectionStart; vProducts(); $('q').focus(); $('q').setSelectionRange(p, p); };
}
$('view').addEventListener('change', guard(async e => {
  const row = e.target.closest('[data-id]'); if (!row || !e.target.dataset.f || tab !== 'products') return;
  const f = e.target.dataset.f, v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  const r = await api('PUT', 'products/' + row.dataset.id, { [f]: v });
  Object.assign(D.products.find(p => p.id === r.id), r); toast('تم الحفظ ✓'); if (e.target.type === 'checkbox') vProducts();
}));
$('view').addEventListener('click', guard(async e => {
  const row = e.target.closest('[data-id]'); if (!row) return; const id = +row.dataset.id;
  if (tab === 'products') {
    const p = D.products.find(x => x.id === id);
    if (e.target.matches('[data-edit]')) editProduct(p);
    else if (e.target.matches('[data-del]')) { if (confirm(`حذف «${p.name}» نهائياً؟`)) { await api('DELETE', 'products/' + id); D.products = D.products.filter(x => x.id !== id); vProducts(); toast('تم الحذف'); } }
    else if (e.target.dataset.mv) await move('products', id, +e.target.dataset.mv);
  } else if (tab === 'services') {
    const s = D.services.find(x => x.id === id);
    if (e.target.matches('[data-edit]')) editService(s);
    else if (e.target.matches('[data-del]')) { if (confirm(`حذف «${s.name}»؟`)) { await api('DELETE', 'services/' + id); D.services = D.services.filter(x => x.id !== id); vServices(); } }
    else if (e.target.dataset.mv) await move('services', id, +e.target.dataset.mv);
  } else if (tab === 'orders') orderAction(e, id);
}));
async function move(kind, id, d) {
  const L = D[kind], i = L.findIndex(x => x.id === id), j = i + d; if (j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]]; await api('POST', kind + '/reorder', { ids: L.map(x => x.id) }); tab === 'products' ? vProducts() : vServices();
}
async function bulk() {
  const cats = [...new Set(D.products.map(p => p.cat))];
  const c = prompt('التصنيف (اتركه فارغاً لكل المنتجات):\n' + cats.join(' / '), catF); if (c === null) return;
  const pct = prompt('نسبة التغيير %\nمثال: 10 للزيادة، -15 للتخفيض'); if (pct === null || pct.trim() === '') return;
  const r = await api('POST', 'products/bulk-price', { cat: c.trim(), percent: pct });
  D.products = r.products; vProducts(); toast(`تم تعديل ${r.updated} منتج`);
}

// ----- نافذة -----
function open(html) { $('modal').innerHTML = html; $('ov').classList.add('on'); }
function close() { $('ov').classList.remove('on'); }
$('ov').onmousedown = e => { if (e.target === $('ov')) close(); };
function imgField(url, label) {
  return `<label>${label}</label><div class="imgp"><img id="ipv" src="${E(url || '')}" ${url ? '' : 'style="visibility:hidden"'} alt=""><div><input type="file" id="ifile" accept="image/*"><div class="help" id="ihelp">يُصغَّر تلقائياً قبل الرفع</div></div></div>`;
}
async function resize(file) { // تصغير الصورة إلى 1200px كحد أقصى
  if (file.type === 'image/gif') return { blob: file, type: file.type };
  const bmp = await createImageBitmap(file), k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { blob: await new Promise(r => c.toBlob(r, 'image/webp', .88)), type: 'image/webp' };
}
function bindImg(state) {
  $('ifile').onchange = guard(async e => {
    const f = e.target.files[0]; if (!f) return; $('ihelp').textContent = 'جارٍ الرفع...';
    state.image = (await api('POST', 'upload', null, await resize(f))).url;
    $('ipv').src = state.image; $('ipv').style.visibility = 'visible'; $('ihelp').textContent = 'تم رفع الصورة ✓';
  });
}
const val = id => $(id).value.trim();

function editProduct(p) {
  const st = { image: p.image || '' }, isNew = !p.id, cats = [...new Set(D.products.map(x => x.cat))];
  open(`<h3>${isNew ? 'منتج جديد' : 'تعديل المنتج'}</h3>
    <label>اسم المنتج *</label><input id="fn" value="${E(p.name)}">
    <div class="g2"><div><label>التصنيف</label><input id="fc" list="cl" value="${E(p.cat)}"><datalist id="cl">${cats.map(c => `<option value="${E(c)}">`).join('')}</datalist></div>
    <div><label>السعر (${cur()})</label><input id="fp" type="number" min="0" step="any" value="${p.price ?? ''}"></div>
    <div><label>السعر بعد الخصم</label><input id="fd" type="number" min="0" step="any" value="${p.discount ?? ''}"></div>
    <div><label>الألوان (مفصولة بفاصلة)</label><input id="fcol" value="${E(p.colors)}" placeholder="أسود، أبيض، رمادي"></div>
    <div><label>المقاسات (مفصولة بفاصلة)</label><input id="fsz" value="${E(p.sizes)}" placeholder="S, M, L, XL"></div></div>
    <label>الوصف</label><textarea id="fdesc">${E(p.desc)}</textarea>
    <label>📌 ملاحظة ظاهرة للزبون على المنتج</label><input id="fn1" value="${E(p.note)}" placeholder="مثال: يُجهّز خلال 3 أيام / الكمية محدودة">
    <label>🔒 ملاحظة داخلية (لا تظهر للزبون)</label><textarea id="fn2" placeholder="سعر الجملة، المورّد...">${E(p.internalNote)}</textarea>
    ${imgField(st.image, 'صورة المنتج')}
    <div class="row" style="margin-top:10px"><label><input type="checkbox" id="fv" ${p.visible !== false ? 'checked' : ''}> ظاهر في المتجر</label><label><input type="checkbox" id="fs" ${p.inStock !== false ? 'checked' : ''}> متوفر</label></div>
    <div class="bar" style="margin:16px 0 0"><button class="btn" id="sv">حفظ</button><button class="btn sec" id="cn">إلغاء</button></div>`);
  bindImg(st); $('cn').onclick = close;
  $('sv').onclick = guard(async () => {
    if (!val('fn')) return alert('اسم المنتج مطلوب');
    const body = { name: val('fn'), cat: val('fc'), price: val('fp'), discount: val('fd'), colors: val('fcol'), sizes: val('fsz'), desc: val('fdesc'),
      note: val('fn1'), internalNote: val('fn2'), image: st.image, visible: $('fv').checked, inStock: $('fs').checked };
    const r = await api(isNew ? 'POST' : 'PUT', 'products' + (isNew ? '' : '/' + p.id), body);
    isNew ? D.products.push(r) : Object.assign(D.products.find(x => x.id === r.id), r);
    close(); vProducts(); toast('تم الحفظ ✓');
  });
}

// ----- الخدمات -----
function vServices() {
  $('view').innerHTML = `<div class="bar"><button class="btn" id="add">+ خدمة جديدة</button></div>` + (D.services.map(s => `<div class="card row ${s.visible ? '' : 'hid'}" data-id="${s.id}">
    <div class="ar"><button data-mv="-1">▲</button><button data-mv="1">▼</button></div><img src="${E(s.image)}" alt=""><div class="nm"><b>${E(s.name)}</b><small>${E(s.desc)}</small></div>
    <button class="btn sec sm" data-edit>✏️ تعديل</button><button class="btn dng sm" data-del>حذف</button></div>`).join('') || '<div class="card">لا توجد خدمات.</div>');
  $('add').onclick = () => editService({ visible: true });
}
function editService(s) {
  const st = { image: s.image || '' }, isNew = !s.id;
  open(`<h3>${isNew ? 'خدمة جديدة' : 'تعديل الخدمة'}</h3><label>اسم الخدمة *</label><input id="sn" value="${E(s.name)}">
    <label>وصف قصير</label><input id="sd" value="${E(s.desc)}"><label>نص رسالة واتساب عند الضغط</label><input id="sm" value="${E(s.message)}" placeholder="السلام عليكم، أريد الاستفسار عن ...">
    <label>أو رابط داخلي بدل واتساب (مثل #store)</label><input id="sl" value="${E(s.link)}" dir="ltr">${imgField(st.image, 'الصورة')}
    <label style="margin-top:10px"><input type="checkbox" id="sv2" ${s.visible !== false ? 'checked' : ''}> ظاهرة</label>
    <div class="bar" style="margin:16px 0 0"><button class="btn" id="sv">حفظ</button><button class="btn sec" id="cn">إلغاء</button></div>`);
  bindImg(st); $('cn').onclick = close;
  $('sv').onclick = guard(async () => {
    if (!val('sn')) return alert('الاسم مطلوب');
    const r = await api(isNew ? 'POST' : 'PUT', 'services' + (isNew ? '' : '/' + s.id), { name: val('sn'), desc: val('sd'), message: val('sm'), link: val('sl'), image: st.image, visible: $('sv2').checked });
    isNew ? D.services.push(r) : Object.assign(D.services.find(x => x.id === r.id), r); close(); vServices(); toast('تم الحفظ ✓');
  });
}

// ----- الطلبات -----
let of = '';
function vOrders() {
  const L = [...D.orders].reverse().filter(o => !of || o.status === of);
  $('view').innerHTML = `<div class="bar"><select id="of" style="width:auto"><option value="">كل الحالات</option>${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === of ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <span class="sp"></span><b>${D.orders.length} طلب</b></div>` + (L.map(o => `<div class="card" data-id="${o.id}">
    <div class="row"><b>#${o.id}</b><span class="st ${o.status}">${ST[o.status]}</span><small>${new Date(o.createdAt).toLocaleString('ar')}</small><span class="sp" style="flex:1"></span>
    <b>${o.total} ${cur()}${o.hasUnpriced ? ' +؟' : ''}</b></div>
    <div style="margin:6px 0">👤 <b>${E(o.customer.name)}</b> · <a href="https://wa.me/${E(o.customer.phone.replace(/\D/g, ''))}" target="_blank" dir="ltr">${E(o.customer.phone)}</a>
    ${o.customer.city ? ' · ' + E(o.customer.city) : ''}${o.customer.address ? '<br>📍 ' + E(o.customer.address) : ''}${o.note ? '<br>📝 ' + E(o.note) : ''}</div>
    ${o.items.map(i => `<div class="it">${E(i.name)} ${[i.color, i.size].filter(Boolean).map(E).join(' · ')} × <b>${i.qty}</b> ${i.unitPrice != null ? '= ' + i.unitPrice * i.qty + ' ' + cur() : '(بلا سعر)'}${i.note ? `<br><small>ملاحظة: ${E(i.note)}</small>` : ''}</div>`).join('')}
    <div class="row" style="margin-top:8px"><select data-os style="width:auto">${Object.entries(ST).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v}</option>`).join('')}</select>
    <input data-on placeholder="ملاحظة داخلية على الطلب" value="${E(o.adminNote)}" style="flex:1;min-width:160px"><button class="btn dng sm" data-del>حذف</button></div></div>`).join('') || '<div class="card">لا توجد طلبات.</div>');
  $('of').onchange = e => { of = e.target.value; vOrders(); };
}
const orderAction = guard(async (e, id) => {
  if (e.target.matches('[data-del]') && confirm('حذف الطلب #' + id + '؟')) { await api('DELETE', 'orders/' + id); D.orders = D.orders.filter(o => o.id !== id); render(); }
});
$('view').addEventListener('change', guard(async e => {
  if (tab !== 'orders') return; const id = +e.target.closest('[data-id]').dataset.id, o = D.orders.find(x => x.id === id);
  if (e.target.matches('[data-os]')) { Object.assign(o, await api('PATCH', 'orders/' + id, { status: e.target.value })); render(); toast('تم تحديث الحالة'); }
  if (e.target.matches('[data-on]')) { await api('PATCH', 'orders/' + id, { adminNote: e.target.value }); o.adminNote = e.target.value; toast('تم الحفظ ✓'); }
}));

// ----- الإعدادات -----
function vSettings() {
  const s = D.settings, st = { image: s.logo || '' };
  const F = [['storeName', 'اسم المتجر'], ['storeNameEn', 'الاسم بالإنجليزية'], ['whatsapp', 'رقم واتساب (بصيغة دولية بدون +، مثال 905369702855)'], ['email', 'البريد الإلكتروني'],
    ['city', 'العنوان'], ['currency', 'رمز العملة'], ['heroTitle1', 'العنوان الرئيسي - السطر 1'], ['heroTitle2', 'العنوان الرئيسي - السطر 2 (ذهبي)'], ['heroText', 'نص تعريفي'],
    ['storeSub', 'وصف المتجر'], ['deliveryText', 'شريط التوصيل (اتركه فارغاً لإخفائه)'], ['orderGreeting', 'مقدمة رسالة الطلب في واتساب']];
  $('view').innerHTML = `<div class="card"><h3 style="margin-top:0">إعدادات المتجر</h3><div class="g2">${F.map(([k, l]) => `<div><label>${l}</label><input data-s="${k}" value="${E(s[k])}"></div>`).join('')}</div>
    ${imgField(st.image, 'الشعار')}<div class="bar" style="margin-top:14px"><button class="btn" id="ssv">حفظ الإعدادات</button></div></div>
    <div class="card"><h3 style="margin-top:0">تغيير كلمة المرور</h3><div class="g2"><div><label>الحالية</label><input type="password" id="pc"></div><div><label>الجديدة (6 أحرف+)</label><input type="password" id="pn"></div></div>
    <div class="bar" style="margin-top:14px"><button class="btn" id="psv">تغيير</button></div></div>`;
  bindImg(st);
  $('ssv').onclick = guard(async () => {
    const b = { logo: st.image }; document.querySelectorAll('[data-s]').forEach(i => b[i.dataset.s] = i.value);
    D.settings = await api('PUT', 'settings', b); toast('تم حفظ الإعدادات ✓'); $('hname').textContent = 'لوحة تحكم ' + D.settings.storeName;
  });
  $('psv').onclick = guard(async () => { await api('POST', 'password', { current: $('pc').value, next: $('pn').value }); $('pc').value = $('pn').value = ''; toast('تم تغيير كلمة المرور ✓'); });
}

if (token) boot().catch(logoutUI);
