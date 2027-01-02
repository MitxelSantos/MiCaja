/* Mi Caja — interfaz */
(() => {
  'use strict';
  const C = Core, M = C.money;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => C.todayStr();
  const fmtN = n => n ? (n < 0 ? '-' : '') + C.num(n) : '';
  // Lee un campo de dinero: puntos de miles y coma decimal.
  const parseM = s => C.round2(parseFloat(String(s || '').replace(/[^\d,]/g, '').replace(',', '.')) || 0);
  // Mientras se escribe: pone los puntos de miles y deja hasta dos decimales después de la coma.
  // Un punto escrito a mano vale como coma (hay teclados sin ella); si le siguen tres cifras, era de miles.
  function typedMoney(el, how, data) {
    const raw = el.value;
    if (/Paste|Drop|Replacement/.test(how) || (how === 'insertText' && data && data.length > 1)) { // pegado: cualquier formato
      delete el.dataset.dot; return fmtN(Math.abs(C.parseAmount(raw) || 0));
    }
    let v = raw.replace(/[^\d.,]/g, '');
    if (how.startsWith('insert')) {
      if (data === '.' && v.endsWith('.')) { v = v.slice(0, -1) + ','; el.dataset.dot = '1'; }
      else if (data === ',') delete el.dataset.dot;
    }
    const i = v.indexOf(',');
    let int = (i < 0 ? v : v.slice(0, i)).replace(/\D/g, ''), dec = i < 0 ? null : v.slice(i + 1).replace(/\D/g, '');
    if (dec == null) delete el.dataset.dot;
    else if (dec.length > 2 && el.dataset.dot) { int += dec; dec = null; delete el.dataset.dot; }
    const grouped = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return dec == null ? grouped : (grouped || '0') + ',' + dec.slice(0, 2);
  }
  const parseN = s => { const n = parseFloat(String(s || '').replace(',', '.')); return isFinite(n) ? n : null; };
  const short = n => { const a = Math.abs(n); const s = a >= 1e6 ? (a / 1e6).toFixed(1).replace('.', ',') + 'M' : a >= 1e3 ? Math.round(a / 1e3) + 'k' : String(Math.round(a)); return (n < 0 ? '-' : '') + '$' + s; };
  let S, tab = 'home', D = null, G = null, toastFn = null, tt, syncing = false, syncErr = '', syncTimer;
  let mv = { type: 'all', period: 'cycle', q: '', cat: null };
  let saving = false, swReg = null, newWorker = null, updateAsked = false;
  let movTab = 'spend', planTab = 'next', histSel = null;
  let suLocal = false, suError = ''; // bienvenida: eligió seguir sin Google / error al conectar
  let offline = false; // el último intento de sincronizar no llegó a Google

  // ---------- persistencia ----------
  function saveError(e) { mcErrors.log('Guardar: ' + e.message); toast('No se pudo guardar en el teléfono: ' + e.message); }
  /* La app instalada y una pestaña del navegador comparten el almacenamiento, pero cada una tiene su copia en
     memoria. Sin esto, la que guarda de última borra lo registrado en la otra. */
  const channel = window.BroadcastChannel ? new BroadcastChannel('micaja') : null;
  const tell = msg => { if (channel) channel.postMessage(msg); };
  const persist = () => Store.save(S).then(() => tell('saved')).catch(saveError);
  async function refresh() {
    if (!S || Store.inMemory()) return;
    try {
      const stored = await Store.load();
      if (!stored) return;
      S = C.mergeStates(S, stored);
      if ($('#setupbox') && S.setupDone) closeSheet();
      render();
    } catch (e) { mcErrors.log('Actualizar datos: ' + e.message); }
  }
  if (channel) channel.onmessage = e => { if (e.data === 'wiped') location.reload(); else refresh(); };
  function save(rerender = true) {
    S.updated = Date.now();
    persist();
    queueSync();
    if (rerender) render();
  }
  // Automático solo mientras el permiso de Google siga vigente; si venció queda "sin subir" hasta que toques.
  function queueSync() {
    if (!Sync.connected() || Store.inMemory()) return;
    Sync.markPending(); clearTimeout(syncTimer);
    if (Sync.hasToken()) syncTimer = setTimeout(() => doSync(false), 5000);
  }
  async function doSync(interactive) {
    if (syncing) return false; if (Store.inMemory()) { if (interactive) toast('En modo sin guardar no se sincroniza'); return false; } syncing = true; syncErr = ''; render();
    let ok = false;
    try {
      const r = await Sync.run({ Core: C, Store, getState: () => S, setState: m => { S = C.mergeStates(S, m); }, summary: claudeText, files: s => [{ name: 'movimientos.csv', text: csvText(C.exportCSV(s, { sep: ';' })) }, { name: 'deudas.csv', text: csvText(C.exportDebtsCSV(s, ';')) }, { name: 'fijos.csv', text: csvText(C.exportFixedCSV(s, ';')) }] }, interactive);
      await Store.save(S); tell('saved');
      if ($('#setupbox') && S.setupDone) closeSheet(); // se recuperaron datos: ya no hace falta el asistente
      if (interactive) toast(`Sincronizado ✓ (${r.up} recibos subidos, ${r.down} bajados)`);
      ok = true; offline = false;
    } catch (e) {
      if (S.setupDone) persist(); // si alcanzó a traer datos de Drive, no se pierden
      if (e.name === 'NeedTap') { syncErr = ''; if (interactive) toast(e.message); }
      else if (e.name === 'Redirecting') ok = null;
      else if (e.name === 'Offline') { offline = true; syncErr = ''; mcErrors.log('Drive (sin conexión): ' + e.detail); if (interactive) toast(e.message); }
      else { syncErr = e.message || String(e); mcErrors.log('Drive: ' + syncErr); if (interactive) toast('Sync: ' + syncErr); }
    }
    syncing = false; render(); if ($('#sheet') && $('#drivebox')) openDrive();
    // lo que se registró mientras subía quedó por fuera: se sube enseguida
    if (ok && Sync.pending() && Sync.hasToken()) { clearTimeout(syncTimer); syncTimer = setTimeout(() => doSync(false), 3000); }
    return ok;
  }
  function toast(msg, action) {
    const el = $('#toast'); toastFn = action && action.fn;
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button data-act="toastAct">${esc(action.label)}</button>` : ''}`;
    el.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('show'), action ? 6500 : 2800);
  }

  const fail = msg => { toast(msg); return false; }; // validación: el formulario queda abierto

  // ---------- hojas (sheets) ----------
  /* "Atrás" en Android (o deslizar en el navegador) cierra la ventana abierta en vez de salir de la app:
     al abrirla se agrega una entrada al historial y se quita al cerrarla desde la app. */
  let backEntry = false, skipPop = false;
  const addBackEntry = () => { history.pushState({ mc: 1 }, ''); backEntry = true; };
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (history.state && history.state.mc) history.replaceState(null, '');
  window.addEventListener('popstate', () => {
    if (skipPop) { skipPop = false; if ($('#sheet') && !(history.state && history.state.mc)) addBackEntry(); return; }
    const img = $('#viewimg'); if (img) { img.remove(); if (backEntry) addBackEntry(); return; }
    if (backEntry) { backEntry = false; removeSheet(); }
  });
  // En el iPhone, tocar algo que no es un botón (una fila) no produce "click" si el único que lo
  // escucha es el documento: cada contenedor con filas necesita su propio oyente, aunque no haga nada.
  const tappable = el => el.addEventListener('click', () => {});
  function sheet(html) {
    const old = $('#sheet'); if (old) old.remove();
    const w = document.createElement('div'); w.id = 'sheet';
    w.innerHTML = `<div class="scrim" data-act="closeSheet"></div><div class="panel"><div class="grab"></div><button class="x" data-act="closeSheet" aria-label="Cerrar">✕</button>${html}</div>`;
    tappable(w);
    document.body.appendChild(w);document.body.classList.add('noscroll');
    requestAnimationFrame(() => w.classList.add('open'));
    if (!backEntry) addBackEntry();
    return $('.panel', w);
  }
  function removeSheet() { const w = $('#sheet'); if (w) w.remove(); document.body.classList.remove('noscroll'); D = null; G = null; }
  function closeSheet() {
    removeSheet();
    // se espera un instante: a veces se cierra una para abrir otra enseguida
    if (backEntry) setTimeout(() => { if (backEntry && !$('#sheet')) { backEntry = false; skipPop = true; history.back(); } }, 0);
  }
  function viewImg(url) {
    const o = document.createElement('div'); o.id = 'viewimg'; o.style.cssText = 'position:fixed;inset:0;z-index:90;background:#000e;display:grid;place-items:center;padding:16px';
    o.innerHTML = `<img src="${url}" style="max-width:100%;max-height:100%;border-radius:12px">`; o.onclick = () => o.remove(); document.body.appendChild(o);
  }

  // ---------- helpers de datos ----------
  const accs = () => C.act(S.accounts);
  const defAcc = () => (accs().find(a => a.id === 'bank') || accs()[0] || {}).id;
  const shortName = a => a.name.split(' + ')[0].replace(/^Bolsillo /, '');
  const accOpts = sel => accs().map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.icon)} ${esc(a.name)}</option>`).join('');
  const catsOf = g => C.catTree(S, g).filter(x => !x.parent).map(x => x.c); // sin los detalles
  const catKey = id => { const r = id && C.rootCat(S, id); return r ? r.group + '|' + id : ''; };
  const activeDebts = () => C.act(S.debts).filter(d => d.active !== false);
  const allCatOpts = () => ['surv', 'life', 'edu'].map(g => ({ g: C.GROUPS[g], opts: C.catTree(S, g).map(x => ({ v: g + '|' + x.c.id, l: (x.parent ? '↳ ' : '') + x.c.name })) }));
  function txIcon(t) { return t.type === 'income' ? '💰' : t.type === 'transfer' ? '🔁' : t.type === 'debt' ? '💳' : t.type === 'adjust' ? '⚖️' : C.catIcon(S, t.cat); }
  // sel: conjunto de marcados cuando se está clasificando varios a la vez
  function txRow(t, sel) {
    const picking = sel instanceof Set, on = picking && sel.has(t.id);
    const sign = t.type === 'income' ? '+' : t.type === 'expense' || t.type === 'debt' ? '−' : t.type === 'adjust' ? (t.amount < 0 ? '−' : '+') : '';
    const cls = t.type === 'income' || (t.type === 'adjust' && t.amount > 0) ? 'in' : t.type === 'transfer' ? 'tr' : 'out';
    const acc = t.type === 'transfer' ? `${C.accName(S, t.account)} → ${C.accName(S, t.to)}` : C.accName(S, t.account);
    return `<div class="item${on ? ' picked' : ''}" data-act="${picking ? 'selTx' : 'openTx'}" data-id="${t.id}"${picking ? ` role="checkbox" aria-checked="${on}"` : ''}><div class="ico">${picking ? (on ? '✅' : '⬜') : esc(txIcon(t))}</div><div class="grow"><div class="t">${esc(C.catName(S, t))}${t.receipt ? ' 📎' : ''}</div><div class="s">${esc(acc)}${t.inBalance ? ' · ya descontado' : ''}${t.note ? ' · ' + esc(t.note) : ''}</div></div><div class="amt ${cls}">${sign}${M(Math.abs(t.amount))}</div></div>`;
  }

  // ---------- vistas ----------
  function render() {
    if (!S) return;
    $$('#tabbar button[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === tab));
    const v = { home: viewHome, mov: viewMov, plan: viewPlan, more: viewMore }[tab];
    const y = window.scrollY;
    const memWarn = Store.inMemory() ? '<div class="alert danger"><span>🚨</span><span><b>Modo sin guardar:</b> lo que registres se pierde al cerrar. Cierra la app y ábrela de nuevo para recuperar tus datos.</span></div>' : '';
    $('#app').innerHTML = memWarn + v(); window.scrollTo(0, y);
    fillRings();
  }
  // Cambia de pestaña (y de sub-pestaña) empezando arriba y sin filtros heredados
  function go(t, sub) {
    tab = t; histSel = null; mv.cat = null;
    if (sub && t === 'mov') movTab = sub;
    if (sub && t === 'plan') planTab = sub;
    render(); window.scrollTo(0, 0);
  }
  const seg = (items, sel, act) => `<div class="seg two">${items.map(([k, l]) => `<button class="${sel === k ? 'on' : ''}" data-act="${act}" data-k="${k}">${l}</button>`).join('')}</div>`;
  const dayLabel = d => C.fdate(d).split(' ').slice(1).join(' ');
  const salaried = () => !!(S.settings.payday || C.salaryAnchors(S).length);
  const link = (act, label, attrs = '') => `<button class="link" data-act="${act}" ${attrs}>${label} ›</button>`;
  function syncPill() {
    if (!Sync.connected()) return '';
    if (syncing) return '<span class="pill">↻ sincronizando</span>';
    if (syncErr) return '<button class="pill err" data-act="drive">⚠ sync</button>';
    if (offline) return `<button class="pill warn" data-act="quickSync">☁ ${Sync.pending() ? 'sin subir' : 'sin conexión'} · tocar</button>`;
    if (!Sync.hasToken()) return `<button class="pill warn" data-act="quickSync">☁ ${Sync.pending() ? 'sin subir · tocar' : 'sincronizar'}</button>`;
    if (Sync.pending()) return '<button class="pill" data-act="quickSync">☁ por subir</button>';
    return '<button class="pill ok" data-act="drive">☁ ' + (Sync.lastSync() ? new Date(Sync.lastSync()).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' }) : 'ok') + '</button>';
  }
  function fillRings() { $$('.ring').forEach(r => r.style.setProperty('--p', r.dataset.p)); }

  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
  const isAndroid = () => /Android/.test(navigator.userAgent);
  const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const local = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  // ---------- ocultar montos (ojo en Inicio) ----------
  // Tapa cualquier cifra en pesos que se dibuje: saldos, listas, alertas, gráficos y avisos.
  const MONEY = /\$\s?\d+(?:[.,]\d+)*[kM]?/g;
  const masked = () => local('mc_hide') === '1';
  function maskNode(node) {
    if (node.nodeType === 3) { const v = node.nodeValue.replace(MONEY, '$ ••••'); if (v !== node.nodeValue) node.nodeValue = v; return; }
    if (node.nodeType !== 1) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode());) maskNode(n);
  }
  new MutationObserver(list => {
    if (masked()) for (const m of list) { if (m.type === 'characterData') maskNode(m.target); else m.addedNodes.forEach(maskNode); }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
  function toggleHide() {
    try { localStorage.setItem('mc_hide', masked() ? '0' : '1'); } catch (e) { }
    $('#toast').classList.remove('show'); $('#toast').textContent = ''; render();
  }

  // Chrome (Android) avisa cuando la app se puede instalar de verdad; se guarda para ofrecer el botón.
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', e => { if (!isAndroid()) return; e.preventDefault(); installPrompt = e; if (S) render(); });
  window.addEventListener('appinstalled', () => { installPrompt = null; if (S) render(); });
  async function install() {
    const p = installPrompt; if (!p) return;
    installPrompt = null; p.prompt();
    try { await p.userChoice; } catch (e) { mcErrors.log('Instalar: ' + e.message); }
    render();
  }
  function installCard() {
    if (installed() || local('mc_noinstall') || !(isIOS() || isAndroid())) return '';
    if (isAndroid()) return `<div class="card install"><b>📲 Instálala en tu teléfono</b><div class="small">${installPrompt ? 'Queda como una app más. Lo que ya llenaste se conserva.' : 'En <b>Chrome</b> (no dentro de WhatsApp) toca <b>⋮</b> → <b>Agregar a pantalla de inicio</b> → <b>Instalar</b>. Lo que ya llenaste se conserva.'}</div><div class="row">${installPrompt ? '<button class="btn sm primary" data-act="install">Instalar app</button>' : ''}<button class="btn sm" data-act="dismissInstall">Entendido</button></div></div>`;
    const keep = S.setupDone ? 'La app instalada empieza vacía: antes guarda un respaldo en <b>Configurar → Respaldo y archivos → Guardar respaldo</b> y allá toca <b>Importar respaldo</b>.' : 'Hazlo antes de poner tus saldos: la app instalada guarda sus datos aparte del navegador.';
    return `<div class="card install"><b>📲 Instálala en tu iPhone</b><div class="small">Abre este enlace en <b>Safari</b> → Compartir ⬆︎ → <b>Agregar a pantalla de inicio</b>. ${keep}</div><button class="btn sm" data-act="dismissInstall">Entendido</button></div>`;
  }

  const lastBackup = () => Math.max(Number(local('mc_backup') || 0), Sync.lastSync());
  function backupCard() {
    const due = C.backupDue(S, lastBackup(), Date.now());
    if (!due || Store.inMemory() || Date.now() < Number(local('mc_snooze') || 0)) return '';
    return `<div class="card install"><b>💾 Haz un respaldo</b><div class="small">${due.days == null ? 'Tus datos viven solo en este teléfono: si se pierde, se pierden.' : `El último fue hace ${due.days} días.`}</div><div class="row"><button class="btn sm primary" data-act="shareJson">Respaldar ahora</button><button class="btn sm ghost" data-act="snoozeBackup">Más tarde</button></div></div>`;
  }

  // ---------- Hoy: cómo estoy ahora ----------
  function viewHome() {
    const t = today(), tot = C.totals(S), ov = C.debtOverall(S), al = C.alerts(S, t), cy = C.cycleOf(S, t);
    const pend = C.upcoming(S, t).items;
    const todays = C.live(S).filter(x => x.date === t).sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 6);
    const dp = Math.round((ov.progress || 0) * 100);
    const dayN = C.diffDays(cy.start, t) + 1;
    const pockets = accs().filter(x => x.kind === 'pocket');
    const chips = accs().filter(x => x.kind !== 'pocket').map(x => [esc(x.icon || '🏦') + ' ' + esc(shortName(x)), M(tot.byAccount[x.id])]);
    chips.push(['👝 Bolsillos', pockets.length ? M(C.sum(pockets, p => tot.byAccount[p.id])) : '＋ Crear']);
    const urgent = al.filter(a => a.level !== 'info').slice(0, 4), infos = al.filter(a => a.level === 'info').slice(0, 2);
    const debtCard = ov.count
      ? `<button class="card rowcard debtcard" data-act="goDebts"><div class="ring" data-p="${dp}"><i>${dp}%</i></div><span class="grow"><b>Avance de tus deudas</b><span class="muted small">${ov.balance > 0 ? 'Te faltan ' + M(ov.balance) : C.lacksBalance(S).length ? 'Falta anotar cuánto debes' : '¡Todo pagado! 🎉'}</span></span><span class="chev">›</span></button>`
      : `<button class="card rowcard debtcard" data-act="goCfg" data-k="debt"><div class="ring" data-p="0"><i>—</i></div><span class="grow"><b>Avance de tus deudas</b><span class="muted small">Sin deudas registradas. Agrégalas en Configurar.</span></span><span class="chev">›</span></button>`;
    return `
    <div class="hdr"><div><div class="muted small">${C.fdate(t)} · día ${dayN} del ${salaried() ? 'ciclo' : 'mes'}</div><h1>Hola${S.settings.name ? ', ' + esc(S.settings.name) : ' 👋'}</h1></div>${syncPill()}</div>
    ${installCard()}
    ${backupCard()}
    ${S.setupDone ? '' : '<div class="card install"><b>👋 Falta un paso</b><div class="small">Dime tus saldos actuales para empezar a registrar.</div><button class="btn sm primary" data-act="setup">Configurar saldos</button></div>'}
    <div class="card hero"><button class="eye" data-act="toggleHide" aria-label="${masked() ? 'Mostrar montos' : 'Ocultar montos'}">${masked() ? '🙈' : '👁️'}</button><div class="lbl">Saldo actual total</div><div class="big money">${M(tot.total)}</div>
      <div class="avail">Disponible <b>${M(tot.available)}</b></div>
      <div class="sub n${chips.length}" data-act="accounts">${chips.map(([l, v]) => `<div class="chip">${l}<b>${v}</b></div>`).join('')}</div></div>
    ${S.setupDone && !C.planUntil(S, t) && !C.cycleSummary(S, t).income ? `<button class="card rowcard salary" data-act="newSalary"><span class="e">💰</span><span class="grow"><b>¿Ya te pagaron?</b><span class="muted small">Registra tu salario cuando llegue${S.settings.payday ? '.' : ': ese día arranca tu ciclo.'}</span></span></button>` : ''}
    ${debtCard}
    ${urgent.length || infos.length ? '<h3>Para hoy</h3>' : ''}
    ${urgent.map(a => `<div class="alert ${a.level}"><span>${a.level === 'danger' ? '🚨' : '⚠️'}</span><span>${esc(a.msg)}</span></div>`).join('')}
    ${infos.map(a => `<div class="alert info" data-act="${a.act}"><span>ℹ️</span><span>${esc(a.msg)}</span></div>`).join('')}
    <div class="tip"><b>Sugerencia del día</b><div style="margin-top:4px">${esc(C.suggestion(S, t, true))}</div></div>
    <h3>Próximos pagos</h3>
    <div class="card">${pend.length ? pend.slice(0, 3).map(o => `<div class="item wrap"><span class="dot ${o.status}"></span><div class="grow"><div class="t">${esc(o.rec.name)}</div><div class="s">${o.status === 'overdue' ? 'vencido · ' : ''}${C.fdate(o.due)} · ${esc(C.accName(S, o.rec.account))}</div></div><div class="amt">${M(o.amount)}</div><button class="btn sm primary" data-act="pay" data-id="${o.rec.id}" data-m="${o.month}">Pagar</button></div>`).join('')
      : C.act(S.recurring).length ? '<div class="empty">Sin pagos pendientes este ciclo 🎉</div>' : '<div class="empty">Tus pagos fijos aparecerán aquí antes de vencer.<br><button class="btn sm" data-act="goCfg" data-k="rec" style="margin-top:10px">Agregar en Configurar</button></div>'}</div>
    ${C.act(S.recurring).length ? link('goPlan', 'Ver si te alcanza en Plan') : ''}
    <h3>Movimientos de hoy</h3><div class="card">${todays.length ? todays.map(txRow).join('') : '<div class="empty">Aún no hay movimientos hoy.<br>Toca ＋ para registrar.</div>'}</div>`;
  }

  // ---------- Movimientos: en qué se va la plata ----------
  function viewMov() {
    return `<div class="hdr"><h1>Movimientos</h1>${syncPill()}</div>
    ${seg([['spend', 'En qué se va'], ['list', 'Detalle']], movTab, 'movTab')}
    ${movTab === 'spend' ? viewSpend() : viewList()}`;
  }
  // "▲ $X más que…": la flecha dice el sentido, el color solo refuerza
  const versus = (delta, than) => !delta ? `<span class="muted">Igual que ${than}</span>`
    : `<span class="delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '▲' : '▼'} ${M(Math.abs(delta))} ${delta > 0 ? 'más' : 'menos'}</span> <span class="muted">que ${than}</span>`;
  function viewSpend() {
    const t = today();
    if (!C.live(S).some(x => x.type === 'expense' || x.type === 'debt'))
      return '<div class="card empty"><div class="big-e">🧾</div>Aún no hay gastos.<br>Regístralos con ＋ y aquí verás en qué se va tu plata.</div>';
    const hist = C.history(S, t), i = histSel != null && histSel < hist.length ? histSel : hist.length - 1;
    const sp = C.spending(S, t, hist[i].start), word = salaried() ? 'ciclo' : 'mes';
    const than = sp.current ? `a esta altura del ${word} anterior` : `en el ${word} anterior`;
    const max = Math.max(1, ...sp.rows.map(r => r.amount)), net = C.round2(sp.income - sp.total);
    const icon = r => r.group === 'debt' ? '💳' : C.catIcon(S, r.key.split('|')[1]);
    const rows = sp.rows.map(r => `<button class="hbar" data-act="spCat" data-k="${esc(r.key)}" data-n="${esc(r.name)}" data-s="${sp.cycle.start}" data-e="${sp.cycle.end}">
      <span class="row sp"><span class="name">${esc(icon(r))} ${esc(r.name)}</span><b>${M(r.amount)}</b></span>
      <span class="track"><i style="width:${Math.max(2, r.amount / max * 100)}%"></i></span>
      <span class="row sp small muted"><span>${Math.round(r.amount / sp.total * 100)}% · ${r.count} ${r.count === 1 ? 'vez' : 'veces'}</span><span>${sp.prevTotal == null ? '' : !r.prev ? 'no estaba antes' : r.amount === r.prev ? 'igual que antes' : (r.amount > r.prev ? '▲ ' : '▼ ') + M(Math.abs(r.amount - r.prev))}</span></span></button>`).join('');
    const pace = sp.current ? C.pace(S, t) : null;
    return `<div class="card spend">
      <div class="row sp"><span class="pill">${sp.current ? `Este ${word}` : 'Anterior'} · ${dayLabel(sp.cycle.start)} → ${dayLabel(sp.cycle.end)}</span>${sp.current ? '' : '<button class="btn sm" data-act="histNow">Ver actual</button>'}</div>
      <div class="lbl">${sp.current ? 'Has gastado' : 'Gastaste'}</div><div class="total money">${M(sp.total)}</div>
      <div class="small">${sp.prevTotal == null ? `<span class="muted">Cuando tengas un ${word} anterior, aquí verás la comparación.</span>` : versus(C.round2(sp.total - sp.prevTotal), than)}</div>
      ${sp.partial ? `<div class="small muted">Ojo: empezaste a registrar a mitad del ${word} anterior.</div>` : ''}
      ${sp.income ? `<div class="kpis two"><div><span>Ingresos</span><b>${M(sp.income)}</b></div><div><span>${net < 0 ? 'Gastaste de más' : sp.current ? 'Te queda de lo recibido' : 'Te quedó'}</span><b style="color:${net < 0 ? 'var(--dg)' : 'var(--ok)'}">${M(Math.abs(net))}</b></div></div>` : ''}</div>
    ${sp.rise && sp.prevTotal ? `<div class="tip"><b>Para mirar</b><div style="margin-top:4px">Lo que más subió: <strong>${esc(sp.rise.name)}</strong>, ${M(sp.rise.amount - sp.rise.prev)} más que ${than}.</div></div>` : ''}
    <h3>Por categoría</h3>
    ${rows ? `<div class="card cats">${rows}</div><p class="muted small center">Toca una categoría para ver sus movimientos.</p>` : `<div class="card empty">Sin gastos en este ${word}.</div>`}
    ${hist.length > 1 ? `<h3>${word === 'ciclo' ? 'Ciclo a ciclo' : 'Mes a mes'}</h3><div class="card">${Charts.cycleBars(hist, i, short, x => dayLabel(x.start))}<div class="muted small">Toca uno para ver en qué se fue.</div></div>` : ''}
    ${pace ? `<h3>Ritmo de gasto</h3><div class="card">${Charts.paceLine(pace, short)}<div class="small" id="pace-read">${Charts.paceReadout(pace, pace.current.length - 1, M)}</div></div>` : ''}
    <details class="card"><summary>Ver como tabla</summary><table class="tbl"><tr><th>Desde</th><th>Ingresos</th><th>Gastos</th><th>Neto</th></tr>${hist.slice().reverse().map(x => `<tr><td>${dayLabel(x.start)}</td><td>${M(x.income)}</td><td>${M(x.spent)}</td><td>${M(x.net)}</td></tr>`).join('')}</table></details>`;
  }
  function paceTouch(e) {
    const svg = e.target.closest && e.target.closest('svg.pace'); if (!svg) return;
    const days = Number(svg.dataset.days), box = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(days - 1, Math.round(((e.clientX - box.left) / box.width * 320 - 4) / 312 * (days - 1))));
    const x = i * 312 / Math.max(1, days - 1) + 4, cross = $('.cross', svg);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x);
    $('#pace-read').innerHTML = Charts.paceReadout(C.pace(S, today()), i, M);
  }
  function listResults() {
    const t = today(), cy = C.cycleOf(S, t), pv = C.cycleOf(S, C.addDays(cy.start, -1)), th = S.settings.receiptThreshold || 0;
    let list = C.live(S);
    const v = mv.cat;
    let head = '', sel = null;
    if (v) {
      const pool = list.filter(x => (x.type === 'expense' || x.type === 'debt') && C.spendKey(S, x) === v.key && (v.all || (x.date >= v.start && x.date <= v.end)));
      list = pool;
      const [group, root] = v.key.split('|');
      if (group !== 'debt') {
        const parts = C.breakdown(S, pool), hasSubs = parts.some(p => p.id) || C.details(S, root).length > 0;
        if (v.sub != null && !parts.some(p => p.id === v.sub)) v.sub = null; // ya no queda nada ahí
        if (v.sub != null) list = pool.filter(x => (x.cat === root ? '' : x.cat) === v.sub);
        const line = (k, name, amount, count) => `<button class="subrow ${(v.sub == null ? '*' : v.sub) === k ? 'on' : ''}" data-act="catSub" data-v="${esc(k)}"><span class="grow">${esc(name)}<small>${count} ${count === 1 ? 'vez' : 'veces'}</small></span><b>${M(amount)}</b></button>`;
        if (hasSubs && pool.length) head = `<div class="card subs">${line('*', 'Todo', C.sum(pool, x => x.amount), pool.length)}${parts.map(p => line(p.id, p.name, p.amount, p.count)).join('')}</div>`;
        sel = v.sel;
        if (pool.length) head += sel ? '<div class="row selbar"><button class="btn sm" data-act="selAll">Marcar todos</button><button class="btn sm ghost" data-act="selCancel">Cancelar</button></div>'
          : `<div class="row selbar"><button class="btn sm" data-act="selStart">☑ Clasificar varios</button>${root === 'hormiga' && C.noteSuggestions(S).length ? '<button class="btn sm" data-act="notes">✨ Separar según mis notas</button>' : ''}</div>`;
      }
    } else {
      if (mv.period === 'cycle') list = list.filter(x => x.date >= cy.start && x.date <= cy.end);
      else if (mv.period === 'prev') list = list.filter(x => x.date >= pv.start && x.date <= pv.end);
      if (mv.type === 'norec') list = list.filter(x => !x.receipt && x.account !== 'cash' && x.type !== 'adjust' && x.amount >= th);
      else if (mv.type !== 'all') list = list.filter(x => x.type === mv.type);
    }
    if (mv.q) { const q = mv.q.toLowerCase(); list = list.filter(x => (C.catName(S, x) + ' ' + (x.note || '') + ' ' + x.amount + ' ' + M(x.amount) + ' ' + C.accName(S, x.account)).toLowerCase().includes(q)); }
    list.sort((a, b) => b.date.localeCompare(a.date) || (b.updated || 0) - (a.updated || 0));
    if (v) v.shown = list.map(x => x.id);
    const days = {}; list.forEach(x => (days[x.date] = days[x.date] || []).push(x));
    return `${head}<div class="muted small count">${list.length} ${list.length === 1 ? 'movimiento' : 'movimientos'}</div>
    ${Object.keys(days).length ? Object.keys(days).map(d => { const ex = C.sum(days[d].filter(x => x.type === 'expense' || x.type === 'debt'), x => x.amount); return `<div class="day"><span>${C.fdate(d)}</span><span>${ex ? '−' + M(ex) : ''}</span></div><div class="card" style="padding:4px 14px">${days[d].map(x => txRow(x, sel)).join('')}</div>`; }).join('') : '<div class="empty">No hay movimientos con este filtro.</div>'}${sel && list.length ? moveBar() : ''}`;
  }
  // Barra de abajo al clasificar varios: a dónde van los marcados. Solo cuenta los que se ven.
  const picked = () => (mv.cat.shown || []).filter(id => mv.cat.sel.has(id));
  function moveBar() {
    const v = mv.cat, [group, root] = v.key.split('|'), n = picked().length;
    const opt = (id, label) => `<option value="${esc(id)}" ${v.to === id ? 'selected' : ''}>${esc(label)}</option>`;
    const mine = C.details(S, root);
    const here = mine.length ? `<optgroup label="Detalles de esta categoría">${mine.map(c => opt(c.id, c.name)).join('')}${opt(root, 'Sin detalle')}</optgroup>` : '';
    const others = ['surv', 'life', 'edu'].map(g => {
      const list = C.catTree(S, g).filter(x => x.c.id !== root && !(x.parent && x.parent.id === root));
      return list.length ? `<optgroup label="${esc(C.GROUPS[g])}">${list.map(x => opt(x.c.id, (x.parent ? '↳ ' : '') + x.c.name)).join('')}</optgroup>` : '';
    }).join('');
    return `<div class="movebar card"><div class="small"><b>${n}</b> ${n === 1 ? 'marcado' : 'marcados'}${mine.length || root !== 'hormiga' ? '' : ' · para separarlos, crea detalles en Configurar → Categorías'}</div>
      <div class="row"><select id="mvto" aria-label="Mover a">${opt('', 'Mover a…')}${here}${others}</select><button class="btn primary" data-act="selMove">Mover</button></div></div>`;
  }
  // ---------- separar Gasto hormiga según las notas ----------
  let sug = [];
  function notesSheet() {
    sug = C.noteSuggestions(S).map(r => Object.assign(r, { on: true }));
    sheet('<div id="sugbox"></div>'); drawNotes();
  }
  function drawNotes() {
    const n = C.sum(sug.filter(r => r.on), r => r.count);
    $('#sugbox').innerHTML = `<h2>Separar según mis notas</h2><p class="muted small" style="margin-top:-4px">Esto encontré en lo que escribiste, en todas las fechas. Desmarca lo que no quieras mover.</p>
    <div class="card" style="padding:4px 14px">${sug.map((r, i) => `<div class="item" data-act="notePick" data-i="${i}" role="checkbox" aria-checked="${r.on}"><div class="ico">${r.on ? '✅' : '⬜'}</div><div class="grow"><div class="t">${esc(r.name)}</div><div class="s">${r.count} ${r.count === 1 ? 'gasto' : 'gastos'} · ${r.cat ? (r.cat === 'transporte' ? 'pasa a esa categoría' : 'detalle que ya tienes') : 'detalle nuevo'}</div></div><div class="amt">${M(r.amount)}</div></div>`).join('')}</div>
    <p class="muted small">Si una nota nombra varias cosas, va a una sola: “Tinto y cigarrillo” queda en Cigarrillo.</p>
    <button class="btn primary block" data-act="notesApply">${n ? `Mover ${n} ${n === 1 ? 'gasto' : 'gastos'}` : 'Marca al menos uno'}</button>`;
  }
  function notesApply() {
    const rows = sug.filter(r => r.on); if (!rows.length) return toast('Marca al menos uno');
    const { created, before } = C.applySuggestions(S, rows);
    closeSheet(); save();
    toast(`${before.length} ${before.length === 1 ? 'gasto separado' : 'gastos separados'} ✓`, { label: 'Deshacer', fn: () => {
      const now = Date.now();
      before.forEach(b => { const t = S.tx.find(x => x.id === b.id); if (t) Object.assign(t, { cat: b.cat, group: b.group, updated: now }); });
      S.categories.filter(c => created.includes(c.id)).forEach(c => { c.deleted = true; c.updated = now; }); save();
    } });
  }
  const redrawList = () => { const el = $('#mvres'); if (el) el.innerHTML = listResults(); };
  function selMove() {
    const v = mv.cat, ids = picked();
    if (!ids.length) return toast('Marca al menos uno');
    if (!v.to) return toast('Elige a dónde moverlos');
    const to = v.to, before = C.reclassify(S, ids, to);
    if (!before.length) return toast('Ya estaban ahí');
    v.sel = null; v.to = ''; save();
    toast(`${before.length} ${before.length === 1 ? 'movido' : 'movidos'} a ${C.shortCat(C.catLabel(S, to))}`, {
      label: 'Deshacer', fn: () => { before.forEach(b => { const t = S.tx.find(x => x.id === b.id); if (t) Object.assign(t, { cat: b.cat, group: b.group, updated: Date.now() }); }); save(); }
    });
  }
  function viewList() {
    const chip = (k, v, l) => `<button class="chipb ${mv[k] === v ? 'on' : ''}" data-act="mvf" data-k="${k}" data-v="${v}">${l}</button>`;
    return `<input class="search" id="mvq" placeholder="Buscar nota, categoría o monto…" value="${esc(mv.q)}">
    ${mv.cat ? `<div class="chips wraps"><button class="chipb on" data-act="catClear">✕ ${esc(C.shortCat(mv.cat.name))} · ${mv.cat.all ? 'todo' : dayLabel(mv.cat.start) + ' → ' + dayLabel(mv.cat.end)}</button><button class="chipb" data-act="catAllDates">${mv.cat.all ? 'Solo ese periodo' : 'Todas las fechas'}</button></div>`
      : `<div class="chips">${chip('period', 'cycle', 'Este ciclo')}${chip('period', 'prev', 'Ciclo anterior')}${chip('period', 'all', 'Todo')}</div>
    <div class="chips">${chip('type', 'all', 'Todos')}${chip('type', 'expense', 'Gastos')}${chip('type', 'income', 'Ingresos')}${chip('type', 'transfer', 'Transf.')}${chip('type', 'debt', 'Deudas')}${chip('type', 'norec', '📎 Sin comprobante')}</div>`}
    <div id="mvres">${listResults()}</div>`;
  }

  // ---------- Plan: ¿me alcanza? ----------
  function viewPlan() {
    const cy = C.cycleOf(S, today()), hz = C.planUntil(S, today());
    return `<div class="hdr"><div><h1>Plan</h1><div class="muted small">${hz ? `hoy → ${goalDay(hz)}` : `${C.fdate(cy.start)} → ${C.fdate(cy.end)}`}</div></div>${syncPill()}</div>
    ${seg([['next', 'Lo que viene'], ['debts', 'Deudas']], planTab, 'planTab')}
    ${planTab === 'debts' ? viewDebts() : viewNext()}`;
  }
  function payLine() {
    const np = C.nextPay(S, today()), hz = C.planUntil(S, today());
    const txt = hz ? `🧭 Sin ingreso fijo: debe alcanzarte hasta el <b>${goalDay(hz)}</b> · cambiar`
      : S.settings.until ? '🧭 <b>Ya pasó la fecha que pusiste.</b> Elige hasta cuándo debe alcanzarte'
      : !np ? '🧭 ¿Sin ingreso fijo? Elige hasta cuándo debe alcanzarte'
      : np.late ? '💰 <b>¿Se demoró tu salario?</b> Pon la nueva fecha' : `💰 Próximo salario: <b>${C.fdate(np.date)}</b> ${np.planned ? '' : '(estimado)'} · cambiar`;
    return `<button class="payline" data-act="nextPay">${txt} ›</button>`;
  }
  // Hasta cuándo debe alcanzar la plata: el próximo salario o, sin ingreso fijo, la fecha que la persona elija.
  const AHEAD = [1, 2, 3, 6], ahead = n => { const p = C.parse(today()); return C.mkDate(p.y, p.m + n, p.d); };
  function nextPaySheet(mode) {
    const np = C.nextPay(S, today()), old = S.settings.until;
    const open = mode ? mode === 'until' : !!old || !np;
    const head = `<h2>¿Hasta cuándo debe alcanzarte la plata?</h2>${np ? seg([['salary', 'Espero un salario'], ['until', 'Sin ingreso fijo']], open ? 'until' : 'salary', 'payMode') : ''}`;
    if (open) {
      const d = C.planUntil(S, today()) || ahead(2);
      return void sheet(`${head}<p class="muted small">Plan resta todos tus pagos fijos hasta ese día y te dice cuánto puedes gastar. Cada ingreso que registres mejora la cuenta.</p>
        <div class="fld"><div class="pills">${AHEAD.map(n => `<button type="button" class="chipb" data-act="untilPick" data-v="${ahead(n)}">${n} ${n === 1 ? 'mes' : 'meses'}</button>`).join('')}</div></div>
        <label class="fld"><span>Fecha</span><input type="date" id="utdate" value="${d}" min="${C.addDays(today(), 1)}" max="${C.addDays(today(), 365)}"></label>
        <div id="utview">${untilView(d)}</div>
        <button class="btn primary block" data-act="untilSave">Guardar</button>
        ${old ? '<button class="btn ghost block" data-act="untilOff" style="margin-top:8px">Volver a planear por ciclo</button>' : ''}`);
    }
    sheet(`${head}<p class="muted small">Si no tiene fecha fija, pon la más tarde que creas posible: así no te quedas corto si se demora.</p>
      <label class="fld"><span>¿Cuándo esperas tu próximo salario?</span><input type="date" id="npdate" value="${np.late ? '' : np.date}" min="${C.addDays(today(), 1)}" max="${np.max}"></label>
      <div id="npview">${nextPayView(np.late ? '' : np.date)}</div>
      <button class="btn primary block" data-act="nextPaySave">Guardar</button>
      ${np.planned ? '<button class="btn ghost block" data-act="nextPayAuto" style="margin-top:8px">Volver a la fecha estimada</button>' : ''}`);
  }
  const withPlan = o => Object.assign({}, S, { settings: Object.assign({}, S.settings, o) });
  const untilOk = d => !!d && d > today() && d <= C.addDays(today(), 365);
  function untilView(d) {
    if (!untilOk(d)) return '';
    const s = withPlan({ until: d }), u = C.upcoming(s, today()), rw = C.runway(s, today());
    return `<div class="card"><div class="small muted">Hasta ese día (${u.daysLeft} días) tus pagos fijos suman ${M(u.pending)}</div>${u.free < 0 ? `Con lo que tienes hoy te faltarían <b>${M(-u.free)}</b> para pagarlos.` : `Podrías gastar unos <b>${M(u.perDay)}</b> por día.`}${rw ? `<div class="small muted" style="margin-top:6px">Gastando ${M(Math.round(rw.daily))} al día, como vienes, ${rw.last < today() ? 'la plata se acaba hoy' : `la plata te dura hasta el ${goalDay(rw.last)}${rw.last >= C.addDays(today(), 365) ? ' o más' : ''}`}.</div>` : ''}</div>`;
  }
  function setUntil(d) { S.settings = Object.assign({}, S.settings, { until: d, updated: Date.now() }); closeSheet(); save(); }
  function untilSave() {
    const d = $('#utdate').value; if (!untilOk(d)) return toast('Elige una fecha que venga, máximo dentro de un año');
    setUntil(d); toast('Plan hasta el ' + goalDay(d) + ' ✓');
  }
  const nextPayOk = d => { const np = C.nextPay(S, today()); return !!np && !!d && d > today() && d >= np.min && d <= np.max; };
  function nextPayView(d) {
    if (!nextPayOk(d)) return '';
    const u = C.upcoming(withPlan({ nextPay: d, until: null }), today());
    return `<div class="card"><div class="small muted">Hasta ese día (${u.daysLeft} ${u.daysLeft === 1 ? 'día' : 'días'})</div>${u.free < 0 ? `Te faltarían <b>${M(-u.free)}</b> para tus pagos fijos.` : `Podrías gastar unos <b>${M(u.perDay)}</b> por día.`}</div>`;
  }
  function setNextPay(d) { S.settings = Object.assign({}, S.settings, { nextPay: d, until: null, updated: Date.now() }); closeSheet(); save(); }
  function nextPaySave() {
    const d = $('#npdate').value, np = C.nextPay(S, today());
    if (!nextPayOk(d)) return toast(d && np && d > np.max ? 'Esa fecha está muy lejos: máximo ' + C.fdate(np.max) : 'Elige una fecha que venga, al menos 20 días después de tu último salario');
    setNextPay(d); toast('Próximo salario: ' + C.fdate(d) + ' ✓');
  }
  // A este ritmo, ¿hasta cuándo alcanza lo libre? La meta de ahorro solo sale si la persona puso una.
  function paceCard(pr) {
    const rw = C.runway(S, today());
    const big = pr.big.count ? `${pr.big.count === 1 ? 'Un gasto grande' : pr.big.count + ' gastos grandes'} (${M(pr.big.amount)}) no se ${pr.big.count === 1 ? 'cuenta' : 'cuentan'} como ritmo diario.` : '';
    const head = !rw ? '' : rw.days < 1 ? 'A este ritmo tu plata libre <span class="bad">se acaba hoy</span>'
      : rw.short ? `${rw.open ? 'Con tus pagos fijos y este ritmo, la plata te dura hasta el' : 'A este ritmo tu plata libre alcanza hasta el'} <span class="bad">${C.fdate(rw.until)}</span>`
      : `A este ritmo llegas al ${C.fdate(rw.end)} y te quedan <span class="good">${M(rw.left)}</span>`;
    const lines = [rw ? `Gastas unos ${M(Math.round(rw.daily))} al día${rw.short && rw.perDay ? `; para llegar al ${C.fdate(rw.end)}, máximo ${M(rw.perDay)}` : ''}.` : '', rw ? big : '',
      pr.goal ? `Ahorro del ciclo, contando lo apartado: ${M(pr.projectedSavings)} de tu meta de ${M(pr.goal)}.` : ''].filter(Boolean);
    if (!lines.length) return '';
    return `<button class="card rowcard" id="pace" data-act="settings"><span class="e">${rw && rw.short ? '⏳' : '🐖'}</span><span class="grow"><b>${head || 'Tu meta de ahorro'}</b><span class="muted small">${lines.join('<br>')}</span></span><span class="chev">›</span></button>`;
  }
  function viewNext() {
    const t = today(), u = C.upcoming(S, t), pr = C.projection(S, t), short1 = u.free < 0;
    const rec = C.act(S.recurring), on = rec.filter(r => r.active !== false && !C.settled(S, r));
    const later = on.filter(r => !(r.every > 1) && !u.items.some(o => o.rec.id === r.id) && !u.paid.some(o => o.rec.id === r.id));
    const hz = C.planUntil(S, t), isNear = o => !hz || o.daysTo <= 31; // varios meses: lo de después va plegado
    const far = C.spaced(S, t).filter(x => !u.items.some(o => o.rec.id === x.rec.id && o.month === x.month && isNear(o)));
    // una sola recomendación, la más urgente
    const first = short1 ? u.items.find(i => i.after < 0) : u.items.find(i => i.missing > 0);
    const advice = !first ? '' : short1
      ? `No alcanza desde <strong>${esc(first.rec.name)}</strong> (${C.fdate(first.due)}). Revisa qué puede esperar.`
      : `En <strong>${esc(C.accName(S, first.rec.account))}</strong> faltan ${M(first.missing)} para ${esc(first.rec.name)}: pásalos antes del ${C.fdate(first.due)}.`;
    const step = o => `<div class="step ${o.status}${o.after < 0 ? ' short' : ''}"><div class="row">
        <div class="grow" data-act="editRec" data-id="${o.rec.id}"><div class="t">${esc(o.rec.name)}</div><div class="s">${o.status === 'overdue' ? 'vencido · ' : ''}${C.fdate(o.due)} · ${esc(C.accName(S, o.rec.account))}</div></div>
        <div class="amt">${M(o.amount)}</div><button class="btn sm primary" data-act="pay" data-id="${o.rec.id}" data-m="${o.month}">Pagar</button></div>
        <div class="after">${o.after < 0 ? `Faltan <b>${M(-o.after)}</b>` : `Te quedan <b>${M(o.after)}</b>`}${o.covered ? ' · ya apartado ' + M(o.covered) : ''}${o.missing ? ` · <span class="miss">en la cuenta faltan ${M(o.missing)}</span>` : ''}</div>${o.pocket ? `<div class="after">Ya tienes esa plata en el bolsillo <b>${esc(C.accName(S, o.pocket))}</b> y se está descontando dos veces. <button class="btn sm" data-act="usePocket" data-id="${o.rec.id}" data-p="${o.pocket}">Pagar desde ese bolsillo</button></div>` : ''}</div>`;
    const items = u.items.filter(isNear).map(step).join(''), rest = u.items.filter(o => !isNear(o));
    const empty = on.length ? '<div class="empty">Sin pagos pendientes este ciclo 🎉</div>'
      : '<div class="empty">Agrega tus pagos fijos y verás cuánto te queda libre después de cada uno.<br><button class="btn sm" data-act="goCfg" data-k="rec" style="margin-top:10px">Agregar en Configurar</button></div>';
    return `<div class="card free ${short1 ? 'neg' : ''}">
      <div class="lbl">${short1 ? 'Te faltan para cubrir tus pagos' : 'Te queda libre'} hasta el ${hz ? goalDay(hz) : C.fdate(u.end)}</div>
      <div class="total money">${M(Math.abs(u.free))}</div>
      ${short1 ? '' : `<div class="perday">≈ <b>${M(u.perDay)}</b> por día · ${u.daysLeft} ${u.daysLeft === 1 ? 'día' : 'días'}</div>`}
      ${payLine()}
      <div class="calc"><div><span>Disponible hoy</span><b>${M(u.available)}</b></div><div><span>Pagos fijos pendientes</span><b>−${M(u.pending)}</b></div>${u.reserved ? `<div><span>Ya apartado en bolsillos</span><b>+${M(u.reserved)}</b></div>` : ''}</div>
      <div class="small muted">Solo cuenta lo registrado; no suma ingresos que no han llegado.${salaried() || hz ? '' : ' Sin salario registrado, calculo hasta fin de mes.'}</div></div>
    ${advice ? `<div class="alert ${short1 ? 'danger' : 'warn'}"><span>${short1 ? '🚨' : '💡'}</span><span>${advice}</span></div>` : ''}
    <h3>Pagos que vienen</h3><div class="card">${items || (rest.length ? '<div class="empty">Nada en los próximos 31 días.</div>' : empty)}</div>
    ${rest.length ? `<details class="card" id="rest"><summary>Después, hasta el ${goalDay(u.end)} (${rest.length}) · ${M(C.sum(rest, o => o.amount))}</summary>${rest.map(step).join('')}</details>` : ''}
    ${later.length ? `<h3>Desde el próximo ciclo</h3><div class="card">${later.map(r => `<div class="item wrap" data-act="editRec" data-id="${r.id}"><span class="dot pending"></span><div class="grow"><div class="t">${esc(r.name)}</div><div class="s">día ${r.day} · ${esc(C.accName(S, r.account))}</div></div><div class="amt">${M(r.amount)}</div></div>`).join('')}</div>` : ''}
    ${farCards(far)}
    ${u.paid.length ? `<details class="card"><summary>Ya pagados (${u.paid.length})</summary>${u.paid.map(o => `<div class="item wrap" data-act="openTx" data-id="${o.paidTx.id}"><span class="dot paid"></span><div class="grow"><div class="t">${esc(o.rec.name)}</div><div class="s">${C.fdate(o.paidTx.date)} · el de ${C.monthName(o.month, o.rec.every > 1)}</div></div><div class="amt">${M(o.amount)}</div></div>`).join('')}</details>` : ''}
    ${goalCards(far.map(x => x.pocket))}
    ${pr.income > 0 || hz ? paceCard(pr) : ''}
    ${on.length ? '<button class="btn block" data-act="reminders">📅 Recordatorios en el Calendario</button>' : ''}
    ${rec.length ? link('goCfg', 'Agregar o cambiar pagos fijos', 'data-k="rec"') : ''}`;
  }
  function viewDebts() {
    const all = C.act(S.debts), av = C.avalanche(S), ov = C.debtOverall(S);
    if (!all.length) return '<div class="card empty"><div class="big-e">💳</div>Sin deudas registradas.<br>Agrégalas y verás en qué orden pagarlas.<br><button class="btn sm" data-act="goCfg" data-k="debt" style="margin-top:10px">Agregar en Configurar</button></div>';
    const months = C.monthsToFree(S), p = Math.round((ov.progress || 0) * 100);
    const blank = C.lacksBalance(S), done = all.filter(d => d.active !== false && !av.some(i => i.d.id === d.id) && !blank.includes(d));
    const ask = blank.map(d => `<div class="alert info" data-act="editDebt" data-id="${d.id}"><span>✏️</span><span><b>${esc(d.name)}</b>: falta anotar cuánto debes, por eso no entra en el total. Toca para completarla.</span></div>`).join('');
    const cards = av.map((i, n) => { const dp = Math.round((i.progress || 0) * 100); return `<div class="card debt"><div class="row sp" data-act="editDebt" data-id="${i.d.id}"><span class="num">${n + 1}</span><div class="grow"><div class="t">${esc(i.d.name)}</div><div class="muted small">${i.d.rate != null ? 'Tasa ' + i.d.rate + '% EA' : 'Sin tasa registrada'}${i.cuotasLeft != null ? ' · ' + i.cuotasLeft + ' cuotas' : ''} · plan ${M(i.plan)}/mes</div></div><div class="amt">${M(i.balance)}</div></div><div class="prog"><span>${dp}% pagado</span><span>libre ≈ ${isFinite(i.months) ? when(i.months) : '—'}</span></div><div class="bar"><i style="width:${dp}%"></i></div><div class="row" style="margin-top:10px"><button class="btn sm" data-act="payDebt" data-id="${i.d.id}">Registrar pago</button><span class="muted small">${n === 0 && av.length > 1 ? '🎯 Abona extra aquí primero' : ''}</span></div></div>`; }).join('');
    return `<div class="card free">
      <div class="lbl">${ov.balance > 0 ? 'Debes en total' : blank.length ? 'Falta anotar cuánto debes' : '¡Sin deudas pendientes! 🎉'}</div><div class="total money">${M(ov.balance)}</div>
      <div class="prog"><span>${p}% pagado</span><span>de ${M(ov.original)}</span></div><div class="bar"><i style="width:${p}%"></i></div>
      ${months == null ? '' : `<div class="perday">${isFinite(months) ? `Libre de deudas ≈ <b>${when(months)}</b> con tus pagos actuales` : 'Pon un pago al mes a cada deuda para calcular cuándo quedas libre.'}</div>`}</div>
    ${ask}
    ${av.some(i => i.d.rate == null) ? '<div class="alert info" data-act="debtsUpdate"><span>ℹ️</span><span>Hay deudas sin tasa y van al final. Toca para completarla y que el orden sea confiable.</span></div>' : ''}
    ${av.length ? '<button class="btn block" data-act="simOpen" style="margin-bottom:12px">🧮 Simular un abono</button>' : ''}
    ${av.length ? '<h3>En este orden (Avalancha)</h3>' + cards : ''}
    ${done.length ? `<div class="card"><div class="small muted">Pagadas: ${done.map(d => esc(d.name)).join(', ')}</div></div>` : ''}
    ${av.length ? '<button class="btn block" data-act="debtsUpdate">↻ Actualizar saldos</button>' : ''}
    ${link('goCfg', 'Agregar o cambiar deudas', 'data-k="debt"')}`;
  }

  // Mes en que se termina, contando `m` meses desde hoy
  const when = m => C.monthYear(Date.now() + m * 30.44 * 864e5);

  // ---------- simulador de abonos a deudas ----------
  let sim = { id: null, extra: 0, once: 0 };
  function simSheet() {
    const { ready, missing } = C.simulable(S);
    if (!ready.some(i => i.d.id === sim.id)) sim.id = ready.length ? ready[0].d.id : null;
    const input = (k, label, hint) => `<label class="fld"><span>${label}</span><input data-sim="${k}" data-money inputmode="decimal" placeholder="0" value="${fmtN(sim[k])}"><div class="hint">${hint}</div></label>`;
    sheet(`<div id="simbox"><h2>Simular un abono</h2><p class="muted small" style="margin-top:-4px">Solo calcula: no registra pagos ni cambia tus saldos.</p>
    ${ready.length ? `${field('Deuda', pills('simPick', ready.map(i => [i.d.id, esc(i.d.name) + (i.d.kind === 'cuotas' ? ' · cuotas fijas' : '')]), sim.id))}
      ${input('extra', 'Abono extra cada mes', 'Además de tu pago de siempre.')}
      ${input('once', 'Abono único hoy', 'Por ejemplo, la prima.')}
      <div id="simout"></div>`
      : '<div class="card empty">Ninguna deuda tiene todavía los datos completos para simular.</div>'}
    ${missing.length ? `<h3>Les faltan datos</h3><div class="card" style="padding:4px 14px">${missing.map(m => `<div class="item" data-act="simFix" data-id="${m.d.id}"><div class="ico">💳</div><div class="grow"><div class="t">${esc(m.d.name)}</div><div class="s">falta: ${m.need.join(', ')}</div></div><span class="chev">›</span></div>`).join('')}</div>` : ''}</div>`);
    simDraw();
  }
  function simDraw() {
    const out = $('#simout'), r = out && C.simulate(S, sim.id, sim.extra, sim.once);
    if (!r) return;
    const ends = x => !isFinite(x.months) ? 'no se termina' : x.months === 0 ? 'quedas libre ya' : `${when(x.months)} · ${plural(x.months, 'mes', 'meses')}`;
    const row = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    const trying = sim.extra > 0 || sim.once > 0;
    out.innerHTML = `<div class="card free">
      ${r.cuotas ? '<div style="margin-bottom:8px"><span class="pill warn">Cuotas fijas</span></div>' : ''}
      <div class="calc">${row('Debes hoy', M(r.balance))}${row(r.cuotas ? 'Cuota al mes' : 'Pago al mes', M(r.pay))}${row('Terminas así', ends(r.base))}${trying ? row('Con tu abono', ends(r.after)) : ''}</div>
      ${!trying ? '<div class="perday">Escribe un abono para comparar.</div>' : ''}
      ${trying && r.savedMonths > 0 ? `<div class="perday">Terminas <b>${plural(r.savedMonths, 'mes', 'meses')}</b> antes${r.savedInterest > 0 ? ` y te ahorras ≈ <b>${M(Math.round(r.savedInterest))}</b> en intereses` : ''}.</div>` : ''}
      ${trying && r.savedMonths === 0 ? `<div class="perday">No alcanza a quitar un mes completo${r.savedInterest > 0 ? `, pero te ahorras ≈ <b>${M(Math.round(r.savedInterest))}</b> en intereses` : ''}.</div>` : ''}
      ${!isFinite(r.base.months) ? `<div class="perday">Con tu pago actual no se termina: no cubre los intereses del mes.</div>` : ''}
      ${r.excess > 0 ? `<div class="small muted">Sobran ${M(r.excess)} del abono único.</div>` : ''}
      <div class="small muted">${r.cuotas ? 'El abono se toma como adelanto de cuotas. No calculo ahorro de intereses: eso depende de tu entidad, pregúntale antes de abonar.' : 'Estimado: no incluye seguros, cuotas de manejo ni cambios de tasa.'}</div></div>`;
  }

  // ---------- Configurar ----------
  const lastCu = () => S.cuadres.filter(c => !c.deleted).map(c => c.date).sort().pop();
  const li = (act, ico, t, s, attrs = '') => `<button class="li" data-act="${act}" ${attrs}><div class="ico">${ico}</div><div class="grow"><div style="font-weight:600">${t}</div><div class="muted small">${s}</div></div><span class="chev">›</span></button>`;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const PALETTES = [['bosque', 'Bosque'], ['oceano', 'Océano'], ['uva', 'Uva'], ['terracota', 'Terracota'], ['rosa', 'Rosa'], ['grafito', 'Grafito']];
  function viewMore() {
    const rec = C.act(S.recurring).filter(r => r.active !== false).length, debts = C.act(S.debts).length;
    const pockets = accs().filter(a => a.kind === 'pocket').length, main = accs().filter(a => a.kind !== 'pocket');
    const cfg = (k, ico, t, s, add) => `<div class="cfg"><button class="li" data-act="cfgList" data-k="${k}"><div class="ico">${ico}</div><div class="grow"><div style="font-weight:600">${t}</div><div class="muted small">${s}</div></div></button><button class="btn sm add" data-act="cfgAdd" data-k="${k}" aria-label="${add}">＋ Agregar</button></div>`;
    const card = html => `<div class="card list" style="padding:4px 14px">${html}</div>`;
    const mode = mcTheme.get('mc_theme'), palette = mcTheme.get('mc_palette');
    return `<div class="hdr"><div><h1>Configurar</h1><div class="muted small">Se configura una vez; luego solo registras con ＋.</div></div>${syncPill()}</div>
    <h3>Lo tuyo</h3>${card(
      cfg('rec', '📅', 'Pagos fijos', rec ? plural(rec, 'activo', 'activos') : 'Arriendo, colegio, internet…', 'Agregar pago fijo') +
      cfg('pocket', '👝', 'Bolsillos', pockets ? plural(pockets, 'bolsillo', 'bolsillos') : 'Plata apartada', 'Agregar bolsillo') +
      cfg('debt', '💳', 'Deudas', debts ? plural(debts, 'deuda', 'deudas') : 'Tarjetas, créditos…', 'Agregar deuda') +
      cfg('bank', '🏦', 'Cuentas', esc(main.map(shortName).join(', ')), 'Agregar cuenta') +
      cfg('fav', '⭐', 'Favoritos', 'Botones de registro rápido', 'Agregar favorito') +
      cfg('cat', '🏷️', 'Categorías', 'En qué clasificas tus gastos', 'Agregar categoría'))}
    <h3>Herramientas</h3>${card(
      li('cuadre', '⚖️', 'Cuadre de saldos', 'Opcional: compara con tu banco y tu billetera' + (lastCu() ? ' · último: ' + dayLabel(lastCu()) : '')) +
      li('exportClaude', '📤', 'Exportar para Claude', 'Un solo archivo con todo') +
      li('exportar', '💾', 'Respaldo y archivos', 'Guardar, importar y Excel') +
      li('importar', '📥', 'Importar extracto del banco', 'Archivo CSV o TXT, con revisión previa') +
      li('drive', '☁️', 'Google Drive', Sync.connected() ? 'Conectado · carpeta “Mi Caja”' : 'Sincroniza y respalda tus datos') +
      li('adjust', '📈', 'Ajuste de fijos e ingreso', 'Aumento de salario, arriendo, seguridad social'))}
    <h3>La app</h3>${card(
      li('settings', '⚙️', 'Ajustes generales', 'Tu nombre, día de pago, meta de ahorro') +
      li('security', '🔒', 'Bloqueo con PIN y ' + Lock.bio, Lock.enabled() ? 'Activado' + (Lock.hasFace() ? ' · con ' + Lock.bio : '') : 'Desactivado') +
      li('help', '💡', 'Ayuda e instalación', 'Cómo usarla como app en tu teléfono') +
      li('errlog', '🐞', 'Registro de errores', mcErrors.list().length ? plural(mcErrors.list().length, 'anotado', 'anotados') : 'Sin errores') +
      li('checkUpdate', '🔄', 'Buscar actualización', 'Versión ' + esc(window.MC_VERSION || '?')) +
      li('reset', '🧹', 'Restablecer', 'Borra los datos de este teléfono'))}
    <h3>Apariencia</h3><div class="card">
      <div class="seg three">${[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="setMode" data-k="${k}">${l}</button>`).join('')}</div>
      <div class="swatches">${PALETTES.map(([k, l]) => `<button class="sw ${palette === k ? 'on' : ''}" data-act="setPalette" data-k="${k}" aria-pressed="${palette === k}"><i></i><span>${l}</span></button>`).join('')}</div></div>
    <p class="muted small center">Mi Caja · tus datos viven en tu teléfono y en tu Drive.</p>`;
  }
  // Listas de lo configurable; cada una con su botón de agregar
  function recSheet() {
    const list = C.act(S.recurring).slice().sort((a, b) => (a.active === false) - (b.active === false) || (a.every || 1) - (b.every || 1) || a.day - b.day);
    const whenDue = r => { if (!(r.every > 1)) return 'día ' + r.day; const n = C.nextDue(S, r, today()); return C.everyLabel(r) + (n ? ' · ' + goalDay(n.due) : ''); };
    sheet(`<h2>Pagos fijos</h2><p class="muted small" style="margin-top:-4px">Lo que pagas cada mes o cada cierto tiempo (SOAT, matrículas, impuestos). Toca uno para cambiarlo o pausarlo.</p><div class="card" style="padding:4px 14px">${list.length ? list.map(r => `<div class="item" data-act="recEdit" data-id="${r.id}"><div class="ico">📅</div><div class="grow"><div class="t">${esc(r.name)}</div><div class="s">${whenDue(r)} · ${esc(C.accName(S, r.account))}${r.active === false ? ' · pausado' : ''}</div></div><div class="amt">${M(r.amount)}</div></div>`).join('') : '<div class="empty">Aún no tienes pagos fijos.</div>'}</div><button class="btn primary block" data-act="cfgAdd" data-k="rec">＋ Nuevo pago fijo</button>`);
  }
  function debtSheet() {
    const list = C.act(S.debts).map(d => C.debtInfo(S, d));
    sheet(`<h2>Deudas</h2><p class="muted small" style="margin-top:-4px">Toca una para cambiar saldo, tasa o pago. El orden para pagarlas está en Plan.</p><div class="card" style="padding:4px 14px">${list.length ? list.map(i => `<div class="item" data-act="debtEdit" data-id="${i.d.id}"><div class="ico">💳</div><div class="grow"><div class="t">${esc(i.d.name)}</div><div class="s">${i.d.active === false ? 'inactiva' : 'plan ' + M(i.plan) + '/mes'}</div></div><div class="amt">${M(i.balance)}</div></div>`).join('') : '<div class="empty">Aún no tienes deudas.</div>'}</div><button class="btn primary block" data-act="cfgAdd" data-k="debt">＋ Nueva deuda</button>${list.length ? '<button class="btn block" data-act="debtsUpdate" style="margin-top:8px">↻ Actualizar saldos</button>' : ''}`);
  }
  const cfgList = k => ({ rec: recSheet, debt: debtSheet, pocket: accountsSheet, bank: accountsSheet, fav: favManage, cat: cats })[k]();
  const cfgAdd = k => ({ rec: () => editRec(null, recSheet), debt: () => editDebt(null, debtSheet), pocket: () => editAcc(null, 'pocket'), bank: () => editAcc(null, 'bank'), fav: () => editFav(), cat: () => editCat() })[k]();

  // ---------- registrar movimiento ----------
  function quickBar() {
    const favs = C.act(S.favorites).sort((a, b) => (a.order || 99) - (b.order || 99));
    if (!favs.length) return '';
    return `<div class="quick"><div class="qlbl">Registro rápido</div><div class="qrow">${favs.map(f => `<button class="qfav" data-act="fav" data-id="${f.id}"><span class="e">${esc(f.emoji)}</span><span><b>${esc(f.label)}</b><small>${f.amount ? M(f.amount) : f.type === 'transfer' ? 'mover' : 'poner monto'}</small></span></button>`).join('')}</div></div>`;
  }
  // quick: abre desde ＋ (con favoritos). Si ya está abierto, solo cambia el formulario.
  function openTx(id, preset, quick) {
    const ex = id ? S.tx.find(t => t.id === id) : null;
    if (ex && ex.type === 'adjust') return adjustView(ex);
    const open = quick && $('#txbox');
    // Un gasto nuevo no trae categoría: se elige, para que nada caiga en una sin querer.
    D = ex ? Object.assign({}, ex) : Object.assign({ type: 'expense', date: today(), account: defAcc(), amount: 0 }, preset || {});
    if (!ex && D.type === 'expense') fixCat(D);
    if (!open) sheet((quick ? quickBar() : '') + '<div id="txbox"></div>');
    drawTx();
    const el = $('.amountin'); if (el && !ex && !D.amount) el.focus({ preventScroll: true });
  }
  // Deja la categoría solo si todavía existe, con su grupo actual.
  function fixCat(d) {
    const c = C.act(S.categories).find(x => x.id === d.cat);
    if (c) d.group = C.rootCat(S, c.id).group;
    else { d.cat = null; if (!d.group || d.group === 'debt') d.group = 'life'; }
  }
  function adjustView(t) {
    sheet(`<h2>Ajuste de cuadre</h2><div class="card">${txRow(t).replace(' data-act="openTx"', '')}<div class="muted small">${C.fdate(t.date)}</div></div>
      <p class="muted small">Corrigió el saldo para que coincidiera con el real. Si no está bien, elimínalo y vuelve a hacer el cuadre.</p>
      <button class="btn ghost danger block" data-act="txDelete">Eliminar</button>`);
    D = Object.assign({}, t);
  }
  const pills = (act, items, sel) => items.map(([v, l]) => `<button type="button" class="chipb ${v === sel ? 'on' : ''}" data-act="${act}" data-v="${esc(v)}">${l}</button>`).join('');
  const field = (label, html) => `<div class="fld"><span>${label}</span><div class="pills">${html}</div></div>`;
  // nombre corto para los botones: "Bancolombia + Nequi" → "Bancolombia", "Bolsillo Viaje" → "Viaje"
  const accPills = (act, sel) => pills(act, accs().map(a => [a.id, esc(a.icon) + ' ' + esc(shortName(a))]), sel);
  function rcptNeeded(d) { const th = S.settings.receiptThreshold || 0; return th > 0 && d.amount >= th && d.account !== 'cash' && d.type !== 'adjust' && !d.receipt && !d._blob; }
  const rcptHint = d => (rcptNeeded(d) ? 'Recomendado (≥ ' + M(S.settings.receiptThreshold) + '): ' : '') + 'foto o pantallazo de la transferencia o pago';
  function catField(d) {
    const all = C.quickCats(S, today());
    let list = d._allCats ? all : all.slice(0, 8);
    const root = d.cat ? C.rootCat(S, d.cat) : null;
    const sel = root && all.find(c => c.id === root.id);
    if (sel && !list.includes(sel)) list = list.slice(0, 7).concat(sel);
    const subs = sel ? C.details(S, sel.id) : [];
    return field('Categoría', pills('pickCat', list.map(c => [c.id, esc(C.catIcon(S, c.id)) + ' ' + esc(C.shortCat(c.name))]), sel && sel.id) + (d._allCats || all.length <= list.length ? '' : '<button type="button" class="chipb more" data-act="moreCats">Todas…</button>'))
      + (subs.length ? field('Detalle (opcional)', pills('pickSub', subs.map(c => [c.id, esc(C.catIcon(S, c.id)) + ' ' + esc(c.name)]), d.cat)) : '');
  }
  // Categorías probables según la nota. Solo propone: hay que tocar una para usarla.
  function sugHtml() {
    if (!D || D.type !== 'expense' || !(D.note || '').trim()) return '';
    const ids = C.suggestCats(S, D.note).filter(id => id !== D.cat);
    if (!ids.length || (D.cat && C.suggestCats(S, D.note)[0] === D.cat)) return '';
    return `<div class="fld sug"><span>✨ ${ids.length === 1 ? '¿Es esta?' : '¿Es una de estas?'}</span><div class="pills">${pills('pickSug', ids.map(id => [id, esc(C.catIcon(S, id)) + ' ' + esc(C.catLabel(S, id).replace(/\s*\(.*\)$/, ''))]))}</div></div>`;
  }
  const recOf = d => S.recurring.find(r => r.id === d.recId);
  // De qué mes es el pago. Importa cuando se paga tarde o por adelantado.
  function monthField(d) {
    const r = d.recId && recOf(d); if (!r) return '';
    const { sel, options } = C.monthChoices(S, r, d), twice = options.some(o => o.month === sel && o.paid), year = r.every > 1, name = C.monthName(sel, year);
    return field('¿De qué mes es?', pills('pickMonth', options.map(o => [o.month, C.monthName(o.month, year) + (o.paid ? ' ✓' : '')]), sel))
      + (twice ? `<div class="fld"><div class="hint">El de ${name} ya tiene un pago registrado.</div></div>`
        : d.id ? '' : `<div class="fld"><button type="button" class="btn sm" data-act="skipMonth" data-m="${sel}">El de ${name} ya estaba pago o no aplica</button></div>`);
  }
  function skipMonth(m) {
    const r = recOf(D); if (!r) return;
    C.skipMonth(r, m); closeSheet(); save();
    toast(`${r.name}: ya no pido el de ${C.monthName(m, r.every > 1)}`, { label: 'Deshacer', fn: () => { const now = S.recurring.find(x => x.id === r.id); if (now) { C.skipMonth(now, m, false); save(); } } });
  }
  function drawTx() {
    const d = D, ed = !!d.id, has = d.receipt || d._blob;
    const typ = [['expense', 'Gasto'], ['income', 'Ingreso'], ['transfer', 'Transf.'], ['debt', 'Pagar deuda']];
    let f = '';
    if (d.type === 'expense') f = catField(d);
    if (d.type === 'income') f = field('Fuente', pills('pickSource', C.INCOME_SOURCES.map(s => [s, esc(s)]), d.cat));
    if (d.type === 'debt') f = field('Deuda', pills('pickDebt', activeDebts().map(x => [x.id, esc(x.name)]), d.debtId) || '<span class="muted small">Aún no tienes deudas. Agrégalas en Configurar → Deudas.</span>');
    const accLabel = d.type === 'income' ? 'Entra a' : d.type === 'transfer' ? 'Desde' : 'Sale de';
    const yesterday = C.addDays(today(), -1);
    const w = d._warn ? `<div class="warnbox"><b>⚠ Antes de guardar</b>${d._warn.alerts.map(a => `<div style="margin-top:6px">• ${esc(a.msg)}</div>`).join('')}<div class="small muted" style="margin-top:8px">Para gastar por día: ${M(d._warn.perDayBefore)} → <b>${M(d._warn.perDay)}</b></div>${d._warn.incomeKnown && d._warn.goal ? `<div class="small muted">Ahorro proyectado: ${M(d._warn.savingsBefore)} → <b>${M(d._warn.savingsAfter)}</b> (meta ${M(d._warn.goal)})</div>` : ''}<div class="row" style="margin-top:10px"><button class="btn sm" data-act="txRevise">Revisar</button><button class="btn sm danger" data-act="txForce">Guardar de todos modos</button></div></div>` : '';
    $('#txbox').innerHTML = `
      <div class="seg">${typ.map(([k, l]) => `<button class="${d.type === k ? 'on' : ''}" data-act="txType" data-k="${k}">${l}</button>`).join('')}</div>
      <div style="text-align:center"><div class="muted small">Monto (COP)</div><input class="amountin" data-f="amount" data-money inputmode="decimal" placeholder="$ 0" value="${fmtN(d.amount)}"></div>
      ${d.recId ? `<div class="muted small" style="text-align:center;margin-bottom:8px">Pago de: ${esc((recOf(d) || {}).name || '')}</div>` : ''}
      ${monthField(d)}
      <label class="fld"><span>Nota (opcional)</span><input data-f="note" placeholder="${d.type === 'expense' ? 'Escribe qué fue y te sugiero la categoría' : 'Ej. pago de la quincena'}" value="${esc(d.note || '')}"></label>
      <div id="sugcat">${sugHtml()}</div>
      ${f}
      ${field(accLabel, accPills('pickAcc', d.account))}
      ${d.type === 'transfer' ? field('Hacia', accPills('pickTo', d.to)) : ''}
      ${d.type === 'debt' ? `<label class="fld"><span>De este pago, intereses (opcional)</span><input data-f="interest" data-money inputmode="decimal" placeholder="0" value="${fmtN(d.interest)}"><div class="hint">Solo el capital baja tu saldo de deuda.</div></label>` : ''}
      <div class="fld"><span>Fecha</span><div class="daterow">${pills('pickDate', [[today(), 'Hoy'], [yesterday, 'Ayer']], d.date)}<input type="date" data-f="date" value="${d.date}"></div></div>
      ${d.recId ? `<label class="fld chk"><input type="checkbox" data-f="inBalance" ${d.inBalance ? 'checked' : ''}><span>Ya está descontado de mi saldo<div class="hint">Márcalo si lo pagaste antes de anotar tus saldos: queda como pagado y no se resta otra vez.</div></span></label>` : ''}
      <div class="rcpt ${rcptNeeded(d) ? 'rec' : ''}"><div id="rthumb" style="${has ? '' : 'display:none'}"></div><div class="grow"><b>📎 Comprobante</b><div class="muted small" id="rhint">${rcptHint(d)}</div></div><label class="btn sm">${has ? 'Cambiar' : 'Adjuntar'}<input type="file" accept="image/*" hidden id="rfile"></label></div>
      ${has ? '<div style="margin:-6px 0 10px"><button class="btn sm ghost danger" data-act="rcptRemove">Quitar comprobante</button></div>' : ''}
      ${w}
      <div class="row actions">${ed ? '<button class="btn ghost danger" data-act="txDelete">Eliminar</button><button class="btn" data-act="txRepeat">Repetir hoy</button>' : ''}<button class="btn primary" data-act="txSave">${ed ? 'Guardar cambios' : 'Guardar'}</button></div>`;
    if (d._blob) { const u = URL.createObjectURL(d._blob); $('#rthumb').innerHTML = `<img src="${u}" data-act="viewThumb" data-u="${u}">`; }
    else if (d.receipt) Store.getReceipt(d.receipt).then(b => { if (b && $('#rthumb')) { const u = URL.createObjectURL(b); $('#rthumb').innerHTML = `<img src="${u}" data-act="viewThumb" data-u="${u}">`; } });
  }
  const pick = patch => { Object.assign(D, patch, { _warn: null }); drawTx(); };
  function setType(k) {
    D.type = k; D._warn = null;
    if (k === 'expense') fixCat(D);
    if (k === 'income') { D.cat = C.INCOME_SOURCES.includes(D.cat) ? D.cat : 'Salario'; if ((accs().find(a => a.id === D.account) || {}).kind === 'pocket') D.account = defAcc(); }
    if (k === 'transfer') { D.to = D.to && D.to !== D.account ? D.to : (accs().find(a => a.id !== D.account) || {}).id; }
    if (k === 'debt') { const dd = activeDebts().find(x => x.id === D.debtId) || activeDebts()[0]; D.debtId = dd && dd.id; if (!D.amount && dd) D.amount = C.debtInfo(S, dd).plan || 0; }
    drawTx();
  }
  async function txSave(force) {
    if (saving) return; saving = true;
    try { await txCommit(force); }
    catch (e) { mcErrors.log('Movimiento: ' + e.message); toast('No se pudo guardar: ' + e.message); }
    finally { saving = false; }
  }
  async function txCommit(force) {
    const d = D; if (!d) return;
    if (!(d.amount > 0)) return toast('Escribe el monto');
    if (d.type === 'expense' && !d.cat) return toast('Elige la categoría');
    if (d.type === 'transfer' && (!d.to || d.to === d.account)) return toast('Elige cuentas distintas');
    if (d.type === 'debt' && (!d.debtId || (!d.id && !C.act(S.debts).some(x => x.id === d.debtId)))) return toast('Elige la deuda');
    if (d.type === 'debt' && (d.interest || 0) > d.amount) return toast('Los intereses superan el pago');
    const t = { id: d.id || C.uid(), type: d.type, date: d.date || today(), amount: d.amount, account: d.account, note: (d.note || '').trim(), updated: Date.now() };
    if (d.type === 'expense') { t.group = d.group; t.cat = d.cat; }
    if (d.type === 'income') t.cat = d.cat || 'Ingreso';
    if (d.type === 'transfer') t.to = d.to;
    if (d.type === 'debt') { t.debtId = d.debtId; t.interest = d.interest || 0; t.group = 'debt'; }
    if (d.recId) { t.recId = d.recId; const r = recOf(d), m = d.month || (r && !d.id && C.monthChoices(S, r, d).sel); if (m) t.month = m; }
    if (d.recId && d.inBalance) t.inBalance = true;
    if (d.receipt && !d._rm) t.receipt = d.receipt;
    if (!d.id && !force && (d.type === 'expense' || d.type === 'debt')) {
      const imp = C.impactOf(S, t, today());
      if (imp.alerts.length) { d._warn = imp; drawTx(); const b = $('.warnbox'); if (b) b.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    }
    if (d._blob) { const rid = d.receipt || 'rc_' + C.uid(); await Store.putReceipt(rid, d._blob); t.receipt = rid; }
    const goalOf = () => t.to ? C.goalInfo(S, accs().find(a => a.id === t.to), today()) : null, goalWas = goalOf();
    const i = S.tx.findIndex(x => x.id === t.id); if (i >= 0) S.tx[i] = t; else S.tx.push(t);
    const goalNow = goalOf();
    if (d._cu) cuDone(d._cu);
    closeSheet(); save();
    if (goalNow && goalNow.done && !goalWas.done) return toast(goalMsg(goalNow));
    if (!d.id && t.type === 'income') {
      const rows = C.asideList(S, today(), t.account);
      if (rows.some(r => r.amount > 0)) {
        if (ASK_ASIDE.includes(t.cat)) return asideSheet(t, rows);
        return toast(`Guardado · ${C.accName(S, t.account)} ${M(C.totals(S).byAccount[t.account])}`, { label: '👝 Apartar', fn: () => asideSheet(t, C.asideList(S, today(), t.account)) });
      }
    }
    const bal = C.totals(S).byAccount;
    const th = S.settings.receiptThreshold || 0;
    const needR = !t.receipt && th > 0 && t.amount >= th && t.account !== 'cash' && t.type !== 'income';
    toast(t.inBalance ? 'Marcado como pagado ✓ Tu saldo no cambió' : `Guardado · ${C.accName(S, t.account)} ${M(bal[t.account])}`, needR ? { label: '📎 Comprobante', fn: () => openTx(t.id) } : undefined);
  }
  function quickFav(f) {
    const base = { type: f.type, account: f.account, group: f.group, cat: f.cat, debtId: f.debtId, to: f.to, amount: f.amount || 0, note: '' };
    if (f.type === 'expense' && f.amount > 0 && C.act(S.categories).some(c => c.id === f.cat)) {
      const t = { id: C.uid(), type: 'expense', date: today(), amount: f.amount, account: f.account, group: C.rootCat(S, f.cat).group, cat: f.cat, note: '', updated: Date.now() };
      const imp = C.impactOf(S, t, today());
      if (!imp.alerts.length) { closeSheet(); S.tx.push(t); save(); return toast(`${f.emoji} ${f.label} ${M(f.amount)} · ${C.accName(S, f.account)} ${M(C.totals(S).byAccount[f.account])}`, { label: 'Deshacer', fn: () => { t.deleted = true; t.updated = Date.now(); save(); } }); }
      openTx(null, base, true); D._warn = imp; drawTx(); return;
    }
    openTx(null, base, true);
  }

  // ---------- motor de formularios ----------
  function fieldHtml(f, v) {
    const val = v[f.k] != null ? v[f.k] : (f.def != null ? f.def : '');
    const show = f.showIf ? ` data-showif='${JSON.stringify(f.showIf)}'` : '';
    const hint = f.hint ? `<div class="hint">${f.hint}</div>` : '';
    if (f.type === 'check') return `<label class="fld chk"${show}><input type="checkbox" name="${f.k}" ${val ? 'checked' : ''}><span>${f.label}${f.hint ? `<div class="hint">${f.hint}</div>` : ''}</span></label>`;
    let inp;
    if (f.type === 'money') inp = `<input name="${f.k}" data-money inputmode="decimal" placeholder="${f.ph || '0'}" value="${fmtN(val)}">`;
    else if (f.type === 'number') inp = `<input name="${f.k}" inputmode="decimal" placeholder="${f.ph || ''}" value="${val == null ? '' : esc(val)}">`;
    else if (f.type === 'date') inp = `<input name="${f.k}" type="date" value="${val}">`;
    else if (f.type === 'select') inp = `<select name="${f.k}">${(f.options || []).map(o => o.g ? `<optgroup label="${esc(o.g)}">${o.opts.map(p => `<option value="${esc(p.v)}" ${p.v === val ? 'selected' : ''}>${esc(p.l)}</option>`).join('')}</optgroup>` : `<option value="${esc(o.v)}" ${o.v === val ? 'selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
    else inp = `<input name="${f.k}" placeholder="${f.ph || ''}" value="${esc(val)}" ${f.k === 'emoji' ? 'maxlength="4"' : ''}>`;
    return `<label class="fld"${show}><span>${f.label}</span>${inp}${hint}</label>`;
  }
  function form(cfg) {
    G = cfg; const v = cfg.values || {};
    sheet(`<h2>${cfg.title}</h2>${cfg.intro ? `<p class="muted small" style="margin-top:-4px">${cfg.intro}</p>` : ''}<form id="gform">${cfg.fields.map(f => fieldHtml(f, v)).join('')}</form><div class="row actions">${cfg.onDelete ? '<button class="btn ghost danger" data-act="formDelete">Eliminar</button>' : ''}<button class="btn primary" data-act="formSave">${cfg.saveLabel || 'Guardar'}</button></div>`);
    showIfs();
  }
  function readForm() {
    const o = {};
    for (const f of G.fields) {
      const el = $(`#gform [name="${f.k}"]`); if (!el) continue;
      o[f.k] = f.type === 'check' ? el.checked : f.type === 'money' ? parseM(el.value) : f.type === 'number' ? parseN(el.value) : el.value.trim();
    }
    return o;
  }
  function showIfs() {
    const cur = readForm();
    $$('#gform [data-showif]').forEach(el => { const c = JSON.parse(el.dataset.showif); el.classList.toggle('hide', !Object.keys(c).every(k => [].concat(c[k]).includes(cur[k]))); });
  }

  // ---------- formularios concretos ----------
  function editRec(id, after) {
    const r = id ? S.recurring.find(x => x.id === id) : null;
    const v = r ? Object.assign({}, r, { kind: r.debtId ? 'debt' : 'expense', catKey: catKey(r.cat) }) : { kind: 'expense', day: 15, account: defAcc(), active: true, catKey: 'surv|' + ((catsOf('surv')[0] || {}).id) };
    const next = r ? C.nextDue(S, r, today()) : null;
    v.every = String(v.every || 1); v.nextDate = next ? next.due : '';
    form({
      title: r ? 'Editar fijo' : 'Nuevo gasto fijo', values: v, after,
      fields: [
        { k: 'name', label: 'Nombre', ph: 'Ej. Plan de celular' }, { k: 'amount', label: 'Monto', type: 'money' },
        { k: 'every', label: '¿Cada cuánto?', type: 'select', options: ['1', '2', '3', '6', '12'].map(n => ({ v: n, l: C.everyLabel({ every: Number(n) }).replace('c', 'C') })) },
        { k: 'day', label: 'Día del mes en que vence', type: 'number', ph: '1–31', showIf: { every: '1' } },
        { k: 'nextDate', label: '¿Cuándo vence el próximo?', type: 'date', showIf: { every: ['2', '3', '6', '12'] }, hint: 'Cuando lo pagues, la app calcula sola el siguiente.' },
        { k: 'account', label: 'Se paga desde', type: 'select', options: accs().map(a => ({ v: a.id, l: (a.icon || '') + ' ' + a.name })) },
        { k: 'kind', label: 'Tipo', type: 'select', options: [{ v: 'expense', l: 'Gasto' }, { v: 'debt', l: 'Pago de deuda' }] },
        { k: 'catKey', label: 'Categoría', type: 'select', options: allCatOpts(), showIf: { kind: 'expense' } },
        { k: 'debtId', label: 'Deuda', type: 'select', options: C.act(S.debts).map(d => ({ v: d.id, l: d.name })), showIf: { kind: 'debt' } },
        { k: 'active', label: 'Activo', type: 'check', hint: 'Desactívalo para pausarlo sin perder el historial.' }
      ].concat(r && (r.skip || []).length ? { k: 'unskip', label: 'Volver a pedir los meses que quité', type: 'check', hint: r.skip.map(m => C.monthName(m, true)).join(', ') } : []),
      onSave(o) {
        const every = Number(o.every) || 1;
        if (every > 1) {
          if (!o.name || !(o.amount > 0) || !o.nextDate) return fail('Completa nombre, monto y fecha del próximo vencimiento');
          if (o.nextDate < C.addDays(today(), -60)) return fail('Esa fecha ya pasó: pon la del próximo vencimiento');
        } else if (!o.name || !(o.amount > 0) || !(o.day >= 1 && o.day <= 31)) return fail('Completa nombre, monto y día (1–31)');
        if (o.kind === 'debt' && !o.debtId) return fail('Primero agrega la deuda en Configurar → Deudas');
        const n = { id: r ? r.id : C.uid(), name: o.name, amount: o.amount, day: Math.round(o.day), account: o.account, active: o.active, updated: Date.now(), note: r ? r.note : '' };
        if (every > 1) { // si no cambió la fecha, se conservan los vencimientos ya pagados
          const same = next && r.every === every && o.nextDate === next.due;
          n.every = every; n.from = same ? r.from : o.nextDate.slice(0, 7); n.day = same ? r.day : Number(o.nextDate.slice(8));
        }
        if (o.kind === 'debt') n.debtId = o.debtId; else { const [g, c] = o.catKey.split('|'); n.group = g; n.cat = c; }
        if (r && r.skip && !o.unskip) n.skip = r.skip;
        const since = r && o.active && r.active === false ? today() : r && r.since; if (since) n.since = since; // al reactivarlo no se cobran los meses en pausa
        const i = S.recurring.findIndex(x => x.id === n.id); if (i >= 0) S.recurring[i] = n; else S.recurring.push(n);
        if (!r) toast('Pago fijo guardado ✓');
      },
      onDelete: r ? () => { r.deleted = true; r.updated = Date.now(); } : null
    });
  }
  function editDebt(id, after) {
    const d = id ? S.debts.find(x => x.id === id) : null, info = d ? C.debtInfo(S, d) : null;
    const fixed = d && C.act(S.recurring).find(r => r.debtId === d.id);
    const v = d ? Object.assign({}, d, { balance: info.balance, cuotasLeft: info.cuotasLeft }) : { kind: 'saldo', active: true };
    v.payDay = fixed && fixed.active !== false ? fixed.day : null; v.payAccount = fixed ? fixed.account : defAcc();
    form({
      title: d ? 'Editar deuda' : 'Nueva deuda', values: v, after,
      fields: [
        { k: 'name', label: 'Nombre' }, { k: 'kind', label: 'Tipo de deuda', type: 'select', options: [{ v: 'saldo', l: 'Saldo (tarjeta, crédito)' }, { v: 'cuotas', l: 'Cuotas fijas' }] },
        { k: 'balance', label: 'Saldo actual', type: 'money', showIf: { kind: 'saldo' }, hint: 'Al editarlo, el saldo queda exactamente en este valor.' },
        { k: 'cuota', label: 'Valor de la cuota', type: 'money', showIf: { kind: 'cuotas' } },
        { k: 'cuotasLeft', label: 'Cuotas restantes', type: 'number', showIf: { kind: 'cuotas' } },
        { k: 'min', label: 'Pago mínimo', type: 'money', showIf: { kind: 'saldo' } }, { k: 'plan', label: 'Pago planeado al mes', type: 'money', showIf: { kind: 'saldo' } },
        { k: 'rate', label: 'Tasa efectiva anual (%)', type: 'number', ph: 'Ej. 28.5', hint: 'Define el orden de la Avalancha. Vacío = sin dato.' },
        { k: 'payDay', label: 'Día del mes en que la pagas (opcional)', type: 'number', ph: '1–31', hint: 'Con la cuota o el pago planeado, aparece en “Próximos pagos”. Vacío = sin recordatorio.' },
        { k: 'payAccount', label: 'Se paga desde', type: 'select', options: accs().map(a => ({ v: a.id, l: (a.icon || '') + ' ' + a.name })) },
        { k: 'original', label: 'Monto original (opcional)', type: 'money', hint: 'Si lo llenas, el % de progreso incluye lo que pagaste antes de usar la app.' },
        { k: 'shared', label: 'Deuda compartida', type: 'check' }, { k: 'active', label: 'Activa', type: 'check' }
      ],
      onSave(o) {
        if (!o.name) return fail('Escribe el nombre');
        if (o.payDay != null && !(o.payDay >= 1 && o.payDay <= 31)) return fail('El día de pago va de 1 a 31');
        const paid = info ? info.principal : 0, bal = o.kind === 'cuotas' ? C.round2((o.cuotasLeft || 0) * (o.cuota || 0)) : (o.balance || 0);
        const startBalance = C.round2(bal + paid);
        const n = Object.assign({}, d || {}, { id: d ? d.id : C.uid(), name: o.name, kind: o.kind, rate: o.rate, shared: o.shared, active: o.active, startBalance, balAt: today(), updated: Date.now() });
        n.original = Math.max(o.original || 0, d ? d.original || 0 : 0, startBalance);
        if (o.original) n.original = Math.max(o.original, startBalance);
        if (o.kind === 'cuotas') { n.cuota = o.cuota; n.plan = 0; n.min = 0; } else { n.min = o.min; n.plan = o.plan; n.cuota = 0; }
        const i = S.debts.findIndex(x => x.id === n.id); if (i >= 0) S.debts[i] = n; else S.debts.push(n);
        C.setDebtPayment(S, n, o.payDay, o.payAccount);
        if (!d) toast('Deuda guardada ✓');
      },
      onDelete: d ? () => { d.deleted = true; d.updated = Date.now(); S.recurring.filter(r => r.debtId === d.id).forEach(r => { r.deleted = true; r.updated = Date.now(); }); } : null
    });
  }
  function favManage() {
    const favs = C.act(S.favorites).sort((a, b) => (a.order || 99) - (b.order || 99));
    sheet(`<h2>Favoritos</h2><p class="muted small" style="margin-top:-4px">Aparecen arriba al tocar ＋. Con monto fijo se registran de un toque (con opción de deshacer).</p><div class="card" style="padding:4px 14px">${favs.map(f => `<div class="item" data-act="editFav" data-id="${f.id}"><div class="ico">${esc(f.emoji)}</div><div class="grow"><div class="t">${esc(f.label)}</div><div class="s">${C.TYPE_LABEL[f.type]} · ${f.amount ? M(f.amount) : 'monto al registrar'}</div></div><span class="muted">›</span></div>`).join('')}</div><button class="btn primary block" data-act="editFav">＋ Nuevo favorito</button>`);
  }
  function editFav(id) {
    const f = id ? S.favorites.find(x => x.id === id) : null;
    const v = f ? Object.assign({}, f, { catKey: catKey(f.cat) }) : { emoji: '⭐', type: 'expense', account: defAcc(), catKey: '' };
    form({
      title: f ? 'Editar favorito' : 'Nuevo favorito', values: v, after: favManage,
      fields: [
        { k: 'emoji', label: 'Emoji' }, { k: 'label', label: 'Nombre' },
        { k: 'type', label: 'Tipo', type: 'select', options: [{ v: 'expense', l: 'Gasto' }, { v: 'transfer', l: 'Transferencia' }, { v: 'debt', l: 'Pago de deuda' }] },
        { k: 'amount', label: 'Monto fijo (opcional)', type: 'money', hint: 'Vacío = te pregunta el monto cada vez.' },
        { k: 'account', label: 'Cuenta (sale de)', type: 'select', options: accs().map(a => ({ v: a.id, l: (a.icon || '') + ' ' + a.name })) },
        { k: 'to', label: 'Cuenta destino', type: 'select', options: accs().map(a => ({ v: a.id, l: (a.icon || '') + ' ' + a.name })), showIf: { type: 'transfer' } },
        { k: 'catKey', label: 'Categoría', type: 'select', options: [{ v: '', l: 'Elige la categoría' }].concat(allCatOpts()), showIf: { type: 'expense' } },
        { k: 'debtId', label: 'Deuda', type: 'select', options: C.act(S.debts).map(d => ({ v: d.id, l: d.name })), showIf: { type: 'debt' } }
      ],
      onSave(o) {
        if (!o.label) return fail('Ponle nombre');
        if (o.type === 'expense' && !o.catKey) return fail('Elige la categoría');
        const n = { id: f ? f.id : C.uid(), label: o.label, emoji: o.emoji || '⭐', type: o.type, amount: o.amount || null, account: o.account, order: f ? f.order : 99, updated: Date.now() };
        if (o.type === 'transfer') n.to = o.to; if (o.type === 'debt') n.debtId = o.debtId; if (o.type === 'expense') { const [g, c] = o.catKey.split('|'); n.group = g; n.cat = c; }
        const i = S.favorites.findIndex(x => x.id === n.id); if (i >= 0) S.favorites[i] = n; else S.favorites.push(n);
      },
      onDelete: f ? () => { f.deleted = true; f.updated = Date.now(); } : null
    });
  }
  function cats() {
    const budgets = !!S.settings.useBudgets;
    const row = x => `<div class="item${x.parent ? ' sub' : ''}" data-act="editCat" data-id="${x.c.id}"><div class="ico">${esc(C.catIcon(S, x.c.id))}</div><div class="grow"><div class="t">${esc(x.c.name)}</div><div class="s">${x.parent ? 'detalle de ' + esc(C.shortCat(x.parent.name)) : x.c.variable ? 'gasto variable' : 'gasto fijo'}</div></div>${budgets && !x.parent ? `<div class="amt">${x.c.budget ? M(x.c.budget) : '—'}</div>` : '<span class="muted">›</span>'}</div>`;
    sheet(`<h2>Categorías</h2><p class="muted small" style="margin-top:-4px">En qué clasificas tus gastos. Toca una para cambiarla. Un <b>detalle</b> separa una categoría por dentro: por ejemplo Tinto, Fruta o Snacks dentro de Gasto hormiga.</p><div class="g2"><button class="btn primary" data-act="newSub">＋ Detalle</button><button class="btn" data-act="editCat">＋ Categoría</button></div>${['surv', 'life', 'edu'].map(g => `<h3>${C.GROUPS[g]}</h3><div class="card" style="padding:4px 14px">${C.catTree(S, g).map(row).join('')}</div>`).join('')}`);
  }
  // parent: abre el formulario de un detalle nuevo dentro de esa categoría
  function editCat(id, parent) {
    const c = id ? S.categories.find(x => x.id === id) : null, budgets = !!S.settings.useBudgets;
    const hasSubs = !!c && C.details(S, c.id).length > 0, sub = c ? !!c.parent && C.rootCat(S, c.id) !== c : !!parent;
    const tops = ['surv', 'life', 'edu'].flatMap(catsOf).filter(x => !c || x.id !== c.id);
    const main = hasSubs ? {} : { showIf: { parent: '' } }; // un detalle hereda el grupo y lo demás de su categoría
    const fields = [{ k: 'name', label: 'Nombre', ph: sub ? 'Ej. Tinto' : '' },
      { k: 'icon', label: 'Emoji (opcional)', ph: c ? C.catIcon(S, c.id) : '', hint: 'Vacío = la app elige uno según el nombre.' }];
    if (!hasSubs) fields.push({ k: 'parent', label: 'Es un detalle de', type: 'select', options: [{ v: '', l: 'Ninguna (es una categoría)' }].concat(tops.map(x => ({ v: x.id, l: x.name }))) });
    fields.push(Object.assign({ k: 'group', label: 'Grupo', type: 'select', options: ['surv', 'life', 'edu'].map(g => ({ v: g, l: C.GROUPS[g] })) }, main),
      Object.assign({ k: 'variable', label: 'Gasto variable (gasolina, mercado, hormiga…)', type: 'check', hint: 'Cambia día a día; entra en la proyección del gasto diario.' }, main));
    if (budgets) fields.push(Object.assign({ k: 'budget', label: 'Presupuesto mensual', type: 'money' }, main), Object.assign({ k: 'useAvg', label: 'Usar mi promedio real', type: 'check', def: true }, main));
    form({
      title: (c ? 'Editar ' : sub ? 'Nuevo ' : 'Nueva ') + (sub ? 'detalle' : 'categoría'),
      values: c ? Object.assign({}, c, { parent: sub ? c.parent : '' }) : { group: 'life', variable: true, useAvg: true, parent: parent || '' }, fields,
      onSave(o) { if (!o.name) return fail('Escribe el nombre'); C.saveCategory(S, Object.assign({ budget: 0, useAvg: true }, c || {}, o, { id: c ? c.id : C.uid() })); },
      deleteBlock: () => hasSubs ? 'Tiene detalles: elimínalos o muévelos primero' : '',
      onDelete: c ? () => { c.deleted = true; c.updated = Date.now(); } : null, after: cats
    });
  }
  const newSub = () => editCat(null, C.act(S.categories).some(c => c.id === 'hormiga') ? 'hormiga' : (catsOf('life')[0] || {}).id);
  function accountsSheet() {
    const b = C.balances(S), pockets = accs().filter(a => a.kind === 'pocket'), main = accs().filter(a => a.kind !== 'pocket');
    const row = a => {
      const sub = a.kind === 'pocket' ? 'En ' + C.accName(S, a.parent || 'bank') + (a.locked ? ' · apartado' : '') : (a.kind === 'cash' ? 'Efectivo' : 'Cuenta') + (a.locked ? ' · apartada' : '');
      const g = C.goalInfo(S, a, today(), b), pct = g && Math.max(0, Math.floor(b[a.id] / g.goal * 100));
      const goal = pct == null ? '' : `<div class="bar" style="margin:5px 0 2px"><i style="width:${Math.min(100, pct)}%"></i></div><div class="s">${pct}% de la meta ${M(g.goal)}</div>${g.done || !g.by ? '' : `<div class="s plan">${goalPlan(g)}</div>`}`;
      return `<div class="item" data-act="editAcc" data-id="${a.id}"><div class="ico">${esc(a.icon || '👝')}</div><div class="grow"><div class="t">${esc(a.name)}</div><div class="s">${esc(sub)}</div>${goal}</div><div class="amt">${M(b[a.id])}${a.kind === 'pocket' ? `<br><button class="btn sm save" data-act="savePocket" data-id="${a.id}">Guardar</button>` : ''}</div></div>`;
    };
    sheet(`<h2>Cuentas y bolsillos</h2><p class="muted small" style="margin-top:-4px">Crea aquí cada bolsillo que abras en tu banco o en Nequi. Lo apartado cuenta en el total, pero no como disponible. Con una meta se vuelve una alcancía y la ves en Plan.</p>
    <h3>Bolsillos</h3><div class="card" style="padding:4px 14px">${pockets.length ? pockets.map(row).join('') : '<div class="empty">Aún no tienes bolsillos.</div>'}</div>
    <div class="g2"><button class="btn primary" data-act="newPocket">＋ Nuevo bolsillo</button><button class="btn" data-act="moveMoney">🔁 Mover dinero</button></div>
    <h3>Cuentas</h3><div class="card" style="padding:4px 14px">${main.map(row).join('')}</div><button class="btn block" data-act="newAccount">＋ Nueva cuenta</button>`);
  }
  function editAcc(id, kind) {
    const a = id ? S.accounts.find(x => x.id === id) : null, pocket = (a ? a.kind : kind) === 'pocket';
    const parents = accs().filter(x => x.kind !== 'pocket').map(x => ({ v: x.id, l: (x.icon || '') + ' ' + x.name }));
    const fields = [{ k: 'name', label: 'Nombre', ph: pocket ? 'Ej. Vacaciones' : 'Ej. Davivienda' }, { k: 'icon', label: 'Emoji', def: pocket ? '👝' : '🏦' }];
    if (pocket) {
      fields.push({ k: 'parent', label: '¿En qué cuenta está?', type: 'select', options: parents });
      if (!a) fields.push({ k: 'amount', label: 'Cuánto tiene', type: 'money' },
        { k: 'source', label: '¿De dónde sale esa plata?', type: 'select', options: [{ v: 'move', l: 'La paso ahora desde esa cuenta' }, { v: 'had', l: 'Ya estaba apartada (no la he contado)' }] });
      else fields.push({ k: 'opening', label: 'Saldo inicial', type: 'money', hint: 'Cámbialo solo si lo ingresaste mal. Para meter o sacar plata usa “Mover dinero”.' });
      fields.push({ k: 'goal', label: 'Meta (opcional)', type: 'money', hint: 'Con una meta aparece en Plan como alcancía, con lo que te falta.' },
        { k: 'goalDate', label: 'Fecha para la meta (opcional)', type: 'date', hint: 'Te dice cuánto guardar por semana para llegar.' }, { k: 'locked', label: 'Apartado: no contarlo como disponible', type: 'check' });
    } else {
      fields.push({ k: 'kind', label: 'Tipo', type: 'select', options: [{ v: 'bank', l: 'Cuenta bancaria o billetera digital' }, { v: 'cash', l: 'Efectivo' }] },
        { k: 'opening', label: 'Saldo inicial', type: 'money', hint: 'Saldo con el que empezó a contar la app. Para diferencias usa el Cuadre.' },
        { k: 'locked', label: 'No contarla como disponible', type: 'check' });
    }
    form({
      title: a ? (pocket ? 'Editar bolsillo' : 'Editar cuenta') : (pocket ? 'Nuevo bolsillo' : 'Nueva cuenta'),
      values: a ? Object.assign({ parent: 'bank' }, a) : pocket ? { parent: defAcc(), source: 'move', locked: true } : { kind: 'bank' },
      fields,
      onSave(o) {
        if (!o.name) return fail('Escribe el nombre');
        if (pocket && o.goalDate && !(o.goal > 0)) return fail('Escribe también cuánto quieres reunir');
        if (pocket && o.goalDate && o.goalDate <= today() && o.goalDate !== (a || {}).goalDate) return fail('Elige una fecha que venga');
        const n = Object.assign({}, a || {}, { id: a ? a.id : 'a_' + C.uid(), name: o.name, icon: o.icon || (pocket ? '👝' : '🏦'), kind: pocket ? 'pocket' : o.kind, locked: o.locked, updated: Date.now() });
        if (pocket) { n.parent = o.parent; n.goal = o.goal || 0; n.goalDate = o.goalDate || null; }
        n.opening = a ? o.opening : pocket ? (o.source === 'had' ? o.amount : 0) : o.opening;
        const i = S.accounts.findIndex(x => x.id === n.id); if (i >= 0) S.accounts[i] = n; else S.accounts.push(n);
        if (!a && pocket && o.source === 'move' && o.amount > 0) S.tx.push({ id: C.uid(), type: 'transfer', date: today(), amount: o.amount, account: o.parent, to: n.id, note: 'Nuevo bolsillo', updated: Date.now() });
      },
      onDelete: a ? () => { a.deleted = true; a.updated = Date.now(); } : null,
      deleteBlock: a ? () => C.closeAccountBlocker(S, a.id) : null, after: accountsSheet
    });
  }
  // ---------- alcancías ----------
  const goalDay = d => dayLabel(d) + (d.slice(0, 4) === today().slice(0, 4) ? '' : ' de ' + d.slice(0, 4));
  const goalMsg = g => `🎉 ¡Llegaste a la meta de ${g.acc.name}!`;
  function goalPlan(g) {
    if (g.done) return '🎉 ¡Meta cumplida!';
    if (g.late) return `Faltan ${M(g.left)}. Ya pasó la fecha: ${g.pays ? 'págalo o cámbiala en el pago fijo' : 'toca para poner otra'}`;
    if (!g.by) return `Te faltan <b>${M(g.left)}</b>`;
    return `Te faltan <b>${M(g.left)}</b> para el ${goalDay(g.by)}${g.weeks > 1 ? `: guarda <b>${M(g.perWeek)}</b> por semana` : ''}`;
  }
  // Pagos que no son de cada mes: cuándo vencen, cuánto hay apartado y cuánto guardar.
  function farCards(list) {
    if (!list.length) return '';
    return `<h3>No son de cada mes</h3>${list.map(x => { const p = Math.floor(x.saved / x.amount * 100); return `<div class="card goal far"><div class="row sp" data-act="editRec" data-id="${x.rec.id}"><span class="ico">🗓️</span><div class="grow"><div class="t">${esc(x.rec.name)}</div><div class="muted small">${x.daysTo < 0 ? 'vencido · ' : ''}${goalDay(x.due)} · ${C.everyLabel(x.rec)}</div></div><b>${M(x.amount)}</b></div>
      ${x.pocket ? `<div class="bar"><i style="width:${p}%"></i></div>` : ''}
      <div class="small muted" style="margin-top:8px">${!x.left ? 'Ya tienes la plata apartada ✓' : `${x.pocket ? `Llevas <b>${M(x.saved)}</b>. ` : ''}${x.months > 1 ? `Para llegar, guarda <b>${M(x.perMonth)}</b> al mes` : `Te faltan <b>${M(x.left)}</b>`}`}</div>
      <div class="row" style="margin-top:10px">${!x.left ? '' : x.pocket ? `<button class="btn sm primary" data-act="savePocket" data-id="${x.pocket}">Guardar</button>` : `<button class="btn sm primary" data-act="recPocket" data-id="${x.rec.id}">Crear su alcancía</button>`}<button class="btn sm" data-act="pay" data-id="${x.rec.id}" data-m="${x.month}">Pagar</button></div></div>`; }).join('')}`;
  }
  function recPocket(id) {
    const r = S.recurring.find(x => x.id === id); if (!r) return;
    C.pocketForRec(S, r); save(); toast(`Alcancía “${r.name}” creada ✓ Toca Guardar cuando tengas con qué`);
  }
  function goalCards(shown) {
    const gs = C.goals(S, today()).filter(g => !shown.includes(g.acc.id)); if (!gs.length) return '';
    return `<h3>Tus alcancías</h3>${gs.map(g => `<div class="card goal"><div class="row sp" data-act="editAcc" data-id="${g.acc.id}"><span class="ico">${esc(g.acc.icon || '👝')}</span><div class="grow"><div class="t">${esc(g.acc.name)}</div><div class="muted small">${M(g.balance)} de ${M(g.goal)}</div></div><b>${Math.floor(g.pct * 100)}%</b></div>
      <div class="bar"><i style="width:${Math.floor(g.pct * 100)}%"></i></div>
      <div class="row sp"><div class="grow small muted" data-act="editAcc" data-id="${g.acc.id}">${goalPlan(g)}</div>${g.done ? '' : `<button class="btn sm primary" data-act="savePocket" data-id="${g.acc.id}">Guardar</button>`}</div></div>`).join('')}`;
  }
  // Al registrar un ingreso grande se propone apartar de una vez; con los demás, solo un botón en el aviso.
  const ASK_ASIDE = ['Salario', 'Honorarios / extra'];
  let aside = null;
  function asideSheet(t, rows) {
    aside = { from: t.account, rows };
    const why = r => r.kind === 'fixed' ? `para el pago del ${goalDay(r.due)}` : `${r.due ? (r.kind === 'far' ? 'vence el ' : 'para el ') + goalDay(r.due) + ' · ' : ''}faltan ${M(r.left)}`;
    sheet(`<h2>👝 ¿Apartamos de una vez?</h2><p class="muted small" style="margin-top:-4px">Ingreso guardado: ${M(t.amount)} en <b>${esc(C.accName(S, t.account))}</b>. Esto te propongo; cambia los montos o déjalos en 0.</p>
      <div class="card" style="padding:4px 14px">${rows.map((r, i) => `<label class="item asrow"><div class="ico">${esc(r.icon || '👝')}</div><div class="grow"><div class="t">${esc(r.name)}</div><div class="s">${why(r)}</div></div><input data-as="${i}" data-money inputmode="decimal" placeholder="0" aria-label="Cuánto apartar para ${esc(r.name)}" value="${fmtN(r.amount)}"></label>`).join('')}</div>
      <div id="asview" class="small"></div>
      <button class="btn primary block" data-act="asideSave" style="margin-top:10px">Apartar</button><button class="btn ghost block" data-act="asideNo" style="margin-top:8px">Ahora no</button>`);
    asideDraw();
  }
  function asideDraw() {
    const i = C.asideImpact(S, aside.rows, aside.from, today()), out = $('#asview'); if (!out) return;
    out.innerHTML = !i.enough ? `<span class="miss">Son ${M(i.total)} y en ${esc(C.accName(S, aside.from))} hay ${M(i.has)}</span>`
      : `Apartas <b>${M(i.total)}</b> · ${i.free < 0 ? `<span class="miss">te faltarían ${M(-i.free)} para tus pagos</span>` : `te quedan <b>${M(i.perDay)}</b> por día${i.perDay === i.perDayBefore ? ', igual que ahora' : ` (ahora ${M(i.perDayBefore)})`}`}`;
  }
  function asideSave() {
    const i = C.asideImpact(S, aside.rows, aside.from, today());
    if (!i.total) return toast('Escribe cuánto apartar o toca Ahora no');
    if (!i.enough) return toast('No hay tanta plata en esa cuenta');
    const ids = C.applyAside(S, aside.rows, aside.from, today()).map(t => t.id);
    closeSheet(); save();
    toast(`Apartaste ${M(i.total)} ✓`, { label: 'Deshacer', fn: () => { S.tx.filter(t => ids.includes(t.id)).forEach(t => { t.deleted = true; t.updated = Date.now(); }); save(); } });
  }
  // Guardar en un bolsillo: cada monto rápido dice cómo queda el gasto diario antes de tocarlo.
  // Van sin “$” para que se lean aunque los montos estén ocultos.
  const QUICK_SAVE = [2000, 5000, 10000, 20000];
  const saveAcc = id => accs().find(a => a.id === id && a.kind === 'pocket');
  function saveEffect(i) {
    if (!i.enough) return 'no te alcanza';
    if (i.free < 0) return `<span class="miss">te faltarían ${M(-i.free)} para tus pagos</span>`;
    return i.free === i.freeBefore ? 'tu gasto diario no cambia' : `te quedan ${M(i.perDay)} por día`;
  }
  function savePocketSheet(id) {
    const a = saveAcc(id); if (!a) return;
    const src = C.pocketSource(S, a), g = C.goalInfo(S, a, today()), u = C.upcoming(S, today()), has = C.balances(S)[src.id];
    sheet(`<h2>${esc(a.icon || '👝')} Guardar en ${esc(a.name)}</h2><p class="muted small" style="margin-top:-4px">Sale de <b>${esc(src.name)}</b>, que tiene ${M(has)}. ${u.free < 0 ? `Hoy te faltan ${M(-u.free)} para tus pagos fijos.` : `Hoy puedes gastar ${M(u.perDay)} por día.`}</p>
      ${g ? `<div class="card small">${goalPlan(g)}</div>` : ''}
      <div class="g2 saveq">${QUICK_SAVE.map(n => { const i = C.saveImpact(S, a, n, today()); return `<button class="btn" data-act="saveQuick" data-id="${a.id}" data-v="${n}" ${i.enough ? '' : 'disabled'}><b>+${C.num(n)}</b><span>${saveEffect(i)}</span></button>`; }).join('')}</div>
      <label class="fld"><span>Otro monto</span><input id="svamt" data-id="${a.id}" data-money inputmode="decimal" placeholder="0"></label>
      <div id="svview" class="small muted"></div>
      <button class="btn primary block" data-act="saveOther" data-id="${a.id}" style="margin-top:10px">Guardar</button>`);
  }
  function saveView(el) {
    const a = saveAcc(el.dataset.id), n = parseM(el.value);
    $('#svview').innerHTML = a && n > 0 ? 'Si lo guardas, ' + saveEffect(C.saveImpact(S, a, n, today())) + '.' : '';
  }
  function savePocket(id, n) {
    const a = saveAcc(id); if (!a) return;
    if (!(n > 0)) return toast('Escribe el monto');
    const i = C.saveImpact(S, a, n, today());
    if (!i.enough) return toast(`En ${C.pocketSource(S, a).name} solo tienes ${M(i.has)}`);
    const t = C.saveTx(S, a, n, today());
    S.tx.push(t); closeSheet(); save();
    toast(i.reached ? goalMsg(i.goal) : `${a.icon || '👝'} ${a.name}: ${M(C.balances(S)[a.id])}`, { label: 'Deshacer', fn: () => { const x = S.tx.find(y => y.id === t.id); if (x) { x.deleted = true; x.updated = Date.now(); save(); } } });
  }
  function settingsSheet() {
    form({
      title: 'Ajustes', values: Object.assign({}, S.settings, { payday: S.settings.payday || null }),
      fields: [{ k: 'name', label: 'Tu nombre (opcional)', ph: 'Para saludarte' },
        { k: 'payday', label: 'Día fijo de pago (opcional)', type: 'number', ph: 'Automático', hint: 'Vacío = automático: el ciclo arranca el día en que registras tu salario.' },
        { k: 'expectedIncome', label: 'Ingreso esperado por ciclo (opcional)', type: 'money', hint: 'Solo si quieres ver la proyección antes de que te paguen.' },
        { k: 'savingsGoal', label: 'Regla de ahorro por ciclo (opcional)', type: 'money', hint: 'Si un gasto la rompe, la app te avisa al registrarlo.' },
        { k: 'receiptThreshold', label: 'Sugerir comprobante desde', type: 'money', hint: '0 = nunca sugerir.' }],
      onSave(o) {
        const payday = o.payday ? Math.round(o.payday) : 0;
        if (payday && !(payday >= 1 && payday <= 28)) return fail('El día de pago debe estar entre 1 y 28');
        S.settings = Object.assign({}, S.settings, { name: o.name, payday, expectedIncome: o.expectedIncome, savingsGoal: o.savingsGoal, receiptThreshold: o.receiptThreshold, updated: Date.now() });
      }
    });
  }
  const suField = (label, attrs) => `<label class="fld"><span>${label}</span><input ${attrs}></label>`;
  const suMoney = attr => `${attr} data-money inputmode="decimal" placeholder="0"`;
  const suRow = kind => `<div class="card su-row" data-su="${kind}"><button type="button" class="su-x" data-act="suRemove" aria-label="Quitar">✕</button>` + (kind === 'pocket'
    ? suField('Nombre del bolsillo', 'data-su-f="name" placeholder="Ej. Vacaciones"') +
      `<label class="fld"><span>¿De qué cuenta es?</span><select data-su-f="parent">${accs().filter(a => a.kind === 'bank').map(a => `<option value="${esc(a.id)}">${esc(a.icon)} ${esc(a.name)}</option>`).join('')}</select></label>` +
      suField('Cuánto tiene hoy', suMoney('data-su-f="amount"'))
    : suField('¿Qué deuda es?', 'data-su-f="name" placeholder="Ej. Tarjeta de crédito"') + suField('Cuánto debes hoy', suMoney('data-su-f="balance"')) +
      `<div class="g2">${suField('Pago al mes (opcional)', suMoney('data-su-f="plan"'))}${suField('Tasa EA % (opcional)', 'data-su-f="rate" inputmode="decimal" placeholder="—"')}</div>`) + '</div>';
  const restoreInput = '<input type="file" accept="application/json,.json" hidden id="impfile">';
  const setupPanel = html => sheet(`<div id="setupbox">${html}</div>`);
  function setupSheet() {
    G = null; D = null;
    if (isIOS() && !installed() && !local('mc_browser')) return setupInstall();
    if (suLocal || Store.inMemory() || (Sync.connected() && Sync.lastSync())) return setupForm();
    setupWelcome();
  }
  function setupInstall() {
    setupPanel(`<h2>Primero instálala 📲</h2><p class="muted">La app instalada guarda sus datos aparte de Safari: lo que llenes aquí <b>no aparecerá</b> en el ícono.</p>
    <div class="card"><div class="small">1. Abre este enlace en <b>Safari</b> (si llegaste desde WhatsApp u otra app, ábrelo en Safari).<br>2. Toca <b>Compartir ⬆︎</b> → <b>Agregar a pantalla de inicio</b>.<br>3. Abre <b>Mi Caja</b> desde el ícono y sigue allá.</div></div>
    <button type="button" class="btn ghost block" data-act="suBrowser">Seguir en el navegador</button>`);
  }
  function setupWelcome() {
    Sync.prepare(); // carga Google antes del toque, para que no se bloquee su ventana
    const label = syncing ? 'Conectando con Google…' : suError ? 'Reintentar con Google' : 'Continuar con Google';
    setupPanel(`<h2>Bienvenido a Mi Caja 👋</h2><p class="muted" style="margin-top:-4px">Tus gastos, bolsillos y deudas en un solo lugar.</p>
    ${suError ? `<div class="alert danger"><span>⚠</span><span><b>${esc(suError)}</b><br>Si ya tenías datos en Drive, reintenta antes de llenar saldos.</span></div>` : ''}
    <button type="button" class="btn primary block" data-act="suGoogle">${label}</button>
    <p class="muted small">Guarda una copia en tu Google Drive. Si ya tenías datos allí, se recuperan.</p>
    <label class="btn block su-file">Importar respaldo${restoreInput}</label>
    <button type="button" class="btn ghost block" data-act="suSkip">Seguir sin Google</button>`);
  }
  async function suGoogle() {
    suError = '';
    const run = doSync(true); // sin esperar nada antes: Safari exige que Google salga directo del toque
    setupWelcome();
    const ok = await run;
    if (ok === null) return; // se está yendo a la página de Google
    if (S.setupDone) { closeSheet(); render(); return toast('Recuperé tus datos de Drive ✓'); }
    if (!ok) suError = syncErr || 'No se completó la conexión';
    if ($('#setupbox') && !suLocal) setupSheet();
  }
  function suSkip() {
    if (Sync.connected() && (suError || !Sync.lastSync())) Sync.disconnect(); // la conexión quedó a medias
    suLocal = true; suError = ''; syncErr = ''; render(); setupForm();
  }
  function setupForm() {
    setupPanel(`<h2>Tus saldos de hoy</h2><p class="muted small" style="margin-top:-4px">Pon lo que tienes. Lo que no recuerdes lo agregas después.</p>
    ${Sync.connected() ? '<div class="alert info"><span>✅</span><span>Google conectado. No encontré datos anteriores: lo que guardes se sube a tu Drive.</span></div>' : ''}
    <h3>Tus saldos</h3>${accs().filter(a => a.kind !== 'pocket').map(a => suField(`${esc(a.icon || '')} ${esc(a.name)}${a.kind === 'bank' ? ' (sin contar bolsillos)' : ''}`, suMoney(`data-su-acc="${a.id}"`))).join('')}
    <h3>Bolsillos</h3><div id="su-pocket"></div><button type="button" class="btn sm" data-act="suAdd" data-k="pocket">＋ Agregar bolsillo</button>
    <h3>Deudas</h3><div id="su-debt"></div><button type="button" class="btn sm" data-act="suAdd" data-k="debt">＋ Agregar deuda</button>
    <p class="muted small">Más adelante: bolsillos, deudas y pagos fijos en <b>Configurar</b>. Tu salario se registra cuando te llegue.</p>
    <div class="row actions"><button type="button" class="btn primary" data-act="suSave">Empezar</button></div>`);
  }
  function suSave() {
    const rows = kind => $$(`[data-su=${kind}]`).map(row => { const o = {}; $$('[data-su-f]', row).forEach(i => o[i.dataset.suF] = i.value.trim()); return o; })
      .filter(o => Object.entries(o).some(([k, v]) => k !== 'parent' && v)); // la lista de cuentas siempre trae valor
    const pockets = rows('pocket'), debts = rows('debt');
    if (pockets.concat(debts).some(o => !o.name)) return toast('Ponle nombre a cada bolsillo y deuda');
    const balances = {}; $$('[data-su-acc]').forEach(i => balances[i.dataset.suAcc] = parseM(i.value));
    C.applySetup(S, { balances, pockets: pockets.map(p => ({ name: p.name, parent: p.parent, amount: parseM(p.amount) })), debts: debts.map(d => ({ name: d.name, balance: parseM(d.balance), plan: parseM(d.plan), rate: parseN(d.rate) })) }, today());
    closeSheet(); save(); toast('¡Listo! Cuando te paguen, registra tu salario.');
  }


  // ---------- actualizar saldos de deudas (una sola pantalla) ----------
  function debtsUpdate() {
    const ds = C.act(S.debts).filter(d => d.active !== false), infos = {};
    ds.forEach(d => infos[d.id] = C.debtInfo(S, d));
    const v = {}, fields = [];
    ds.forEach(d => {
      const i = infos[d.id];
      if (d.kind === 'cuotas') { v['c_' + d.id] = i.cuotasLeft; fields.push({ k: 'c_' + d.id, label: `${esc(d.name)} · cuotas restantes (cuota ${M(d.cuota)})`, type: 'number' }); }
      else { v['b_' + d.id] = i.balance; fields.push({ k: 'b_' + d.id, label: `${esc(d.name)} · saldo actual${d.rate != null ? ' (' + d.rate + '% EA)' : ''}`, type: 'money' }); }
      v['r_' + d.id] = d.rate; fields.push({ k: 'r_' + d.id, label: `Tasa EA % de ${esc(d.name)}`, type: 'number', ph: 'opcional' });
    });
    form({
      title: 'Actualizar saldos de deudas', saveLabel: 'Guardar saldos', values: v, fields,
      intro: 'Mira el saldo real en cada app o extracto. Si cambió por intereses, abonos o compras, ajústalo aquí; los pagos que registres desde la app lo siguen bajando.',
      onSave(o) {
        ds.forEach(d => {
          const i = infos[d.id], nb = d.kind === 'cuotas' ? C.round2((o['c_' + d.id] || 0) * d.cuota) : (o['b_' + d.id] || 0);
          d.startBalance = C.round2(nb + i.principal); d.original = Math.max(d.original || 0, d.startBalance);
          if (o['r_' + d.id] != null) d.rate = o['r_' + d.id];
          d.balAt = today(); d.updated = Date.now();
        });
      }
    });
  }

  // ---------- ajuste anual: salario, arriendo y fijos que cambian ----------
  function adjustSheet() {
    const fx = C.act(S.recurring).filter(r => !r.debtId && r.active !== false);
    const v = { pct: null, income: S.settings.expectedIncome }; const fields = [
      { k: 'pct', label: 'Aumento de salario (%)', type: 'number', ph: 'Ej. 5', hint: 'Toca “Calcular” para proyectar el ingreso y la seguridad social proporcionalmente.' },
      { k: 'income', label: 'Ingreso neto esperado por ciclo', type: 'money' }];
    fx.forEach(r => { v['a_' + r.id] = r.amount; fields.push({ k: 'a_' + r.id, label: esc(r.name), type: 'money' }); });
    form({
      title: 'Ajuste de fijos e ingreso', saveLabel: 'Aplicar', values: v, fields,
      intro: 'Cambia aquí lo que sube de un año a otro (arriendo, seguridad social, ingreso). Los pagos ya registrados conservan su monto; el nuevo aplica a lo que falta y a lo que viene.',
      onSave(o) {
        S.settings = Object.assign({}, S.settings, { expectedIncome: o.income, updated: Date.now() });
        fx.forEach(r => { const n = o['a_' + r.id]; if (n > 0 && n !== r.amount) { r.amount = n; r.updated = Date.now(); } });
      }
    });
    const b = document.createElement('button'); b.className = 'btn sm'; b.type = 'button'; b.dataset.act = 'adjCalc'; b.textContent = '🧮 Calcular con el %'; b.style.marginBottom = '12px';
    $('#gform label.fld:nth-of-type(2)').after(b);
  }
  function adjCalc() {
    const p = parseN($('#gform [name=pct]').value); if (p == null || !(p > -50 && p < 100)) return toast('Escribe el % de aumento');
    const k = 1 + p / 100, set = (n, val) => { const e = $(`#gform [name="${n}"]`); if (e) e.value = fmtN(Math.round(val)); };
    set('income', S.settings.expectedIncome * k);
    const ss = C.act(S.recurring).find(r => r.cat === 'segsoc' && r.active !== false); if (ss) set('a_' + ss.id, ss.amount * k);
    toast('Calculado. Verifica la seguridad social con tu liquidación PILA y el arriendo con tu contrato.');
  }

  // ---------- cuadre ----------
  function openCuadre() {
    const b = C.balances(S);
    sheet(`<h2>Cuadre de saldos</h2><p class="muted small" style="margin-top:-4px">Escribe el saldo real que ves hoy. Para el banco usa el saldo de la app (los bolsillos se cuentan aparte).</p>${accs().map(a => `<div class="card"><div class="row sp"><b>${esc(a.icon)} ${esc(a.name)}</b><span class="muted small">calculado</span></div><div class="money" style="font-size:26px;font-weight:750">${M(b[a.id])}</div><label class="fld" style="margin-top:8px"><span>Saldo real hoy</span><input data-money data-cu="${a.id}" inputmode="decimal" placeholder="${fmtN(Math.max(0, b[a.id]))}"></label><div class="small" id="cu_${a.id}"></div></div>`).join('')}`);
  }
  function cuDiff(id) {
    const el = $(`[data-cu="${id}"]`), out = $('#cu_' + id), b = C.balances(S)[id];
    if (!el.value) { out.innerHTML = ''; return; }
    const real = parseM(el.value), diff = C.round2(real - b);
    out.innerHTML = diff === 0 ? '<div style="color:var(--ok);font-weight:650">✓ Cuadrado</div><button class="btn sm primary" data-act="cuDo" data-id="' + id + '" style="margin-top:8px">Confirmar cuadre</button>'
      : `<div style="color:${diff < 0 ? 'var(--dg)' : 'var(--wn)'};font-weight:650">${diff < 0 ? 'Faltan por registrar ' + M(-diff) + ' en gastos' : 'Sobran ' + M(diff) + ': ¿ingreso sin registrar o gasto de más?'}</div><div class="row" style="margin-top:8px;flex-wrap:wrap">${diff < 0 ? `<button class="btn sm primary" data-act="cuExp" data-id="${id}" data-d="${-diff}">Registrar gasto faltante</button>` : ''}<button class="btn sm" data-act="cuDo" data-id="${id}">Ajustar saldo</button></div>`;
  }
  // Registrar el gasto que faltaba también es cuadrar. Se anota al guardarlo y solo si el saldo quedó igual al real.
  function cuExp(id, missing) {
    const real = parseM($(`[data-cu="${id}"]`).value), computed = C.balances(S)[id];
    closeSheet();
    openTx(null, { type: 'expense', amount: missing, account: id, group: 'life', cat: 'otros', note: 'Gasto sin registrar (cuadre)', _cu: { account: id, computed, real } });
  }
  function cuDone(cu) {
    if (C.balances(S)[cu.account] === cu.real) S.cuadres.push({ id: C.uid(), date: today(), account: cu.account, computed: cu.computed, real: cu.real, diff: C.round2(cu.real - cu.computed), updated: Date.now() });
  }
  function cuDo(id) {
    const real = parseM($(`[data-cu="${id}"]`).value), comp = C.balances(S)[id], diff = C.round2(real - comp);
    S.cuadres.push({ id: C.uid(), date: today(), account: id, computed: comp, real, diff, updated: Date.now() });
    if (diff !== 0) S.tx.push({ id: C.uid(), type: 'adjust', date: today(), amount: diff, account: id, note: 'Ajuste de cuadre', updated: Date.now() });
    save(); closeSheet(); toast(diff === 0 ? 'Cuadre confirmado ✓' : `Saldo ajustado en ${M(diff)}`);
  }

  // ---------- exportar / drive / ayuda ----------
  let exP = 'cycle';
  const csvText = (txt) => '﻿' + txt;
  const csvRange = () => exP === 'cycle' ? { from: C.cycleOf(S, today()).start } : {};
  function exportSheet() {
    const n = C.live(S).filter(t => !csvRange().from || t.date >= csvRange().from).length;
    sheet(`<h2>Respaldo y archivos</h2>
    <h3>Respaldo</h3>
    <p class="muted small">Sirve para recuperar tus datos en otro teléfono. “Con fotos” agrega los comprobantes y pesa más. No lleva contraseña: guárdalo en un sitio privado.</p>
    <div class="g2" style="margin-bottom:12px"><button class="btn" data-act="shareJson">Guardar respaldo</button><label class="btn" style="text-align:center">Importar respaldo<input type="file" accept="application/json,.json" hidden id="impfile"></label></div>
    ${C.live(S).some(t => t.receipt) ? '<button class="btn block" data-act="fullBackup" style="margin-bottom:12px">📎 Respaldo con fotos</button>' : ''}
    <h3>Para Excel o Sheets (CSV)</h3>
    <div class="chips"><button class="chipb ${exP === 'cycle' ? 'on' : ''}" data-act="exP" data-v="cycle">Ciclo actual</button><button class="chipb ${exP === 'all' ? 'on' : ''}" data-act="exP" data-v="all">Todo el historial</button></div>
    <div class="g2" style="margin-bottom:8px"><button class="btn" data-act="shareCsv">Movimientos (${n}) .csv</button><button class="btn" data-act="shareDebts">Deudas + fijos .csv</button></div>
    <p class="muted small">${isIOS() ? 'En el iPhone: Compartir → <b>Guardar en Archivos</b> (o directo a Drive).' : 'El archivo se comparte o queda en <b>Descargas</b>.'} Con Google Drive conectado, estos archivos se actualizan solos en la carpeta “Mi Caja”.</p>`);
  }
  // Todo el estado en un texto para Claude: el mismo que se comparte y el que queda en Drive.
  function claudeText(s) {
    const when = ms => ms ? new Date(ms).toLocaleString('es-CO') : 'nunca';
    const app = [['Versión', window.MC_VERSION || '?'], ['Teléfono', isIOS() ? 'iPhone' : isAndroid() ? 'Android' : 'otro'], ['Abierta como', installed() ? 'app instalada' : 'página en el navegador'],
      ['Google Drive', Sync.connected() ? 'conectado, última sincronización ' + when(Sync.lastSync()) + (syncErr ? ' · ' + syncErr : '') : 'sin conectar'], ['Último respaldo manual', when(Number(local('mc_backup') || 0))],
      ['Bloqueo con PIN', Lock.enabled() ? 'activado' : 'desactivado'], ['Registro de errores', mcErrors.list().length ? '\n```\n' + mcErrors.text() + '\n```' : 'sin errores']];
    return C.exportAll(s, today(), app);
  }
  // En .txt: se puede compartir y abrir en cualquier teléfono.
  const claudeShare = () => shareFile('MiCaja-para-Claude-' + today() + '.txt', csvText(claudeText(S)), 'text/plain');
  // Sin Drive, un toque y sale el archivo. Con Drive, se elige dónde dejarlo.
  function exportClaude() {
    if (!Sync.connected()) return claudeShare();
    sheet(`<h2>Exportar para Claude</h2><p class="muted small" style="margin-top:-4px">Un solo archivo con todo. En Drive se actualiza solo cada vez que la app sincroniza.</p>
      <button class="btn primary block" data-act="claudeDrive" style="margin-bottom:8px">☁️ Actualizar en Drive</button>
      <button class="btn block" data-act="claudeShare">📤 Compartir archivo</button>`);
  }
  async function claudeDrive() {
    if (syncing) return toast('Ya se está sincronizando, espera un momento');
    if (await doSync(true)) { closeSheet(); toast('Listo ✓ Está en Drive: Mi Caja › Resumen_para_Claude.md'); }
  }
  // Devuelve false solo si se canceló.
  async function shareFiles(files) {
    const fs = files.map(f => new File([f.text], f.name, { type: f.type }));
    try { if (navigator.canShare && navigator.canShare({ files: fs })) { await navigator.share({ files: fs, title: fs[0].name }); return true; } } catch (e) { if (e.name === 'AbortError') return false; }
    fs.forEach(f => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }); toast('Archivo(s) descargado(s)');
    return true;
  }
  const shareFile = (name, text, type) => shareFiles([{ name, text, type }]);
  async function shareBackup() {
    if (!await shareFile('micaja-respaldo-' + today() + '.json', JSON.stringify(S), 'application/json')) return;
    try { localStorage.setItem('mc_backup', String(Date.now())); } catch (e) { }
    render();
  }
  const toDataURL = blob => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(blob); });
  // En dos pasos: el iPhone solo deja compartir justo después de un toque, y leer las fotos tarda.
  let fullFile = null;
  async function fullBackup() {
    const receipts = {}; let missing = 0;
    for (const id of new Set(C.live(S).map(t => t.receipt).filter(Boolean))) {
      const blob = await Store.getReceipt(id).catch(() => null);
      if (blob) receipts[id] = await toDataURL(blob); else missing++;
    }
    fullFile = JSON.stringify(Object.assign({}, S, { receipts }));
    const n = Object.keys(receipts).length;
    sheet(`<h2>Respaldo con fotos</h2><p class="muted">Listo: ${n} ${n === 1 ? 'comprobante' : 'comprobantes'} · ${(fullFile.length / 1048576).toFixed(1).replace('.', ',')} MB.</p>
      ${missing ? `<p class="muted small">${missing} no están en este teléfono (sincroniza con Drive para bajarlos).</p>` : ''}
      <button class="btn primary block" data-act="sendFull">Guardar archivo</button>`);
  }
  async function sendFull() {
    if (!await shareFile('micaja-respaldo-con-fotos-' + today() + '.json', fullFile, 'application/json')) return;
    try { localStorage.setItem('mc_backup', String(Date.now())); } catch (e) { }
    fullFile = null; closeSheet(); render();
  }
  async function restoreBackup(file) {
    const j = JSON.parse(await file.text());
    if (!Array.isArray(j.tx)) throw new Error('sin movimientos');
    let photos = 0;
    for (const [id, url] of Object.entries(j.receipts || {})) {
      const b64 = C.receiptData(id, url);
      if (b64) { await Store.putReceipt(id, new Blob([Uint8Array.from(atob(b64), ch => ch.charCodeAt(0))], { type: 'image/jpeg' })); photos++; }
    }
    S = C.mergeStates(S, j); save(); closeSheet();
    toast('Respaldo importado y fusionado ✓' + (photos ? ` · ${photos} ${photos === 1 ? 'foto' : 'fotos'}` : ''));
  }
  function openDrive() {
    const last = Sync.lastSync(), m = Sync.method();
    G = null; Sync.prepare();
    sheet(`<div id="drivebox"><h2>Google Drive</h2><p class="muted small" style="margin-top:-4px">Crea la carpeta “Mi Caja” en tu Drive con tus datos (finanzas.json), el archivo para Claude y los comprobantes. La app solo ve lo que ella misma crea.</p>
    <div class="card"><div class="small">${Sync.connected() ? (Sync.hasToken() ? '✅ Conectado' : '🟡 Conectado · el permiso venció, toca Sincronizar') : '⚪ Sin conectar'}${last ? ' · última sincronización ' + new Date(last).toLocaleString('es-CO') : ''}</div>${syncErr ? `<div class="small" style="color:var(--dg);margin-top:6px">⚠ ${esc(syncErr)}</div>` : ''}</div>
    <button class="btn primary block" data-act="syncNow">${Sync.connected() ? '↻ Sincronizar ahora' : 'Conectar con Google'}</button>
    ${Sync.connected() ? '<button class="btn ghost danger block" data-act="driveOff" style="margin-top:8px">Desconectar</button>' : ''}
    <details class="card" style="margin-top:12px"><summary>Opciones: ¿la ventana de Google no regresa a la app?</summary>
      <label class="fld" style="margin-top:10px"><span>Forma de conectar</span><select id="gmethod"><option value="popup" ${m === 'popup' ? 'selected' : ''}>Ventana emergente (navegador)</option><option value="redirect" ${m === 'redirect' ? 'selected' : ''}>Ir a Google y volver (app instalada)</option></select></label>
      <div class="small muted">“Ir a Google y volver” necesita este <b>URI de redirección autorizado</b> en Google Cloud:<br><code>${esc(Sync.redirectUri())}</code></div>
      <label class="fld" style="margin-top:12px"><span>Client ID de Google</span><input id="gcid" value="${esc(Sync.clientId())}" autocapitalize="off" autocorrect="off" spellcheck="false"><div class="hint">Ya viene configurado. Cámbialo solo si creas otro en Google Cloud.</div></label></details></div>`);
  }

  // ---------- recordatorios ----------
  function remindersSheet() {
    const n = C.act(S.recurring).filter(r => r.active !== false).length;
    if (!n) return toast('Primero agrega tus pagos fijos en Configurar');
    sheet(`<h2>Recordatorios de pagos</h2><p class="muted small">Una app web no puede avisarte con el teléfono cerrado, pero el Calendario sí. Se genera un archivo con tus ${n} pagos fijos, repetidos cada mes, con aviso el día anterior a las 9:00 a. m.</p>
    <button class="btn primary block" data-act="shareICS">📅 Crear archivo para el Calendario</button>
    <p class="muted small">${isIOS() ? 'Ábrelo y toca <b>Añadir todo</b>.' : 'Si el teléfono no lo abre en tu calendario, impórtalo en <b>calendar.google.com</b> desde un computador (Configuración → Importar y exportar).'} Conviene crear antes un calendario llamado “Mi Caja”: si cambian los montos, lo borras y vuelves a importar.</p>`);
  }

  // ---------- bloqueo ----------
  async function securitySheet() {
    if (!Lock.supported()) return toast('Este navegador no permite el bloqueo');
    const face = await Lock.faceSupported().catch(() => false), on = Lock.enabled();
    sheet(`<h2>Bloqueo de la app</h2><p class="muted small">Pide PIN al abrir y al volver después de 2 minutos. Protege de miradas de quien tenga tu teléfono; no cifra los datos.</p>
    <label class="fld"><span>${on ? 'PIN nuevo' : 'PIN'} (4 a 6 números)</span><input id="pin1" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></label>
    <label class="fld"><span>Repite el PIN</span><input id="pin2" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></label>
    <button class="btn ${on ? '' : 'primary'} block" data-act="pinSave">${on ? 'Cambiar PIN' : 'Activar bloqueo'}</button>
    ${on && face ? `<button class="btn block ${Lock.hasFace() ? '' : 'primary'}" data-act="${Lock.hasFace() ? 'faceOff' : 'faceOn'}" style="margin-top:8px">${Lock.hasFace() ? 'Quitar ' + Lock.bio : 'Usar también ' + Lock.bio}</button>` : ''}
    ${!on ? `<p class="muted small">${Lock.bio} es el segundo paso: primero activa el PIN y aparecerá el botón.</p>` : !face ? `<p class="muted small">Este navegador no ofrece ${Lock.bio} aquí. El PIN sí funciona.</p>` : ''}
    ${on ? '<button class="btn ghost danger block" data-act="lockOff" style="margin-top:8px">Quitar el bloqueo</button>' : ''}
    <p class="muted small">Si olvidas el PIN, la única salida es borrar los datos del teléfono y restaurar un respaldo.</p>`);
  }
  async function pinSave() {
    const a = $('#pin1').value, b = $('#pin2').value;
    if (!/^\d{4,6}$/.test(a)) return toast('El PIN debe tener de 4 a 6 números');
    if (a !== b) return toast('Los PIN no coinciden');
    await Lock.setPin(a); render(); await securitySheet(); toast($('[data-act=faceOn]') ? `PIN activado ✓ Ahora toca “Usar también ${Lock.bio}”` : 'Bloqueo activado ✓');
  }
  async function wipeAll() {
    try {
      await Store.wipe();
      // Solo las claves de Mi Caja: el dominio github.io lo comparten tus otros proyectos.
      Object.keys(localStorage).filter(k => k.startsWith('mc_')).forEach(k => localStorage.removeItem(k));
      sessionStorage.removeItem('mc_gtok');
      tell('wiped'); // que otra copia abierta no vuelva a guardar lo borrado
      location.reload();
    } catch (e) { toast('No se pudo borrar: ' + e.message); }
  }
  function forgotPin() {
    if (confirm('Para quitar el PIN hay que BORRAR los datos de este teléfono. Solo podrás recuperarlos desde un respaldo o desde Drive. ¿Continuar?') && confirm('Última confirmación: se borra todo lo local.')) wipeAll();
  }

  function helpSheet() {
    const steps = isAndroid()
      ? ['Ábrela en <b>Chrome</b> (no dentro de WhatsApp).', 'Toca <b>⋮</b> → <b>Agregar a pantalla de inicio</b>.', 'Elige <b>Instalar</b> y espera a que termine.', 'Usa los mismos datos que ves en Chrome.']
      : ['Ábrela en <b>Safari</b> (no en Chrome ni dentro de WhatsApp).', 'Toca el botón Compartir ⬆︎.', '“Agregar a pantalla de inicio”.', 'Pon tus datos en la app instalada: guarda aparte de Safari.'];
    sheet(`<h2>Ayuda</h2><div class="card"><b>Instalarla en tu ${isAndroid() ? 'Android' : 'iPhone'}</b><ol class="small" style="padding-left:18px;margin:8px 0 0">${steps.map(s => `<li>${s}</li>`).join('')}</ol></div>
    <div class="card"><b>Dónde está cada cosa</b><div class="small" style="margin-top:6px">• <b>Hoy:</b> tus saldos, alertas y pagos cercanos.<br>• <b>Movimientos:</b> en qué se va la plata y el detalle.<br>• <b>＋:</b> registrar gasto, ingreso, transferencia o pago de deuda.<br>• <b>Plan:</b> si te alcanza hasta tu próximo salario, tus alcancías, cómo van las deudas y qué pasa si abonas de más.<br>• <b>Configurar:</b> pagos fijos, bolsillos, deudas, cuentas, favoritos, categorías, colores y herramientas.</div></div>
    <div class="card"><b>Rutina sugerida</b><div class="small" style="margin-top:6px">• Gastos pequeños: ＋ y un favorito (2 toques).<br>• Pagos grandes: ＋ y adjunta el pantallazo del comprobante.<br>• Si algo no te cuadra con el banco: Configurar → Cuadre de saldos.<br>• Para apartar plata: Guardar, en Plan o en Configurar → Bolsillos.<br>• Cuando te paguen, registra el ingreso como “Salario”: ahí arranca tu ciclo.<br>• Cuando quieras trabajar con Claude: Configurar → Exportar para Claude.</div></div>
    <div class="card"><b>Alertas automáticas</b><div class="small" style="margin-top:6px">Al guardar un gasto, la app te avisa antes si deja una cuenta en negativo, deja sin fondos un pago pendiente o rompe tu meta de ahorro.</div></div>`);
  }

  function errlogSheet() {
    const list = mcErrors.list().slice().reverse();
    sheet(`<h2>Registro de errores</h2><p class="muted small" style="margin-top:-4px">Si algo falla, copia esto y pégalo en el chat. No incluye tus saldos.</p>
    <pre class="sum">${list.length ? list.map(e => esc(new Date(e.at).toLocaleString('es-CO') + ' — ' + e.msg)).join('\n') : 'Sin errores anotados 🎉'}</pre>
    <div class="g2" style="margin-bottom:10px"><button class="btn primary" data-act="copyLog">Copiar</button><button class="btn" data-act="clearLog">Borrar registro</button></div>
    <button class="btn block" data-act="repair">Reparar app (no borra tus datos)</button>`);
  }

  // ---------- versiones ----------
  function showUpdate(worker) {
    newWorker = worker;
    if ($('#update')) return;
    document.body.insertAdjacentHTML('beforeend', '<div id="update"><span>Hay una versión nueva</span><button data-act="applyUpdate">Actualizar app</button></div>');
  }
  function setupSW() {
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updateAsked) location.reload(); });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      swReg = reg;
      // Solo se ofrece actualizar si ya había una versión funcionando (no en la primera instalación).
      const offer = w => { if (w && navigator.serviceWorker.controller) showUpdate(w); };
      offer(reg.waiting);
      reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); }); });
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { }); });
    }).catch(e => mcErrors.log('Service worker: ' + e.message));
  }
  async function checkUpdate() {
    if (!swReg) return toast('No disponible en este navegador');
    try { await swReg.update(); } catch (e) { return toast('Sin conexión: no pude revisar'); }
    if (swReg.waiting) showUpdate(swReg.waiting);
    else if (!swReg.installing) toast('Ya tienes la última versión ✓');
  }

  // ---------- acciones ----------
  const A = {
    tab: d => go(d.t),
    new: () => openTx(null, null, true),
    goDebts: () => go('plan', 'debts'), goPlan: () => go('plan', 'next'),
    goCfg: d => { closeSheet(); go('more'); cfgList(d.k); },
    cfgList: d => cfgList(d.k), cfgAdd: d => cfgAdd(d.k), recEdit: d => editRec(d.id, recSheet), debtEdit: d => editDebt(d.id, debtSheet),
    setMode: d => { mcTheme.set('mc_theme', d.k); render(); }, setPalette: d => { mcTheme.set('mc_palette', d.k); render(); },
    movTab: d => { movTab = d.k; mv.cat = null; render(); window.scrollTo(0, 0); },
    spCat: d => { mv.cat = { key: d.k, name: d.n, start: d.s, end: d.e, sub: null, all: false, sel: null, to: '' }; mv.q = ''; movTab = 'list'; render(); window.scrollTo(0, 0); },
    catSub: d => { mv.cat.sub = d.v === '*' ? null : d.v; redrawList(); },
    catAllDates: () => { mv.cat.all = !mv.cat.all; render(); },
    selStart: () => { mv.cat.sel = new Set(); redrawList(); }, selCancel: () => { mv.cat.sel = null; mv.cat.to = ''; redrawList(); },
    selAll: () => { const v = mv.cat, every = v.shown.every(id => v.sel.has(id)); v.shown.forEach(id => every ? v.sel.delete(id) : v.sel.add(id)); redrawList(); },
    selTx: d => { const s = mv.cat.sel; if (!s.delete(d.id)) s.add(d.id); redrawList(); }, selMove,
    savePocket: d => savePocketSheet(d.id), saveQuick: d => savePocket(d.id, Number(d.v)), saveOther: d => savePocket(d.id, parseM($('#svamt').value)),
    nextPay: () => nextPaySheet(), payMode: d => nextPaySheet(d.k), untilSave, untilOff: () => setUntil(null), untilPick: d => { $('#utdate').value = d.v; $('#utview').innerHTML = untilView(d.v); },
    asideSave, asideNo: () => closeSheet(), nextPaySave, nextPayAuto: () => setNextPay(null),
    notes: notesSheet, notesApply, notePick: d => { sug[d.i].on = !sug[d.i].on; drawNotes(); },
    usePocket: d => {
      const r = S.recurring.find(x => x.id === d.id), was = r.account, set = id => { r.account = id; r.updated = Date.now(); save(); };
      set(d.p); toast(`${r.name} se paga desde ${C.accName(S, d.p)} ✓`, { label: 'Deshacer', fn: () => set(was) });
    },
    catClear: () => { mv.cat = null; render(); }, histNow: () => { histSel = null; render(); window.scrollTo(0, 0); },
    closeSheet,
    toastAct: () => { $('#toast').classList.remove('show'); toastFn && toastFn(); },
    fav: d => quickFav(S.favorites.find(f => f.id === d.id)),
    favManage, editFav: d => editFav(d.id), cats, editCat: d => editCat(d.id), newSub, accounts: accountsSheet, editAcc: d => editAcc(d.id), newPocket: () => editAcc(null, 'pocket'), newAccount: () => editAcc(null, 'bank'),
    moveMoney: () => { const pocket = accs().find(x => x.kind === 'pocket'); const from = pocket ? pocket.parent || defAcc() : defAcc(); openTx(null, { type: 'transfer', account: from, to: pocket ? pocket.id : (accs().find(x => x.id !== from) || {}).id }); },
    newSalary: () => openTx(null, { type: 'income', cat: 'Salario' }), settings: settingsSheet,
    recPocket: d => recPocket(d.id),
    pickMonth: d => pick({ month: d.v }), skipMonth: d => skipMonth(d.m),
    pay: d => { const r = S.recurring.find(x => x.id === d.id); openTx(null, { type: r.debtId ? 'debt' : 'expense', amount: r.amount, account: r.account, group: r.group || 'life', cat: r.cat, debtId: r.debtId, recId: r.id, month: d.m, note: '' }); },
    payDebt: d => openTx(null, { type: 'debt', debtId: d.id, amount: C.debtInfo(S, S.debts.find(x => x.id === d.id)).plan, account: defAcc() }),
    openTx: d => openTx(d.id),
    txType: d => setType(d.k),
    txSave: () => txSave(false), txForce: () => txSave(true), txRevise: () => { D._warn = null; drawTx(); },
    pickCat: d => pick({ cat: d.v, group: S.categories.find(c => c.id === d.v).group }),
    pickSug: d => pick({ cat: d.v, group: C.rootCat(S, d.v).group }),
    // tocar de nuevo el detalle elegido lo quita y deja la categoría sola
    pickSub: d => pick({ cat: D.cat === d.v ? C.rootCat(S, d.v).id : d.v }),
    moreCats: () => { D._allCats = true; drawTx(); },
    pickSource: d => pick({ cat: d.v }),
    pickDebt: d => pick({ debtId: d.v, amount: D.amount || C.debtInfo(S, S.debts.find(x => x.id === d.v)).plan || 0 }),
    pickAcc: d => pick(D.type === 'transfer' && D.to === d.v ? { account: d.v, to: (accs().find(x => x.id !== d.v) || {}).id } : { account: d.v }),
    pickTo: d => pick({ to: d.v }),
    pickDate: d => pick({ date: d.v }),
    txDelete: () => { const t = S.tx.find(x => x.id === D.id); t.deleted = true; t.updated = Date.now(); closeSheet(); save(); toast('Movimiento eliminado', { label: 'Deshacer', fn: () => { t.deleted = false; t.updated = Date.now(); save(); } }); },
    rcptRemove: () => { D._blob = null; D._rm = true; D.receipt = null; drawTx(); },
    viewThumb: (d) => viewImg(d.u),
    mvf: d => { mv[d.k] = d.v; render(); },
    editRec: d => editRec(d.id),
    editDebt: d => editDebt(d.id),
    formSave: () => { const r = G.onSave(readForm()); if (r === false) return; if (r && r.then) return; const after = G.after; closeSheet(); save(); if (after) after(); },
    formDelete: () => { const after = G.after, f = G.onDelete, why = G.deleteBlock && G.deleteBlock(); if (why) return toast(why); if (!confirm('¿Eliminar? Esto no se puede deshacer.')) return; f(); closeSheet(); save(); if (after) after(); },
    cuadre: openCuadre, cuDo: d => cuDo(d.id), cuExp: d => cuExp(d.id, Number(d.d)),
    exportar: exportSheet, exportClaude, claudeShare, claudeDrive,
    shareJson: shareBackup, fullBackup, sendFull,
    shareCsv: () => shareFile('micaja-movimientos-' + today() + '.csv', csvText(C.exportCSV(S, Object.assign({ sep: ';' }, csvRange()))), 'text/csv'),
    shareDebts: () => shareFiles([{ name: 'micaja-deudas-' + today() + '.csv', text: csvText(C.exportDebtsCSV(S, ';')), type: 'text/csv' }, { name: 'micaja-fijos-' + today() + '.csv', text: csvText(C.exportFixedCSV(S, ';')), type: 'text/csv' }]),
    exP: d => { exP = d.v; exportSheet(); },
    debtsUpdate, adjust: adjustSheet, adjCalc,
    simOpen: () => { sim = { id: null, extra: 0, once: 0 }; simSheet(); }, simPick: d => { sim.id = d.v; simSheet(); }, simFix: d => editDebt(d.id, simSheet),
    drive: openDrive, driveOff: () => { Sync.disconnect(); openDrive(); render(); },
    syncNow: () => doSync(true),
    quickSync: () => doSync(true),
    planTab: d => { planTab = d.k; render(); window.scrollTo(0, 0); },
    histPick: d => { histSel = Number(d.i); render(); window.scrollTo(0, 0); },
    reminders: remindersSheet, shareICS: () => shareFile('micaja-pagos.ics', C.exportICS(S, today()), 'text/calendar'),
    importar: () => { D = null; G = null; Importer.open({ Core: C, defaultAccount: defAcc(), state: () => S, sheet, closeSheet, save, toast, esc }); },
    snoozeBackup: () => { try { localStorage.setItem('mc_snooze', String(Date.now() + 2 * 86400000)); } catch (e) { } render(); },
    security: securitySheet, pinSave, lockOff: () => { if (confirm('¿Quitar el bloqueo?')) { Lock.disable(); render(); securitySheet(); } },
    faceOn: () => Lock.addFace().then(() => { render(); securitySheet(); toast(Lock.bio + (isIOS() ? ' activado ✓' : ' activada ✓')); }, e => { mcErrors.log('Face ID (activar): ' + e.name + ' · ' + e.message); toast(`No se activó ${Lock.bio}. ` + (isIOS() ? 'Revisa que el Llavero de iCloud (Contraseñas) esté activado.' : 'Revisa que el teléfono tenga bloqueo de pantalla con huella.')); }),
    faceOff: () => { Lock.removeFace(); render(); securitySheet(); },
    txRepeat: () => { D = Object.assign({}, D, { id: undefined, date: today(), receipt: undefined, recId: undefined, month: undefined, inBalance: false, _blob: null, _warn: null }); drawTx(); toast('Copia para hoy: revisa y guarda'); },
    help: helpSheet, setup: setupSheet, suSave, suGoogle, suSkip,
    suBrowser: () => { try { localStorage.setItem('mc_browser', '1'); } catch (e) { } setupSheet(); },
    suAdd: d => { const list = $('#su-' + d.k); list.insertAdjacentHTML('beforeend', suRow(d.k)); $('input', list.lastElementChild).focus(); },
    suRemove: (d, el) => el.closest('.su-row').remove(),
    toggleHide,
    install,
    dismissInstall: () => { try { localStorage.setItem('mc_noinstall', '1'); } catch (e) { } render(); },
    errlog: errlogSheet, copyLog: () => { mcErrors.copy(mcErrors.text()); toast('Registro copiado ✓'); },
    clearLog: () => { mcErrors.clear(); errlogSheet(); render(); }, repair: () => mcErrors.repair(),
    checkUpdate, applyUpdate: () => { updateAsked = true; newWorker.postMessage('SKIP_WAITING'); },
    retryBoot: () => location.reload(),
    useMemory: () => { Store.useMemory(); S = null; start(); },
    reset: () => { if (confirm('¿Borrar TODOS los datos de este teléfono? (Lo que esté en Drive se conserva)') && confirm('Última confirmación: se borra todo lo local.')) wipeAll(); }
  };
  const NO_DATA = ['retryBoot', 'useMemory', 'applyUpdate', 'closeSheet']; // funcionan sin datos cargados
  const NEEDS_SETUP = ['new', 'fav', 'pay', 'payDebt', 'cuadre', 'debtsUpdate', 'importar', 'cfgAdd'];
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]'); if (!el || !A[el.dataset.act]) return;
    e.preventDefault();
    const act = el.dataset.act;
    if (!S && !NO_DATA.includes(act)) return;
    if (S && !S.setupDone && NEEDS_SETUP.includes(act)) return setupSheet();
    A[act](el.dataset, el);
  });
  tappable($('#app'));
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.matches('[data-money]')) el.value = typedMoney(el, e.inputType || '', e.data);
    if (el.id === 'npdate') { $('#npview').innerHTML = nextPayView(el.value); return; }
    if (el.id === 'utdate') { $('#utview').innerHTML = untilView(el.value); return; }
    if (el.dataset.as) { aside.rows[el.dataset.as].amount = parseM(el.value); return asideDraw(); }
    if (el.id === 'svamt') return saveView(el);
    if (el.id === 'mvq') { mv.q = el.value; $('#mvres').innerHTML = listResults(); return; }
    if (el.dataset.cu) return cuDiff(el.dataset.cu);
    if (el.dataset.sim) { sim[el.dataset.sim] = parseM(el.value); return simDraw(); }
    if (D && el.dataset.f) {
      const f = el.dataset.f; D[f] = el.type === 'checkbox' ? el.checked : el.matches('[data-money]') ? parseM(el.value) : el.value;
      if (el.type === 'checkbox') D._warn = null;
      // sin redibujar para no perder el foco
      if (f === 'note' && $('#sugcat')) $('#sugcat').innerHTML = sugHtml();
      if (f === 'amount') { $('.rcpt').classList.toggle('rec', rcptNeeded(D)); $('#rhint').textContent = rcptHint(D); }
    }
    if (G) showIfs();
  });
  document.addEventListener('change', async e => {
    const el = e.target;
    if (el.id === 'npdate') { $('#npview').innerHTML = nextPayView(el.value); return; }
    if (el.id === 'utdate') { $('#utview').innerHTML = untilView(el.value); return; }
    if (el.id === 'mvto') { mv.cat.to = el.value; return; }
    if (el.id === 'gcid') { Sync.setClientId(el.value); return Sync.prepare(); }
    if (el.id === 'gmethod') { Sync.setMethod(el.value); Sync.prepare(); return; }
    if (el.id === 'rfile' && el.files[0]) { try { D._blob = await compress(el.files[0]); D._rm = false; drawTx(); } catch (err) { toast('No pude leer la imagen'); } return; }
    if (el.id === 'impfile' && el.files[0]) { try { await restoreBackup(el.files[0]); } catch (err) { toast('Archivo no válido'); } return; }
    if (D && el.dataset.f === 'date') { D.date = el.value; $$('[data-act=pickDate]').forEach(b => b.classList.toggle('on', b.dataset.v === D.date)); }
    if (G) showIfs();
  });
  document.addEventListener('submit', e => e.preventDefault()); // “Intro” no recarga la página
  document.addEventListener('pointerdown', paceTouch);
  document.addEventListener('pointermove', paceTouch);
  async function loadImage(file) {
    if (window.createImageBitmap) try { return await createImageBitmap(file); } catch (e) { }
    const url = URL.createObjectURL(file);
    try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
    finally { URL.revokeObjectURL(url); }
  }
  async function compress(file) {
    const bmp = await loadImage(file), k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.72));
  }

  // ---------- arranque ----------
  function storageProblem(e) {
    mcErrors.log('Almacenamiento: ' + e.message);
    window.MC_BOOTED = true;
    $('#app').innerHTML = `<div class="card problem"><h2>No pude abrir tus datos</h2><p class="muted">No se ha borrado ni sobrescrito nada. Cierra la app y vuelve a abrirla, o toca Reintentar. Si estás en navegación privada o dentro de WhatsApp, abre el enlace en ${isAndroid() ? 'Chrome' : 'Safari'}.</p><p class="small muted">${esc(e.message)}</p><button class="btn primary block" data-act="retryBoot">Reintentar</button><button class="btn block" data-act="useMemory" style="margin-top:8px">Continuar sin guardar</button></div>`;
  }
  function start() {
    // Si quedaron los datos de fábrica de la primera versión sin haber configurado nada, se renuevan.
    const fresh = !S || (!S.setupDone && (S.v || 1) < 2 && !C.live(S).length);
    if (fresh) S = Seed.create();
    render();
    window.MC_BOOTED = true;
    if (fresh) persist();
    const back = Sync.returned(); // volvimos de iniciar sesión en Google
    if (back && back.error) { syncErr = back.error; mcErrors.log('Drive: ' + back.error); }
    if (back && !Store.inMemory() && S.setupDone) { openDrive(); if (back.ok) doSync(true); else toast(back.error); }
    else if (back && back.ok && !Store.inMemory()) suGoogle();
    else if (!S.setupDone) { if (back) suError = back.error || ''; setupSheet(); }
    if (!Store.inMemory()) { Store.persist(); if (!back && Sync.connected() && Sync.hasToken()) setTimeout(() => doSync(false), 1500); }
    Lock.watch(forgotPin);
    window.addEventListener('online', () => { if (Sync.connected() && Sync.hasToken() && (offline || Sync.pending())) doSync(false); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); refresh().then(() => { if (Sync.connected() && Sync.hasToken() && (Sync.pending() || Date.now() - Sync.lastSync() > 120000)) doSync(false); }); } });
  }
  // Mantiene las hojas por encima del teclado del iPhone.
  function followKeyboard() {
    const vv = window.visualViewport; if (!vv) return;
    const fit = () => document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) + 'px');
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
  }
  async function boot() {
    Lock.show(forgotPin); // tapa la pantalla antes de dibujar cualquier saldo
    setupSW();
    followKeyboard();
    if (Sync.connected()) Sync.prepare();
    try { S = await Store.load(); } catch (e) { return storageProblem(e); }
    start();
  }
  window.__app = { get S() { return S; }, get D() { return D; }, get G() { return G; }, A };
  boot();
})();
