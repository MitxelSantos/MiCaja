const assert = require('assert');
const Core = require('../js/core.js');
const Seed = require('../js/seed.js');
const fixture = require('./fixture.js');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok -', name); };

function base() {
  const s = fixture();
  s.setupDone = true; s.setupDate = '2026-11-01';
  s.accounts.find(a => a.id === 'bank').opening = 2000000;
  s.accounts.find(a => a.id === 'cash').opening = 18000;
  s.accounts.find(a => a.id === 'seguro').opening = 600000;
  const ic = s.debts.find(d => d.id === 'd_estudio'); ic.startBalance = ic.original = 5000000; ic.rate = 10;
  const ma = s.debts.find(d => d.id === 'd_cuotas'); ma.startBalance = ma.original = 3 * 250000;
  return s;
}
const tx = (o) => Object.assign({ id: Core.uid(), updated: Date.now(), date: '2026-12-02', amount: 0 }, o);

t('ciclo salarial', () => {
  assert.deepStrictEqual(Core.cycleFor('2026-12-02', 13), { start: '2026-11-13', end: '2026-12-12', next: '2026-12-13', days: 30 });
  assert.strictEqual(Core.cycleFor('2026-12-13', 13).start, '2026-12-13');
  assert.strictEqual(Core.cycleFor('2027-01-05', 13).start, '2026-12-13');
  assert.strictEqual(Core.cycleFor('2026-03-01', 13).end, '2026-03-12');
});
t('saldos y transferencias', () => {
  const s = base();
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 4000000, cat: 'Salario', date: '2026-11-13' }));
  s.tx.push(tx({ type: 'transfer', account: 'bank', to: 'cash', amount: 100000 }));
  s.tx.push(tx({ type: 'expense', account: 'cash', amount: 45000, group: 'surv', cat: 'gasolina' }));
  const tt = Core.totals(s);
  assert.strictEqual(tt.byAccount.bank, 2000000 + 4000000 - 100000);
  assert.strictEqual(tt.byAccount.cash, 18000 + 100000 - 45000);
  assert.strictEqual(tt.total, 2000000 + 4000000 - 45000 + 18000 + 600000);
  assert.strictEqual(tt.available, tt.total - 600000);
});
t('borrados no cuentan', () => {
  const s = base(); const x = tx({ type: 'expense', account: 'bank', amount: 1000, group: 'life', cat: 'otros' });
  s.tx.push(x); x.deleted = true;
  assert.strictEqual(Core.totals(s).byAccount.bank, 2000000);
});
t('deuda: progreso, intereses y cuotas', () => {
  const s = base();
  s.tx.push(tx({ type: 'debt', debtId: 'd_cuotas', account: 'bank', amount: 250000 }));
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', account: 'bank', amount: 200000, interest: 50000 }));
  const m = Core.debtInfo(s, s.debts.find(d => d.id === 'd_cuotas'));
  assert.strictEqual(m.balance, 500000); assert.strictEqual(m.cuotasLeft, 2);
  const i = Core.debtInfo(s, s.debts.find(d => d.id === 'd_estudio'));
  assert.strictEqual(i.balance, 5000000 - 150000);
  const ov = Core.debtOverall(s);
  assert.ok(Math.abs(ov.progress - (1 - (500000 + 4850000) / (750000 + 5000000))) < 1e-9);
});
t('avalancha ordena por tasa', () => {
  const s = base(); const tu = s.debts.find(d => d.id === 'd_tarjeta'); tu.startBalance = tu.original = 1000000;
  const order = Core.avalanche(s).map(i => i.d.id);
  assert.deepStrictEqual(order, ['d_tarjeta', 'd_estudio', 'd_cuotas']);
});
t('payoffMonths', () => {
  assert.strictEqual(Core.payoffMonths(1200, 100, 0), 12);
  assert.strictEqual(Core.payoffMonths(1000, 5, 30), Infinity);
  assert.ok(Core.payoffMonths(5000000, 200000, 12) > 25);
});
t('obligaciones del ciclo y estados', () => {
  const s = base();
  let ob = Core.obligations(s, '2026-12-02'); // ciclo 13 nov – 12 dic
  const pen = ob.find(o => o.rec.id === 'r_seguro');
  assert.strictEqual(pen.due, '2026-12-05'); assert.strictEqual(pen.status, 'soon');
  assert.strictEqual(Core.obligations(s, '2026-11-30').find(o => o.rec.id === 'r_seguro').status, 'pending');
  const ice = ob.find(o => o.rec.id === 'r_estudio'); assert.strictEqual(ice.due, '2026-11-15'); assert.strictEqual(ice.status, 'overdue');
  assert.ok(!ob.find(o => o.rec.id === 'r_pausado'), 'inactivos fuera');
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', account: 'bank', amount: 220000, recId: 'r_estudio', date: '2026-11-15' }));
  ob = Core.obligations(s, '2026-12-02');
  assert.strictEqual(ob.find(o => o.rec.id === 'r_estudio').status, 'paid');
  assert.strictEqual(Core.obligations(s, '2026-12-06').find(o => o.rec.id === 'r_seguro').status, 'overdue');
});
t('alertas: vencido, fondeo, presupuesto', () => {
  const s = base();
  let al = Core.alerts(s, '2026-12-02');
  assert.ok(al.some(a => a.key === 'due:r_estudio' && a.level === 'danger'));
  s.accounts.find(a => a.id === 'seguro').opening = 100000;
  al = Core.alerts(s, '2026-12-02');
  assert.ok(al.some(a => a.key === 'fund:seguro' && a.level === 'danger'));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 190000, group: 'surv', cat: 'gasolina' }));
  al = Core.alerts(s, '2026-12-02');
  assert.ok(al.some(a => a.key.startsWith('over:surv|gasolina') && a.level === 'danger'));
});
t('ahorro proyectado y meta rota', () => {
  const s = base(); s.settings.savingsGoal = 1500000;
  const pr = Core.projection(s, '2026-12-02');
  assert.ok(pr.projectedSavings < pr.income);
  s.settings.savingsGoal = 99999999;
  assert.ok(Core.alerts(s, '2026-12-02').some(a => a.key === 'savings'));
});
// 12 gastos diarios de 10.000 a 21.000 y uno grande, en un ciclo que arranca el 1 de diciembre
function dailyCase(big) {
  const s = base(); s.settings.payday = 1; s.settings.savingsGoal = 0; s.recurring = [];
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 1000000, cat: 'Salario', date: '2026-12-01' }));
  for (let i = 0; i < 12; i++) s.tx.push(tx({ type: 'expense', account: 'bank', amount: 10000 + i * 1000, group: 'life', cat: 'otros', date: Core.addDays('2026-12-01', i % 10) }));
  if (big) s.tx.push(tx({ type: 'expense', account: 'bank', amount: big, group: 'life', cat: 'otros', date: '2026-12-05' }));
  return s;
}
t('proyección: un gasto grande cuenta como gastado, pero no se repite cada día', () => {
  const a = Core.projection(dailyCase(0), '2026-12-10'), b = Core.projection(dailyCase(400000), '2026-12-10');
  assert.strictEqual(a.big.count, 0);
  assert.deepStrictEqual(b.big, { count: 1, amount: 400000 });
  assert.strictEqual(b.daily, a.daily);
  assert.strictEqual(a.projectedSavings - b.projectedSavings, 400000);
  assert.ok(!Core.alerts(dailyCase(400000), '2026-12-10').some(x => x.key === 'savings'));
  assert.ok(Core.exportSummary(dailyCase(400000), '2026-12-10').includes('sin contar 1 gasto grande ($400.000)'));
});
t('proyección: los primeros días no habla de ritmo ni de gastos grandes', () => {
  assert.strictEqual(Core.projection(dailyCase(400000), '2026-12-10').big.count, 1);
  const s = dailyCase(400000); s.tx.forEach(x => { x.date = '2026-12-01'; });
  assert.strictEqual(Core.projection(s, '2026-12-02').big.count, 0);
});
t('proyección: con pocos gastos no se descarta ninguno', () => {
  const s = dailyCase(400000); s.tx = s.tx.filter(x => x.type === 'income' || x.amount === 400000 || x.amount < 14000);
  assert.strictEqual(Core.projection(s, '2026-12-10').big.count, 0);
});
t('lo que viene: sugiere el bolsillo que ya tiene la plata del pago', () => {
  const s = base(), r = s.recurring.find(x => x.id === 'r_seguro'); r.account = 'bank';
  const item = () => Core.upcoming(s, '2026-12-02').items.find(i => i.rec.id === 'r_seguro');
  assert.strictEqual(item().pocket, 'seguro');
  const free = Core.upcoming(s, '2026-12-02').free;
  r.account = item().pocket;
  assert.strictEqual(item().pocket, null);
  assert.strictEqual(Core.upcoming(s, '2026-12-02').free, free + 600000);
  r.account = 'bank'; s.accounts.find(a => a.id === 'seguro').opening = 599999; // no alcanza: no se sugiere
  assert.strictEqual(item().pocket, null);
});
t('notas: agrupa el gasto hormiga, crea los detalles y se puede repetir sin duplicar', () => {
  const s = base(), add = (note, amount, cat) => s.tx.push(tx({ type: 'expense', account: 'cash', amount, group: 'life', cat: cat || 'hormiga', note }));
  add('Tinto', 1500); add('Pintado y cigarrillo', 3000); add('Piña', 4000); add('Parqueadero', 2000); add('algo raro', 900); add('Tinto', 5000, 'salidas');
  Core.saveCategory(s, { id: 'c_f', name: 'Fruta', parent: 'hormiga' });
  const rows = Core.noteSuggestions(s), by = Object.fromEntries(rows.map(r => [r.name, [r.cat, r.count, r.amount]]));
  assert.deepStrictEqual(by, { Fruta: ['c_f', 1, 4000], Cigarrillo: [null, 1, 3000], 'Transporte / apps': ['transporte', 1, 2000], 'Tinto y café': [null, 1, 1500] });
  const total = Core.totals(s).total, r = Core.applySuggestions(s, rows);
  assert.strictEqual(r.created.length, 2); assert.strictEqual(r.before.length, 4);
  assert.strictEqual(Core.totals(s).total, total);
  assert.deepStrictEqual(Core.noteSuggestions(s), []); // lo que no reconoce se queda como estaba
  add('tinto', 1000); assert.strictEqual(Core.noteSuggestions(s)[0].cat, r.created.find(id => Core.catLabel(s, id).includes('Tinto')));
});
t('próximo salario: la fecha escrita mueve el fin del ciclo, y al registrar el salario deja de contar', () => {
  const s = base(); s.settings.payday = 0; s.debts = [];
  s.recurring = [{ id: 'r', name: 'Plan', amount: 50000, day: 23, account: 'bank', active: true, group: 'surv', cat: 'celular', updated: 0 }];
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 900000, cat: 'Salario', date: '2026-12-17' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 50000, group: 'surv', cat: 'celular', recId: 'r', date: '2026-12-20' }));
  const T = '2026-12-25';
  assert.deepStrictEqual([Core.nextPay(s, T).date, Core.nextPay(s, T).planned, Core.cycleOf(s, T).end], ['2027-01-17', false, '2027-01-16']);
  const before = Core.upcoming(s, T);
  s.settings.nextPay = '2027-01-25';
  const u = Core.upcoming(s, T);
  assert.deepStrictEqual([u.cycle.end, u.daysLeft], ['2027-01-24', 31]);
  assert.ok(u.perDay < before.perDay);
  assert.deepStrictEqual(Core.obligations(s, T).map(o => [o.due, o.status]), [['2026-12-23', 'paid'], ['2027-01-23', 'pending']]); // cabe dos veces
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 50000, group: 'surv', cat: 'celular', recId: 'r', date: '2027-01-22' }));
  assert.ok(Core.obligations(s, T).every(o => o.status === 'paid'));
  assert.strictEqual(Core.nextPay(s, '2027-01-26').late, true);
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 900000, cat: 'Salario', date: '2027-01-22' }));
  assert.deepStrictEqual([Core.cycleOf(s, T).end, Core.cycleOf(s, '2027-01-23').end, Core.nextPay(s, '2027-01-23').planned], ['2027-01-21', '2027-02-21', false]);
  s.settings.nextPay = '2029-01-01'; assert.strictEqual(Core.cycleOf(s, '2027-01-23').end, '2027-02-21'); // fecha absurda: se ignora
  assert.strictEqual(Core.sanitize({ settings: { nextPay: '<b>' } }).settings.nextPay, undefined);
  s.settings.payday = 13; assert.strictEqual(Core.nextPay(s, T), null);
});
t('sugerencia de abono: solo al final del ciclo y con plata que de verdad sobra', () => {
  const s = dailyCase(0); s.accounts.forEach(a => { a.opening = 0; });
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 3000000, cat: 'Otro ingreso', date: '2026-12-01' }));
  const says = d => Core.suggestion(s, d, true).includes('Te sobrarían');
  assert.strictEqual(says('2026-12-10'), false);
  assert.strictEqual(says('2026-12-28'), true);
  s.accounts.find(a => a.id === 'seguro').locked = true;
  s.tx.push(tx({ type: 'transfer', account: 'bank', to: 'seguro', amount: 3780000, date: '2026-12-02' })); // apartada: no sobra
  assert.strictEqual(says('2026-12-28'), false);
});
t('el cuadre es opcional: no se recuerda', () => {
  const s = base(); s.setupDate = '2026-01-01';
  assert.ok(!Core.alerts(s, '2026-12-02').some(a => /cuadre/i.test(a.key + a.msg)));
});
t('deuda sin saldo: le falta el dato, no está pagada', () => {
  const s = base(), d = s.debts.find(x => x.id === 'd_tarjeta');
  assert.deepStrictEqual(Core.lacksBalance(s).map(x => x.id), ['d_tarjeta']);
  d.original = d.startBalance = 100; s.tx.push(tx({ type: 'debt', debtId: d.id, account: 'bank', amount: 100 }));
  assert.deepStrictEqual(Core.lacksBalance(s), []);
});
t('lo que más subió: ignora pagos fijos, deudas y categorías fijas', () => {
  const s = base(); s.setupDate = '2026-09-01';
  const g = (cat, amount, date, extra) => s.tx.push(tx(Object.assign({ type: 'expense', account: 'bank', group: 'life', cat, amount, date }, extra)));
  g('otros', 1000, '2026-10-14'); g('salidas', 5000, '2026-11-14'); g('segsoc', 700000, '2026-11-14', { group: 'surv' }); g('hogar', 400000, '2026-11-14', { recId: 'r_gym' });
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', account: 'bank', amount: 300000, date: '2026-11-14' }));
  assert.strictEqual(Core.spending(s, '2026-12-02').rise.name, 'Salidas / ocio');
});
t('la nota sugiere la categoría: aprende, usa nombres y palabras comunes', () => {
  const s = base(), add = (note, cat) => s.tx.push(tx({ type: 'expense', account: 'cash', amount: 1000, group: 'life', cat, note }));
  assert.deepStrictEqual(Core.suggestCats(s, ''), []);
  assert.deepStrictEqual(Core.suggestCats(s, 'zzz'), []);
  assert.strictEqual(Core.suggestCats(s, 'Tanqueada full')[0], 'gasolina');
  assert.strictEqual(Core.suggestCats(s, 'tinto')[0], 'hormiga');
  Core.saveCategory(s, { id: 'c_t', name: 'Tinto', parent: 'hormiga' });
  assert.strictEqual(Core.suggestCats(s, 'Un tinto')[0], 'c_t');
  add('Empanada de la esquina', 'almuerzos'); add('empanadas', 'almuerzos');
  assert.strictEqual(Core.suggestCats(s, 'empanada')[0], 'almuerzos');
  s.categories.find(c => c.id === 'almuerzos').deleted = true;
  assert.ok(!Core.suggestCats(s, 'empanada').includes('almuerzos'));
});
t('íconos: el elegido gana; si no, por nombre o por categoría', () => {
  const s = base();
  Core.saveCategory(s, { id: 'c1', name: 'Mascotas', group: 'life' }); Core.saveCategory(s, { id: 'c2', name: 'Xyz', parent: 'c1' }); Core.saveCategory(s, { id: 'c3', name: 'Xyz', group: 'edu' });
  assert.deepStrictEqual(['mercado', 'c1', 'c2', 'c3', 'no'].map(id => Core.catIcon(s, id)), ['🛒', '🐾', '🐾', '📚', '🧾']);
  Core.saveCategory(s, { id: 'c1', name: 'Mascotas', group: 'life', icon: '🐈' });
  assert.strictEqual(Core.catIcon(s, 'c2'), '🐈');
});
t('impacto de un gasto (alerta inmediata)', () => {
  const s = base(); s.settings.savingsGoal = 0;
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 4000000, cat: 'Salario', date: '2026-11-13' }));
  const imp0 = Core.impactOf(s, tx({ type: 'expense', account: 'bank', amount: 20000, group: 'life', cat: 'hormiga' }), '2026-12-02');
  assert.ok(imp0.savingsAfter < imp0.savingsBefore);
  const big = Core.impactOf(s, tx({ type: 'expense', account: 'bank', amount: 8000000, group: 'life', cat: 'otros' }), '2026-12-02');
  assert.ok(big.alerts.some(a => a.key === 'neg:bank'));
});
t('merge por updated y tombstones', () => {
  const a = base(), b = JSON.parse(JSON.stringify(a));
  const x = tx({ id: 'x1', type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'otros', updated: 100 });
  a.tx.push(x); b.tx.push(Object.assign({}, x, { updated: 200, deleted: true }));
  b.tx.push(tx({ id: 'y1', type: 'income', account: 'bank', amount: 5, updated: 50 }));
  const m = Core.mergeStates(a, b);
  assert.strictEqual(m.tx.find(r => r.id === 'x1').deleted, true);
  assert.ok(m.tx.find(r => r.id === 'y1'));
  assert.strictEqual(m.tx.length, 2);
});
t('export resumen y csv', () => {
  const s = base();
  s.tx.push(tx({ type: 'expense', account: 'cash', amount: 45000, group: 'surv', cat: 'gasolina', note: 'tanque | prueba' }));
  const md = Core.exportSummary(s, '2026-12-02');
  assert.ok(md.includes('Saldo Actual Total') && md.includes('Gasolina') && md.includes('$45.000'));
  assert.ok(Core.exportCSV(s).split('\n').length === 2);
});
t('money', () => { assert.strictEqual(Core.money(4000000), '$4.000.000'); assert.strictEqual(Core.money(-1500), '-$1.500'); });
t('sugerencia', () => { const s = base(); assert.ok(Core.suggestion(s, '2026-12-02').length > 10); });
t('promedio automático de categorías variables', () => {
  const s = base(); s.setupDate = '2026-09-01';
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 200000, group: 'surv', cat: 'gasolina', date: '2026-10-20' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 100000, group: 'surv', cat: 'gasolina', date: '2026-09-20' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 999999, group: 'surv', cat: 'gasolina', date: '2026-08-20' })); // ciclo parcial: se ignora
  const row = Core.cycleSummary(s, '2026-12-02').rows.find(r => r.key === 'surv|gasolina');
  assert.strictEqual(row.auto, true); assert.strictEqual(row.budget, 150000);
  s.categories.find(c => c.id === 'gasolina').useAvg = false;
  assert.strictEqual(Core.cycleSummary(s, '2026-12-02').rows.find(r => r.key === 'surv|gasolina').budget, 160000);
});
t('alerta de saldos de deuda desactualizados', () => {
  const s = base(); s.setupDate = '2026-10-01';
  assert.ok(Core.alerts(s, '2026-12-02').some(a => a.key === 'debtsync'));
  s.debts.forEach(d => d.balAt = '2026-12-01');
  assert.ok(!Core.alerts(s, '2026-12-02').some(a => a.key === 'debtsync'));
});
t('CSV con periodo, separador y deudas/fijos', () => {
  const s = base();
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 5, group: 'life', cat: 'otros', date: '2026-10-01' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 6, group: 'life', cat: 'otros', date: '2026-12-01' }));
  assert.strictEqual(Core.exportCSV(s, { from: '2026-11-13', sep: ';' }).split('\n').length, 2);
  assert.ok(Core.exportCSV(s, { sep: ';' }).split('\n')[0].includes(';'));
  assert.ok(Core.exportDebtsCSV(s, ';').includes('Crédito de estudio'));
  assert.ok(Core.exportFixedCSV(s, ';').includes('Seguro'));
});
t('restaurar un respaldo en un teléfono nuevo conserva los datos', () => {
  const backup = base(); // datos reales, más antiguos que la instalación nueva
  backup.accounts.forEach(a => a.updated = 1000);
  backup.debts.forEach(d => d.updated = 1000);
  backup.settings = Object.assign({}, backup.settings, { savingsGoal: 500000, updated: 1000 });
  const m = Core.mergeStates(Seed.create(), backup);
  assert.strictEqual(m.accounts.find(a => a.id === 'bank').opening, 2000000);
  assert.strictEqual(m.debts.find(d => d.id === 'd_estudio').startBalance, 5000000);
  assert.strictEqual(m.settings.savingsGoal, 500000);
  assert.strictEqual(m.setupDone, true);
});
t('categorías del registro rápido: primero las más usadas', () => {
  const s = base();
  assert.strictEqual(Core.quickCats(s, '2026-12-02')[0].id, 'mercado'); // sin historial: variables primero
  for (let i = 0; i < 3; i++) s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'hormiga' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'surv', cat: 'gasolina' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'salud', date: '2026-01-01' })); // muy viejo
  assert.deepStrictEqual(Core.quickCats(s, '2026-12-02').slice(0, 3).map(c => c.id), ['hormiga', 'gasolina', 'mercado']);
});
t('historial por ciclos', () => {
  const s = base(); s.setupDate = '2026-10-20';
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 1000, cat: 'Salario', date: '2026-11-13' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 300, group: 'surv', cat: 'gasolina', date: '2026-10-25' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 400, group: 'surv', cat: 'gasolina', date: '2026-12-01' }));
  s.tx.push(tx({ type: 'transfer', account: 'bank', to: 'cash', amount: 999, date: '2026-12-01' }));
  const h = Core.history(s, '2026-12-02');
  assert.deepStrictEqual(h.map(c => [c.start, c.income, c.spent, c.current, c.partial]), [['2026-10-13', 0, 300, false, true], ['2026-11-13', 1000, 400, true, false]]);
  assert.deepStrictEqual(h[1].byCat, [{ name: 'Gasolina', amount: 400 }]);
});
t('ritmo de gasto acumulado', () => {
  const s = base();
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 100, group: 'life', cat: 'otros', date: '2026-11-13' }));
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 50, group: 'life', cat: 'otros', date: '2026-11-15' }));
  const p = Core.pace(s, '2026-11-16');
  assert.deepStrictEqual(p.current, [100, 100, 150, 150]);
  assert.strictEqual(p.previous, null);
});
t('aviso de respaldo', () => {
  const s = base(), day = 86400000, now = 100 * day;
  assert.strictEqual(Core.backupDue(s, 0, now), null); // sin movimientos
  for (let i = 0; i < 3; i++) s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'otros' }));
  assert.deepStrictEqual(Core.backupDue(s, 0, now), { days: null });
  assert.strictEqual(Core.backupDue(s, now - 6 * day, now), null);
  assert.deepStrictEqual(Core.backupDue(s, now - 8 * day, now), { days: 8 });
});
t('recordatorios .ics', () => {
  const s = base(); s.recurring.find(r => r.id === 'r_gym').day = 31;
  const ics = Core.exportICS(s, '2026-12-10');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.strictEqual(ics.split('BEGIN:VEVENT').length - 1, s.recurring.filter(r => r.active !== false).length);
  assert.ok(ics.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=5\r\n'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270105'), 'el 5 de diciembre ya pasó');
  assert.ok(ics.includes('BYMONTHDAY=28,29,30,31;BYSETPOS=-1'));
  assert.ok(!ics.includes('pausado'), 'los pausados no');
});
t('importar: montos y fechas', () => {
  const cases = { '1.234.567': 1234567, '1,234,567.50': 1234567.5, '-45.000': -45000, '(45.000)': -45000, '$ 45.000-': -45000, '45000.00': 45000, '1.234,5': 1234.5, '-.50': -0.5, 'abc': null, '': null };
  for (const k of Object.keys(cases)) assert.strictEqual(Core.parseAmount(k), cases[k], k);
  assert.strictEqual(Core.parseDate('03/04/2026'), '2026-04-03');
  assert.strictEqual(Core.parseDate('03/04/2026', 'mdy'), '2026-03-04');
  assert.strictEqual(Core.parseDate('2026/11/30'), '2026-11-30');
  assert.strictEqual(Core.parseDate('20261130'), '2026-11-30');
  assert.strictEqual(Core.parseDate('5 nov 2026'), '2026-11-05');
  assert.strictEqual(Core.parseDate('31/02/2026'), null);
});
t('importar: columnas, repetidos y sugerencias', () => {
  const s = base(); // arranque 2026-11-01
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 45000, group: 'surv', cat: 'gasolina', date: '2026-11-20' }));
  const csv = 'Banco de ejemplo;;;\nFECHA;DESCRIPCIÓN;VALOR;SALDO\n21/11/2026;COMPRA EDS TERPEL 123;-45.000;900.000\n' +
    '22/11/2026;"COMPRA EXITO; CALLE 5";-60.000;840.000\n15/11/2026;PAGO TIGO;-35.000;800.000\n23/11/2026;RETIRO CAJERO;-100.000;600.000\n' +
    '13/11/2026;PAGO DE NOMINA;4.000.000;4.600.000\n20/10/2026;COMPRA VIEJA;-5.000;1\n';
  const rows = Core.parseDelimited(csv), map = Core.guessMapping(rows);
  assert.deepStrictEqual([map.header, map.date, map.desc, map.amount], [1, 0, 1, 2]);
  const c = Core.importCandidates(s, rows, map, 'bank', '2026-12-02');
  const by = d => c.find(x => x.desc.includes(d));
  assert.strictEqual(c.length, 6);
  assert.strictEqual(by('TERPEL').reason, 'ya registrado');
  assert.strictEqual(by('EXITO').what, 'e|surv|mercado');
  assert.strictEqual(by('TIGO').what, 'r|r_celular');
  assert.strictEqual(by('CAJERO').what, 't|cash');
  assert.strictEqual(by('NOMINA').what, 'i|Salario');
  assert.strictEqual(by('VIEJA').include, false);
  const tigo = Core.importTx(s, by('TIGO'));
  assert.deepStrictEqual([tigo.type, tigo.recId, tigo.cat], ['expense', 'r_celular', 'celular']);
  // volver a importar el mismo archivo no duplica, ni siquiera si borraste el movimiento
  s.tx.push(Object.assign(Core.importTx(s, by('EXITO')), { deleted: true }));
  assert.strictEqual(Core.importCandidates(s, rows, map, 'bank', '2026-12-02').find(x => x.desc.includes('EXITO')).include, false);
});
t('importar: columnas de débito y crédito, y categoría aprendida', () => {
  const s = base();
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'salidas', note: 'Compra La Terraza 0001' }));
  const rows = Core.parseDelimited('Fecha,Detalle,Débito,Crédito\n2026-11-20,COMPRA LA TERRAZA 99,"30,000",\n2026-11-21,Abono,,"10,000"\n');
  const map = Core.guessMapping(rows);
  assert.deepStrictEqual([map.amount, map.debit, map.credit], [-1, 2, 3]);
  const c = Core.importCandidates(s, rows, map, 'bank', '2026-12-02');
  assert.deepStrictEqual(c.map(x => [x.value, x.what]), [[-30000, 'e|life|salidas'], [10000, 'i|Otro ingreso']]);
});
t('arranque genérico: sin datos de nadie', () => {
  const s = Seed.create();
  assert.deepStrictEqual(s.accounts.map(a => a.name), ['Bancolombia', 'Nequi', 'Efectivo']);
  assert.strictEqual(s.debts.length + s.recurring.length, 0);
  assert.ok(s.categories.every(c => !c.budget) && s.favorites.every(f => !f.amount));
  assert.strictEqual(s.settings.payday + s.settings.expectedIncome + s.settings.savingsGoal, 0);
});
t('asistente: saldos, bolsillos y las deudas que se quieran', () => {
  const s = Core.applySetup(Seed.create(), { balances: { bank: 1000, nequi: 500, cash: 100 }, pockets: [{ name: 'Viaje', amount: 300 }],
    debts: [{ name: 'Tarjeta', balance: 900, plan: 100, rate: 25 }, { name: 'Amigo', balance: 200 }] }, '2026-12-02');
  const tt = Core.totals(s);
  assert.deepStrictEqual([tt.total, tt.available], [1900, 1600]);
  assert.deepStrictEqual(Core.avalanche(s).map(i => [i.d.name, i.balance]), [['Tarjeta', 900], ['Amigo', 200]]);
  assert.strictEqual(s.setupDate, '2026-12-02');
});
const auto = salaries => { const s = Seed.create(); salaries.forEach(d => s.tx.push(tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1000, date: d }))); return s; };
const cyc = (s, d) => { const c = Core.cycleOf(s, d); return [c.start, c.end]; };
t('ciclo automático: sin salario es el mes calendario', () => {
  assert.deepStrictEqual(cyc(auto([]), '2026-12-02'), ['2026-12-01', '2026-12-31']);
});
t('ciclo automático: arranca el día que se registra el salario', () => {
  const s = auto(['2026-10-14', '2026-11-12']);
  assert.deepStrictEqual(cyc(s, '2026-12-02'), ['2026-11-12', '2026-12-11']);
  assert.deepStrictEqual(cyc(s, '2026-11-11'), ['2026-10-14', '2026-11-11']);
  assert.deepStrictEqual(cyc(s, '2026-10-05'), ['2026-10-01', '2026-10-13']); // antes del primer salario
  assert.deepStrictEqual(cyc(s, '2026-12-20'), ['2026-11-12', '2026-12-20']); // el salario se demora
  assert.deepStrictEqual(cyc(s, '2027-03-05'), ['2027-03-01', '2027-03-31']); // meses sin registrar
});
t('ciclo automático: dos quincenas no parten el ciclo', () => {
  const s = auto(['2026-10-15', '2026-10-30', '2026-11-15', '2026-11-30']);
  assert.deepStrictEqual(Core.salaryAnchors(s), ['2026-10-15', '2026-11-15']);
  assert.strictEqual(Core.cycleSummary(s, '2026-12-02').income, 2000);
});
t('sin ingreso registrado no se alerta por ahorro', () => {
  const s = Core.applySetup(Seed.create(), { balances: { bank: 100000 } }, '2026-12-01');
  assert.ok(!Core.alerts(s, '2026-12-02').some(a => a.key === 'savings'));
  assert.strictEqual(Core.impactOf(s, tx({ type: 'expense', account: 'bank', amount: 10, group: 'life', cat: 'otros' }), '2026-12-02').incomeKnown, false);
  assert.ok(Core.exportSummary(s, '2026-12-02').includes('Ingreso esperado: sin definir'));
});
t('quitar un bolsillo', () => {
  const s = Core.applySetup(Seed.create(), { balances: { bank: 100 }, pockets: [{ name: 'Viaje', amount: 50 }] }, '2026-12-01');
  const p = s.accounts.find(a => a.name === 'Viaje');
  assert.ok(Core.closeAccountBlocker(s, p.id).includes('$50'));
  s.tx.push(tx({ type: 'transfer', account: p.id, to: 'bank', amount: 50 }));
  assert.strictEqual(Core.closeAccountBlocker(s, p.id), '');
  p.deleted = true;
  assert.strictEqual(Core.totals(s).total, 150); // el dinero no se pierde
  assert.strictEqual(Core.accName(s, p.id), 'Viaje');
  assert.ok(Core.closeAccountBlocker(s, 'nequi').includes('favoritos'));
});
t('pago mensual de una deuda', () => {
  const s = Core.applySetup(Seed.create(), { debts: [{ name: 'Moto', balance: 900, plan: 100 }] }, '2026-12-01');
  const d = s.debts[0];
  assert.strictEqual(Core.setDebtPayment(s, d, null, 'bank'), null);
  Core.setDebtPayment(s, d, 10, 'bank'); d.plan = 150; Core.setDebtPayment(s, d, 12, 'nequi');
  assert.deepStrictEqual(s.recurring.map(r => [r.amount, r.day, r.account, r.debtId]), [[150, 12, 'nequi', d.id]]);
});
t('pago ya descontado del saldo: queda pagado sin restar dos veces', () => {
  const s = base();
  const before = Core.totals(s).byAccount.bank, owed = Core.debtInfo(s, s.debts.find(d => d.id === 'd_estudio')).balance;
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', recId: 'r_estudio', account: 'bank', amount: 220000, date: '2026-11-15', inBalance: true }));
  assert.strictEqual(Core.totals(s).byAccount.bank, before);
  assert.strictEqual(Core.debtInfo(s, s.debts.find(d => d.id === 'd_estudio')).balance, owed);
  assert.strictEqual(Core.obligations(s, '2026-12-02').find(o => o.rec.id === 'r_estudio').status, 'paid');
  assert.strictEqual(Core.cycleSummary(s, '2026-12-02').spent, 220000);
  assert.ok(Core.exportCSV(s).includes('ya descontado'));
});
t('asistente: cada bolsillo queda en su cuenta', () => {
  const s = Core.applySetup(Seed.create(), { pockets: [{ name: 'A', amount: 1, parent: 'nequi' }, { name: 'B', amount: 2 }] }, '2026-12-01');
  assert.deepStrictEqual(s.accounts.filter(a => a.kind === 'pocket').map(a => a.parent), ['nequi', 'bank']);
});
t('sin presupuestos activados no hay alertas por categoría', () => {
  const s = base(); delete s.settings.useBudgets;
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 190000, group: 'surv', cat: 'gasolina' }));
  assert.ok(!Core.alerts(s, '2026-12-02').some(a => a.key.startsWith('over:')));
  const md = Core.exportSummary(s, '2026-12-02');
  assert.ok(md.includes('en qué se va') && !md.includes('Presupuesto') && md.includes('Gasolina'));
});
const spendCase = () => {
  const s = base(); s.setupDate = '2026-09-01'; // ciclo actual 13 nov – 12 dic; anterior 13 oct – 12 nov
  const add = (date, amount, cat, group = 'life') => s.tx.push(tx({ type: 'expense', account: 'bank', amount, group, cat, date }));
  add('2026-10-15', 100, 'otros'); add('2026-11-01', 50, 'salud'); add('2026-11-05', 900, 'otros'); // después del día 20
  add('2026-11-14', 300, 'otros'); add('2026-11-20', 200, 'salud'); add('2026-11-21', 20, 'hormiga');
  s.tx.push(tx({ type: 'transfer', account: 'bank', to: 'cash', amount: 999, date: '2026-11-14' })); // no es gasto
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', account: 'bank', amount: 40, date: '2026-11-15' }));
  return s;
};
t('en qué se va: por categoría, frente a los mismos días del ciclo anterior', () => {
  const sp = Core.spending(spendCase(), '2026-12-02'); // día 20 del ciclo → anterior hasta el 1 nov
  assert.deepStrictEqual([sp.current, sp.day, sp.total, sp.prevTotal, sp.partial], [true, 20, 560, 150, false]);
  assert.deepStrictEqual(sp.rows.map(r => [r.name, r.amount, r.prev]), [['Otros', 300, 100], ['Salud', 200, 50], ['Crédito de estudio', 40, 0], ['Gasto hormiga (antojos, tinto…)', 20, 0]]);
  assert.strictEqual(sp.rise.name, 'Otros');
});
t('en qué se va: un ciclo pasado se compara completo; sin anterior no hay comparación', () => {
  const s = spendCase();
  const old = Core.spending(s, '2026-12-02', '2026-10-13');
  assert.deepStrictEqual([old.current, old.total, old.prevTotal, old.rise], [false, 1050, null, null]);
  s.setupDate = '2026-10-14';
  assert.strictEqual(Core.spending(s, '2026-12-02').partial, true);
});
t('lo que viene: libre, por día y saldo después de cada pago', () => {
  const s = base(); // disponible 2.018.000; el seguro (600.000) está apartado en su bolsillo
  const u = Core.upcoming(s, '2026-12-02');
  assert.deepStrictEqual(u.items.map(i => i.rec.id), ['r_estudio', 'r_cuotas', 'r_celular', 'r_gym', 'r_seguro']); // por vencimiento
  assert.strictEqual(u.pending, 1165000);
  assert.strictEqual(u.reserved, 600000);
  assert.strictEqual(u.free, 2018000 - 565000);
  assert.strictEqual(u.daysLeft, 11); // del 2 al 12 de diciembre
  assert.strictEqual(u.perDay, Math.floor(u.free / 11));
  assert.strictEqual(u.items[u.items.length - 1].after, u.free);
  assert.ok(u.items.every(i => i.missing === 0));
});
t('lo que viene: avisa lo que falta en la cuenta de cada pago', () => {
  const s = base();
  s.accounts.find(a => a.id === 'bank').opening = 300000; s.accounts.find(a => a.id === 'seguro').opening = 100000;
  const u = Core.upcoming(s, '2026-12-02');
  const by = id => u.items.find(i => i.rec.id === id);
  assert.strictEqual(by('r_seguro').covered, 100000);
  assert.strictEqual(by('r_seguro').missing, 500000);
  assert.ok(u.free < 0 && u.perDay === 0);
  assert.strictEqual(u.items.filter(i => i.rec.account === 'bank').reduce((a, i) => a + i.missing, 0), 565000 - 300000);
  s.tx.push(tx({ type: 'debt', debtId: 'd_estudio', recId: 'r_estudio', account: 'bank', amount: 220000, date: '2026-11-15' }));
  const after = Core.upcoming(s, '2026-12-02');
  assert.deepStrictEqual(after.paid.map(o => o.rec.id), ['r_estudio']);
  assert.ok(!after.items.some(i => i.rec.id === 'r_estudio'));
});
t('meses para quedar sin deudas', () => {
  const s = base(); // estudio 5.000.000 a 220.000/mes; cuotas 3 × 250.000
  assert.strictEqual(Core.monthsToFree(s), Core.debtInfo(s, s.debts.find(d => d.id === 'd_estudio')).months);
  s.debts.find(d => d.id === 'd_estudio').plan = 0; s.debts.find(d => d.id === 'd_estudio').min = 0;
  assert.strictEqual(Core.monthsToFree(s), Infinity);
  assert.strictEqual(Core.monthsToFree(Seed.create()), null);
});
t('sugerencia en Hoy: no repite las alertas ya listadas; sin meta, el aviso lo dice claro', () => {
  const s = base();
  assert.ok(Core.suggestion(s, '2026-12-02').startsWith('⚠ Prioridad'));
  assert.ok(!Core.suggestion(s, '2026-12-02', true).includes('Prioridad'));
  s.settings.savingsGoal = 0;
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 1000, cat: 'Salario', date: '2026-11-13' }));
  const al = Core.alerts(s, '2026-12-02').find(a => a.key === 'savings');
  assert.ok(al.msg.includes('más que tu ingreso') && !al.msg.includes('meta'));
});
t('el pago fijo de una deuda saldada o inactiva deja de pedirse', () => {
  const s = base(); const d = s.debts.find(x => x.id === 'd_estudio'); d.startBalance = d.original = 100000; d.plan = 100000;
  s.recurring = []; Core.setDebtPayment(s, d, 10, 'bank');
  assert.strictEqual(Core.obligations(s, '2026-12-02').length, 1);
  s.tx.push(tx({ type: 'debt', debtId: d.id, recId: 'r_d_estudio', account: 'bank', amount: 100000, date: '2026-12-02' }));
  assert.strictEqual(Core.obligations(s, '2026-12-02')[0].status, 'paid'); // este mes se ve pagado
  assert.strictEqual(Core.obligations(s, '2027-01-02').length, 0);
  assert.ok(!Core.exportICS(s, '2027-01-02').includes('VEVENT'));
  s.tx = []; d.active = false;
  assert.strictEqual(Core.obligations(s, '2026-12-02').length, 0);
});
t('quitar el día de pago pausa el fijo y no se duplica al volver a ponerlo', () => {
  const s = base(); const d = s.debts.find(x => x.id === 'd_estudio'); d.plan = 100000; s.recurring = [];
  Core.setDebtPayment(s, d, 10, 'bank'); Core.setDebtPayment(s, d, null, 'bank');
  assert.strictEqual(s.recurring[0].active, false);
  s.recurring[0].deleted = true; Core.setDebtPayment(s, d, 12, 'bank');
  assert.strictEqual(s.recurring.length, 1);
  assert.deepStrictEqual([s.recurring[0].day, s.recurring[0].active, s.recurring[0].deleted], [12, true, false]);
});
t('datos de fuera: se descarta lo manipulado y las cifras quedan como números', () => {
  const s = base();
  const bad = { tx: [{ id: 'a"><img>', type: 'expense', amount: 1 }, { id: 'ok1', type: 'expense', account: 'bank', amount: '2500', date: '2026-12-02', note: 'texto "normal" <b>', updated: 5 }, { id: 'f', type: 'expense', amount: 1, date: 'ayer' }, null],
    accounts: [{ id: 'z', name: 'Z', icon: '<img src=x>', updated: 9e12 }], settings: { updated: 9e12, payday: '15', name: 'Ana' } };
  const m = Core.mergeStates(s, bad);
  assert.deepStrictEqual(m.tx.map(x => x.id).filter(id => ['ok1', 'f'].includes(id) || id.includes('<')), ['ok1']);
  const ok = m.tx.find(x => x.id === 'ok1');
  assert.strictEqual(ok.amount, 2500); assert.strictEqual(ok.note, 'texto "normal" <b>'); // las notas se conservan tal cual
  assert.ok(!m.accounts.find(a => a.id === 'z').icon.includes('<')); // la cuenta se conserva, sin la etiqueta
  assert.strictEqual(m.settings.payday, 15);
  // lo legítimo no cambia
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 10, cat: 'Cruce / depósito devuelto' }));
  const same = Core.sanitize(s);
  for (const k of ['accounts', 'categories', 'recurring', 'debts', 'favorites', 'tx']) assert.deepStrictEqual(same[k], s[k], k);
});
t('CSV: un texto que parece fórmula no se ejecuta en Excel; los montos negativos siguen siendo números', () => {
  const s = base();
  s.tx.push(tx({ type: 'expense', account: 'bank', amount: 1, group: 'life', cat: 'otros', note: '=1+1' }));
  s.tx.push(tx({ type: 'adjust', account: 'cash', amount: -500 }));
  const csv = Core.exportCSV(s);
  assert.ok(csv.includes(`"'=1+1"`) && csv.includes('"-500"'));
});
t('un fijo pagado antes del salario queda pagado en el ciclo nuevo', () => {
  const s = base(); s.settings.payday = 0; s.setupDate = '2026-10-01';
  s.recurring = [{ id: 'r', name: 'Arriendo', amount: 100, day: 5, account: 'bank', active: true }];
  const pay = date => tx({ type: 'expense', recId: 'r', account: 'bank', amount: 100, group: 'surv', cat: 'vivienda', date });
  const salary = date => tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1000, date });
  s.tx = [salary('2026-10-30'), pay('2026-11-03'), pay('2026-11-28'), salary('2026-11-30')];
  assert.strictEqual(Core.obligations(s, '2026-12-01')[0].status, 'paid');
  // un único pago atrasado de noviembre no se toma como el de diciembre
  s.tx = [salary('2026-10-30'), pay('2026-11-25'), salary('2026-11-30')];
  assert.notStrictEqual(Core.obligations(s, '2026-12-01')[0].status, 'paid');
  // pagado mucho antes del vencimiento: no cuenta
  s.tx = [salary('2026-10-30'), pay('2026-11-03'), salary('2026-11-30')];
  assert.notStrictEqual(Core.obligations(s, '2026-12-01')[0].status, 'paid');
  // primer mes de uso: no hay vencimiento anterior que cubrir
  s.setupDate = '2026-11-20'; s.tx = [pay('2026-11-28'), salary('2026-11-30')];
  assert.strictEqual(Core.obligations(s, '2026-12-01')[0].status, 'paid');
});
// Salario el 17 de diciembre; un fijo que vence el 15 y otro el 5. La app se usa desde el 3 de diciembre.
function atrasados(txs) {
  const s = base(); s.settings.payday = 0; s.setupDate = '2026-12-03'; s.debts = [];
  const rec = (id, day, amount) => ({ id, name: id, amount, day, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: '2026-12-03', updated: 0 });
  s.recurring = [rec('quince', 15, 300000), rec('cinco', 5, 50000)];
  s.tx = [tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 2000000, date: '2026-12-17' })].concat(txs || []);
  return s;
}
const paga = (recId, date, o) => tx(Object.assign({ type: 'expense', account: 'bank', amount: 1000, group: 'surv', cat: 'vivienda', recId, date }, o));
const estados = (s, today, id) => Core.obligations(s, today).filter(o => o.rec.id === id).map(o => o.month + ' ' + o.status);
t('fijo pagado tarde, ya en el ciclo nuevo: cubre el mes atrasado y el siguiente se sigue pidiendo', () => {
  const s = atrasados([paga('quince', '2026-12-17')]);
  assert.deepStrictEqual(estados(s, '2027-01-02', 'quince'), ['2026-12 paid', '2027-01 pending']);
  assert.ok(Core.upcoming(s, '2027-01-02').items.some(i => i.rec.id === 'quince' && i.due === '2027-01-15'));
  s.tx.push(paga('quince', '2027-01-14'));
  assert.deepStrictEqual(estados(s, '2027-01-16', 'quince'), ['2026-12 paid', '2027-01 paid']);
});
t('lo vencido no desaparece al empezar otro ciclo: se resta de lo libre hasta pagarlo o marcarlo', () => {
  const s = atrasados(), T = '2026-12-18';
  assert.deepStrictEqual(estados(s, T, 'quince'), ['2026-12 overdue', '2027-01 pending']);
  const al = Core.alerts(s, T).filter(a => a.key.startsWith('due:quince'));
  assert.deepStrictEqual(al.map(a => a.key), ['due:quince@2026-12']);
  const r = s.recurring[0], free = Core.upcoming(s, T).free;
  Core.skipMonth(r, '2026-12');
  assert.deepStrictEqual(estados(s, T, 'quince'), ['2027-01 pending']);
  assert.strictEqual(Core.upcoming(s, T).free, free + 300000);
  Core.skipMonth(r, '2026-12', false); assert.deepStrictEqual(r.skip, []);
  assert.deepStrictEqual(estados(s, '2027-03-01', 'quince').slice(0, 1), ['2027-01 overdue']); // más de 60 días: ya no se insiste
});
t('un fijo nuevo o reactivado no cobra meses de antes de existir', () => {
  const s = atrasados(); s.recurring[0].since = '2026-12-20';
  assert.deepStrictEqual(estados(s, '2026-12-21', 'quince'), ['2027-01 pending']);
  delete s.recurring[0].since; // sin fecha conocida tampoco se arrastra nada
  assert.deepStrictEqual(estados(s, '2026-12-21', 'quince'), ['2027-01 pending']);
  s.recurring[0].id = new Date(2026, 11, 4).getTime().toString(36) + 'abcde'; // creado antes de vencer
  assert.deepStrictEqual(estados(s, '2026-12-21', s.recurring[0].id), ['2026-12 overdue', '2027-01 pending']);
  const d = { id: 'd_x', name: 'X', kind: 'saldo', plan: 10, startBalance: 100, original: 100 }; s.debts.push(d);
  const r = Core.setDebtPayment(s, d, 5, 'bank'); assert.strictEqual(r.since, Core.todayStr());
  r.since = '2026-01-01'; Core.setDebtPayment(s, d, 6, 'bank'); assert.strictEqual(r.since, '2026-01-01');
  r.active = false; Core.setDebtPayment(s, d, 6, 'bank'); assert.strictEqual(r.since, Core.todayStr());
});
t('el mes elegido a mano manda sobre la fecha', () => {
  const p = paga('cinco', '2026-12-18'), s = atrasados([p]), r = s.recurring[1], T = '2027-01-02';
  assert.deepStrictEqual(Core.monthChoices(s, r, p), { sel: '2026-12', options: ['2026-11', '2026-12', '2027-01'].map(month => ({ month, paid: false })) });
  assert.deepStrictEqual(estados(s, T, 'cinco'), ['2026-12 paid', '2027-01 soon']);
  p.month = '2027-01';
  assert.deepStrictEqual(estados(s, T, 'cinco'), ['2026-12 overdue', '2027-01 paid']);
  const c = Core.monthChoices(s, r, { date: T }); // uno nuevo propone el que falta
  assert.deepStrictEqual([c.sel, c.options.find(o => o.month === '2027-01').paid], ['2026-12', true]);
  r.day = 10; assert.strictEqual(estados(s, T, 'cinco').pop(), '2027-01 paid'); // cambiar el día no pierde el pago
  p.deleted = true; assert.ok(!estados(s, T, 'cinco').some(x => x.endsWith('paid')));
});
t('mes y meses quitados: un dato dañado se descarta sin perder el registro', () => {
  const s = Core.sanitize({ tx: [{ id: 'a', month: '2026-13' }, { id: 'b', month: '2026-12' }], recurring: [{ id: 'r', skip: ['2026-12', '<b>', 4], since: 'x' }, { id: 'q', skip: 'no' }] });
  assert.deepStrictEqual(s.tx, [{ id: 'a' }, { id: 'b', month: '2026-12' }]);
  assert.deepStrictEqual(s.recurring, [{ id: 'r', skip: ['2026-12'] }, { id: 'q', skip: [] }]);
});
t('importar extracto: un fijo queda con el mes de su vencimiento', () => {
  const s = atrasados([paga('quince', '2026-12-17')]);
  const rows = Core.parseDelimited('FECHA;DESCRIPCION;VALOR\n14/01/2027;PSE;-300.000\n'), c = Core.importCandidates(s, rows, Core.guessMapping(rows), 'bank', '2027-01-16')[0];
  assert.strictEqual(c.what, 'r|quince');
  assert.strictEqual(Core.importTx(s, c).month, '2027-01');
  assert.strictEqual(Core.importTx(s, Object.assign({}, c, { what: 'r|cinco' })).month, undefined);
});
t('a este ritmo: hasta qué día alcanza lo libre, sin contar lo apartado', () => {
  const s = dailyCase(0), T = '2026-12-10', bank = s.accounts.find(a => a.id === 'bank'), daily = Core.projection(s, T).daily;
  bank.opening = 0; s.accounts.find(a => a.id === 'cash').opening = 0;
  const long = Core.runway(s, T);
  assert.deepStrictEqual([long.short, long.until, long.left > 0], [false, '2026-12-31', true]);
  assert.ok(!Core.alerts(s, T).some(a => a.key === 'runway'));
  const leave = days => { bank.opening = 0; bank.opening = Math.round(daily * days) - Core.totals(s).available; };
  leave(5.5);
  assert.deepStrictEqual([Core.runway(s, T).short, Core.runway(s, T).until], [true, '2026-12-14']); // hoy + 4
  const a = Core.alerts(s, T).find(x => x.key === 'runway');
  assert.ok(a.level === 'warn' && a.msg.includes('hasta el lun 14 dic') && a.msg.includes('jue 31 dic'), a.msg);
  leave(.5); assert.ok(Core.alerts(s, T).find(x => x.key === 'runway').msg.includes('se acaba hoy'));
  assert.strictEqual(Core.alerts(s, T).find(x => x.key === 'runway').level, 'danger');
  leave(-1); assert.strictEqual(Core.runway(s, T), null); // ya no hay nada libre: lo dicen otros avisos
  leave(5.5); assert.ok(Core.exportAll(s, T).includes('alcanza hasta el 2026-12-14'));
});
// Un seguro anual que vence el 10 de junio de 2027 y una matrícula cada 6 meses desde el 20 de marzo.
function anuales() {
  const s = atrasados(); s.recurring = [
    { id: 'seg', name: 'Seguro anual', amount: 400000, every: 12, from: '2027-06', day: 10, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: '2026-12-20', updated: 0 },
    { id: 'mat', name: 'Matrícula', amount: 90000, every: 6, from: '2027-03', day: 20, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: '2026-12-20', updated: 0 }];
  return s;
}
t('pago anual: solo se pide en su mes y al pagarlo pasa al año siguiente', () => {
  const s = anuales(), [seg, mat] = s.recurring, next = (r, d) => Core.nextDue(s, r, d).due;
  assert.deepStrictEqual(Core.obligations(s, '2027-01-02'), []);
  assert.deepStrictEqual([next(seg, '2027-01-02'), next(mat, '2027-01-02')], ['2027-06-10', '2027-03-20']);
  assert.deepStrictEqual(Core.obligations(s, '2027-06-05').map(o => [o.rec.id, o.due]), [['seg', '2027-06-10']]);
  s.tx.push(paga('seg', '2027-04-20')); // con 51 días de anticipación, sin decir de qué mes es
  assert.strictEqual(next(seg, '2027-04-21'), '2028-06-10');
  assert.ok(!Core.obligations(s, '2027-06-05').some(o => o.status !== 'paid'));
  Core.skipMonth(mat, '2027-03'); assert.strictEqual(next(mat, '2027-01-02'), '2027-09-20');
  assert.deepStrictEqual([Core.everyLabel(seg), Core.everyLabel(mat), Core.everyLabel({})], ['cada año', 'cada 6 meses', 'cada mes']);
});
t('pago anual vencido: se sigue pidiendo y se puede elegir de qué vencimiento es', () => {
  const s = anuales(), seg = s.recurring[0];
  s.tx.push(tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1, date: '2027-06-15' }));
  assert.deepStrictEqual(Core.obligations(s, '2027-06-20').filter(o => o.rec.id === 'seg').map(o => o.status), ['overdue']);
  const c = Core.monthChoices(s, seg, { date: '2027-06-20' });
  assert.deepStrictEqual([c.sel, c.options.map(o => o.month)], ['2027-06', ['2027-06', '2028-06']]);
  const p = paga('seg', '2027-06-20', { month: '2027-06' }); s.tx.push(p);
  assert.strictEqual(Core.monthChoices(s, seg, p).sel, '2027-06');
  assert.strictEqual(Core.monthChoices(s, seg, { date: '2027-06-21' }).sel, '2028-06');
});
t('pagos no mensuales: cuánto guardar al mes, y su alcancía se renueva sola', () => {
  const s = anuales(), T = '2027-01-02', seg = s.recurring[0], row = d => Core.spaced(s, d).find(x => x.rec.id === 'seg');
  assert.deepStrictEqual(Core.spaced(s, T).map(x => x.rec.id), ['mat', 'seg']);
  assert.deepStrictEqual([row(T).daysTo, row(T).months, row(T).perMonth, row(T).pocket], [159, 5, 80000, null]);
  const acc = Core.pocketForRec(s, seg);
  assert.deepStrictEqual([seg.account, acc.parent, acc.locked], [acc.id, 'bank', true]);
  s.tx.push(Core.saveTx(s, acc, 300000, T));
  assert.deepStrictEqual([row(T).saved, row(T).left, row(T).perMonth], [300000, 100000, 20000]);
  const g = Core.goalInfo(s, acc, T); assert.deepStrictEqual([g.goal, g.left, g.by], [400000, 100000, '2027-06-10']);
  s.tx.push(Core.saveTx(s, acc, 100000, T)); assert.strictEqual(Core.goalInfo(s, acc, T).done, true);
  const free = Core.upcoming(s, '2027-06-05'); assert.deepStrictEqual([free.pending, free.reserved], [400000, 400000]); // ya apartado: no quita de lo libre
  s.tx.push(paga('seg', '2027-06-08', { month: '2027-06', amount: 400000, account: acc.id }));
  const n = Core.goalInfo(s, acc, '2027-06-09'); assert.deepStrictEqual([n.balance, n.left, n.by], [0, 400000, '2028-06-10']);
});
t('pagos no mensuales: aviso 30 días antes, calendario y exportación', () => {
  const s = anuales(), far = d => Core.alerts(s, d).filter(a => a.key.startsWith('far:'));
  s.tx.push(tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1, date: '2027-04-17' }));
  assert.strictEqual(far('2027-05-10').length, 0);
  assert.ok(far('2027-05-12')[0].msg.includes('Seguro anual vence el jue 10 jun: te faltan $400.000'));
  s.tx.push(tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1, date: '2027-05-17' })); // ya cae en el ciclo: sale en lo que viene, no dos veces
  assert.deepStrictEqual([far('2027-05-20').length, Core.obligations(s, '2027-05-20').some(o => o.rec.id === 'seg')], [0, true]);
});
t('pagos no mensuales: calendario, CSV, archivo para Claude y datos dañados', () => {
  const s = anuales(), ics = Core.exportICS(s, '2027-01-02');
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270610') && ics.includes('RRULE:FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=10\r\n') && ics.includes('INTERVAL=6;BYMONTHDAY=20'));
  assert.strictEqual(ics.split('TRIGGER:-P15D').length - 1, 2);
  assert.ok(Core.exportFixedCSV(s).includes('"12","2027-06-10"'));
  assert.ok(Core.exportAll(s, '2027-01-02').includes('| Seguro anual | cada año | 2027-06-10 | $400.000 | $0 | $400.000 | $80.000 |'));
  const bad = Core.sanitize({ recurring: [{ id: 'x', every: '12', from: '<b>', day: 3 }] }).recurring[0];
  assert.deepStrictEqual(bad, { id: 'x', every: 12, day: 3 });
  s.recurring = [Object.assign(bad, { active: true, account: 'bank', amount: 5, name: 'x' })];
  assert.deepStrictEqual([Core.obligations(s, '2027-01-02'), Core.spaced(s, '2027-01-02')], [[], []]); // sin mes válido no se cobra cada mes
});
// Sin ingreso fijo: $1.000.000 en el banco, arriendo de 200.000 el día 5 y gasto de 10.000 diarios.
function sinFijo(until) {
  const s = base(); s.settings.payday = 0; s.settings.savingsGoal = 0; s.settings.expectedIncome = 0; s.settings.until = until; s.setupDate = '2027-01-07'; s.debts = [];
  s.accounts.forEach(a => { a.opening = a.id === 'bank' ? 1100000 : 0; });
  s.recurring = [{ id: 'arr', name: 'Arriendo', amount: 200000, day: 5, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: '2027-01-07', updated: 0 }];
  s.tx = Array.from({ length: 10 }, (_, i) => tx({ type: 'expense', account: 'bank', amount: 10000, group: 'life', cat: 'otros', date: Core.addDays('2027-01-07', i) }));
  return s;
}
t('sin ingreso fijo: el plan resta todos los pagos hasta la fecha elegida', () => {
  const s = sinFijo('2027-03-31'), T = '2027-01-16', u = Core.upcoming(s, T);
  assert.deepStrictEqual(u.items.map(i => i.due), ['2027-02-05', '2027-03-05']);
  assert.deepStrictEqual([u.end, u.daysLeft, u.free, u.perDay], ['2027-03-31', 75, 600000, 8000]);
  s.tx.push(tx({ type: 'income', cat: 'Otro ingreso', account: 'bank', amount: 75000, date: T }));
  assert.strictEqual(Core.upcoming(s, T).perDay, 9000); // cualquier ingreso mejora la cuenta
  assert.strictEqual(Core.obligations(s, T).length, 0, 'el ciclo no cambia');
  s.settings.until = '2027-01-15'; // ya pasó: se vuelve al ciclo
  assert.deepStrictEqual([Core.planUntil(s, T), Core.upcoming(s, T).end], [null, Core.cycleOf(s, T).end]);
  assert.strictEqual(Core.sanitize({ settings: { until: 'x' } }).settings.until, undefined);
});
t('sin ingreso fijo: hasta qué día dura la plata pagando los fijos cuando vencen', () => {
  const s = sinFijo('2027-03-31'), T = '2027-01-16', rw = Core.runway(s, T);
  // 1.000.000 − 2 × 200.000 = 600.000 a 10.000 diarios: 60 días contando hoy
  assert.deepStrictEqual([rw.daily, rw.last, rw.short, rw.days], [10000, '2027-03-16', true, 60]);
  const a = Core.alerts(s, T).find(x => x.key === 'runway');
  assert.ok(a.level === 'warn' && a.msg.includes('te dura hasta el mar 16 mar') && a.msg.includes('máximo $8.000'), a.msg);
  s.accounts.find(x => x.id === 'bank').opening = 300000; // ni para los fijos
  const b = Core.alerts(s, T).find(x => x.key === 'runway'); assert.ok(b.msg.includes('te faltan $200.000 para tus pagos fijos'), b.msg);
  s.accounts.find(x => x.id === 'bank').opening = 5000000;
  assert.strictEqual(Core.runway(s, T).short, false); assert.ok(!Core.alerts(s, T).some(x => x.key === 'runway' || x.key === 'savings'));
  assert.ok(!Core.suggestion(s, T, true).includes('abonar'));
  assert.ok(Core.exportAll(s, T).includes('## Plan sin ingreso fijo'));
});
t('sin ingreso fijo: el ritmo no se reinicia al cambiar de mes', () => {
  const s = sinFijo('2027-03-31');
  assert.strictEqual(Core.projection(s, '2027-02-01').daily, 100000 / 26); // del 7 de enero al 1 de febrero
  s.settings.until = null; assert.strictEqual(Core.projection(s, '2027-02-01').elapsed, 1);
});
t('apartar al recibir plata: fijos con bolsillo, pagos anuales y metas, sin pasar de lo que hay', () => {
  const s = sinFijo(), T = '2027-01-16', pocket = (id, o) => s.accounts.push(Object.assign({ id, name: id, kind: 'pocket', icon: '👝', parent: 'bank', locked: true, opening: 0, goal: 0 }, o));
  s.tx.push(tx({ type: 'income', cat: 'Salario', account: 'bank', amount: 1000000, date: T }));
  pocket('renta', { goal: 200000 }); s.recurring[0].account = 'renta';
  pocket('viaje', { goal: 300000, goalDate: '2027-04-20' }); pocket('luego', { goal: 50000 });
  s.recurring.push({ id: 'seg', name: 'Seguro', amount: 400000, every: 12, from: '2027-06', day: 10, account: 'bank', active: true, group: 'surv', cat: 'vivienda', since: '2027-01-07', updated: 0 });
  const by = (rows, k) => rows.find(r => r.key === k), rows = Core.asideList(s, T, 'bank');
  assert.deepStrictEqual(['renta', 'seg', 'viaje', 'luego'].map(k => [k, by(rows, k).kind, by(rows, k).amount]), [['renta', 'fixed', 200000], ['seg', 'far', 100000], ['viaje', 'goal', 100000], ['luego', 'goal', 0]]);
  const i = Core.asideImpact(s, rows, 'bank', T);
  assert.deepStrictEqual([i.total, i.enough, i.free, s.tx.length, s.accounts.filter(a => a.name === 'Seguro').length], [400000, true, Core.upcoming(s, T).free - 200000, 11, 0], 'calcular no guarda nada');
  const before = Core.totals(s).total, made = Core.applyAside(s, rows, 'bank', T);
  assert.deepStrictEqual([made.length, Core.totals(s).total], [3, before]);
  assert.strictEqual(Core.spaced(s, T)[0].saved, 100000); // el anual estrenó su bolsillo
  assert.ok(!Core.asideList(s, T, 'bank').some(r => r.key === 'renta'), 'lo ya apartado no se vuelve a proponer');
  assert.ok(!Core.asideList(s, T, 'viaje').some(r => r.pocket === 'viaje'));
  const poor = sinFijo(); poor.accounts.find(a => a.id === 'bank').opening = 150000; poor.recurring = [Object.assign({}, s.recurring[1], { account: 'bank' })];
  assert.strictEqual(Core.asideList(poor, T, 'bank')[0].amount, 50000, 'no propone más de lo libre');
});
t('apartar sin ingreso fijo: la parte que toca hasta la fecha elegida', () => {
  const s = sinFijo('2027-03-31'), T = '2027-01-16', seg = { id: 'seg', name: 'Seguro', amount: 300000, every: 12, from: '2027-06', day: 15, account: 'bank', active: true, since: '2027-01-07', updated: 0 };
  s.recurring = [seg]; assert.strictEqual(Core.asideList(s, T, 'bank')[0].amount, 150000); // 75 de 150 días
  seg.from = '2027-03'; assert.strictEqual(Core.asideList(s, T, 'bank')[0].amount, 300000); // vence antes: completo
});
t('comprobantes de un respaldo: solo imágenes en base64 con identificador propio', () => {
  assert.strictEqual(Core.receiptData('rc_abc1', 'data:image/jpeg;base64,QUJD'), 'QUJD');
  assert.strictEqual(Core.receiptData('rc_abc1', 'data:application/octet-stream;base64,QUI='), 'QUI=');
  for (const [id, url] of [['x', 'data:image/jpeg;base64,QUJD'], ['rc_a', 'data:text/html;base64,QUJD'], ['rc_a', 'https://ejemplo.com/a.jpg'], ['rc_a', 7]])
    assert.strictEqual(Core.receiptData(id, url), null);
});
t('centavos: se muestran solo cuando los hay y las sumas no dejan restos', () => {
  assert.strictEqual(Core.money(12500), '$12.500');
  assert.strictEqual(Core.money(12500.5), '$12.500,50');
  assert.strictEqual(Core.money(-0.05), '-$0,05');
  assert.strictEqual(Core.money(0.1 + 0.2 - 0.3), '$0');
  const s = base(); s.accounts.find(a => a.id === 'bank').opening = 0.1;
  s.tx.push(tx({ type: 'income', account: 'bank', amount: 0.2, cat: 'Otro ingreso' }), tx({ type: 'expense', account: 'bank', amount: 0.3, group: 'life', cat: 'otros' }));
  assert.strictEqual(Core.balances(s).bank, 0);
  assert.strictEqual(Core.closeAccountBlocker(Object.assign({}, s, { recurring: [], favorites: [] }), 'bank'), '');
});
t('CSV para Excel en español: los decimales van con coma', () => {
  const s = base(); s.tx = [tx({ type: 'expense', account: 'bank', amount: 1234.5, group: 'life', cat: 'otros' })];
  assert.ok(Core.exportCSV(s, { sep: ';' }).includes('"1234,5"'));
  assert.ok(Core.exportCSV(s).includes('"1234.5"'));
});
const conDeudas = debts => { const s = Seed.create(); s.setupDone = true; s.debts = debts.map(d => Object.assign({ updated: 1, kind: 'saldo' }, d)); return s; };
t('simulador: solo las deudas con datos completos; las demás dicen qué les falta', () => {
  const s = conDeudas([
    { id: 'a', name: 'Completa', startBalance: 1000000, rate: 20, plan: 100000 },
    { id: 'b', name: 'Sin tasa', startBalance: 500000, plan: 50000 },
    { id: 'c', name: 'Cuotas', kind: 'cuotas', startBalance: 300000, cuota: 100000 },
    { id: 'd', name: 'Sin pago', startBalance: 500000, rate: 0 },
    { id: 'e', name: 'Pagada', original: 100, startBalance: 0 },
    { id: 'f', name: 'Inactiva', startBalance: 100, rate: 1, plan: 1, active: false }
  ]);
  const r = Core.simulable(s);
  assert.deepStrictEqual(r.ready.map(i => i.d.id), ['a', 'c']);
  assert.deepStrictEqual(r.missing.map(m => [m.d.id, m.need]), [['b', ['tasa EA']], ['d', ['pago al mes']]]);
  assert.strictEqual(Core.simulate(s, 'b', 1000, 0), null);
});
t('simulador: un abono acorta el plazo y ahorra intereses', () => {
  const s = conDeudas([{ id: 'a', name: 'A', startBalance: 5000000, rate: 20, plan: 300000 }]);
  const nada = Core.simulate(s, 'a', 0, 0), con = Core.simulate(s, 'a', 100000, 1000000);
  assert.strictEqual(nada.base.months, Core.payoffMonths(5000000, 300000, 20));
  assert.strictEqual(nada.savedMonths, 0); assert.strictEqual(nada.savedInterest, 0);
  assert.strictEqual(con.after.months, Core.payoffMonths(4000000, 400000, 20));
  assert.strictEqual(con.savedMonths, nada.base.months - con.after.months);
  assert.ok(con.savedInterest > 0 && con.after.interest < con.base.interest);
  // abono único mayor que la deuda: queda libre y se dice cuánto sobra
  const todo = Core.simulate(s, 'a', 0, 5000100);
  assert.deepStrictEqual([todo.after.months, todo.excess], [0, 100]);
  // pago que no cubre el interés: sin extra no se termina; con extra sí
  s.debts[0].plan = 1000;
  const corto = Core.simulate(s, 'a', 500000, 0);
  assert.strictEqual(corto.base.months, Infinity); assert.ok(isFinite(corto.after.months)); assert.strictEqual(corto.savedMonths, null);
});
t('simulador: cuotas fijas proyectan meses, sin ahorro de intereses', () => {
  const s = conDeudas([{ id: 'c', name: 'C', kind: 'cuotas', startBalance: 1200000, cuota: 100000, rate: 25 }]);
  const r = Core.simulate(s, 'c', 100000, 200000);
  assert.deepStrictEqual([r.cuotas, r.base.months, r.after.months, r.savedMonths, r.savedInterest], [true, 12, 5, 7, null]);
});
t('importar: lo anotado sin centavos no se duplica con un extracto que sí los trae', () => {
  const s = base(); s.setupDate = '2026-11-01';
  s.tx = [tx({ type: 'expense', account: 'bank', amount: 12500, group: 'life', cat: 'otros', date: '2026-12-01' })];
  const map = { header: -1, date: 0, desc: 1, amount: 2, debit: -1, credit: -1, order: 'dmy', invert: false };
  const r = Core.importCandidates(s, [['01/12/2026', 'Compra', '-12.500,40'], ['02/12/2026', 'Otra', '-3.000,75']], map, 'bank', '2026-12-04');
  assert.deepStrictEqual(r.map(c => [c.amount, c.include]), [[12500.4, false], [3000.75, true]]);
});
// ---------- detalles dentro de una categoría ----------
function conDetalles() {
  const s = base();
  Core.saveCategory(s, { id: 'c_tinto', parent: 'hormiga', name: 'Tinto' });
  Core.saveCategory(s, { id: 'c_fruta', parent: 'hormiga', name: 'Fruta' });
  return s;
}
const gasto = (cat, amount, extra) => tx(Object.assign({ type: 'expense', account: 'cash', group: 'life', cat, amount }, extra));
const cat = (s, id) => s.categories.find(c => c.id === id);

