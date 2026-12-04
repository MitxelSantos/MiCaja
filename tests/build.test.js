/* Comprueba que lo que se publica esté completo (evita la pantalla en blanco por archivos sin subir). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { assets, contentHash, swVersion, inlineHashes } = require('../tools/version.js');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const t = (name, f) => { f(); console.log('ok -', name); };

const html = read('index.html');
const referenced = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map(m => m[1]);
const icons = JSON.parse(read('manifest.webmanifest')).icons.map(i => i.src);

t('todo lo que usa la app existe', () => {
  for (const f of new Set([...assets(), ...referenced, ...icons])) assert.ok(fs.existsSync(path.join(root, f)), 'falta ' + f);
});
t('el service worker guarda todo lo que usa la app', () => {
  for (const f of [...referenced, ...icons]) assert.ok(assets().includes(f), 'sw.js no incluye ' + f);
});
t('todo lo que usa la app está en Git', () => {
  let tracked;
  try { tracked = execFileSync('git', ['ls-files'], { cwd: root }).toString().split('\n'); }
  catch (e) { return console.log('   (sin git: omitida)'); }
  for (const f of assets()) assert.ok(tracked.includes(f), `${f} no está en Git: corre "git add ${f}"`);
});
t('la política de seguridad autoriza los scripts en línea', () => {
  const policy = html.match(/script-src ([^;"]*)/)[1];
  assert.ok(inlineHashes(html).length >= 2);
  for (const h of inlineHashes(html)) assert.ok(policy.includes(h), 'Cambiaste un script de index.html: corre "npm run version"');
  for (const f of assets().filter(f => /\.js$/.test(f))) assert.ok(!/\son[a-z]+="/.test(read(f)), f + ': la política bloquea el código escrito en atributos');
});
t('la versión corresponde al contenido', () => {
  assert.ok(swVersion().endsWith('-' + contentHash()), 'Cambiaste archivos: corre "npm run version"');
  assert.ok(read('js/version.js').includes(`'${swVersion()}'`), 'js/version.js no coincide con sw.js');
});
