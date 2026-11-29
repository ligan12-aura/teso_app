# Revisión de seguridad · 2026-11-28

Revisé el código del servidor (`backend/Core.js`, `supabase/functions/api/index.js`, `almacen.js`, migraciones), el de la página (`js/`), el repositorio y su historial de git. También hice pruebas en la demo (`http://localhost:5520/?demo`) con todos los roles. No se tocó el servidor real. Al terminar, la demo quedó limpia (`localStorage.clear()`).

## Resumen

| Gravedad | Cantidad |
|---|---|
| Crítica | 0 |
| Alta | 0 |
| Media | 4 |
| Baja | 10 |

**Lo más urgente:** un líder puede subir un "comprobante" con un tipo de archivo trucado y así meter HTML en la pantalla del tesorero. Hoy la política de seguridad de la página (CSP) impide que ese HTML ejecute código, pero esa política es la única defensa. El tipo de archivo se debe validar contra una lista fija y escaparse al mostrarlo.

---

## Hallazgos

### M1 · Media · Tipo de archivo (mime) sin validar: inyección de HTML al ver un comprobante
- **Dónde:** `backend/Core.js:942` (solo exige que empiece con `image/`), `supabase/functions/api/almacen.js:63` (guarda el mime tal como llega), `supabase/functions/api/index.js:280` (lo devuelve), `js/ui.js:237` y `js/ui.js:244` (lo pega sin escapar en `src`/`href`).
- **Quién y qué:** un **líder** (o cualquier rol que suba comprobantes) envía `archivo.mime = 'image/png;x" onerror="…" data-x="'`. Cuando el tesorero, el pastor o el administrador abre esa boleta, el texto rompe el atributo `src` de la imagen y agrega atributos y HTML propios. También se aceptan `image/svg+xml` y otros tipos de imagen poco comunes.
- **Cómo lo verifiqué:** en la demo, como `jovenes`, con `addMovMinisterio` y ese mime. Después, como tesorero, con `verArchivo(id)`. El HTML resultante quedó `<img src="data:image/png;x" onerror="window.__xss=1" data-x=";base64,AAAA">`. El atributo quedó insertado, pero **la CSP de `index.html:7` bloqueó el script** (`script-src-attr inline`) y no se ejecutó. Si la CSP se debilitara alguna vez (por ejemplo, con `'unsafe-inline'`), el líder podría robar la sesión del tesorero y acceder a todos los diezmos. **No verificado en vivo:** si Supabase Storage acepta ese `contentType` (de todos modos, el mime que se devuelve sale de la fila `_archivos`, no de Storage).
- **Corrección:**
  1. En `guardarArchivo` (Core.js), aceptar solo una lista fija: `['image/jpeg','image/png','image/webp','image/heic','application/pdf']`.
  2. En `verArchivo` (ui.js), usar `esc()` en `f.mime` o, mejor, armar la URL con `URL.createObjectURL(new Blob([bytes], {type: mimeSeguro}))`.
  3. En el bucket `comprobantes`, configurar `allowed_mime_types` con esa misma lista.

### M2 · Media · Las acciones de WhatsApp no exigen el cambio de contraseña pendiente
- **Dónde:** `supabase/functions/api/index.js:207-210`. Para revisar la sesión se usa `core.handle('me', …)`, y `me` tiene `pending: true` (`Core.js:2483`).
- **Quién y qué:** un tesorero, pastor o administrador con **contraseña temporal sin cambiar** (por ejemplo, alguien que supo la contraseña temporal antes que el dueño) puede `enviarWhatsapp`, `wspReiniciar` (borra el registro de envíos del año), `wspRespuestas` (lee los mensajes y números de los hermanos) y `wspRespuestasLeidas`. Las demás acciones sí lo bloquean.
- **Cómo lo verifiqué:** en la demo creé un tesorero con contraseña temporal. `me` respondió `ok` (con `debeCambiarPass: true`), mientras que `getData` y `getCambios` respondieron `CHANGE_PASS`. El código de `index.js` se revisó leyéndolo (**no verificado en vivo**).
- **Corrección:** en `whatsapp()`, después de `me`, agregar `if (u.debeCambiarPass) return { ok:false, error:'Debes cambiar tu contraseña antes de continuar', code:'CHANGE_PASS' }`. Otra opción es agregar a `ACTIONS` de Core una acción `wsp` sin `pending`, con `role: T`, y revisar la sesión con ella (así se hizo con `getCambios`).

