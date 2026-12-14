const $ = id => document.getElementById(id);
const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = {}, services = [], products = [], filter = 'all', cart = [], query = '', sortBy = '';
try { cart = JSON.parse(localStorage.getItem('oula_cart') || '[]'); } catch { cart = []; }
let done = null; // آخر طلب مرسل
const eff = p => p.price == null ? null : (p.discount != null && p.discount < p.price ? p.discount : p.price);
const money = n => (Math.round(n * 100) / 100).toLocaleString('en-US') + ' ' + (S.currency || '₺');
const wa = text => `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(text)}`;
const list = s => String(s || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
const persist = () => { localStorage.setItem('oula_cart', JSON.stringify(cart)); $('cartCount').textContent = cart.reduce((s, i) => s + i.qty, 0); };

$('products').innerHTML = '<div class="sk"></div>'.repeat(8);
// ظهور تدريجي عند التمرير
const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: .08 }) : null;
function reveal(sel) { document.querySelectorAll(sel).forEach((el, i) => { if (el.classList.contains('rv')) return; el.classList.add('rv'); el.style.transitionDelay = Math.min(i % 6, 5) * 70 + 'ms'; io ? io.observe(el) : el.classList.add('in'); }); }
async function init() {
  const d = await (await fetch('/api/store')).json();
  S = d.settings; services = d.services; products = d.products;
  document.title = `${S.storeName} | ${S.storeNameEn}`;
  $('brandName').textContent = S.storeName; $('storeName').textContent = S.storeNameEn;
  for (const id of ['logo', 'heroLogo']) if (S.logo) { $(id).src = S.logo; $(id).hidden = false; }
  $('heroEn').textContent = `${S.storeNameEn} · ${(S.city || '').split('،')[0]}`;
  $('ribbon').innerHTML = [...services.map(s => s.name), 'متجر ' + S.storeNameEn].map(t => '<span>' + E(t) + '</span>').join('').repeat(4);
  $('h1').textContent = String(S.heroTitle1 || '').replace(/[.。]+$/, ''); $('h2').textContent = String(S.heroTitle2 || '').replace(/[.。]+$/, ''); $('heroText').textContent = S.heroText;
  $('storeSub').textContent = S.storeSub; $('delivery').textContent = S.deliveryText; $('delivery').hidden = !S.deliveryText;
  $('fName').textContent = `${S.storeName} | ${S.storeNameEn}`; $('fCity').textContent = S.city;
  $('fWa').textContent = 'واتساب: ' + S.whatsapp; $('fWa').href = 'https://wa.me/' + S.whatsapp;
  $('fMail').textContent = S.email; $('fMail').href = 'mailto:' + S.email; $('fMail').hidden = !S.email;
  $('fab').href = 'https://wa.me/' + S.whatsapp;
  $('cWa').href = wa('السلام عليكم، أريد الاستفسار'); $('cWaT').textContent = '+' + S.whatsapp.replace(/^(\d{2})(\d{3})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4 $5');
  $('cMail').hidden = !S.email; $('cMail').href = 'mailto:' + S.email; $('cMailT').textContent = S.email;
  $('cCity').textContent = S.city; $('cMap').href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(S.city); reveal('.cc'); $('fab').hidden = false;
  $('servicesList').innerHTML = services.map((s, i) => `<article class="service" data-k="${svcKind(s.name)}"><span class="num">${String(i + 1).padStart(2, '0')}</span>${s.image ? `<img alt="${E(s.name)}" src="${E(s.image)}">` : ''}<h3>${E(s.name)}</h3><p>${E(s.desc)}</p>
    <a href="${s.link ? E(s.link) : wa(s.message || ('السلام عليكم، أريد الاستفسار عن ' + s.name))}" ${s.link ? '' : 'target="_blank" rel="noopener"'}>${s.link ? 'تصفح المتجر ←' : 'استفسر الآن ←'}</a></article>`).join('');
  // احذف من السلة ما لم يعد متوفراً
  cart = cart.filter(i => products.some(p => p.id === i.id && p.inStock)); persist();
  drawFilters(); drawProducts(); drawCart(); reveal('.service');
}
function svcKind(n) { n = String(n || ''); return /عمرة|حج|تأشير/.test(n) ? 'umrah' : /جامع|تعليم|قبول|دراس/.test(n) ? 'edu' : /صح|تأمين|طب/.test(n) ? 'health' : /نقل|مواصل/.test(n) ? 'bus' : /سفر|سياح|طيران|رحل/.test(n) ? 'travel' : /متجر|تسوق|store/i.test(n) ? 'store' : ''; }
function drawFilters() {
  const cats = ['all', ...new Set(products.map(p => p.cat))];
  if (!cats.includes(filter)) filter = 'all';
  $('filters').innerHTML = cats.map(c => `<button data-f="${E(c)}" class="${c === filter ? 'active' : ''}">${c === 'all' ? 'الكل' : E(c)}</button>`).join('');
}
function drawProducts() {
  const qn = query.trim().toLowerCase();
  let shown = products.filter(p => (filter === 'all' || p.cat === filter) && (!qn || (p.name + ' ' + p.desc + ' ' + p.cat).toLowerCase().includes(qn)));
  if (sortBy === 'new') shown = [...shown].sort((a, b) => b.id - a.id);
  else if (sortBy) shown = [...shown].sort((a, b) => ((eff(a) ?? 1e12) - (eff(b) ?? 1e12)) * (sortBy === 'low' ? 1 : -1));
  $('products').innerHTML = shown.map(p => {
    const e = eff(p), sale = e != null && e < p.price, cols = list(p.colors), szs = list(p.sizes);
    return `<article class="product ${p.inStock ? '' : 'out'}" data-id="${p.id}">
      ${!p.inStock ? '<span class="badge">نفدت الكمية</span>' : sale ? '<span class="badge sale">عرض</span>' : ''}
      <a href="/product/${p.id}"><img loading="lazy" decoding="async" src="${E(p.image)}" alt="${E(p.name)}"></a>
      <div class="info"><small>${E(p.cat)}</small><h3><a href="/product/${p.id}">${E(p.name)}</a></h3>${p.desc ? `<p>${E(p.desc)}</p>` : ''}${p.note ? `<p class="pnote">📌 ${E(p.note)}</p>` : ''}
      <p class="price">${e == null ? 'السعر عند الاستفسار' : sale ? `<span class="old">${money(p.price)}</span> ${money(e)}` : money(e)}</p>
      ${cols.length || szs.length ? `<div class="opts">${cols.length ? `<select data-o="color"><option value="">اللون</option>${cols.map(c => `<option>${E(c)}</option>`).join('')}</select>` : ''}${szs.length ? `<select data-o="size"><option value="">المقاس</option>${szs.map(c => `<option>${E(c)}</option>`).join('')}</select>` : ''}</div>` : ''}
      <button class="order" data-add ${p.inStock ? '' : 'disabled'}>${p.inStock ? 'أضف إلى السلة +' : 'غير متوفر'}</button></div></article>`;
  }).join('') || '<p class="noresult">لا توجد منتجات مطابقة.</p>';
  reveal('.product');
}
$('filters').onclick = e => { const b = e.target.closest('button'); if (!b) return; filter = b.dataset.f; drawFilters(); drawProducts(); };
$('products').onclick = e => {
  const card = e.target.closest('.product'); if (!card) return;
  const p = products.find(x => x.id === +card.dataset.id);
  if (e.target.matches('[data-add]')) {
    const color = card.querySelector('[data-o=color]')?.value || '', size = card.querySelector('[data-o=size]')?.value || '';
    if (list(p.colors).length && !color) return alert('اختر اللون أولاً');
    if (list(p.sizes).length && !size) return alert('اختر المقاس أولاً');
    const ex = cart.find(i => i.id === p.id && i.color === color && i.size === size);
    ex ? ex.qty++ : cart.push({ id: p.id, qty: 1, color, size, note: '' });
    done = null; persist(); drawCart(); toggle(true);
  }
};
$('search').oninput = e => { query = e.target.value; drawProducts(); };
$('sort').onchange = e => { sortBy = e.target.value; drawProducts(); };
$('lb').onclick = () => $('lb').classList.remove('on');

function toggle(on) { $('drawer').classList.toggle('on', on); $('ov').classList.toggle('on', on); if (!on && done) { done = null; drawCart(); } }
$('cartOpen').onclick = () => toggle(true); $('cartClose').onclick = $('ov').onclick = () => toggle(false);

const total = () => cart.reduce((s, i) => { const p = products.find(x => x.id === i.id); const e = p && eff(p); return s + (e || 0) * i.qty; }, 0);
function drawCart() {
  if (done) {
    $('cartBody').innerHTML = `<div class="done"><div style="font-size:48px">✅</div><h3>تم تجهيز طلبك${done.id ? ' رقم #' + done.id : ''}</h3><p>اضغط الزر ليُرسَل الطلب إلى واتساب ${E('+' + S.whatsapp)}. إن لم يفتح واتساب تلقائياً اضغط:</p>
      <a class="btn" target="_blank" rel="noopener" href="${E(done.url)}">إرسال الطلب عبر واتساب ↗</a></div>`;
    $('cartFoot').innerHTML = ''; return;
  }
  if (!cart.length) { $('cartBody').innerHTML = '<div class="empty">السلة فارغة</div>'; $('cartFoot').innerHTML = ''; return; }
  $('cartBody').innerHTML = cart.map((i, n) => { const p = products.find(x => x.id === i.id), e = eff(p);
    return `<div class="ci" data-n="${n}"><img src="${E(p.image)}" alt=""><div class="t"><b>${E(p.name)}</b>
    <small>${[i.color, i.size].filter(Boolean).map(E).join(' · ')} ${e == null ? '· السعر عند الاستفسار' : '· ' + money(e)}</small>
    <div class="qty"><button data-q="-1">−</button><span>${i.qty}</span><button data-q="1">+</button><button class="rm" data-rm style="margin-inline-start:auto;width:auto;border:0">حذف</button></div>
    <textarea data-note placeholder="ملاحظات على هذا المنتج (لون، مقاس، تفصيل...)">${E(i.note)}</textarea></div></div>`; }).join('');
  const unp = cart.some(i => eff(products.find(x => x.id === i.id)) == null);
  $('cartFoot').innerHTML = `<div class="tot"><span>الإجمالي${unp ? ' (دون المنتجات غير المسعّرة)' : ''}</span><span>${money(total())}</span></div>
    <label>الاسم *</label><input id="cName" value="${E(localStorage.cName || '')}"><label>رقم الجوال *</label><input id="cPhone" type="tel" dir="ltr" value="${E(localStorage.cPhone || '')}">
    <label>الولاية / المدينة</label><input id="cCity" value="${E(localStorage.cCity || '')}"><label>العنوان</label><input id="cAddr" value="${E(localStorage.cAddr || '')}">
    <label>ملاحظات على الطلب</label><textarea id="cNote" style="min-height:50px"></textarea><div class="err" id="cErr"></div>
    <button class="btn" id="send" style="width:100%;margin-top:10px">إرسال الطلب</button>`;
}
$('cartBody').onclick = e => {
  const row = e.target.closest('.ci'); if (!row) return; const i = cart[+row.dataset.n];
  if (e.target.dataset.q) { i.qty = Math.min(999, Math.max(1, i.qty + +e.target.dataset.q)); }
  else if (e.target.matches('[data-rm]')) cart.splice(+row.dataset.n, 1); else return;
  persist(); drawCart();
};
$('cartBody').oninput = e => { if (e.target.matches('[data-note]')) { cart[+e.target.closest('.ci').dataset.n].note = e.target.value; persist(); } };
function orderText(o) {
  const line = '━━━━━━━━━━━━━━', c = o.customer, L = [];
  L.push(S.orderGreeting || 'السلام عليكم، أريد تأكيد الطلب التالي:', '');
  L.push('🛍️ *طلب جديد' + (o.id ? ' #' + o.id : '') + '*', line, '');
  o.items.forEach((i, n) => {
    L.push(`*${n + 1}. ${i.name}*`);
    const opts = [i.color && 'اللون: ' + i.color, i.size && 'المقاس: ' + i.size].filter(Boolean);
    if (opts.length) L.push('   ' + opts.join(' | '));
    L.push('   الكمية: ' + i.qty + (i.unitPrice != null ? ' × ' + money(i.unitPrice) + ' = *' + money(i.unitPrice * i.qty) + '*' : ' — السعر عند الاستفسار'));
    if (i.note) L.push('   📝 ' + i.note);
    L.push('');
  });
  L.push(line, '💰 *الإجمالي: ' + money(o.total) + '*' + (o.hasUnpriced ? ' (+ منتجات غير مسعّرة)' : ''), '');
  L.push('👤 *بيانات الزبون*', 'الاسم: ' + c.name, 'الجوال: ' + c.phone);
  if (c.city) L.push('الولاية: ' + c.city);
  if (c.address) L.push('العنوان: ' + c.address);
  if (o.note) L.push('', '📌 *ملاحظات على الطلب*', o.note);
  L.push('', 'شكراً لكم 🌹');
  return L.join('\n');
}
$('cartFoot').onclick = async e => {
  if (e.target.id !== 'send') return;
  const v = id => $(id).value.trim(), err = $('cErr');
  if (!v('cName') || !v('cPhone')) return err.textContent = 'الاسم ورقم الجوال مطلوبان';
  e.target.disabled = true; err.textContent = '';
  localStorage.cName = v('cName'); localStorage.cPhone = v('cPhone'); localStorage.cCity = v('cCity'); localStorage.cAddr = v('cAddr');
  const customer = { name: v('cName'), phone: v('cPhone'), city: v('cCity'), address: v('cAddr') }, note = v('cNote');
  const w = window.open('', '_blank'); // يُفتح فوراً مع الضغطة حتى لا يحجبه المتصفح
  let order, saved = false;
  try {
    const r = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer, note, items: cart }) });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || 'تعذر الحفظ');
    order = d.order; saved = true;
  } catch (x) { // حتى لو تعذّر الحفظ على الخادم، يُرسل الطلب عبر واتساب
    const items = cart.map(i => { const p = products.find(q => q.id === i.id); return { name: p.name, qty: i.qty, color: i.color, size: i.size, note: i.note, unitPrice: eff(p) }; });
    order = { id: '', customer, note, items, total: total(), hasUnpriced: items.some(i => i.unitPrice == null) };
  }
  const url = wa(orderText(order));
  done = { ...order, url, saved }; cart = []; persist(); drawCart();
  if (w) w.location.href = url; else location.href = url;
};
persist(); init().then(()=>{ if (new URLSearchParams(location.search).has("cart")) toggle(true); });
