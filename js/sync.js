/* Sincronización con Google Drive (permiso drive.file: la app solo ve lo que ella misma crea).
   Crea la carpeta "Mi Caja" con: finanzas.json, Resumen_para_Claude.md, los CSV y Recibos/

   Google solo entrega permisos temporales (~1 hora) y exige que el usuario toque un botón para pedirlos.
   Por eso aquí NUNCA se abre la ventana de Google solo: las sincronizaciones automáticas se hacen
   únicamente mientras el permiso siga vigente. */
const Sync = (() => {
  // El Client ID no es secreto. Si lo pones aquí no tendrás que escribirlo en el teléfono.
  const DEFAULT_CLIENT_ID = '404121100543-d2tttctpvrv3aadq53rgte9ke25vafko.apps.googleusercontent.com';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
  const box = store => ({ get: k => { try { return store().getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { store().setItem(k, v); } catch (e) { } }, del: k => { try { store().removeItem(k); } catch (e) { } } });
  const ls = box(() => localStorage), ss = box(() => sessionStorage);
  const clientId = () => ls.get('mc_gcid') || DEFAULT_CLIENT_ID;
  const setClientId = v => ls.set('mc_gcid', v.trim());
  const connected = () => !!ls.get('mc_gconn');
  const lastSync = () => Number(ls.get('mc_glast') || 0);
  const pending = () => !!ls.get('mc_gpending');
  const markPending = () => ls.set('mc_gpending', '1');
  const disconnect = () => { setToken(null); ['mc_gconn', 'mc_gfolder', 'mc_grec', 'mc_gpending', 'mc_glast'].forEach(ls.del); };

  const fail = (name, message) => Object.assign(new Error(message), { name });
  const readToken = () => { try { return JSON.parse(ss.get('mc_gtok')); } catch (e) { return null; } };
  let tok = readToken();
  function setToken(t, seconds) {
    tok = t ? { t, exp: Date.now() + (Number(seconds) || 3500) * 1000 } : null;
    if (tok) { ss.set('mc_gtok', JSON.stringify(tok)); ls.set('mc_gconn', '1'); } else ss.del('mc_gtok');
  }
  const hasToken = () => !!tok && Date.now() < tok.exp - 60000;

  // ---------- inicio de sesión ----------
  const isStandaloneIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !!navigator.standalone;
  const method = () => ls.get('mc_gmethod') || (isStandaloneIOS() ? 'redirect' : 'popup');
  const setMethod = m => ls.set('mc_gmethod', m);
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const gsiReady = () => !!(window.google && google.accounts && google.accounts.oauth2);
  let gsiLoading = null;
  function loadGsi() {
    if (gsiReady()) return Promise.resolve();
    return gsiLoading || (gsiLoading = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client';
      s.onload = res; s.onerror = () => { gsiLoading = null; s.remove(); rej(new Error('Sin conexión con Google')); }; document.head.appendChild(s);
    }));
  }
  // Carga la librería de Google antes del toque, para que Safari no bloquee la ventana.
  const prepare = () => { if (clientId() && method() === 'popup') loadGsi().catch(() => { }); };
  const checkScope = scope => { if (scope && !scope.split(' ').includes(SCOPE)) throw new Error('No marcaste el permiso de Drive. Vuelve a conectar y márcalo.'); };

  function popup() {
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: clientId(), scope: SCOPE,
        callback: r => { try { if (r.error) throw new Error(r.error_description || r.error); checkScope(r.scope); setToken(r.access_token, r.expires_in); res(); } catch (e) { rej(e); } },
        error_callback: e => rej(new Error(e && e.type === 'popup_closed' ? 'Cerraste la ventana de Google' : 'No se pudo abrir la ventana de Google (' + (e && e.type) + ')'))
      });
      tc.requestAccessToken({ prompt: connected() ? '' : 'consent' });
    });
  }
  // Método alterno para la app instalada en iPhone: ir a Google en la misma ventana y volver.
  function redirect() {
    const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    ls.set('mc_gstate', state);
    location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri(), response_type: 'token', scope: SCOPE, state }));
  }
  // Al volver de Google el permiso llega en la dirección (#access_token=…). Se lee y se borra de inmediato.
  function consumeRedirect() {
    if (!/[#&](access_token|error)=/.test(location.hash)) return null;
    const p = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    const expected = ls.get('mc_gstate'); ls.del('mc_gstate');
    if (!expected || p.get('state') !== expected) return { error: 'Respuesta de Google no reconocida. Vuelve a intentar.' };
    if (p.get('error')) return { error: 'Google no autorizó (' + p.get('error') + ')' };
    try { checkScope(p.get('scope')); } catch (e) { return { error: e.message }; }
    setToken(p.get('access_token'), p.get('expires_in'));
    return { ok: true };
  }
  const returned = consumeRedirect();

  async function auth(interactive) {
    if (hasToken()) return;
    if (!clientId()) throw new Error('Falta el Client ID de Google (Configurar → Google Drive).');
    if (!interactive) throw fail('NeedTap', 'Toca para sincronizar');
    if (method() === 'redirect') { redirect(); throw fail('Redirecting', 'Abriendo Google…'); }
    if (!gsiReady()) await loadGsi();
    return popup();
  }

  // ---------- Drive ----------
  // Safari corta las peticiones al salir de la app o al cambiar de red ("Load failed"). Se reintenta una vez
  // (menos al crear archivos, para no duplicarlos) y se anota en qué paso fue, sin nombres ni identificadores.
  async function send(url, opt) {
    const method = opt.method || 'GET';
    for (let attempt = 1; ; attempt++) {
      try { return await fetch(url, opt); } catch (e) {
        if (attempt === 1 && method !== 'POST') { await new Promise(r => setTimeout(r, 1200)); continue; }
        const path = new URL(url).pathname.replace(/\/files\/[^/]+$/, '/files/…');
        throw Object.assign(fail('Offline', 'No hubo conexión con Google. Tus datos siguen en el teléfono; toca para reintentar.'),
          { detail: `${e.message} · ${method} ${path}${navigator.onLine === false ? ' · sin internet' : ''}${document.hidden ? ' · app en segundo plano' : ''}` });
      }
    }
  }
  async function api(url, opt = {}) {
    if (!tok) throw fail('NeedTap', 'Toca para sincronizar');
    const r = await send(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + tok.t }, opt.headers || {}) }));
    if (r.status === 401) { setToken(null); throw fail('NeedTap', 'El permiso de Google venció: toca para sincronizar'); }
    if (!r.ok) throw Object.assign(new Error('Drive ' + r.status + ': ' + (await r.text()).slice(0, 160)), { status: r.status });
    return r;
  }
  const q = s => encodeURIComponent(s);
  async function findOne(name, parent, folder) {
    const qq = `name='${name.replace(/'/g, "\\'")}' and trashed=false` + (parent ? ` and '${parent}' in parents` : '') + (folder ? " and mimeType='application/vnd.google-apps.folder'" : '');
    const j = await (await api(`${API}/files?q=${q(qq)}&fields=files(id,name)&pageSize=10`)).json();
    return j.files[0] || null;
  }
  // Devuelve la carpeta recordada si sigue existiendo; si la borraste, la busca o la crea de nuevo.
  async function ensureFolder(key, name, parent) {
    const known = ls.get(key);
    if (known) {
      try { if (!(await (await api(`${API}/files/${known}?fields=id,trashed`)).json()).trashed) return known; }
      catch (e) { if (e.status !== 404) throw e; }
      ls.del(key); if (key === 'mc_gfolder') ls.del('mc_grec');
    }
    let id = ((await findOne(name, parent, true)) || {}).id;
    if (!id) id = (await (await api(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: parent ? [parent] : undefined }) })).json()).id;
    ls.set(key, id);
    return id;
  }
  async function upsert(name, parent, blob, existingId) {
    const id = existingId || (await findOne(name, parent) || {}).id;
    if (id) { await api(`${UP}/files/${id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob }); return id; }
    const b = '-----mc' + Date.now();
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [parent] })}\r\n--${b}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`]);
    const r = await api(`${UP}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
    return (await r.json()).id;
  }
  async function listAll(parent) {
    let out = [], page = '';
    do {
      const j = await (await api(`${API}/files?q=${q(`'${parent}' in parents and trashed=false`)}&fields=nextPageToken,files(id,name)&pageSize=1000${page ? '&pageToken=' + page : ''}`)).json();
      out = out.concat(j.files); page = j.nextPageToken;
    } while (page);
    return out;
  }

  /* Sincroniza: trae el JSON remoto, lo fusiona con el local, lo sube, sube/baja comprobantes y escribe el resumen.
     deps: { Core, Store, getState(), setState(merged), summary(state), files(state) } */
  async function run(deps, interactive) {
    await auth(interactive);
    const root = await ensureFolder('mc_gfolder', 'Mi Caja');
    const recF = await ensureFolder('mc_grec', 'Recibos', root);
    const jf = await findOne('finanzas.json', root);
    if (jf) {
      const remote = await (await api(`${API}/files/${jf.id}?alt=media`)).json();
      // Si el archivo está dañado se detiene aquí: mejor no sobrescribirlo.
      if (!remote || !Array.isArray(remote.tx) || !Array.isArray(remote.accounts)) throw new Error('finanzas.json de Drive no es válido');
      deps.setState(remote);
    }
    const state = deps.getState();
    ls.del('mc_gpending'); // lo que cambie desde aquí queda pendiente para la próxima
    try {
      await upsert('finanzas.json', root, new Blob([JSON.stringify(state)], { type: 'application/json' }), jf && jf.id);
      await upsert('Resumen_para_Claude.md', root, new Blob([deps.summary(state)], { type: 'text/markdown' }));
      for (const f of (deps.files ? deps.files(state) : [])) await upsert(f.name, root, new Blob([f.text], { type: 'text/csv' }));
    } catch (e) { markPending(); throw e; }
    // comprobantes
    const remoteFiles = await listAll(recF); const remoteNames = new Map(remoteFiles.map(f => [f.name, f.id]));
    const local = new Set(await deps.Store.listReceiptIds());
    let up = 0, down = 0;
    for (const id of local) if (!remoteNames.has(id + '.jpg')) { const b = await deps.Store.getReceipt(id); if (b) { await upsert(id + '.jpg', recF, b); up++; } }
    const needed = new Set(state.tx.filter(t => t.receipt && !t.deleted).map(t => t.receipt));
    for (const id of needed) if (!local.has(id) && remoteNames.has(id + '.jpg')) { const r = await api(`${API}/files/${remoteNames.get(id + '.jpg')}?alt=media`); await deps.Store.putReceipt(id, await r.blob()); down++; }
    ls.set('mc_glast', String(Date.now()));
    return { up, down };
  }
  return { clientId, setClientId, connected, lastSync, pending, markPending, disconnect, run, hasToken, prepare, method, setMethod, redirectUri, returned: () => returned };
})();
