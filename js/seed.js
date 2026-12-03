/* Datos de arranque genéricos: sin montos, deudas ni pagos de nadie.
   Cada persona agrega sus bolsillos, deudas y pagos fijos desde la app. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.Seed = factory(root.Core);
})(typeof self !== 'undefined' ? self : globalThis, function (Core) {
  'use strict';
  function create() {
    // updated: 0 → cualquier dato real (de un respaldo o de Drive) siempre le gana a estos valores de fábrica.
    const U = o => Object.assign({ updated: 0 }, o);
    const C = (group, id, name, variable) => U(Object.assign({ id, group, name, budget: 0 }, variable ? { variable: true } : {}));
    const categories = [
      C('surv', 'mercado', 'Mercado', true),
      C('surv', 'gasolina', 'Gasolina', true),
      C('surv', 'vivienda', 'Arriendo / vivienda'),
      C('surv', 'servicios', 'Servicios e internet', true),
      C('surv', 'celular', 'Celular'),
      C('surv', 'segsoc', 'Seguridad social'),
      C('surv', 'bancarios', 'Costos del banco'),
      C('life', 'almuerzos', 'Almuerzos', true),
      C('life', 'hormiga', 'Gasto hormiga (antojos, tinto…)', true),
      C('life', 'transporte', 'Transporte / apps', true),
      C('life', 'salidas', 'Salidas / ocio', true),
      C('life', 'salud', 'Salud', true),
      C('life', 'hogar', 'Hogar', true),
      C('life', 'gym', 'Gimnasio'),
      C('life', 'otros', 'Otros', true),
      C('edu', 'cursos', 'Cursos y certificaciones'),
      C('edu', 'inversion', 'Ahorro / inversión'),
      C('edu', 'libros', 'Libros y herramientas')
    ];

    const F = (id, label, emoji, o) => U(Object.assign({ id, label, emoji, type: 'expense', account: 'bank', amount: null }, o));
    const favorites = [
      F('f_hormiga', 'Antojo / tinto', '☕', { account: 'cash', group: 'life', cat: 'hormiga', order: 1 }),
      F('f_trans', 'Transporte', '🚕', { group: 'life', cat: 'transporte', order: 2 }),
      F('f_merc', 'Mercado', '🛒', { group: 'surv', cat: 'mercado', order: 3 }),
      F('f_gas', 'Gasolina', '⛽', { group: 'surv', cat: 'gasolina', order: 4 }),
      F('f_nequi', 'Pasar a Nequi', '📲', { type: 'transfer', to: 'nequi', order: 5 }),
      F('f_retiro', 'Retiro a efectivo', '🏧', { type: 'transfer', to: 'cash', order: 6 })
    ];

    return {
      v: 2, setupDone: false, setupDate: null, updated: 0,
      // payday 0 = automático: el ciclo arranca el día en que registras tu salario.
      settings: { name: '', payday: 0, expectedIncome: 0, savingsGoal: 0, receiptThreshold: 50000, updated: 0 },
      accounts: [
        U({ id: 'bank', name: 'Bancolombia', kind: 'bank', opening: 0, icon: '🏦' }),
        U({ id: 'nequi', name: 'Nequi', kind: 'bank', opening: 0, icon: '📲' }),
        U({ id: 'cash', name: 'Efectivo', kind: 'cash', opening: 0, icon: '💵' })
      ],
      categories, recurring: [], debts: [], favorites, tx: [], cuadres: []
    };
  }
  return { create };
});
