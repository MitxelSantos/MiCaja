/* Gráficos en SVG/HTML, sin librerías. Reciben datos ya calculados y devuelven HTML.
   Los colores (--c-in / --c-out) están validados para daltonismo en claro y oscuro. */
const Charts = (() => {
  const W = 320;
  // Tope "redondo" del eje: 1, 2, 2.5 o 5 × 10^n
  function nice(max) {
    if (!(max > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return [1, 2, 2.5, 5, 10].map(k => k * p).find(v => v >= max);
  }
  const axis = (top, h, y0, fmt) => [0, .5, 1].map(f => `<line class="grid" x1="0" x2="${W}" y1="${y0 - h * f}" y2="${y0 - h * f}"/>${f ? `<text class="tick" x="0" y="${y0 - h * f - 3}">${fmt(top * f)}</text>` : ''}`).join('');
  // barra con la punta redondeada y la base recta
  const bar = (x, y0, w, h, cls) => { if (h <= 0) return ''; const r = Math.min(4, h, w / 2), y = y0 - h; return `<path class="${cls}" d="M${x} ${y0}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y0}Z"/>`; };
  const legend = items => `<div class="legend">${items.map(([cls, l]) => `<span><i class="${cls}"></i>${l}</span>`).join('')}</div>`;

  // Ingresos y gastos por ciclo. Tocar un ciclo lo selecciona.
  function cycleBars(cycles, selected, fmt, label) {
    const y0 = 150, h = 130, top = nice(Math.max(...cycles.map(c => Math.max(c.income, c.spent))));
    const slot = W / Math.max(cycles.length, 4), bw = Math.min(18, (slot - 10) / 2);
    const every = Math.ceil(cycles.length / 6);
    return legend([['in', 'Ingresos'], ['out', 'Gastos']]) +
      `<svg class="chart" viewBox="0 0 ${W} 172" role="group" aria-label="Ingresos y gastos por ciclo">${axis(top, h, y0, fmt)}` +
      cycles.map((c, i) => {
        const x = slot * i + slot / 2;
        return `<g class="col${i === selected ? ' sel' : ''}" data-act="histPick" data-i="${i}" role="button" aria-label="${label(c)}: ingresos ${fmt(c.income)}, gastos ${fmt(c.spent)}">
          <rect class="hit" x="${slot * i}" y="0" width="${slot}" height="172" rx="8"/>
          ${bar(x - bw - 1, y0, bw, h * c.income / top, 'in')}${bar(x + 1, y0, bw, h * c.spent / top, 'out')}
          ${(cycles.length - 1 - i) % every === 0 ? `<text class="lbl" x="${x}" y="166">${label(c)}</text>` : ''}</g>`;
      }).join('') + '</svg>';
  }

  // Gasto por categoría (una sola serie): barras horizontales ordenadas; lo pequeño se agrupa en "Otras".
  function categoryBars(items, fmt, esc) {
    if (!items.length) return '<div class="empty">Sin gastos en este ciclo.</div>';
    const shown = items.slice(0, 7), rest = items.slice(7).reduce((s, c) => s + c.amount, 0);
    if (rest) shown.push({ name: 'Otras', amount: rest });
    const max = Math.max(...shown.map(c => c.amount)), total = items.reduce((s, c) => s + c.amount, 0);
    return shown.map(c => `<div class="hbar"><div class="row sp small"><span>${esc(c.name)}</span><span class="muted">${fmt(c.amount)} · ${Math.round(c.amount / total * 100)}%</span></div><div class="track"><i style="width:${Math.max(1, c.amount / max * 100)}%"></i></div></div>`).join('');
  }

  // Gasto acumulado: este ciclo frente al anterior (en gris, como referencia).
  function paceLine(pace, fmt) {
    const days = Math.max(pace.cycle.days, pace.previous ? pace.previous.length : 0);
    const y0 = 130, h = 110, top = nice(Math.max(...pace.current, ...(pace.previous || [0])));
    const x = i => i * (W - 8) / Math.max(1, days - 1) + 4, y = v => y0 - h * v / top;
    const line = (arr, cls) => `<polyline class="${cls}" points="${arr.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}"/>`;
    const last = pace.current.length - 1;
    return legend([['out', 'Este ciclo']].concat(pace.previous ? [['ref', 'Ciclo anterior']] : [])) +
      `<svg class="chart pace" viewBox="0 0 ${W} 148" data-days="${days}" role="img" aria-label="Gasto acumulado por día del ciclo">${axis(top, h, y0, fmt)}
        ${pace.previous ? line(pace.previous, 'ref') : ''}${line(pace.current, 'out')}
        <line class="cross" x1="${x(last)}" x2="${x(last)}" y1="16" y2="${y0}"/>
        <circle class="dot-out" cx="${x(last)}" cy="${y(pace.current[last])}" r="4"/>
        <text class="lbl start" x="0" y="144">día 1</text><text class="lbl end" x="${W}" y="144">día ${days}</text></svg>`;
  }
  function paceReadout(pace, i, fmt) {
    const cur = i < pace.current.length ? fmt(pace.current[i]) : '—';
    return `Día ${i + 1}: <b>${cur}</b>${pace.previous ? ` · anterior ${fmt(pace.previous[Math.min(i, pace.previous.length - 1)])}` : ''}`;
  }
  return { cycleBars, categoryBars, paceLine, paceReadout };
})();
