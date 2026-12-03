/* Datos FICTICIOS para las pruebas. No poner aquí cifras reales. */
const Seed = require('../js/seed.js');

module.exports = function fixture() {
  const s = Seed.create();
  const U = o => Object.assign({ updated: 0 }, o);
  s.settings = Object.assign({}, s.settings, { payday: 13, expectedIncome: 4000000, useBudgets: true });
  s.accounts.push(U({ id: 'seguro', name: 'Bolsillo Seguro', kind: 'pocket', locked: true, opening: 0 }));
  s.categories.push(U({ id: 'seguro', group: 'surv', name: 'Seguro', budget: 600000 }));
  Object.assign(s.categories.find(c => c.id === 'gasolina'), { budget: 160000 });
  s.debts = [
    U({ id: 'd_tarjeta', name: 'Tarjeta', kind: 'saldo', rate: 28.5, plan: 0, original: 0, startBalance: 0, active: true }),
    U({ id: 'd_estudio', name: 'Crédito de estudio', kind: 'saldo', rate: null, min: 150000, plan: 220000, original: 0, startBalance: 0, active: true }),
    U({ id: 'd_cuotas', name: 'Préstamo por cuotas', kind: 'cuotas', cuota: 250000, rate: 0, original: 0, startBalance: 0, active: true })
  ];
  const R = (id, name, amount, day, account, extra) => U(Object.assign({ id, name, amount, day, account, active: true }, extra));
  s.recurring = [
    R('r_seguro', 'Seguro', 600000, 5, 'seguro', { group: 'surv', cat: 'seguro' }),
    R('r_estudio', 'Crédito de estudio', 220000, 15, 'bank', { debtId: 'd_estudio' }),
    R('r_cuotas', 'Préstamo', 250000, 15, 'bank', { debtId: 'd_cuotas' }),
    R('r_celular', 'Celular', 35000, 15, 'bank', { group: 'surv', cat: 'celular' }),
    R('r_gym', 'Gimnasio', 60000, 15, 'bank', { group: 'life', cat: 'gym' }),
    R('r_pausado', 'Servicio pausado', 20000, 20, 'bank', { group: 'surv', cat: 'servicios', active: false })
  ];
  return s;
};