### M3 · Media · La repetición por `idSolicitud` entrega resultados sin revisar la sesión y guarda tokens de sesión en la base
- **Dónde:** `supabase/functions/api/index.js:305-307` y `365-367` (si el id ya existe, se responde con el resultado guardado **antes** de revisar el token), `index.js:396-401` (se guarda el resultado de cualquier escritura de menos de 20 KB). `js/api.js` manda `idSolicitud` en **todas** las llamadas, también en `login`, `loginGoogle`, `loginMicrosoft` y `cambiarPassword`.
- **Quién y qué:** el resultado de `login` y `cambiarPassword` es `{ token, user }`. Por eso, en la tabla `_solicitudes` quedan **tokens de sesión válidos en texto plano** durante 2 días. Además, **cualquier persona sin cuenta** que conozca un `idSolicitud` (un UUID al azar, difícil de adivinar, pero que puede filtrarse por registros, extensiones o capturas de las herramientas del navegador) recibe ese resultado: un token o, por ejemplo, la ficha completa de un miembro devuelta por `saveMiembro`. El id tampoco queda ligado al usuario ni a la acción.
- **Cómo lo verifiqué:** leyendo el código (**no verificado en vivo**, porque la demo no usa `idSolicitud`).
- **Corrección:**
  1. No guardar el resultado de las acciones públicas ni de las de sesión: si `a.pub` o la acción es `cambiarPassword` o `cerrarSesiones`, guardar `resultado: null`.
  2. Guardar en `_solicitudes` el `usuarioId` y la `action`, y responder la repetición solo si el token actual corresponde a ese usuario y a esa acción. Basta con mover la comprobación después de `verifyToken`.
  3. No mandar `idSolicitud` en `login*` desde `js/api.js`.

### M4 · Media · Un líder o la secretaría pueden desviar el resumen de diezmos por WhatsApp a otro celular
- **Dónde:** `backend/Core.js:1121-1137` (`saveIntegrante` → `completar`: el líder escribe celular, correo y fecha de nacimiento en la ficha de Miembros si están vacíos), `Core.js:2504` (`saveMiembro` lo permite a la secretaría). El envío va al celular de la ficha (`index.js:247`), y la página muestra el número de destino solo como `title` del botón (`js/views/diezmosWsp.js:351`).
- **Quién y qué:**
  - Un **líder** cuyo listado tenga un integrante enlazado a un miembro **sin celular** puede poner su propio número en esa ficha. Cuando tesorería envía el resumen anual de diezmos (también con el envío masivo), los montos de ese hermano llegan al líder.
  - La **secretaría** (que no debe ver dinero) puede cambiar el celular de **cualquier** miembro y lograr lo mismo.
- **Cómo lo verifiqué:** en la demo, como `jovenes`, `saveIntegrante({id, completar:{celular:…}})` dejó el celular en la ficha de un miembro que tiene 10 diezmos registrados. Como `secretaria`, `saveMiembro` cambió el celular de un miembro que diezma. El envío real por Meta no se probó.
- **Corrección:**
  1. Que `completar` desde un líder **no** escriba el celular. Si se quiere mantener, que quede como "celular propuesto" para que tesorería lo confirme.
  2. En la pantalla de WhatsApp, mostrar el número de destino a la vista (últimos 4 dígitos) y avisar "el celular cambió hace menos de N días, por …" usando el historial de cambios.
  3. Opcional: guardar en `_wsp` quién y cuándo cambió el celular antes de un envío.

### B1 · Baja · El respaldo diario copia el hash y el salt de las contraseñas a la planilla de Google
- **Dónde:** `backend/Supabase.js:124-135` (copia `TesoCore.TABLES`, incluida `Usuarios` con `salt` y `hash`). Además, `getData` entrega `extra.sheetUrl` a tesorero, pastor y administración (`index.js:385`, botón "Abrir planilla" en `js/app.js:290`).
- **Qué:** quien tenga acceso a esa planilla puede intentar adivinar sin conexión la contraseña del administrador (el resto entra con Google o Microsoft).
- **Corrección:** en el respaldo, vaciar `salt`, `hash` y `sesionDesde` de `Usuarios`. Revisar que la planilla no esté compartida con "cualquiera con el enlace". **No verificado en vivo.**

### B2 · Baja · Hash de contraseñas débil para un ataque sin conexión
- **Dónde:** `backend/Core.js:147-153` (3000 vueltas de SHA-256 con salt).
- **Qué:** si se filtran la base o la planilla, una contraseña débil se adivina rápido. En línea está protegido por el límite de intentos.
- **Corrección:** subir a PBKDF2-SHA256 con 300.000 o más iteraciones (en Deno, `crypto.subtle`) y migrar al ingresar, como ya se hace con `v2$`. Con el ingreso por Google o Microsoft, solo afecta al administrador.