t('detalles: toman el grupo del padre, son de un solo nivel y lo siguen si cambia de grupo', () => {
  const s = conDetalles();
  assert.strictEqual(cat(s, 'c_tinto').group, 'life');
  assert.deepStrictEqual(Core.details(s, 'hormiga').map(c => c.id), ['c_tinto', 'c_fruta']);
  assert.strictEqual(Core.saveCategory(s, { id: 'c_x', parent: 'c_tinto', name: 'X', group: 'life' }).parent, undefined, 'no hay detalle de un detalle');
  assert.strictEqual(Core.saveCategory(s, Object.assign({}, cat(s, 'hormiga'), { parent: 'salud' })).parent, undefined, 'una categoría con detalles no puede volverse detalle');
  Core.saveCategory(s, Object.assign({}, cat(s, 'hormiga'), { group: 'surv' }));
  assert.deepStrictEqual([cat(s, 'c_tinto').group, cat(s, 'c_fruta').group], ['surv', 'surv']);
  assert.deepStrictEqual(Core.catTree(s, 'surv').filter(x => x.parent).map(x => x.c.id), ['c_tinto', 'c_fruta']);
});
t('detalles: el nombre muestra la categoría y el detalle; sin padre, queda suelto', () => {
  const s = conDetalles();
  assert.strictEqual(Core.catName(s, gasto('c_tinto', 1)), 'Gasto hormiga › Tinto');
  assert.strictEqual(Core.catName(s, gasto('hormiga', 1)), 'Gasto hormiga (antojos, tinto…)');
  cat(s, 'hormiga').deleted = true;
  assert.strictEqual(Core.catName(s, gasto('c_tinto', 1)), 'Tinto');
  assert.strictEqual(Core.rootCat(s, 'c_tinto').id, 'c_tinto');
});
t('detalles: el total sigue en la categoría y se reparte, con lo viejo como "Sin detalle"', () => {
  const s = conDetalles();
  s.tx.push(gasto('hormiga', 5000), gasto('c_tinto', 1500), gasto('c_tinto', 1500.5), gasto('c_fruta', 4000), gasto('salud', 100));
  const sp = Core.spending(s, '2026-12-02');
  const h = sp.rows.find(r => r.key === 'life|hormiga');
  assert.deepStrictEqual([h.name, h.amount, h.count], ['Gasto hormiga (antojos, tinto…)', 12000.5, 4]);
  assert.deepStrictEqual(h.subs.map(x => [x.name, x.amount, x.count]), [['Fruta', 4000, 1], ['Tinto', 3000.5, 2], ['Sin detalle', 5000, 1]]);
  assert.deepStrictEqual(sp.rows.find(r => r.key === 'life|salud').subs, []);
  assert.strictEqual(sp.rows.length, 2);
  const rows = Core.cycleSummary(s, '2026-12-02').rows;
  assert.strictEqual(rows.find(r => r.key === 'life|hormiga').spent, 12000.5);
  assert.ok(!rows.some(r => r.key === 'life|c_tinto'));
  assert.ok(Core.history(s, '2026-12-02').pop().byCat.some(c => c.name === 'Gasto hormiga (antojos, tinto…)' && c.amount === 12000.5));
});
t('detalles: un detalle borrado conserva su historial dentro de la categoría', () => {
  const s = conDetalles();
  s.tx.push(gasto('c_tinto', 1500));
  cat(s, 'c_tinto').deleted = true;
  const h = Core.spending(s, '2026-12-02').rows[0];
  assert.deepStrictEqual([h.key, h.subs[0].name], ['life|hormiga', 'Tinto']);
});
t('categoría movida de grupo: sus gastos anteriores la siguen', () => {
  const s = base();
  s.tx.push(gasto('salud', 700));
  cat(s, 'salud').group = 'surv';
  assert.deepStrictEqual(Core.spending(s, '2026-12-02').rows.map(r => r.key), ['surv|salud']);
  assert.ok(!Core.cycleSummary(s, '2026-12-02').rows.some(r => r.name === '(categoría eliminada)'));
});
t('registro rápido: no ofrece los detalles y cuenta su uso en la categoría', () => {
  const s = conDetalles();
  for (let i = 0; i < 3; i++) s.tx.push(gasto('c_tinto', 1));
  const ids = Core.quickCats(s, '2026-12-02').map(c => c.id);
  assert.strictEqual(ids[0], 'hormiga');
  assert.ok(!ids.includes('c_tinto'));
});
t('consejo de gasto hormiga: solo cuenta esa categoría y dice en qué detalle se va más', () => {
  const s = conDetalles();
  s.recurring = []; s.debts = [];
  s.tx.push(gasto('c_tinto', 2000), gasto('c_tinto', 2000), gasto('c_fruta', 3000), gasto('transporte', 8000), gasto('mercado', 9000));
  const msg = Core.suggestion(s, '2026-12-02', true);
  assert.ok(msg.includes('$7.000 en 3 compras (lo que más: Tinto $4.000)'), msg);
  s.tx.splice(0, 3);
  assert.ok(!Core.suggestion(s, '2026-12-02', true).includes('hormiga'), 'transporte y mercado no son gasto hormiga');
});
t('reclasificar varios gastos y poder deshacer', () => {
  const s = conDetalles();
  const a = gasto('hormiga', 1500, { updated: 1 }), b = gasto('hormiga', 20000, { updated: 1 }), c = tx({ type: 'income', account: 'bank', amount: 5, cat: 'Salario' });
  s.tx.push(a, b, c);
  const before = Core.reclassify(s, [a.id, c.id], 'c_tinto');
  assert.deepStrictEqual(before, [{ id: a.id, cat: 'hormiga', group: 'life' }]);
  assert.deepStrictEqual([a.cat, a.group, b.cat, c.cat], ['c_tinto', 'life', 'hormiga', 'Salario']);
  assert.ok(a.updated > 1, 'la fecha de cambio sube para que la sincronización lo respete');
  Core.reclassify(s, [b.id], 'mercado');
  assert.deepStrictEqual([b.cat, b.group], ['mercado', 'surv']);
  assert.deepStrictEqual(Core.reclassify(s, [a.id], 'no_existe'), []);
});
t('detalles: viajan en la sincronización y salen en las exportaciones', () => {
  const s = conDetalles();
  const merged = Core.mergeStates(base(), JSON.parse(JSON.stringify(s)));
  assert.strictEqual(merged.categories.find(c => c.id === 'c_tinto').parent, 'hormiga');
  s.tx.push(gasto('c_tinto', 1500));
  assert.ok(Core.exportCSV(s).includes('"Gasto hormiga › Tinto"'));
  const md = Core.exportSummary(s, '2026-12-02');
  assert.ok(md.includes('## Detalle dentro de las categorías') && md.includes('| Gasto hormiga (antojos, tinto…) | Tinto | $1.500 | 1 |'), md);
});

