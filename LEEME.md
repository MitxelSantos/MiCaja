# Mi Caja: guía de uso

App de finanzas personales para iPhone y Android, gratis. Se instala desde el navegador y funciona sin internet. Tus datos viven en tu teléfono y, si quieres, en tu propio Google Drive.

**Abrirla:** https://mitxelsantos.github.io/MiCaja/

- [Instalarla](#instalarla)
- [Empezar](#empezar)
- [Las secciones](#las-secciones)
- [Registrar el día a día](#registrar-el-día-a-día)
- [En qué se va la plata](#en-qué-se-va-la-plata)
- [Detalles dentro de una categoría](#detalles-dentro-de-una-categoría)
- [Si te alcanza (Plan)](#si-te-alcanza-plan)
- [Bolsillos, deudas, pagos fijos y ciclo](#bolsillos-deudas-pagos-fijos-y-ciclo)
- [Google Drive](#google-drive)
- [Trabajar con Claude](#trabajar-con-claude)
- [Más funciones](#más-funciones)
- [Lo que todavía no hace](#lo-que-todavía-no-hace)
- [Actualizar la app](#actualizar-la-app)
- [Si algo falla](#si-algo-falla)
- [Para quien la publica: GitHub Pages](#para-quien-la-publica-github-pages)
- [Para quien la publica: Google Cloud](#para-quien-la-publica-google-cloud)
- [Para quien la publica: subir un cambio](#para-quien-la-publica-subir-un-cambio)
- [Para quien la publica: probar en el computador](#para-quien-la-publica-probar-en-el-computador)

## Instalarla

Abre la URL en **Safari** → Compartir ⬆︎ → **Agregar a pantalla de inicio**. Ábrela desde el ícono.

La app instalada y Safari guardan los datos **por separado**. Si ya llenaste datos en Safari: allí **Configurar → Respaldo y archivos → Guardar respaldo** → Guardar en Archivos, y en la app instalada **Importar respaldo**.

**En Android:** abre la URL en **Chrome** (no dentro de WhatsApp) → toca **Instalar app** en la tarjeta de Hoy, o **⋮ → Agregar a pantalla de inicio → Instalar**. La app instalada usa los mismos datos que Chrome.

**Si el ícono no abre en Android:** borra el ícono, actualiza Chrome e instala de nuevo. En algunos teléfonos (por ejemplo Xiaomi) hay que dar a Chrome el permiso de accesos directos en la pantalla de inicio. Mientras tanto se puede usar desde Chrome.

## Empezar

La app no trae saldos, deudas ni pagos fijos: los pones tú. Primero eliges:

- **Continuar con Google:** guarda copia en tu Drive y, si ya tenías datos allí, los recupera.
- **Importar respaldo:** carga un archivo que hayas exportado.
- **Seguir sin Google:** los datos quedan solo en el teléfono; puedes conectar Drive después.

Si no hay datos que recuperar, te pide:

1. **Saldos de hoy** de Bancolombia, Nequi y Efectivo (sin contar lo que está en bolsillos). Puedes dejar en blanco lo que no uses.
2. **Bolsillos** (opcional): uno por cada bolsillo que tengas, con su nombre y cuánto tiene.
3. **Deudas** (opcional): las que recuerdes en ese momento.

No pide día de pago ni salario. Cuando te paguen, toca **“¿Ya te pagaron?”** y registra el ingreso.

Si habías llenado el asistente de una versión anterior, esos datos se conservan. Para empezar limpio: **Configurar → Restablecer** (borra los datos de ese teléfono).

## Las secciones

| Sección | Para qué | Qué tiene |
|---|---|---|
| **Hoy** | Cómo estoy ahora | Saldos (con el ojo para ocultarlos), avance de deudas, alertas, sugerencia, próximos pagos y movimientos de hoy |
| **Movimientos** | Lo que pasó | **En qué se va** (por categoría y frente al ciclo anterior) y **Detalle** (lista con filtros) |
| **＋** | Solo registrar | Registro rápido arriba; abajo gasto, ingreso, transferencia o pago de deuda |
| **Plan** | ¿Me alcanza? | **Lo que viene** (cuánto queda libre, por día y después de cada pago, y tus alcancías) y **Deudas** (cuánto, orden y cuándo quedas libre) |
| **Configurar** | Se hace una vez | Pagos fijos, bolsillos, deudas, cuentas, favoritos y categorías (cada uno con **＋ Agregar**), apariencia, herramientas y ajustes |

## Registrar el día a día

- **＋ → un favorito:** con monto fijo se registra de una (con “Deshacer”); sin monto, rellena el formulario y solo escribes el valor.
- **La nota sugiere la categoría:** escribe qué fue (“tinto”, “gasolina”) y toca la propuesta con ✨. Aprende de cómo has clasificado tus notas anteriores. Solo propone: nunca marca una categoría sola.
- **＋ → Gasto / Ingreso / Transf. / Pagar deuda**, con comprobante opcional (foto o pantallazo).
- **Bancolombia y Nequi** son cuentas separadas. Pasar plata de una a otra, o retirar efectivo, es una **Transferencia**, no un gasto. La app no se conecta con tus bancos: registras o importas los movimientos.

## En qué se va la plata

- El ciclo en curso se compara con **los mismos primeros días** del anterior, no con el ciclo completo.
- Toca una categoría para ver sus movimientos. Toca una barra de “Ciclo a ciclo” para ver uno anterior.
- Por ahora no hay presupuestos por categoría: primero se registra para conocer tus gastos.

## Detalles dentro de una categoría

- **Crear:** Configurar → Categorías → **＋ Detalle**. Escribe el nombre y elige dentro de qué categoría va (viene Gasto hormiga).
- **Registrar:** en **＋** toca la categoría y, si quieres, el detalle. El detalle es opcional. Ningún gasto nuevo trae categoría marcada: hay que elegirla.
- **Favorito de un toque:** Configurar → Favoritos, y en Categoría elige el detalle (aparece con ↳). Con monto fijo se guarda al tocarlo.
- **Ver:** Movimientos → En qué se va muestra el total de la categoría; al tocarla sale cuánto fue en cada detalle y lo que quedó "Sin detalle".
- **Clasificar lo ya guardado:** en esa misma pantalla, **Clasificar varios** → marca los movimientos (o busca una nota y usa Marcar todos) → elige a dónde → **Mover**. Sirve también para pasar a otra categoría lo que no era gasto hormiga. El aviso trae **Deshacer**. Si faltan movimientos viejos, toca **Todas las fechas**.
- **Separar según mis notas:** al tocar Gasto hormiga en En qué se va, la app lee tus notas y propone detalles (Cigarrillo, Tinto y café, Fruta…). Desmarcas lo que no quieras y los crea y ordena de una vez, con **Deshacer**.
- **Convertir** una categoría que ya tenías (por ejemplo "Tinto") en detalle: tócala en Categorías y cambia "Es un detalle de". Sus gastos pasan a contar dentro de la principal.
- Un teléfono con la versión anterior no pierde nada, pero ve cada detalle como una categoría aparte.

## Si te alcanza (Plan)

- **Libre** = lo disponible hoy menos los pagos fijos pendientes del ciclo. Lo que ya está apartado en un bolsillo para un pago no se descuenta otra vez.
- **Próximo salario:** si no te pagan en fecha fija, toca **Próximo salario · cambiar** y pon cuándo lo esperas. Cambia el fin del ciclo, los pagos que caben en él y cuánto puedes gastar por día. Al registrar el salario, la fecha vieja deja de usarse.
- **Sin ingreso fijo:** si no sabes cuándo vuelve a entrar plata, toca esa misma línea, elige **Sin ingreso fijo** y la fecha hasta la que debe alcanzarte (hasta un año). Plan resta todos los pagos fijos hasta ese día, te dice cuánto puedes gastar y hasta cuándo dura la plata a tu ritmo de los últimos 30 días. Cada ingreso que registres mejora la cuenta. Cuando vuelvas a tener salario, cambia a **Espero un salario**.
- No suma ingresos que todavía no llegan. Sin salario registrado, calcula hasta fin de mes.
- Si en la cuenta de la que sale un pago no hay suficiente, te dice cuánto pasar.
- Si ya apartaste la plata de un pago en un bolsillo con nombre parecido, te ofrece **Pagar desde ese bolsillo** para no descontarla dos veces.
- **A este ritmo:** te dice hasta qué día alcanza tu plata libre si sigues gastando igual, y cuánto puedes gastar por día para llegar al próximo salario. Si no alcanza, también te avisa en **Hoy**. No cuenta lo apartado en bolsillos. Empieza a calcular desde el día 5 del ciclo. Los gastos grandes y sueltos (un arreglo, un regalo) no se toman como ritmo diario; para reconocerlos necesita al menos 10 gastos registrados.

## Bolsillos, deudas, pagos fijos y ciclo

- **Bolsillos:** **Configurar → Bolsillos → ＋ Agregar**. Eliges de qué cuenta es, con meta opcional. Lo apartado cuenta en el total, pero no como disponible. Para quitar uno, primero saca la plata.
- **Alcancías:** un bolsillo con **Meta** aparece en **Plan → Tus alcancías** con su barra y lo que falta. Si le pones **fecha**, te dice cuánto guardar por semana. Para una alcancía física, elige **Efectivo** en "¿En qué cuenta está?".
- **Guardar en un bolsillo:** toca **Guardar** (en Plan o en Configurar → Bolsillos) y un monto. Cada botón dice antes cuánto te quedaría por día. Se puede deshacer, y no deja guardar más de lo que hay en la cuenta.
- **Apartar al recibir plata:** al registrar **Salario** u **Honorarios**, la app propone cuánto pasar a cada bolsillo: los fijos que salen de un bolsillo, los pagos que no son de cada mes y tus metas con fecha. Cambia los montos, déjalos en 0 o toca **Ahora no**. Con otros ingresos, el aviso trae el botón **Apartar**. Se puede deshacer.
- **Deudas:** **Configurar → Deudas → ＋ Agregar**. Si le pones día de pago, aparece también en los pagos fijos.
- **Pagos fijos:** **Configurar → Pagos fijos → ＋ Agregar**.
- **Pagos que no son de cada mes** (SOAT, tecnomecánica, matrículas, impuestos): al agregarlo, en **¿Cada cuánto?** elige cada 2, 3 o 6 meses, o cada año, y pon la fecha del próximo vencimiento. En **Plan → No son de cada mes** ves cuánto guardar al mes. **Crear su alcancía** abre un bolsillo para ese pago, con su monto y su fecha; al pagarlo, empieza de nuevo para el siguiente. Te avisa en **Hoy** 30 días antes. Si cambia el precio o la fecha, edita el pago.
- **¿De qué mes es?** Cada pago fijo cubre un mes. Al tocar **Pagar**, la app propone el que falta y puedes cambiarlo. Para corregir uno ya registrado, ábrelo, elige el mes y guarda.
- **Pago vencido:** se sigue pidiendo, y restando de lo libre, hasta 60 días después de vencer, aunque empiece otro ciclo. Si ya lo habías pagado por fuera o ese mes no aplica, toca **Pagar** y luego **El de … ya estaba pago o no aplica**. Para volver a pedirlo, edita el pago fijo y marca **Volver a pedir los meses que quité**.
- **Fijo que ya habías pagado** antes de anotar tus saldos: toca **Pagar** y marca **Ya está descontado de mi saldo**.
- **Ciclo:** empieza el día en que registras un ingreso en la categoría **Salario**. Dos pagos con menos de 20 días de diferencia (quincenas) no lo parten. Sin salario registrado se usa el mes calendario. Si prefieres un día fijo, ponlo en **Configurar → Ajustes generales → Día de pago**.

## Google Drive

**Configurar → Google Drive → Conectar con Google**, elige tu cuenta y marca el permiso de Drive.

Se crea la carpeta **Mi Caja** en tu Drive con `finanzas.json`, `Resumen_para_Claude.md`, los CSV y `Recibos/`.

**Cómo funciona el permiso.** Google solo lo da por un rato (cerca de 1 hora) y exige un toque tuyo para renovarlo. Mientras está vigente, la app sincroniza sola. Cuando vence, arriba aparece **“☁ sin subir · tocar”**: un toque y listo. La app nunca abre la ventana de Google por su cuenta.

**Si la ventana de Google no vuelve a la app:** en **Configurar → Google Drive → “¿La ventana de Google no regresa a la app?”** cambia la forma de conectar.

**Sin Google:** **Configurar → Respaldo y archivos → Guardar respaldo** → Compartir → Guardar en Archivos.

## Trabajar con Claude

- **Configurar → Exportar para Claude**: sale un solo archivo de texto; adjúntalo en el chat. Trae todo: saldos, plan, deudas, alertas, historial, todos los movimientos, tu configuración y el estado de la app. Las fotos, el PIN y los accesos de Google no van. Lleva tus notas completas: compártelo solo donde confíes.
- Con Drive conectado, ese mismo archivo queda en `Mi Caja/Resumen_para_Claude.md` y se actualiza solo en cada sincronización. El botón te deja elegir: **Actualizar en Drive** o **Compartir archivo**.
- Para recuperar datos en otro teléfono: **Importar respaldo** (fusiona por registro).

## Más funciones

- **Configurar → Apariencia:** claro, oscuro o automático, y seis paletas de color. Se guarda en cada teléfono.
- **Íconos:** cada categoría tiene el suyo según el nombre; para cambiarlo, Configurar → Categorías → Emoji.
- **Configurar → Cuadre de saldos (opcional):** la app no te lo recuerda. Compara con tu app del banco y tu billetera. Queda anotado al confirmar, al ajustar o al registrar el gasto que faltaba.
- **Configurar → Importar extracto del banco:** CSV o TXT; revisas columnas y movimientos antes de guardar. Lo ya registrado y lo anterior a tu saldo inicial queda desmarcado.
- **Configurar → Ajuste de fijos e ingreso:** aumento de salario, arriendo, seguridad social.
- **Plan → Recordatorios en el Calendario:** archivo de calendario con tus pagos fijos (en Android puede tocar importarlo en calendar.google.com).
- **Plan → Deudas → Actualizar saldos:** todas en una pantalla; la app te lo recuerda cada 30 días.
- **Configurar → Bloqueo con PIN y Face ID:** primero activa el PIN; luego toca **Usar también Face ID**. Al abrir, el iPhone suele exigir un toque: usa el botón **Face ID**, abajo a la izquierda del teclado.
- **Alertas:** al guardar un gasto se avisa si deja una cuenta en negativo, deja sin fondos un pago pendiente o rompe tu meta de ahorro.
- **Meta de ahorro por ciclo:** Configurar → Ajustes generales. Es una regla para todo el ciclo; las alcancías son para algo concreto.
- **Aviso de respaldo** en Hoy si pasan 7 días sin respaldar ni sincronizar.
- **Repetir hoy:** abre un movimiento y cópialo con la fecha actual.
- **Centavos:** escribe la coma y hasta dos decimales. Solo se muestran cuando los hay.
- **Plan → Deudas → Simular un abono:** qué pasa con un abono extra al mes o uno único. Necesita saldo, tasa EA y pago al mes; las de cuotas fijas muestran meses, no ahorro de intereses.
- **Respaldo con fotos:** **Configurar → Respaldo y archivos → Respaldo con fotos** incluye los comprobantes. El archivo no lleva contraseña.
- **Fijo pagado antes del salario:** cuenta para el ciclo nuevo si lo pagaste hasta 15 días antes del vencimiento y el mes anterior ya estaba pagado.
- **Seguridad:** la app solo ejecuta su propio código y el ingreso de Google. El PIN tapa la pantalla; no cifra los datos.

## Lo que todavía no hace

- **Deudas:** el saldo baja con tus pagos, pero no suma intereses solo. Actualízalo con tu extracto cada mes.
- **Bancos:** no se conecta con ellos; registras o importas el extracto.
- **Avisos:** no puede notificarte con la app cerrada. Para eso están los recordatorios en el Calendario.
- **Drive:** sube sola solo mientras el permiso de Google esté vigente (cerca de 1 hora); después necesita un toque.

## Actualizar la app

1. Abre la app con internet y espera unos segundos: aparece **“Hay una versión nueva” → Actualizar app**.
2. Si no aparece: **Configurar → Buscar actualización**. Ahí también se ve la versión instalada.
3. Si la app quedó mal: en el panel rojo (o en **Configurar → Registro de errores**) toca **Reparar app**. Vuelve a descargar los archivos y **no borra tus datos**.
4. No uses “Borrar datos de sitios web” en Ajustes de Safari ni elimines el ícono sin tener respaldo: eso sí borra tus datos.

## Si algo falla

- Un **panel rojo** muestra el error. Toca **Copiar** y pégalo en el chat.
- **Configurar → Registro de errores** guarda los últimos 30.
- **“No pude abrir tus datos”**: el teléfono no dejó leer el almacenamiento. No se sobrescribe nada; cierra y vuelve a abrir.

## Para quien la publica: GitHub Pages

1. Crea una cuenta en github.com (gratis) → **New repository** → nombre `micaja` → público.
2. Sube el proyecto con Git (`git push`). No uses la subida por la web: puede omitir carpetas y la app queda en blanco.
3. **Settings → Pages → Branch: main / root → Save**. En un minuto tendrás `https://TU-USUARIO.github.io/micaja/`.
   (Los repos públicos no contienen tus datos: la app va vacía de saldos; tus datos nunca se suben allí.)

## Para quien la publica: Google Cloud

Solo hace falta si publicas tu propia copia.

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
7. **En el iPhone** (app instalada): **Configurar → Google Drive → Conectar con Google** → elige tu cuenta y marca el permiso de Drive. Los cambios en Google Cloud pueden tardar unos minutos en aplicar.

La app ya trae puesto el ID de cliente de este proyecto (`js/sync.js`), así que no hay que escribirlo. Si publicas tu propia copia, cambia esa línea o pega tu ID en **Configurar → Google Drive → Opciones**.

**Modo Prueba.** La autorización vence a los 7 días y Google la vuelve a pedir. Si te molesta, en **Público** → **Publicar app**. El permiso `drive.file` está clasificado como no sensible, así que no debería exigir la verificación completa; revisa lo que te indique la consola antes de confirmar.

**Compartirla con otras personas:** cada una tiene sus propios datos en su teléfono; nadie ve los de otro. Para que conecten su propio Google Drive, mientras el proyecto de Google esté en modo Prueba hay que agregar su correo en **Google Auth Platform → Público → Usuarios de prueba**. Sin eso la app funciona igual, solo en el teléfono: recuérdales hacer respaldos.

## Para quien la publica: subir un cambio

En la terminal de VS Code (PowerShell), dentro de la carpeta del proyecto:

```powershell
npm.cmd run version      # pone número de versión nuevo (obligatorio si cambiaste algo de la app)
npm.cmd test             # lógica + publicación + navegador (iPhone emulado)
git add -A
git commit -m "Describe el cambio"
git push                 # GitHub Pages publica solo, en 1 a 2 minutos
```

En cada push, GitHub también corre las pruebas (pestaña **Actions**). La página se publica aunque fallen: córrelas antes de subir.

## Para quien la publica: probar en el computador

- Preparar una sola vez: `.venv\Scripts\python -m pip install -r requirements-dev.txt` y `.venv\Scripts\python -m playwright install webkit chromium` (necesita Node.js).
- Ver la app: `npm.cmd run local` y abre http://localhost:8000
- Probar: `npm.cmd test`
