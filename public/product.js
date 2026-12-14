const $ = id => document.getElementById(id);
const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eff = p => p.price == null ? null : (p.discount != null && p.discount < p.price ? p.discount : p.price);
const list = s => String(s || '').split(/[,،]/).map(x => x.trim()).filter(Boolean);
let S = {}, P, cart = [], qty = 1;
try { cart = JSON.parse(localStorage.getItem('oula_cart') || '[]'); } catch { }
const money = n => (Math.round(n * 100) / 100).toLocaleString('en-US') + ' ' + (S.currency || '₺');
const wa = t => `https://wa.me/${S.whatsapp}?text=${encodeURIComponent(t)}`;
const count = () => $('cartCount').textContent = cart.reduce((s, i) => s + i.qty, 0);

(async () => {
  const id = +(/\/product\/(\d+)/.exec(location.pathname)?.[1] || new URLSearchParams(location.search).get('id'));
  const d = await (await fetch('/api/store')).json(); S = d.settings; count();
  document.title = '';
  $('brandName').textContent = S.storeName; if (S.logo) { $('logo').src = S.logo; $('logo').hidden = false; }
  $('fName').textContent = `${S.storeName} | ${S.storeNameEn}`; $('fCity').textContent = S.city;
  $('fWa').textContent = 'واتساب: ' + S.whatsapp; $('fWa').href = 'https://wa.me/' + S.whatsapp; $('fMail').textContent = S.email; $('fMail').href = 'mailto:' + S.email;
  P = d.products.find(p => p.id === id);
  if (!P) { document.title = 'المنتج غير موجود'; $('main').innerHTML = '<div class="msg"><h2>المنتج غير موجود</h2><a class="btn" href="/#store">العودة للمتجر</a></div>'; return; }
  document.title = `${P.name} | ${S.storeName}`;
  const e = eff(P), sale = e != null && e < P.price, cols = list(P.colors), szs = list(P.sizes);
  const rel = d.products.filter(x => x.cat === P.cat && x.id !== P.id).slice(0, 4);
  $('main').innerHTML = `<div class="crumb"><a href="/">الرئيسية</a> › <a href="/#store">المتجر</a> › ${E(P.cat)}</div>
  <div class="pg"><div class="pic"><img src="${E(P.image)}" alt="${E(P.name)}" id="big"></div>
  <div><small style="color:#94733a">${E(P.cat)}</small><h1>${E(P.name)}</h1>
  <p class="price">${e == null ? 'السعر عند الاستفسار' : sale ? `<span class="old">${money(P.price)}</span> ${money(e)}` : money(e)}</p>
  ${!P.inStock ? '<p class="err" style="font-size:16px">نفدت الكمية حالياً</p>' : ''}
  ${P.desc ? `<p class="desc">${E(P.desc)}</p>` : ''}${P.note ? `<p class="pnote">📌 ${E(P.note)}</p>` : ''}
  <div class="opts">${cols.length ? `<select id="oc"><option value="">اختر اللون</option>${cols.map(c => `<option>${E(c)}</option>`).join('')}</select>` : ''}${szs.length ? `<select id="os"><option value="">اختر المقاس</option>${szs.map(c => `<option>${E(c)}</option>`).join('')}</select>` : ''}</div>
  <label style="font-weight:bold;font-size:14px">ملاحظات على المنتج</label><textarea id="nt" placeholder="لون، مقاس، تفصيل..."></textarea>
  <div class="row2"><div class="qty"><button id="m">−</button><span id="q">1</span><button id="pl">+</button></div></div>
  <div class="row2"><button class="order" id="add" ${P.inStock ? '' : 'disabled'}>أضف إلى السلة +</button>
  <a class="order wa" id="inq" target="_blank" rel="noopener">اسأل عبر واتساب ↗</a><button class="order sec" id="sh">مشاركة 🔗</button></div></div></div>
  ${rel.length ? `<div class="rel"><h2>منتجات مشابهة</h2><div class="products">${rel.map(r => `<article class="product"><a href="/product/${r.id}"><img loading="lazy" src="${E(r.image)}" alt="${E(r.name)}" style="cursor:pointer"></a><div class="info"><h3><a href="/product/${r.id}">${E(r.name)}</a></h3>
  <p class="price">${eff(r) == null ? 'السعر عند الاستفسار' : money(eff(r))}</p></div></article>`).join('')}</div></div>` : ''}`;
  const sel = () => ({ color: $('oc')?.value || '', size: $('os')?.value || '' });
  $('m').onclick = () => $('q').textContent = qty = Math.max(1, qty - 1);
  $('pl').onclick = () => $('q').textContent = qty = Math.min(99, qty + 1);
  $('inq').onclick = ev => { const s = sel(); $('inq').href = wa(`السلام عليكم، أريد الاستفسار عن ${P.name}${s.color ? ' - ' + s.color : ''}${s.size ? ' - ' + s.size : ''}\n${location.href}`); };
  $('add').onclick = () => {
    const { color, size } = sel();
    if (cols.length && !color) return alert('اختر اللون أولاً'); if (szs.length && !size) return alert('اختر المقاس أولاً');
    const note = $('nt').value.trim(), ex = cart.find(i => i.id === P.id && i.color === color && i.size === size);
    if (ex) { ex.qty += qty; if (note) ex.note = note; } else cart.push({ id: P.id, qty, color, size, note });
    localStorage.setItem('oula_cart', JSON.stringify(cart)); count();
    $('ok').style.display = 'flex'; clearTimeout(window._t); window._t = setTimeout(() => $('ok').style.display = 'none', 4000);
  };
  $('sh').onclick = async () => { try { if (navigator.share) await navigator.share({ title: P.name, url: location.href }); else { await navigator.clipboard.writeText(location.href); $('sh').textContent = 'تم نسخ الرابط ✓'; } } catch { } };
  $('big').onclick = () => { $('lb').querySelector('img').src = P.image; $('lb').classList.add('on'); }; $('lb').onclick = () => $('lb').classList.remove('on');
})();
