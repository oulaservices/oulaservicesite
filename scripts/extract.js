// يستخرج المنتجات والخدمات والصور من الملف الأصلي OULA_Store_Final.html
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'OULA_Store_Final.html'), 'utf8');
const up = path.join(root, 'public', 'uploads'); fs.mkdirSync(up, { recursive: true });
const extMap = { webp: 'webp', png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', 'svg+xml': 'svg' };
const saved = new Map();
function save(dataUri, name) {
  if (!dataUri || !dataUri.startsWith('data:')) return dataUri || '';
  const m = /^data:image\/([a-z+]+);base64,(.*)$/s.exec(dataUri); if (!m) return '';
  const buf = Buffer.from(m[2], 'base64');
  const key = require('crypto').createHash('md5').update(buf).digest('hex').slice(0, 8);
  const file = `${name}-${key}.${extMap[m[1]] || 'png'}`;
  if (!saved.has(file)) { fs.writeFileSync(path.join(up, file), buf); saved.set(file, 1); }
  return '/uploads/' + file;
}
const catalog = JSON.parse(/<script id="catalog" type="application\/json">(.*?)<\/script>/s.exec(html)[1]);
const products = catalog.map((p, i) => ({
  id: p.id, name: p.name, cat: p.cat, desc: p.desc || '', image: save(p.image, 'product-' + p.id),
  price: p.price === '' ? null : Number(p.price), discount: p.discount === '' ? null : Number(p.discount),
  colors: p.colors || '', sizes: p.sizes || '', note: '', internalNote: '', visible: p.visible !== false, inStock: true
}));
const body = html.slice(html.indexOf('id="services"'), html.indexOf('id="store"'));
const services = [...body.matchAll(/<article class="service"><img alt="([^"]*)" src="([^"]*)"\/><h3>(.*?)<\/h3><p>(.*?)<\/p><a href="([^"]*)">/g)]
  .map((m, i) => {
    const wa = /text=([^"]*)/.exec(m[5]);
    return { id: i + 1, name: m[3], desc: m[4], image: save(m[2], 'service-' + (i + 1)),
      link: m[5].startsWith('#') ? m[5] : '', message: wa ? decodeURIComponent(wa[1]) : '', visible: true };
  });
const logo = save(/class="brand"[^>]*><img alt="[^"]*" src="([^"]*)"/.exec(html)[1], 'logo');
const settings = {
  storeName: 'الأولى للخدمات', storeNameEn: 'OULA', logo, currency: '₺',
  whatsapp: '905369702855', email: 'oulaforservices@gmail.com', city: 'إسطنبول، تركيا',
  heroTitle1: 'خدماتك في مكان واحد.', heroTitle2: 'خيارك الأول.',
  heroText: 'السفر، التعليم، الخدمات العامة والتسوق.',
  deliveryText: 'التوصيل إلى جميع الولايات التركية · الطلب عبر واتساب',
  storeSub: 'تشكيلة من الملابس العربية والإكسسوارات.',
  orderGreeting: 'السلام عليكم، أريد تأكيد الطلب التالي:'
};
fs.mkdirSync(path.join(root, 'data'), { recursive: true });
const w = (n, d) => fs.writeFileSync(path.join(root, 'data', n), JSON.stringify(d, null, 2));
w('products.json', products); w('services.json', services); w('settings.json', settings);
if (!fs.existsSync(path.join(root, 'data', 'orders.json'))) w('orders.json', []);
console.log(`products=${products.length} services=${services.length} images=${saved.size}`);