const conMeta = o => {
  const s = base(); s.recurring = []; s.debts = []; s.tx = [];
  s.accounts.push(Object.assign({ id: 'meta', name: 'Viaje', kind: 'pocket', parent: 'bank', locked: true, opening: 100000, goal: 400000, updated: 1 }, o));
  return s;
};
t('alcancía: cuánto falta y cuánto guardar por semana', () => {
  const info = (o, today = '2026-12-02') => { const s = conMeta(o); return Core.goalInfo(s, s.accounts.find(a => a.id === 'meta'), today); };
  const g = info({ goalDate: '2027-01-13' }); // 42 días = 6 semanas
  assert.deepStrictEqual([g.balance, g.left, g.pct, g.days, g.weeks, g.perWeek, g.done, g.late], [100000, 300000, 0.25, 42, 6, 50000, false, false]);
  const r = info({ goalDate: '2026-12-20' }); // 18 días: caben 3 aportes; redondea hacia arriba
  assert.strictEqual(r.weeks, 3);
  const q = info({ goal: 200100, goalDate: '2026-12-20' });
  assert.ok(q.perWeek % 100 === 0 && q.perWeek * q.weeks >= q.left, q.perWeek);
  assert.deepStrictEqual([info({}).by, info({}).perWeek], [null, null]);
  assert.deepStrictEqual([info({ goalDate: '2026-12-02' }).weeks, info({ goalDate: '2026-12-02' }).late], [1, false]);
  const late = info({ goalDate: '2026-12-01' }); assert.deepStrictEqual([late.late, late.perWeek], [true, null]);
  const done = info({ opening: 450000, goalDate: '2026-12-01' }); assert.deepStrictEqual([done.done, done.left, done.pct, done.late, done.perWeek], [true, 0, 1, false, null]);
  assert.strictEqual(info({ opening: -50 }).pct, 0);
  assert.strictEqual(info({ goal: 0 }), null);
  assert.strictEqual(info({ kind: 'bank' }), null);
});
t('alcancías: primero las que faltan por fecha, al final las cumplidas, sin las quitadas', () => {
  const s = conMeta({ id: 'sin', name: 'Sin fecha' }), add = o => s.accounts.push(Object.assign({}, s.accounts.find(a => a.id === 'sin'), o));
  add({ id: 'ok', opening: 400000, goalDate: '2026-12-10' }); add({ id: 'feb', goalDate: '2027-02-01' }); add({ id: 'ene', goalDate: '2027-01-01' });
  add({ id: 'borrada', deleted: true }); add({ id: 'nometa', goal: 0 });
  assert.deepStrictEqual(Core.goals(s, '2026-12-02').map(g => g.acc.id), ['ene', 'feb', 'sin', 'ok']);
  assert.deepStrictEqual(Core.goals(base(), '2026-12-02'), []);
});
t('guardar en la alcancía: baja lo que se puede gastar por día y no toca el total ni el gasto', () => {
  const T = '2026-12-02', s = conMeta(), acc = s.accounts.find(a => a.id === 'meta'), u = Core.upcoming(s, T);
  const i = Core.saveImpact(s, acc, 110000, T);
  assert.strictEqual(s.tx.length, 0, 'calcular no guarda nada');
  assert.deepStrictEqual([i.enough, i.perDayBefore, i.free, i.perDay, i.reached], [true, u.perDay, u.free - 110000, Math.floor((u.free - 110000) / u.daysLeft), false]);
  const before = Core.totals(s), pr = Core.projection(s, T).projectedSavings;
  s.tx.push(Core.saveTx(s, acc, 110000, T));
  const after = Core.totals(s);
  assert.deepStrictEqual([after.total, after.available, after.byAccount.meta], [before.total, before.available - 110000, 210000]);
  assert.strictEqual(Core.projection(s, T).projectedSavings, pr);
  assert.strictEqual(Core.saveImpact(s, acc, 190000, T).reached, true);
  s.tx.push(Core.saveTx(s, acc, 190000, T));
  assert.strictEqual(Core.saveImpact(s, acc, 1000, T).reached, false, 'solo avisa la primera vez');
  assert.strictEqual(Core.saveImpact(s, acc, 99999999, T).enough, false);
});
t('guardar en la alcancía: sale de la cuenta donde está, aunque sea efectivo', () => {
  const s = conMeta({ parent: 'cash' }), acc = s.accounts.find(a => a.id === 'meta');
  assert.strictEqual(Core.saveTx(s, acc, 5000, '2026-12-02').account, 'cash');
  assert.deepStrictEqual([Core.saveImpact(s, acc, 18000, '2026-12-02').enough, Core.saveImpact(s, acc, 18001, '2026-12-02').enough], [true, false]);
  delete acc.parent; assert.strictEqual(Core.pocketSource(s, acc).id, 'bank'); // bolsillos de versiones viejas
  acc.parent = 'ya_no_existe'; assert.ok(Core.pocketSource(s, acc));
  acc.locked = false; acc.parent = 'bank'; // sin apartar sigue disponible: el gasto diario no cambia
  const i = Core.saveImpact(s, acc, 5000, '2026-12-02'); assert.strictEqual(i.free, i.freeBefore);
});
t('alcancía: la fecha viaja al sincronizar, una dañada se descarta y sale en el resumen', () => {
  const s = conMeta({ goalDate: '2027-01-13', updated: 5 });
  assert.strictEqual(Core.mergeStates(base(), s).accounts.find(a => a.id === 'meta').goalDate, '2027-01-13');
  const bad = Core.sanitize(conMeta({ goalDate: '"><img>' })).accounts.find(a => a.id === 'meta');
  assert.deepStrictEqual([bad.goalDate, bad.goal], [undefined, 400000]);
  assert.ok(Core.exportSummary(s, '2026-12-02').includes('| Viaje | $100.000 | $400.000 | $300.000 | 2027-01-13 | $50.000 |'));
  assert.ok(!Core.exportSummary(base(), '2026-12-02').includes('Alcancías'));
});

