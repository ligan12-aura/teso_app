// Función "api" (Supabase Edge Function): reemplaza a Google Apps Script.
// Recibe las mismas consultas que antes ({ action, payload, token }) y corre la misma lógica (core.js,
// generado desde backend/Core.js con `node scripts/supabase-core.mjs`).
//
// Los datos se leen y guardan con funciones de la base de datos (teso_leer / teso_guardar) llamadas por HTTP:
// la conexión directa a Postgres dejaba algunas consultas colgadas (30-60 s) tras unos segundos sin uso.
// Escrituras simultáneas: se guarda solo si nadie guardó desde que se leyó (versión); si no, se repite.
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@5.9.6';
import TesoCore from './core.js';
import { crearAlmacen, crearLimites, crearArchivos } from './almacen.js';

const supa = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const BUCKET = 'comprobantes';
const SECRETO = Deno.env.get('TESO_SECRET');
const SHEET_URL = Deno.env.get('SHEET_URL') || '';
const ZONA = 'America/Santiago';
const INTENTOS = 4;
// Ingreso con Google: ID de cliente OAuth (público). Con él configurado, la contraseña queda solo para el administrador.
const GOOGLE_CLIENT_ID = Deno.env.get('GOOGLE_CLIENT_ID') || '';
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
// Ingreso con Microsoft (cuentas personales: Hotmail, Outlook, Live): ID de la aplicación registrada en Microsoft Entra
const MS_CLIENT_ID = Deno.env.get('MS_CLIENT_ID') || '';
const MS_TENANT_PERSONAL = '9188040d-6c67-4c5b-b112-36a304b66dad'; // inquilino de las cuentas personales de Microsoft
const MS_JWKS = createRemoteJWKSet(new URL('https://login.microsoftonline.com/consumers/discovery/v2.0/keys'));
// Verifica la credencial de Microsoft (firma, emisor de cuentas personales, destinatario y vigencia)
async function identidadMicrosoft(credential) {
  if (!MS_CLIENT_ID || !credential) return null;
  try {
    const { payload } = await jwtVerify(String(credential), MS_JWKS, { issuer: `https://login.microsoftonline.com/${MS_TENANT_PERSONAL}/v2.0`, audience: MS_CLIENT_ID });
    if (payload.tid !== MS_TENANT_PERSONAL) return null;
    // en una cuenta personal, preferred_username es el correo con que se ingresa a la cuenta (Microsoft lo verifica al
    // crearla). "email" es un dato editable del perfil: solo se acepta si coincide con el de ingreso.
    const correo = String(payload.preferred_username || '').toLowerCase();
    if (payload.email && String(payload.email).toLowerCase() !== correo) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return null;
    return { email: correo, nombre: String(payload.name || '') };
  } catch { return null; }
}

// Verifica la credencial que entrega el botón de Google (firma, emisor, destinatario, vigencia y correo verificado)
async function identidadGoogle(credential) {
  if (!GOOGLE_CLIENT_ID || !credential) return null;
  try {
    const { payload } = await jwtVerify(String(credential), GOOGLE_JWKS, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: GOOGLE_CLIENT_ID });
    if (!payload.email || payload.email_verified !== true) return null;
    return { email: String(payload.email).toLowerCase(), nombre: String(payload.name || '') };
  } catch { return null; }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info'
};
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', ...extra } });
// Diagnóstico de tiempos (cabecera Server-Timing): cuánto tarda cada paso de la consulta
const ARRANQUE = Date.now();
let consultas = 0;

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const base64ABytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
function bytesABase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ¿la acción escribe?
const coreInfo = TesoCore.create({ store: { read: () => [] }, files: {}, crypto: {}, uuid: () => '', now: () => '', today: hoy, secret: 'x' });

