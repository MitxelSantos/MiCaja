# MiCaja

[![Pruebas](https://github.com/MitxelSantos/MiCaja/actions/workflows/pruebas.yml/badge.svg)](https://github.com/MitxelSantos/MiCaja/actions/workflows/pruebas.yml)

Aplicación web progresiva (PWA) de finanzas personales para iPhone y Android. Funciona sin internet, guarda los datos en el teléfono y, si la persona quiere, los sincroniza con su propio Google Drive.

**Demo:** https://mitxelsantos.github.io/MiCaja/ · **Guía de uso:** [LEEME.md](LEEME.md)

## Qué hace

- Registro de gastos, ingresos, transferencias y pagos de deudas, con foto del comprobante y sugerencia de categoría según la nota.
- Ciclo que empieza con el salario, aunque no tenga fecha fija, y cuánto se puede gastar por día hasta el siguiente.
- Bolsillos, alcancías con meta y fecha, pagos fijos y plan de deudas (método avalancha) con simulador de abonos.
- Importación de extractos bancarios en CSV o TXT con revisión previa.
- Sincronización con Google Drive (permiso `drive.file`), respaldos y un archivo único con todo el estado para analizarlo con Claude.
- Bloqueo con PIN y Face ID o huella (WebAuthn).

## Cómo está hecha

JavaScript sin frameworks ni dependencias de npm, y sin paso de compilación: lo que está en el repositorio es lo que publica GitHub Pages.

| Archivo | Qué contiene |
|---|---|
| `js/core.js` | Toda la lógica, en funciones puras: saldos, ciclos, plan, deudas, alertas, fusión y exportaciones. Corre igual en Node |
| `js/app.js` | Pantallas, formularios y eventos |
| `js/store.js` | IndexedDB: datos y comprobantes |
| `js/sync.js` | Ingreso con Google y sincronización con Drive |
| `js/lock.js` | PIN y Face ID |
| `js/importer.js`, `js/charts.js`, `js/seed.js` | Extractos, gráficos y datos de arranque (sin cifras) |
| `sw.js`, `js/version.js` | Uso sin conexión y versión; las escribe `tools/version.js` |
| `index.html` | Página, política de seguridad (CSP) y registro de errores |

### Datos

Un solo objeto con listas de registros: `accounts` (cuentas y bolsillos), `categories`, `recurring` (pagos fijos), `debts`, `favorites`, `tx` (movimientos) y `cuadres`, además de `settings`.

- Cada registro tiene `id` y `updated`. Al sincronizar o importar gana el más reciente, registro por registro (`mergeStates`).
- Nada se borra de verdad: se marca con `deleted`, para que el borrado también se sincronice.
- Los saldos no se guardan: se calculan desde el saldo inicial y los movimientos.
- Un pago fijo cubre un mes, no un ciclo: el movimiento lleva `recId` y `month` ("2026-12"). Los pagos viejos no traen `month` y se deduce de la fecha (`guessMonth`). En el pago fijo, `skip` son los meses que no hay que pedir y `since`, desde cuándo existe. Si no es mensual, `every` dice cada cuántos meses y `from`, el mes del que se cuenta.
- `settings.until` es el modo sin ingreso fijo: el plan (`upcoming`) llega hasta esa fecha. El ciclo (`cycleOf`) sigue igual para el historial.
- Una categoría con `parent` es un detalle de otra. Un bolsillo con `goal` es una alcancía.

### Reglas del proyecto

- La lógica va en `core.js`, sin tocar la pantalla, y cada regla nueva lleva su prueba.
- Sin frameworks ni compilación.
- Ningún dato real en el repositorio: los ejemplos y las pruebas usan cifras inventadas.
- Los cambios no pueden romper datos ya guardados en otros teléfonos.
- Si cambia un archivo de la app, hay que correr `npm run version`. Un archivo nuevo debe agregarse a `ASSETS` en `sw.js`.
- En iOS, una fila que no es un botón necesita que su contenedor escuche el toque (`tappable`). Se prueba con `.tap()`, no con `.click()`.

## Pruebas

- `node tests/core.test.js`: lógica de saldos, ciclos, deudas, alcancías, exportación y sincronización.
- `node tests/build.test.js`: los archivos de la app están versionados y la versión corresponde al contenido.
- `python tests/smoke.py [filtro]`: la app en navegador con Playwright, emulando un iPhone 13 (WebKit y Chromium). Google Drive se simula; ninguna prueba sale a internet.

Las tres corren en GitHub Actions en cada push (`.github/workflows/pruebas.yml`). Emular no reemplaza un teléfono: Face ID, el ingreso real con Google y la instalación se prueban a mano.

## Privacidad

El repositorio no contiene datos de nadie. Cada persona guarda sus datos en su propio teléfono y, si conecta Google, en su propio Drive. El PIN tapa la pantalla; no cifra los datos.

Lo que todavía no hace está en la [guía de uso](LEEME.md#lo-que-todavía-no-hace).