t('exportar para Claude: un solo archivo con todo y sin lo eliminado', () => {
  const s = conDetalles(), T = '2026-12-02';
  s.accounts.push({ id: 'meta', name: 'Viaje', kind: 'pocket', parent: 'bank', locked: true, opening: 100, goal: 400, updated: 1 });
  const old = gasto('c_tinto', 1500, { date: '2026-09-03', note: 'viejo | con barra\ny salto' }), fijo = tx({ type: 'expense', account: 'bank', amount: 35000, group: 'surv', cat: 'celular', recId: 'r_celular', receipt: 'rc_1' });
  const gone = gasto('hormiga', 99, { note: 'ELIMINADO', deleted: true });
  s.tx.push(old, fijo, gone, tx({ type: 'transfer', account: 'bank', to: 'cash', amount: 7 }));
  s.favorites.push({ id: 'f_x', label: 'FAVBORRADO', deleted: true });
  const md = Core.exportAll(s, T, [['Versión', 'v1']]);
  for (const h of ['Cómo leer este archivo', 'Saldos por cuenta', 'Obligaciones del ciclo', 'Deudas (orden Avalancha)', 'Alertas', 'Alcancías (bolsillos con meta)', 'Plan hasta el próximo salario', 'Historial por ciclo', 'Configuración completa (JSON)', 'La app en este teléfono']) assert.strictEqual(md.split('## ' + h).length, 2, h);
  const live = Core.live(s);
  assert.ok(md.includes(`## Todos los movimientos (${live.length})`) && !md.includes('## Movimientos del ciclo'));
  for (const x of live) assert.strictEqual(md.split(`| ${x.id} |`).length, 2, 'cada movimiento sale una vez');
  assert.ok(md.includes('viejo / con barra y salto') && md.includes('Gasto hormiga › Tinto'), 'trae los movimientos de ciclos viejos');
  assert.ok(md.includes('| Celular | sí | ' + fijo.id + ' |'));
  assert.ok(!md.includes('ELIMINADO') && !md.includes('FAVBORRADO'));
  assert.ok(md.includes('- Versión: v1'));
  // la configuración se puede leer de vuelta y está completa
  const cfg = JSON.parse(md.split('```json\n')[1].split('\n```')[0]);
  for (const k of ['accounts', 'categories', 'recurring', 'debts', 'favorites', 'cuadres']) assert.deepStrictEqual(cfg[k], JSON.parse(JSON.stringify(Core.act(s[k]))), k);
  assert.deepStrictEqual(cfg.settings, JSON.parse(JSON.stringify(s.settings)));
  assert.strictEqual(cfg.tx, undefined, 'los movimientos no se repiten');
});
t('exportar para Claude: funciona sin datos', () => {
  const s = Seed.create(), md = Core.exportAll(s, '2026-12-02');
  assert.ok(md.includes('## Todos los movimientos (0)') && !/undefined|NaN/.test(md), md);
  JSON.parse(md.split('```json\n')[1].split('\n```')[0]);
});

console.log(`\n${n} pruebas OK`);