### B3 · Baja · Cualquiera puede bloquear al administrador 15 minutos
- **Dónde:** `backend/Core.js:358-376` (5 fallos por **nombre de usuario** bloquean 15 minutos, sin importar desde dónde se intente).
- **Quién:** alguien sin cuenta que conozca el usuario `admin` puede dejarlo sin entrar con contraseña de forma continua. El ingreso con Google sigue funcionando para los demás. Cada nombre de usuario inventado crea además una fila en `_limites`.
- **Corrección:** aceptar el bloqueo, pero dejar al administrador entrar también con Google o Microsoft. Si se quiere, agregar un límite por IP en `index.js` (cabecera `x-forwarded-for`).

### B4 · Baja · Se puede saber si un nombre de usuario existe midiendo el tiempo de respuesta
- **Dónde:** `backend/Core.js:373-374`. Si el usuario no existe, no se calcula el hash (3000 vueltas). Si existe, sí.
- **Corrección:** calcular siempre un hash ficticio cuando el usuario no existe.

### B5 · Baja · La comparación de `hub.verify_token` no es de tiempo constante
- **Dónde:** `supabase/functions/api/index.js:289`.
- **Corrección:** usar `timingSafeEqual`, como en la firma `x-hub-signature-256`. El riesgo es mínimo porque la clave solo sirve para registrar el aviso.

### B6 · Baja · Sin protección si falta `TESO_SECRET`
- **Dónde:** `supabase/functions/api/index.js:19`. Si el secreto no está configurado, el HMAC se calcula con la clave `"undefined"` y cualquiera podría fabricar tokens.
- **Corrección:** al inicio, `if (!SECRETO || SECRETO.length < 32) throw new Error('Falta TESO_SECRET')`. **No verificado en vivo** (se asume que está configurado).

### B7 · Baja · Microsoft: el correo se toma de `email` o de `preferred_username`
- **Dónde:** `supabase/functions/api/index.js:37`.
- **Qué:** la firma, el emisor, la audiencia y `tid` se revisan bien. Para cuentas personales, Microsoft no garantiza en el token que `email` esté verificado (no hay `email_verified`). El riesgo es bajo porque Microsoft verifica los alias al crearlos.
- **Corrección:** preferir `preferred_username` (el nombre de inicio de sesión de la cuenta personal) o pedir el claim opcional `xms_edov`. **No verificado en vivo.**

### B8 · Baja · Sin límite de tamaño ni de cantidad de envíos
- **Dónde:** `supabase/functions/api/index.js:295` (`req.text()` sin tope propio; el comprobante se valida recién en Core a 11 MB en base64) y `index.js:242-272` (`enviarWhatsapp` sin límite por minuto).
- **Quién:** un usuario con sesión, o alguien con una solicitud grande, podría gastar recursos. El tesorero podría enviar muchos mensajes de plantilla (con costo en Meta).
- **Corrección:** rechazar solicitudes de más de 12 MB (`content-length`) y limitar `enviarWhatsapp` por usuario (por ejemplo, 60 por minuto).

### B9 · Baja · Datos personales del tesorero en el código público
- **Dónde:** `supabase/functions/api/index.js:103` (texto por defecto de `WSP_RESPUESTA` con nombre y celular). El repositorio está en GitHub.
- **Corrección:** dejar el texto solo en el secreto `WSP_RESPUESTA` y poner un texto genérico por defecto.

### B10 · Baja · La CSP permite más de lo necesario
- **Dónde:** `index.html:7`. `script-src` admite **todo** `cdnjs.cloudflare.com` (solo se usa Chart.js, que ya tiene SRI). `connect-src` todavía incluye `script.google.com` y `script.googleusercontent.com`, que ya no se usan.
- **Corrección:** limitar a `https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/` y quitar los dominios de Apps Script. Agregar `frame-ancestors` no sirve en una etiqueta meta: si se quiere evitar que la página se muestre dentro de otro sitio (clickjacking), haría falta un hosting con cabeceras propias (GitHub Pages no lo permite).

---

## Revisado y correcto

- **Permisos por acción** (probados en la demo con todos los roles):
  - Un líder no puede crear, editar ni borrar movimientos, rendiciones, integrantes, actividades ni asistencias de **otro** ministerio. Tampoco revisa rendiciones, transfiere, ve el historial, toca miembros ni diezmos, enlaza fichas (`agregarMiembrosIntegrantes`, `miembroId` en `saveIntegrante` se ignora), crea actividades generales, usuarios, ministerios ni la configuración.
  - Un tesorero que **lidera** un ministerio no puede aprobar ni observar su rendición, transferir forzado, hacer un aporte, anular transferencias o aportes, importar su historial, cambiar el ítem o el presupuesto, ni editar meses enviados o aprobados.
  - La secretaría no accede a dinero (movimientos, rendiciones, diezmos, historial) ni elimina miembros.
  - El líder de discipulado solo toca su grupo, no enlaza ni quita miembros y no ve dinero.
  - Solo el administrador gestiona usuarios (tesorero y pastor reciben `FORBIDDEN` mientras haya un administrador activo).
  - Acciones raras (`__proto__`, `constructor`) responden con un error genérico.