const CONFLICTO = new Error('conflicto');
async function leer() {
  const { data, error } = await supa.rpc('teso_leer');
  if (error) throw new Error('No se pudieron leer los datos: ' + error.message);
  return data;
}
// versiones leídas: la de los datos y la del contador de intentos de ingreso. Si alguien guardó después en
// ese grupo, se rechaza (TESO_CONFLICTO) y se repite con los datos nuevos.
async function guardarCambios(version, versionLimites, { guardar, borrar }) {
  if (!guardar.length && !borrar.length) return;
  const { error } = await supa.rpc('teso_guardar', { version_leida: version, version_limites_leida: versionLimites, guardar, borrar });
  if (!error) return;
  if (/TESO_CONFLICTO/.test(error.message || '')) throw CONFLICTO;
  if (/lock timeout|canceling statement/i.test(error.message || '')) { const e = new Error('ocupado'); e.ocupado = true; throw e; }
  throw new Error('No se pudo guardar: ' + error.message);
}

// ---------------- WhatsApp (API oficial de Meta: WhatsApp Cloud API) ----------------
// Reportes de diezmos enviados desde el servidor con una plantilla aprobada por Meta. Solo tesorería, pastor y
// administración; solo al celular registrado en la ficha del miembro; cada envío queda registrado (tabla _wsp).
const WSP_TOKEN = Deno.env.get('WSP_TOKEN') || '';
const WSP_PHONE_ID = Deno.env.get('WSP_PHONE_ID') || '';
const WSP_PLANTILLA = Deno.env.get('WSP_PLANTILLA') || 'resumen_diezmos';
const WSP_IDIOMA = Deno.env.get('WSP_IDIOMA') || 'es';
// Plantilla opcional en plural para los matrimonios (Les compartimos… sus diezmos…); sin ella se usa la general
const WSP_PLANTILLA_PLURAL = Deno.env.get('WSP_PLANTILLA_PLURAL') || '';
const MAX_RESPUESTAS = 300; // respuestas guardadas (las más antiguas se borran)
// Recordatorio de la ofrenda pro templo a los comprometidos atrasados: plantilla aprobada por Meta (WSP_PLANTILLA_TEMPLO)
const WSP_PLANTILLA_TEMPLO = Deno.env.get('WSP_PLANTILLA_TEMPLO') || '';
const WSP_ACCIONES = { wspEstado: 1, enviarWhatsapp: 1, wspReiniciar: 1, wspRespuestas: 1, wspRespuestasLeidas: 1, temploEstado: 1, enviarRecordatorioTemplo: 1 };
// Respuesta automática a quien escriba al número de la iglesia (una vez al día por persona; gratis dentro de 24 h)
const WSP_RESPUESTA = Deno.env.get('WSP_RESPUESTA') || 'Hola, este número es solo para envíos automáticos de la Tesorería de la Iglesia Bautista El Redentor y aquí no se revisan los mensajes. Para cualquier duda o consulta, contacta directamente al tesorero Miguel Argomedo: +56 9 8519 5729. ¡Bendiciones!';

