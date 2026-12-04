/* Importar el extracto del banco (CSV/TXT): elegir archivo → revisar columnas → revisar movimientos → importar. */
const Importer = (() => {
  // app: { Core, state(), sheet(html), closeSheet(), save(), toast(msg, action), esc(s) }
  function open(app) {
    const C = app.Core, esc = app.esc, M = C.money;
    let rows = null, map = null, account = app.defaultAccount, items = [];
    const panel = app.sheet('<div id="impbox"></div>');
    const box = panel.querySelector('#impbox');
    const accounts = () => C.act(app.state().accounts);
    const opt = (v, l, sel) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`;

    function whatOptions(c) {
      const S = app.state(), group = (label, opts) => opts.length ? `<optgroup label="${label}">${opts.map(o => opt(o[0], o[1], c.what)).join('')}</optgroup>` : '';
      if (c.value > 0) return group('Ingreso', C.INCOME_SOURCES.map(s => ['i|' + s, s]));
      return group('Pago fijo', C.act(S.recurring).filter(r => r.active !== false).map(r => ['r|' + r.id, r.name])) +
        group('Gasto', ['surv', 'life', 'edu'].flatMap(g => C.catTree(S, g).map(x => ['e|' + g + '|' + x.c.id, C.catLabel(S, x.c.id)]))) +
        group('Pago de deuda', C.act(S.debts).filter(d => d.active !== false).map(d => ['d|' + d.id, d.name])) +
        group('Pasar a otra cuenta', accounts().filter(a => a.id !== c.account).map(a => ['t|' + a.id, a.name]));
    }

    function chooseFile() {
      box.innerHTML = `<h2>Importar extracto</h2>
        <p class="muted small">Descarga los movimientos desde la sucursal virtual de tu banco. Sirven archivos <b>CSV o TXT</b>. Si te entrega Excel, ábrelo y usa “Guardar como → CSV”.</p>
        <label class="fld"><span>¿De qué cuenta es?</span><select id="imp-acc">${accounts().map(a => opt(a.id, (a.icon || '') + ' ' + a.name, account)).join('')}</select></label>
        <label class="btn primary block" style="text-align:center">Elegir archivo<input type="file" id="imp-file" accept=".csv,.txt,.tsv,text/csv,text/plain" hidden></label>
        <p class="muted small">Nada se guarda hasta que revises la lista. El archivo se lee en tu teléfono y no se envía a ningún lado.</p>`;
    }

    function columns() {
      const head = map.header >= 0 ? rows[map.header] : [];
      const width = Math.max(...rows.map(r => r.length));
      const sample = rows[map.header + 1] || [];
      const cols = sel => opt(-1, '—', sel) + Array.from({ length: width }, (_, i) => opt(i, `${head[i] || 'Columna ' + (i + 1)}${sample[i] ? ' (ej. ' + sample[i].slice(0, 18) + ')' : ''}`, sel)).join('');
      const sel = (key, label) => `<label class="fld"><span>${label}</span><select data-map="${key}">${cols(map[key])}</select></label>`;
      return `<details class="card" ${items.length ? '' : 'open'}><summary>Columnas del archivo</summary>
        ${sel('date', 'Fecha')}${sel('desc', 'Descripción')}${sel('amount', 'Valor (con signo: negativo = salida)')}${sel('debit', 'Débitos / salidas (si vienen aparte)')}${sel('credit', 'Créditos / entradas (si vienen aparte)')}
        <label class="fld"><span>Formato de fecha</span><select data-map="order">${opt('dmy', 'día/mes/año', map.order)}${opt('mdy', 'mes/día/año', map.order)}</select></label>
        <label class="fld chk"><input type="checkbox" data-map="invert" ${map.invert ? 'checked' : ''}><span>Invertir signos (si las salidas se ven como entradas)</span></label></details>`;
    }

    function recalc() {
      items = C.importCandidates(app.state(), rows, map, account, C.todayStr());
      review();
    }

    function review() {
      const skipped = items.filter(c => c.reason).length;
      box.innerHTML = `<h2>Revisar movimientos</h2>${columns()}
        <p class="small muted">${items.length} leídos · ${skipped} desmarcados porque ya estaban o ya cuentan en tus saldos.</p>
        ${items.length ? items.map((c, i) => `<div class="card imp ${c.include ? '' : 'off'}">
            <label class="row"><input type="checkbox" data-inc="${i}" ${c.include ? 'checked' : ''}>
              <span class="grow"><b class="small">${esc(c.desc || '(sin descripción)')}</b><br><span class="muted small">${C.fdate(c.date)} ${c.date.slice(0, 4)}${c.reason ? ' · ' + c.reason : ''}</span></span>
              <span class="amt ${c.value > 0 ? 'in' : ''}">${c.value > 0 ? '+' : '−'}${M(c.amount)}</span></label>
            <select data-what="${i}" aria-label="Qué fue">${whatOptions(c)}</select></div>`).join('')
          : '<div class="empty">No pude leer movimientos. Revisa las columnas arriba.</div>'}
        <div class="row actions"><button type="button" class="btn primary" data-imp="go"></button></div>`;
      count();
    }

    function count() {
      const n = items.filter(c => c.include).length, b = box.querySelector('[data-imp=go]');
      b.textContent = n ? `Importar ${n} movimiento${n > 1 ? 's' : ''}` : 'Nada seleccionado';
      b.disabled = !n;
    }

    function doImport() {
      const S = app.state();
      const added = items.filter(c => c.include).map(c => C.importTx(S, c));
      for (const t of added) { const i = S.tx.findIndex(x => x.id === t.id); if (i >= 0) S.tx[i] = t; else S.tx.push(t); }
      app.closeSheet(); app.save();
      app.toast(`${added.length} movimientos importados`, { label: 'Deshacer', fn: () => { added.forEach(t => { t.deleted = true; t.updated = Date.now(); }); app.save(); } });
    }

    async function readFile(file) {
      const bytes = await file.arrayBuffer();
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch (e) { text = new TextDecoder('windows-1252').decode(bytes); } // los bancos suelen usar esta codificación
      if (/^PK|^\xd0\xcf/.test(text) || text.includes('\u0000')) return app.toast('Ese archivo es Excel o no es de texto. Guárdalo como CSV.');
      rows = C.parseDelimited(text);
      if (!rows.length) return app.toast('El archivo está vacío');
      map = C.guessMapping(rows); items = [];
      recalc();
    }

    box.addEventListener('change', e => {
      const el = e.target;
      if (el.id === 'imp-acc') account = el.value;
      else if (el.id === 'imp-file' && el.files[0]) readFile(el.files[0]).catch(err => app.toast('No pude leer el archivo: ' + err.message));
      else if (el.dataset.map) { const k = el.dataset.map; map[k] = k === 'invert' ? el.checked : k === 'order' ? el.value : Number(el.value); recalc(); }
      else if (el.dataset.inc) { items[el.dataset.inc].include = el.checked; el.closest('.imp').classList.toggle('off', !el.checked); count(); }
      else if (el.dataset.what) items[el.dataset.what].what = el.value;
    });
    box.addEventListener('click', e => { if (e.target.dataset.imp === 'go') doImport(); });
    chooseFile();
  }
  return { open };
})();
