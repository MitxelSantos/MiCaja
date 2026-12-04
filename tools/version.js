/* Pone una versión nueva en sw.js y js/version.js a partir del contenido de los archivos.
   Uso: npm run version   (las pruebas fallan si se te olvida). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f));
const LINE = /const VERSION = '[^']*';/;

function assets() {
  const m = read('sw.js').toString().match(/const ASSETS = \[([^\]]*)\]/);
  return m[1].match(/'[^']*'/g).map(s => s.slice(1, -1)).filter(f => f !== './');
}
// La política de seguridad de index.html solo deja correr los scripts en línea cuya huella esté anotada.
function inlineHashes(html) {
  return [...html.replace(/\r\n/g, '\n').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'");
}
function syncCsp() {
  const html = read('index.html').toString();
  const next = html.replace(/(script-src 'self')(?: 'sha256-[^']*')*/, (_, head) => [head].concat(inlineHashes(html)).join(' '));
  if (next !== html) fs.writeFileSync(path.join(root, 'index.html'), next);
}
function contentHash() {
  const h = crypto.createHash('sha1');
  const files = assets().filter(f => f !== 'js/version.js').concat('sw.js');
  for (const f of files) {
    let data = read(f);
    if (!/\.png$/.test(f)) data = data.toString().replace(/\r\n/g, '\n').replace(LINE, '');
    h.update(f).update(data);
  }
  return h.digest('hex').slice(0, 7);
}
const swVersion = () => read('sw.js').toString().match(/const VERSION = '([^']*)';/)[1];

module.exports = { assets, contentHash, swVersion, inlineHashes };

if (require.main === module) {
  syncCsp();
  const hash = contentHash();
  if (swVersion().endsWith('-' + hash)) return console.log('Versión al día: ' + swVersion());
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const v = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}-${hash}`;
  fs.writeFileSync(path.join(root, 'sw.js'), read('sw.js').toString().replace(LINE, `const VERSION = '${v}';`));
  fs.writeFileSync(path.join(root, 'js/version.js'), `/* Generado por "npm run version". */\nwindow.MC_VERSION = '${v}';\n`);
  console.log('Nueva versión: ' + v);
}
