# Mi Caja — tu app de finanzas para iPhone (gratis, sin Mac)

Es una PWA: se publica como página web y se instala en el iPhone desde Safari con “Agregar a pantalla de inicio”. Funciona sin internet; los datos viven en el teléfono y se sincronizan con tu Google Drive.

## 1. Publicarla gratis (GitHub Pages, ~5 min)
1. Crea una cuenta en github.com (gratis) → **New repository** → nombre `micaja` → público.
2. Sube el proyecto con Git (`git push`). No uses la subida por la web: puede omitir carpetas y la app queda en blanco.
3. **Settings → Pages → Branch: main / root → Save**. En un minuto tendrás `https://TU-USUARIO.github.io/micaja/`.
   (Los repos públicos no contienen tus datos: la app va vacía de saldos; tus datos nunca se suben allí.)

## 2. Instalarla en el iPhone
Abre la URL en **Safari** → Compartir ⬆︎ → **Agregar a pantalla de inicio**. Ábrela desde el ícono.

La app instalada y Safari guardan los datos **por separado**. Si ya llenaste datos en Safari: allí **Más → Exportar → Respaldo JSON** → Guardar en Archivos, y en la app instalada **Importar respaldo**.

## 3. Conectar Google Drive (una sola vez, gratis)

Hazlo en el computador con tu cuenta de Gmail. No actives facturación ni la prueba gratuita: no se necesitan. Google puede pedirte activar la verificación en dos pasos.

1. **Proyecto:** entra a <https://console.cloud.google.com>, abre el selector de proyectos (arriba) → **Proyecto nuevo** → nombre `Mi Caja` → **Crear**. Verifica que quede seleccionado.
2. **API:** en el buscador de arriba escribe `Google Drive API` → ábrela → **Habilitar**.
3. **Pantalla de consentimiento:** menú ☰ → **Google Auth Platform** → **Comenzar**. Nombre `Mi Caja`, tu correo de asistencia, público **Externo**, tu correo de contacto, acepta la política → **Crear**.
4. **Usuario de prueba:** en **Público** (Audience) → **Usuarios de prueba** → **Agregar usuarios** → tu Gmail.
5. **Permiso:** en **Acceso a los datos** (Data Access) → **Agregar o quitar permisos** → busca `drive.file` → marca `.../auth/drive.file` → **Actualizar** → **Guardar**. No marques otros.
6. **Credencial:** en **Clientes** (Clients) → **Crear cliente** → tipo **Aplicación web** → nombre `Mi Caja web`.
   - **Orígenes autorizados de JavaScript:** `https://mitxelsantos.github.io` (sin barra final)
   - **URI de redireccionamiento autorizados:** `https://mitxelsantos.github.io/MiCaja/` (con barra final)
   - **Crear** y copia el **ID de cliente** (termina en `.apps.googleusercontent.com`). El *secreto* no se usa: no lo copies a ningún lado.
7. **En el iPhone** (app instalada): **Más → Google Drive → Conectar con Google** → elige tu cuenta y marca el permiso de Drive. Los cambios en Google Cloud pueden tardar unos minutos en aplicar.

La app ya trae puesto el ID de cliente de este proyecto (`js/sync.js`), así que no hay que escribirlo. Si publicas tu propia copia, cambia esa línea o pega tu ID en **Más → Google Drive → Opciones**.

Se crea la carpeta **Mi Caja** en tu Drive con `finanzas.json`, `Resumen_para_Claude.md`, los CSV y `Recibos/`.

**Cómo funciona el permiso.** Google solo lo da por un rato (cerca de 1 hora) y exige un toque tuyo para renovarlo. Mientras está vigente, la app sincroniza sola. Cuando vence, arriba aparece **“☁ sin subir · tocar”**: un toque y listo. La app nunca abre la ventana de Google por su cuenta.

**Si la ventana de Google no vuelve a la app:** en **Más → Google Drive → “¿La ventana de Google no regresa a la app?”** cambia la forma de conectar.

**Modo Prueba.** La autorización vence a los 7 días y Google la vuelve a pedir. Si te molesta, en **Público** → **Publicar app**. El permiso `drive.file` está clasificado como no sensible, así que no debería exigir la verificación completa; revisa lo que te indique la consola antes de confirmar.

**Plan B** sin Google: **Más → Exportar → Respaldo JSON** → Compartir → Guardar en Archivos.

## 4. Trabajar con Claude
- **Más → Exportar → Copiar resumen para Claude** y pégalo en el chat del proyecto. Trae saldos, ejecución de presupuesto, obligaciones, deudas (Avalancha), alertas y movimientos del ciclo.
- Con Drive conectado, el mismo resumen se actualiza en `Mi Caja/Resumen_para_Claude.md`.
- Para recuperar datos en otro teléfono: **Importar respaldo** (fusiona por registro).

## Primer arranque
La app no trae saldos, deudas ni pagos fijos: los pones tú. Primero eliges:

- **Continuar con Google:** guarda copia en tu Drive y, si ya tenías datos allí, los recupera.
- **Importar respaldo:** carga un archivo que hayas exportado.
- **Seguir sin Google:** los datos quedan solo en el teléfono; puedes conectar Drive después.

Si no hay datos que recuperar, te pide:

1. **Saldos de hoy** de Bancolombia, Nequi y Efectivo (sin contar lo que está en bolsillos). Puedes dejar en blanco lo que no uses.
2. **Bolsillos** (opcional): uno por cada bolsillo que tengas, con su nombre y cuánto tiene.
3. **Deudas** (opcional): las que recuerdes en ese momento.