- **Datos por rol** (`getData`): ningún rol recibe `hash`, `salt` ni `sesionDesde`. El líder solo recibe su ministerio, sin miembros, diezmos, movimientos generales ni configuración de caja. El tesorero no recibe asistencia ni discipulados (salvo la asistencia de los ministerios que lidera). La secretaría no recibe dinero ni los contactos de los listados de ministerios. El de discipulado recibe solo su grupo. `getCambios` lo filtra `limpiarCambios` (el tesorero no ve asistencia) y en el servidor exige contraseña al día.
- **Sesiones:** el token tiene firma HMAC (comparación en tiempo constante), vence en 7 días, se invalida al cambiar la contraseña, al desactivar el usuario y con "cerrar sesión en todos los dispositivos". `debeCambiarPass` bloquea todas las acciones de Core salvo `me`, `cerrarSesiones` y `cambiarPassword`. El intento de ingreso fallido guarda el contador con su propia versión (no se puede saltar en paralelo).
- **Google y Microsoft:** se verifican firma (JWKS), emisor, audiencia y vigencia. En Google, además, `email_verified`. En Microsoft, el inquilino personal (`tid`). Un correo que esté en dos usuarios no entra. Los inactivos no entran. `saveUsuario` impide repetir correos (principal o alternativo) entre usuarios.
- **Webhook de WhatsApp:** firma `x-hub-signature-256` con HMAC de `WSP_APP_SECRET` en tiempo constante, ignorada si falta el secreto. Los mensajes entrantes se cortan a 2000 caracteres y se muestran con `esc()`. Los envíos van solo al celular de la ficha (ver M4). Los secretos `WSP_*` no llegan a la página (solo los nombres de las plantillas).
- **Errores del servidor:** sin detalles internos salvo con `TESO_DEBUG=1`. `console.error` no registra tokens ni contraseñas.
- **Base de datos:** `filas` y `estado` tienen RLS activado y sin permisos para `anon` ni `authenticated`. Todas las funciones `teso_*` son `security definer` con `search_path = public` fijo, revocadas a `public`, `anon` y `authenticated`, y otorgadas solo a `service_role`. El bucket `comprobantes` es privado (10 MB).
- **Comprobantes:** el líder solo descarga los de movimientos de su ministerio. La administración, solo archivos enlazados a un registro. La ruta en Storage se arma con caracteres seguros.
- **XSS en la página:** sembré `<b data-xss>` en nombres, notas, descripciones, motivos, actividades, grupos, visitas, medios, comentarios de rendición, usuarios, ministerios y configuración. Recorrí como administrador Inicio, Tesorería, Ministerios y su detalle, Rendiciones, Diezmos, Miembros, Asistencia (cultos, discipulados y ministerio), Configuración (con su historial de cambios) y Perfil: **nada se interpretó como HTML** (todo pasa por `esc()`). La única excepción es el mime de M1.
- **Secretos en el repositorio:** `js/config.js` solo tiene la URL de la función y los ID públicos de Google y Microsoft. `.gitignore` excluye `EXCELS/`, `*.xlsx`, `.clasp.json` y `scripts/supabase-secreto.mjs`. Revisé el historial de git (122 commits) con búsquedas de claves `service_role`, JWT, tokens de Meta y asignaciones de secretos: no hay ninguna.

## No verificado (solo existe en el servidor real)

- Todo `supabase/functions/api/index.js` (CORS, `idSolicitud`, WhatsApp, `getCambios`, descarga de comprobantes, ingreso con Google y Microsoft): lo revisé leyendo el código. La demo ejecuta Core.js, no `index.js`.
- Que las migraciones estén aplicadas tal como están en el repositorio, que no haya políticas RLS agregadas a mano y que el bucket siga privado (revisar en Supabase → Database → Policies y Storage).
- Que `TESO_SECRET`, `WSP_APP_SECRET` y `WSP_VERIFICAR` estén configurados y sean largos.
- Si Supabase Storage acepta un `contentType` con comillas (M1).
- El límite de intentos de ingreso (la demo no lo activa: no tiene `env.limites`).
- Quién tiene acceso a la planilla de respaldo y al proyecto de Apps Script, que guarda la clave `service_role` en sus propiedades.
