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

module.exports = { assets, contentHash, swVersion };

if (require.main === module) {
  const hash = contentHash();
  if (swVersion().endsWith('-' + hash)) return console.log('Versión al día: ' + swVersion());
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const v = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}-${hash}`;
  fs.writeFileSync(path.join(root, 'sw.js'), read('sw.js').toString().replace(LINE, `const VERSION = '${v}';`));
  fs.writeFileSync(path.join(root, 'js/version.js'), `/* Generado por "npm run version". */\nwindow.MC_VERSION = '${v}';\n`);
  console.log('Nueva versión: ' + v);
}