No pide día de pago ni salario. Cuando te paguen, toca **“¿Ya te pagaron?”** y registra el ingreso.

Si habías llenado el asistente de una versión anterior, esos datos se conservan. Para empezar limpio: **Más → Restablecer** (borra los datos de ese teléfono).

## Bolsillos, deudas y ciclo
- **Bolsillos:** **＋ → Crear → Bolsillo** (o toca los saldos en Inicio). Eliges de qué cuenta es. Crea los que quieras, con meta opcional. Lo apartado cuenta en el total, pero no como disponible. Para quitar uno, primero saca la plata.
- **Bancolombia y Nequi** son cuentas separadas. Pasar plata de una a otra es una **Transferencia**, no un gasto. La app no se conecta con tus bancos: registras o importas los movimientos.
- **Deudas:** **＋ → Crear → Deuda**, cuando las recuerdes. Si le pones día de pago, aparece también en los pagos fijos.
- **Pagos fijos:** se agregan en **Plan**.
- **Fijo que ya habías pagado** antes de anotar tus saldos: **Plan → Pagar** y marca **Ya está descontado de mi saldo**.
- **Ocultar montos:** el ojo de la tarjeta de saldo en Inicio. Tapa las cifras en pantalla; no cambia lo que exportas.
- **Ciclo:** empieza el día en que registras un ingreso en la categoría **Salario**. Dos pagos con menos de 20 días de diferencia (quincenas) no lo parten. Sin salario registrado se usa el mes calendario. Si prefieres un día fijo, ponlo en **Más → Ajustes → Día de pago**.

## Uso diario
- **Favoritos** (inicio): un toque registra el gasto con monto fijo (con “Deshacer”); los de monto variable abren el formulario.
- **＋ → Crear**: pago fijo, bolsillo, deuda o cuenta bancaria (se configura una vez).
- **＋ → Registrar**: Gasto / Ingreso / Transferencia (retiros, bolsillos) / Pagar deuda, con listas desplegables y comprobante opcional (foto o pantallazo; se recomienda desde el monto configurado).
- **Plan**: fijos del ciclo con botón *Pagar*, deudas en orden Avalancha, presupuesto vs ejecución.
- **Más → Cuadre**: compara con tu app del banco y tu billetera.
- **Alertas**: al guardar un gasto se avisa si rompe tu meta de ahorro, deja sin fondos un pago pendiente, deja una cuenta en negativo o supera un presupuesto.

## Novedades (v2)
- Gastos variables (gasolina, mercado, hormiga…): la referencia pasa a ser tu **promedio real** de los últimos 3 ciclos completos (hasta entonces usa tu estimado). Se puede desactivar por categoría.
- **Más → Ajuste de fijos e ingreso**: aumento de salario, arriendo, seguridad social.
- **Plan → Actualizar saldos**: todas las deudas en una pantalla; la app te lo recuerda cada 30 días.
- Exportar: CSV de movimientos (ciclo o historial), deudas y fijos; con Drive se suben solos.

## Funciones nuevas (v3)
- **Plan → Historial:** ingresos y gastos por ciclo, en qué se fue y ritmo frente al ciclo anterior.
- **Más → Importar extracto del banco:** CSV o TXT; revisas columnas y movimientos antes de guardar. Lo ya registrado y lo anterior a tu saldo inicial queda desmarcado.
- **Plan → Recordatorios:** archivo para el Calendario del iPhone con tus pagos fijos.
- **Más → Bloqueo con PIN y Face ID.** Primero activa el PIN; luego toca **Usar también Face ID**. Protege la pantalla; no cifra los datos.
- **Aviso de respaldo** en Inicio si pasan 7 días sin respaldar ni sincronizar.
- **Repetir hoy:** abre un movimiento y cópialo con la fecha actual.

## Publicar un cambio

En la terminal de VS Code (PowerShell), dentro de la carpeta del proyecto:

```powershell
npm.cmd run version      # pone número de versión nuevo (obligatorio si cambiaste algo de la app)
npm.cmd test             # lógica + publicación + navegador (iPhone emulado)
git add -A
git commit -m "Describe el cambio"
git push                 # GitHub Pages publica solo, en 1 a 2 minutos
```

## Actualizar la app en el iPhone

1. Abre la app con internet y espera unos segundos: aparece **“Hay una versión nueva” → Actualizar app**.
2. Si no aparece: **Más → Buscar actualización**. Ahí también se ve la versión instalada.
3. Si la app quedó mal: en el panel rojo (o en **Más → Registro de errores**) toca **Reparar app**. Vuelve a descargar los archivos y **no borra tus datos**.
4. No uses “Borrar datos de sitios web” en Ajustes de Safari ni elimines el ícono sin tener respaldo: eso sí borra tus datos.

## Si algo falla

- Un **panel rojo** muestra el error. Toca **Copiar** y pégalo en el chat.
- **Más → Registro de errores** guarda los últimos 30.
- **“No pude abrir tus datos”**: el teléfono no dejó leer el almacenamiento. No se sobrescribe nada; cierra y vuelve a abrir.

## Probar en el computador

- Preparar una sola vez: `.venv\Scripts\python -m pip install -r requirements-dev.txt` y `.venv\Scripts\python -m playwright install webkit chromium` (necesita Node.js).
- Ver la app: `npm.cmd run local` y abre http://localhost:8000
- Probar: `npm.cmd test`
