# MiCaja

[![Pruebas](https://github.com/MitxelSantos/MiCaja/actions/workflows/pruebas.yml/badge.svg)](https://github.com/MitxelSantos/MiCaja/actions/workflows/pruebas.yml)

Aplicación web progresiva (PWA) de finanzas personales para iPhone y Android. Funciona sin internet, guarda los datos solo en el teléfono y los sincroniza con el Google Drive del usuario.

**Demo:** https://mitxelsantos.github.io/MiCaja/

## Qué hace

- Registro de gastos, ingresos, transferencias y pagos de deudas, con foto del comprobante.
- Ciclo salarial, bolsillos, pagos fijos y plan de deudas (método avalancha) con simulador de abonos.
- Importación de extractos bancarios en CSV o TXT con revisión previa.
- Sincronización con Google Drive (permiso `drive.file`) y respaldos exportables.
- Bloqueo con PIN y Face ID (WebAuthn).

## Cómo está hecha

- JavaScript sin frameworks ni dependencias de npm, y sin paso de compilación.
- Service Worker para uso sin conexión e IndexedDB para los datos.
- Política de seguridad de contenido (CSP) estricta.
- Publicada en GitHub Pages.

## Pruebas

- `node tests/core.test.js`: lógica de saldos, ciclos, deudas y sincronización.
- `node tests/build.test.js`: verifica que todos los archivos de la app estén versionados y que la versión corresponda al contenido.
- `python tests/smoke.py`: pruebas de humo en navegador con Playwright, emulando un iPhone 13 (WebKit y Chromium).

Las tres corren en GitHub Actions en cada push (`.github/workflows/pruebas.yml`).

## Privacidad

El repositorio no contiene datos de nadie. Cada persona guarda sus datos en su propio teléfono y en su propio Drive.

Guía de uso completa: [LEEME.md](LEEME.md).
