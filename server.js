// تشغيل محلي: node server.js  (بدون مكتبات — الاستضافة على Vercel تستخدم api/[...path].js)
const http = require('http'), fs = require('fs'), path = require('path');
const { handler } = require('./lib/app');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) return handler(req, res);
  let p = decodeURIComponent(url.pathname);
  if (p === '/admin') { res.writeHead(302, { Location: '/admin/' }); return res.end(); }
  if (/^\/product\/\d+$/.test(p)) p = '/product.html';
  if (p.endsWith('/')) p += 'index.html';
  const full = path.join(PUB, p);
  if (!full.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    const ext = path.extname(full).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': p.startsWith('/uploads/') ? 'public, max-age=86400' : 'no-cache' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`المتجر:  http://localhost:${PORT}\nالإدارة: http://localhost:${PORT}/admin/\nكلمة المرور الافتراضية: ${process.env.ADMIN_PASSWORD ? '(من ADMIN_PASSWORD)' : 'admin123'}`));