async function enviarTextoWsp(numero, texto) {
  const res = await fetch(`https://graph.facebook.com/v21.0/${WSP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${WSP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: numero, type: 'text', text: { body: texto } })
  }).catch(() => null);
  if (!res || !res.ok) console.error('respuesta automática no enviada', res ? JSON.stringify(await res.json().catch(() => ({}))) : 'sin respuesta');
}
const textoEntrante = (m) => {
  if (m.type === 'text') return (m.text && m.text.body) || '';
  if (m.type === 'button') return (m.button && m.button.text) || '[botón]';
  if (m.type === 'interactive') return (m.interactive && ((m.interactive.button_reply && m.interactive.button_reply.title) || (m.interactive.list_reply && m.interactive.list_reply.title))) || '[respuesta]';
  if (m.type === 'reaction') return `[reaccionó ${(m.reaction && m.reaction.emoji) || ''}]`;
  return { image: '[foto]', audio: '[audio]', video: '[video]', document: '[documento]', sticker: '[sticker]', location: '[ubicación]', contacts: '[contacto]' }[m.type] || `[${m.type || 'mensaje'}]`;
};
// Avisos de entrega (webhook de Meta): WSP_VERIFICAR es la clave que se escribe en Meta al conectar el aviso;
// WSP_APP_SECRET es la clave secreta de la app de Meta, con la que se comprueba que cada aviso viene de Meta.
const WSP_VERIFICAR = Deno.env.get('WSP_VERIFICAR') || '';
const WSP_APP_SECRET = Deno.env.get('WSP_APP_SECRET') || '';
const ORDEN_ESTADO = { sent: 1, delivered: 2, read: 3, failed: 4 };

async function avisoMeta(texto, firma) {
  if (!WSP_APP_SECRET) { console.error('aviso de WhatsApp ignorado: falta WSP_APP_SECRET'); return; }
  const esperado = Buffer.from('sha256=' + createHmac('sha256', WSP_APP_SECRET).update(texto, 'utf8').digest('hex'));
  const recibido = Buffer.from(String(firma || ''));
  if (recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) { console.error('aviso de WhatsApp con firma inválida'); return; }
  let body; try { body = JSON.parse(texto); } catch { return; }
  const estados = [], entrantes = [];
  (body.entry || []).forEach((e) => (e.changes || []).forEach((c) => {
    const v = c.value || {};
    (v.statuses || []).forEach((st) => estados.push(st));
    const perfil = {};
    (v.contacts || []).forEach((k) => { perfil[k.wa_id] = (k.profile && k.profile.name) || ''; });
    (v.messages || []).forEach((m) => entrantes.push({ m, perfil: perfil[m.from] || '' }));
  }));
  if (!estados.length && !entrantes.length) return;
  let contestar = [];
  for (let intento = 1; intento <= INTENTOS; intento++) {
    const { version, version_limites: versionLimites, filas } = await leer();
    const alm = crearAlmacen(filas);
    let cambio = false;
    contestar = [];
    // respuestas de los hermanos: se guardan para verlas en la página y se contestan una vez al día
    const dia = hoy();
    for (const { m, perfil } of entrantes) {
      if (!m.id || alm.store.read('_wsp_resp').some((x) => x.id === m.id)) continue;
      const de = String(m.from || '').replace(/\D/g, '');
      const mb = alm.store.read('Miembros').find((x) => numeroWsp(x.celular) === de);
      alm.store.insert('_wsp_resp', {
        id: m.id, de, perfil: String(perfil).slice(0, 80), miembroId: mb ? mb.id : '', nombre: mb ? mb.nombre : '',
        texto: String(textoEntrante(m)).slice(0, 2000), t: new Date((+m.timestamp || Date.now() / 1000) * 1000).toISOString(), leido: false
      });
      cambio = true;
      // se guardan solo las más recientes; las marcas de respuesta automática de días anteriores se borran
      const resp = alm.store.read('_wsp_resp');
      if (resp.length > MAX_RESPUESTAS) resp.slice().sort((a, b) => String(a.t).localeCompare(String(b.t))).slice(0, resp.length - MAX_RESPUESTAS).forEach((x) => alm.store.remove('_wsp_resp', x.id));
      alm.store.read('_wsp_auto').filter((x) => x.dia !== dia).map((x) => x.id).forEach((id) => alm.store.remove('_wsp_auto', id));
      const ya = alm.store.read('_wsp_auto').find((x) => x.id === de);
      if (de && (!ya || ya.dia !== dia) && !contestar.includes(de)) {
        if (ya) alm.store.update('_wsp_auto', de, { id: de, dia }); else alm.store.insert('_wsp_auto', { id: de, dia });
        contestar.push(de);
      }
    }
    for (const st of estados) {
      const r = alm.store.read('_wsp').find((x) => x.wamid && x.wamid === st.id);
      if (!r) continue;
      // los avisos pueden llegar desordenados: un estado no retrocede (leído no vuelve a entregado)
      if ((ORDEN_ESTADO[st.status] || 0) <= (ORDEN_ESTADO[r.estado] || 0)) continue;
      const err = (st.errors || [])[0];
      const detalle = err ? `${err.code || ''} ${(err.error_data && err.error_data.details) || err.message || err.title || ''}`.trim().slice(0, 300) : '';
      if (err) console.error('whatsapp no entregado', JSON.stringify(err));
      alm.store.update('_wsp', r.id, { ...r, estado: st.status, estadoT: new Date((+st.timestamp || Date.now() / 1000) * 1000).toISOString(), error: detalle });
      cambio = true;
    }
    if (!cambio) return;
    try { await guardarCambios(version, versionLimites, alm.cambios()); break; } catch (e) { if (e === CONFLICTO && intento < INTENTOS) continue; throw e; }
  }
  if (WSP_TOKEN && WSP_PHONE_ID) for (const de of contestar) await enviarTextoWsp(de, WSP_RESPUESTA);
}
function numeroWsp(cel) {
  const d = String(cel || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('569')) return d;
  if (d.length === 9 && d.startsWith('9')) return '56' + d;
  if (d.length === 8) return '569' + d;
  if (d.length >= 10 && d.length <= 15 && !d.startsWith('0')) return d;
  return null;
}
// Meta no acepta saltos de línea ni tabulaciones en los datos de una plantilla, ni datos vacíos
const datoPlantilla = (t) => (String(t ?? '').replace(/\s*\n\s*/g, ' · ').replace(/\t/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 600) || '—');

async function whatsapp(action, body) {
  for (let intento = 1; intento <= INTENTOS; intento++) {
    const { version, version_limites: versionLimites, filas } = await leer();
    const alm = crearAlmacen(filas);
    const core = TesoCore.create({
      store: alm.store, files: {}, today: hoy, now: () => new Date().toISOString(), uuid: () => crypto.randomUUID(), secret: SECRETO,
      crypto: {
        sha256Hex: (s) => createHash('sha256').update(String(s), 'utf8').digest('hex'),
        hmacHex: (m, k) => createHmac('sha256', String(k)).update(String(m), 'utf8').digest('hex')
      },
      limites: crearLimites(alm.store)
    });
    const yo = core.handle('me', {}, body.token);
    if (!yo.ok) return yo;
    const u = yo.data.user;
    if (u.debeCambiarPass) return { ok: false, error: 'Debes cambiar tu contraseña antes de continuar', code: 'CHANGE_PASS' };
    if (['admin', 'tesorero', 'pastor'].indexOf(u.rol) < 0) return { ok: false, error: 'No tienes permiso para esta acción', code: 'FORBIDDEN' };
    const p = body.payload || {};
    // respuestas recibidas (las más recientes primero) y marcarlas como leídas
    if (action === 'wspRespuestas') {
      const lista = alm.store.read('_wsp_resp').slice().sort((a, b) => String(b.t).localeCompare(String(a.t))).slice(0, 200)
        .map((x) => ({ id: x.id, nombre: x.nombre || '', perfil: x.perfil || '', numero: x.de ? '+' + x.de : '', texto: x.texto, t: x.t, leido: !!x.leido }));
      return { ok: true, data: { respuestas: lista } };
    }
    if (action === 'wspRespuestasLeidas') {
      const sin = alm.store.read('_wsp_resp').filter((x) => !x.leido);
      sin.forEach((x) => alm.store.update('_wsp_resp', x.id, { ...x, leido: true, leidoPor: u.id }));
      if (sin.length) { try { await guardarCambios(version, versionLimites, alm.cambios()); } catch (e) { if (e === CONFLICTO && intento < INTENTOS) continue; throw e; } }
      return { ok: true, data: { marcadas: sin.length } };
    }
    // los recordatorios pro templo se registran por mes ("templo-AAAA-MM"); los resúmenes de diezmos, por año
    const templo = action === 'temploEstado' || action === 'enviarRecordatorioTemplo';
    const anio = templo
      ? (/^\d{4}-\d{2}$/.test(String(p.mes)) ? 'templo-' + String(p.mes) : '')
      : (/^\d{4}$/.test(String(p.anio)) ? String(p.anio) : '');
    if (!anio) return { ok: false, error: templo ? 'Mes inválido' : 'Año inválido', code: 'ERR' };
    const activo = !!(WSP_TOKEN && WSP_PHONE_ID && (!templo || WSP_PLANTILLA_TEMPLO));
    const deAnio = alm.store.read('_wsp').filter((x) => x.anio === anio);

    if (action === 'temploEstado') {
      const enviados = {}, estados = {};
      deAnio.forEach((x) => {
        enviados[x.clave] = String(x.t || '').slice(0, 10);
        if (x.estado) estados[x.clave] = { estado: x.estado, error: x.error || '' };
      });
      return { ok: true, data: { activo, enviados, estados, plantilla: WSP_PLANTILLA_TEMPLO } };
    }

    if (action === 'wspEstado') {
      const enviados = {}, estados = {};
      deAnio.forEach((x) => {
        enviados[x.clave] = String(x.t || '').slice(0, 10);
        if (x.estado) estados[x.clave] = { estado: x.estado, error: x.error || '' };
      });
      return { ok: true, data: { activo, enviados, estados, avisos: !!(WSP_APP_SECRET && WSP_VERIFICAR), plantilla: WSP_PLANTILLA, plantillaPlural: WSP_PLANTILLA_PLURAL, sinLeer: alm.store.read('_wsp_resp').filter((x) => !x.leido).length } };
    }
    if (action === 'wspReiniciar') {
      deAnio.forEach((x) => alm.store.remove('_wsp', x.id));
      try { await guardarCambios(version, versionLimites, alm.cambios()); } catch (e) { if (e === CONFLICTO && intento < INTENTOS) continue; throw e; }
      return { ok: true, data: { reiniciados: deAnio.length } };
    }
    // enviarWhatsapp / enviarRecordatorioTemplo
    if (!activo) return { ok: false, error: templo ? 'El recordatorio automático aún no está configurado (falta la plantilla aprobada por Meta).' : 'El envío automático por WhatsApp aún no está configurado.', code: 'ERR' };
    const clave = String(p.clave || '').slice(0, 200);
    const mb = alm.store.read('Miembros').find((x) => x.id === String(p.miembroId || ''));
    if (!mb || !clave) return { ok: false, error: 'Miembro no encontrado', code: 'ERR' };
    // el recordatorio va solo a quien tiene un compromiso pro templo vigente
    if (templo && !alm.store.read('CompromisosTemplo').some((c) => (c.miembroId === mb.id || c.conyugeId === mb.id) && (c.activo === true || c.activo === 'true'))) return { ok: false, error: `${mb.nombre} no tiene un compromiso pro templo vigente.`, code: 'ERR' };
    const numero = numeroWsp(mb.celular);
    if (!numero) return { ok: false, error: `${mb.nombre} no tiene un celular válido en su ficha.`, code: 'ERR' };
    // un celular cambiado por alguien que no es de tesorería se confirma antes de enviarle sus diezmos
    if (mb.celularRevisar === 'si') return { ok: false, error: `El celular de ${mb.nombre} fue cambiado por otra persona: confírmalo en la lista antes de enviar.`, code: 'ERR' };
    // tope de envíos por minuto (protege el número de la iglesia ante un uso indebido)
    const haceUnMinuto = new Date(Date.now() - 60000).toISOString();
    if (intento === 1 && alm.store.read('_wsp').filter((x) => String(x.t || '') > haceUnMinuto).length >= 30) return { ok: false, error: 'Se enviaron muchos mensajes en el último minuto. Espera un momento y sigue.', code: 'ERR' };
    const params = (Array.isArray(p.parametros) ? p.parametros : []).slice(0, 10).map(datoPlantilla);
    if (intento === 1) {
      // el mensaje se envía una sola vez; si al registrar el envío otra consulta guardó antes, solo se repite el registro
      const res = await fetch(`https://graph.facebook.com/v21.0/${WSP_PHONE_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${WSP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp', to: numero, type: 'template',
          template: { name: templo ? WSP_PLANTILLA_TEMPLO : p.plural && WSP_PLANTILLA_PLURAL ? WSP_PLANTILLA_PLURAL : WSP_PLANTILLA, language: { code: WSP_IDIOMA }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] }
        })
      }).catch(() => null);
      const r = res && (await res.json().catch(() => null));
      if (!res || !res.ok) {
        const m = r?.error?.error_user_msg || r?.error?.message || 'sin respuesta';
        console.error('whatsapp', JSON.stringify(r?.error || {}));
        return { ok: false, error: `WhatsApp no envió el mensaje a ${mb.nombre}: ${m}`, code: 'ERR' };
      }
      body._wamid = r?.messages?.[0]?.id || '';
    }
    const id = anio + ':' + clave;
    const reg = { id, anio, clave, miembroId: mb.id, numero: numero.slice(-4), wamid: body._wamid, t: new Date().toISOString(), por: u.id, estado: '', error: '' };
    if (alm.store.read('_wsp').some((x) => x.id === id)) alm.store.update('_wsp', id, reg); else alm.store.insert('_wsp', reg);
    try { await guardarCambios(version, versionLimites, alm.cambios()); } catch (e) { if (e === CONFLICTO && intento < INTENTOS) continue; throw e; }
    return { ok: true, data: { enviado: true, fecha: reg.t.slice(0, 10) } };
  }
  return { ok: false, error: 'El sistema está ocupado en este momento. Espera unos segundos e intenta de nuevo.', code: 'OCUPADO' };
}

