// نقطة دخول Vercel: vercel.json يحوّل كل /api/* إلى هنا مع المسار في ?p=
module.exports = require('../lib/app').handler;