const MIMES_OK = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'];
async function descargar(info) {
  const { data, error } = await supa.storage.from(BUCKET).download(info.ruta);
  if (error || !data) throw new Error('No se pudo leer el comprobante');
  // el tipo guardado se entrega solo si es uno de los permitidos (los antiguos con otro tipo se descargan como archivo)
  const mime = MIMES_OK.includes(String(info.mime || '').toLowerCase()) ? String(info.mime).toLowerCase() : 'application/octet-stream';
  return { nombre: info.nombre, mime, base64: bytesABase64(new Uint8Array(await data.arrayBuffer())) };
}

// comparación en tiempo constante (no revela cuántos caracteres coinciden)
function igualSeguro(a, b) {
  const x = Buffer.from(String(a ?? ''), 'utf8'), y = Buffer.from(String(b ?? ''), 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}
const MAX_SOLICITUD = 12 * 1024 * 1024; // un comprobante de 8 MB en base64 más los datos
// acciones cuyo resultado no se guarda para repeticiones (entregan una sesión o la cambian)
const SIN_REPETICION = { login: 1, loginGoogle: 1, loginMicrosoft: 1, cambiarPassword: 1, cerrarSesiones: 1 };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  // B6: sin la clave para firmar las sesiones (o muy corta) el servidor no atiende
  if (!SECRETO || SECRETO.length < 24) {
    console.error('falta TESO_SECRET (o es muy corta): el servidor no atiende');
    return json({ ok: false, error: 'El servidor no está configurado. Avisa al administrador.', code: 'ERR' }, 503);
  }
  if (req.method === 'GET') {
    // Meta comprueba el aviso de entrega con la clave WSP_VERIFICAR
    const u = new URL(req.url);
    if (u.searchParams.get('hub.mode') === 'subscribe') {
      return WSP_VERIFICAR && igualSeguro(u.searchParams.get('hub.verify_token'), WSP_VERIFICAR)
        ? new Response(u.searchParams.get('hub.challenge') || '', { headers: { 'Content-Type': 'text/plain' } })
        : new Response('Clave incorrecta', { status: 403 });
    }
    return json({ ok: true, data: 'API de Tesorería El Redentor activa' });
  }
  if (Number(req.headers.get('content-length') || 0) > MAX_SOLICITUD) return json({ ok: false, error: 'La solicitud es demasiado grande (máx. 8 MB por comprobante).', code: 'ERR' }, 413);
  const texto = await req.text();
  if (texto.length > MAX_SOLICITUD) return json({ ok: false, error: 'La solicitud es demasiado grande (máx. 8 MB por comprobante).', code: 'ERR' }, 413);
  const firmaMeta = req.headers.get('x-hub-signature-256');
  if (firmaMeta) {
    try { await avisoMeta(texto, firmaMeta); } catch (e) { console.error('aviso de WhatsApp', e && e.stack ? e.stack : e); }
    return new Response('ok');
  }
  let body;
  try { body = JSON.parse(texto); } catch { return json({ ok: false, error: 'Solicitud inválida' }); }
  const action = String(body.action || '');
  // identificador de la solicitud (lo manda la página): si una escritura se repite con el mismo id
  // (p. ej. tras un corte por demora), no se vuelve a aplicar
  const escribe = coreInfo.isWrite(action);
  const idSol = escribe && !SIN_REPETICION[action] && /^[A-Za-z0-9-]{8,64}$/.test(String(body.idSolicitud || '')) ? String(body.idSolicitud) : '';
  const uidToken = String(body.token || '').split('.')[0].slice(0, 40);
  const cred = body.payload && body.payload.credential;
  const idg = action === 'loginGoogle' ? await identidadGoogle(cred) : action === 'loginMicrosoft' ? await identidadMicrosoft(cred) : null;
  if (action === 'loginGoogle' && !idg) return json({ ok: false, error: 'No se pudo verificar tu cuenta de Google. Intenta de nuevo.', code: 'ERR' });
  if (action === 'loginMicrosoft' && !idg) return json({ ok: false, error: 'No se pudo verificar tu cuenta de Microsoft. Intenta de nuevo.', code: 'ERR' });

  if (WSP_ACCIONES[action]) {
    try { return json(await whatsapp(action, body)); } catch (e) {
      console.error(action, e && e.stack ? e.stack : e);
      return json({ ok: false, error: e && e.ocupado ? 'El sistema está ocupado en este momento. Espera unos segundos e intenta de nuevo.' : 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.', code: 'ERR' });
    }
  }

  // Historial de cambios: las filas "_cambios" no se cargan con los datos (teso_leer las omite); se consultan aparte
  if (action === 'getCambios') {
    try {
      const { filas } = await leer();
      const alm = crearAlmacen(filas);
      const core = TesoCore.create({
        store: alm.store, files: {}, today: hoy, now: () => new Date().toISOString(), uuid: () => crypto.randomUUID(), secret: SECRETO,
        crypto: {
          sha256Hex: (s) => createHash('sha256').update(String(s), 'utf8').digest('hex'),
          hmacHex: (m, k) => createHmac('sha256', String(k)).update(String(m), 'utf8').digest('hex')
        },
        limites: crearLimites(alm.store)
      });
      // Core revisa la sesión, el rol y la contraseña pendiente igual que en cualquier acción
      const chequeo = core.handle('getCambios', {}, body.token);
      if (!chequeo.ok) return json(chequeo);
      const rol = core.handle('me', {}, body.token).data.user.rol;
      const p = body.payload || {};
      const { data, error } = await supa.rpc('teso_cambios', {
        limite: Math.min(Math.max(Number(p.limite) || 100, 1), 500),
        registro: p.registro ? String(p.registro).slice(0, 64) : null,
        antes_de: p.antesDe ? String(p.antesDe).slice(0, 40) : null,
        antes_id: p.antesId ? String(p.antesId).slice(0, 40) : null
      });
      if (error) throw new Error(error.message);
      // de vez en cuando se borran los registros de más de 3 años
      if (!p.antesDe && Math.random() < 0.1) supa.rpc('teso_limpiar_cambios', { anios: 3 }).then(() => {}, () => {});
      const lista = data || [];
      return json({ ok: true, data: { cambios: core.limpiarCambios(rol, lista), leidos: lista.length } });
    } catch (e) {
      console.error(action, e && e.stack ? e.stack : e);
      return json({ ok: false, error: 'No se pudo leer el historial de cambios. Intenta de nuevo en unos minutos.', code: 'ERR' });
    }
  }

  const t0 = Date.now(), marcas = [];
  const marca = (k) => marcas.push(`${k};dur=${Date.now() - t0}`);
  consultas++;
  const cabeceras = () => ({ 'Server-Timing': [`instancia;dur=${t0 - ARRANQUE}`, `n;dur=${consultas}`, ...marcas, `total;dur=${Date.now() - t0}`].join(', '), 'Access-Control-Expose-Headers': 'Server-Timing' });

  try {
    for (let intento = 1; intento <= INTENTOS; intento++) {
      const { version, version_limites: versionLimites, filas } = await leer();
      marca('lectura' + intento);
      const alm = crearAlmacen(filas);
      const arch = crearArchivos(alm.store, () => crypto.randomUUID());
      const core = TesoCore.create({
        store: alm.store,
        files: arch.files,
        crypto: {
          sha256Hex: (s) => createHash('sha256').update(String(s), 'utf8').digest('hex'),
          hmacHex: (m, k) => createHmac('sha256', String(k)).update(String(m), 'utf8').digest('hex')
        },
        uuid: () => crypto.randomUUID(),
        now: () => new Date().toISOString(),
        today: hoy,
        secret: SECRETO,
        limites: crearLimites(alm.store),
        // con ingreso por Google o Microsoft, la contraseña queda solo para el administrador
        soloGoogle: !!(GOOGLE_CLIENT_ID || MS_CLIENT_ID),
        identidadGoogle: idg,
        extra: SHEET_URL ? { sheetUrl: SHEET_URL } : {}
      });
      if (idSol) {
        // repetición de una escritura ya aplicada: solo para el mismo usuario (sesión válida) y la misma acción
        const previa = alm.store.read('_solicitudes').find((x) => x.id === idSol);
        if (previa) {
          const yo = core.handle('me', {}, body.token);
          if (!yo.ok) return json(yo, 200, cabeceras());
          if (previa.uid !== yo.data.user.id || previa.accion !== action) return json({ ok: false, error: 'Solicitud inválida', code: 'ERR' }, 200, cabeceras());
          return json({ ok: true, data: previa.resultado ?? {}, repetida: true }, 200, cabeceras());
        }
      }
      let r = core.handle(action, body.payload || {}, body.token);
      marca('logica');
      if (!r.ok) {
        // un error no guarda nada, salvo el contador de intentos fallidos de ingreso (con su versión:
        // intentos en paralelo se repiten con el contador al día, así el bloqueo no se salta)
        try { await guardarCambios(version, versionLimites, alm.cambios(['_limites'])); }
        catch (e) { if (e === CONFLICTO && intento < INTENTOS) { marca('reintento'); continue; } throw e; }
        return json(r, 200, cabeceras());
      }
      if (idSol) {
        // se recuerda la solicitud 2 días (con su respuesta, si es breve) y se olvidan las más antiguas
        const ahora = Date.now();
        alm.store.read('_solicitudes').filter((x) => !(x.t > ahora - 2 * 864e5)).forEach((x) => alm.store.remove('_solicitudes', x.id));
        const txt = JSON.stringify(r.data ?? null);
        alm.store.insert('_solicitudes', { id: idSol, t: ahora, uid: uidToken, accion: action, resultado: txt.length < 20000 ? r.data ?? null : null });
      }
      const subidos = [];
      try {
        for (const s of arch.pendientes.subir) {
          const { error } = await supa.storage.from(BUCKET).upload(s.ruta, base64ABytes(s.base64), { contentType: s.mime, upsert: false });
          if (error) throw new Error('No se pudo guardar el comprobante: ' + error.message);
          subidos.push(s.ruta);
        }
        await guardarCambios(version, versionLimites, alm.cambios());
      } catch (e) {
        // solo si con seguridad no se guardó (conflicto o falla al subir) se borran los comprobantes subidos:
        // ante otro error el guardado pudo haber ocurrido y esos comprobantes ya estarían enlazados
        const noSeGuardo = e === CONFLICTO || /comprobante/.test(String(e && e.message));
        if (subidos.length && noSeGuardo) await supa.storage.from(BUCKET).remove(subidos).catch(() => {});
        if (e === CONFLICTO && intento < INTENTOS) { marca('reintento'); continue; } // alguien guardó antes: se repite con los datos nuevos
        throw e;
      }
      marca('guardado');
      if (arch.pendientes.borrar.length) await supa.storage.from(BUCKET).remove(arch.pendientes.borrar).catch(() => {});
      // getArchivo: Core devuelve una marca; aquí se entrega el archivo
      if (r.data && r.data.__descargar) {
        const info = arch.infoDe(r.data.__descargar);
        if (!info) return json({ ok: false, error: 'El comprobante ya no está disponible', code: 'ERR' }, 200, cabeceras());
        r = { ok: true, data: await descargar(info) };
      }
      return json(r, 200, cabeceras());
    }
    throw CONFLICTO;
  } catch (e) {
    console.error(action, e && e.stack ? e.stack : e);
    if (e === CONFLICTO || (e && e.ocupado)) return json({ ok: false, error: 'El sistema está ocupado en este momento. Espera unos segundos e intenta de nuevo (revisa antes si ya se guardó).', code: 'OCUPADO' }, 200, cabeceras());
    return json({ ok: false, error: 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.', code: 'ERR', detalle: Deno.env.get('TESO_DEBUG') === '1' ? String(e && e.message) : undefined }, 200, cabeceras());
  }
});
