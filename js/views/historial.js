// Historial de cambios: quién modificó qué y cuándo (solo administrador, tesorero y pastor)
import { icon, esc, modal, emptyState, sinTildes, coincide, fecha, mesLargo, cap } from '../ui.js';
import { call } from '../api.js';

const ACCIONES = {
  cambiarPassword: 'Cambió su contraseña',
  addMovMinisterio: 'Registró un movimiento de ministerio', updateMovMinisterio: 'Editó un movimiento de ministerio', deleteMovMinisterio: 'Eliminó un movimiento de ministerio',
  enviarRendicion: 'Envió una rendición', retirarRendicion: 'Retiró una rendición', revisarRendicion: 'Revisó una rendición',
  transferirItem: 'Transfirió un ítem', anularTransferencia: 'Anuló la transferencia de un ítem',
  transferirAMinisterio: 'Transfirió a un ministerio', anularAporte: 'Anuló una transferencia a un ministerio',
  addMovGeneral: 'Registró un movimiento en Tesorería', addMovGeneralLote: 'Registró un culto', updateMovGeneral: 'Editó un movimiento de Tesorería', deleteMovGeneral: 'Eliminó un movimiento de Tesorería',
  importarMovimientos: 'Importó movimientos de Tesorería', importarMovimientosMinisterio: 'Importó movimientos de un ministerio',
  saveMiembro: 'Guardó la ficha de un miembro', deleteMiembro: 'Eliminó un miembro', unirMiembros: 'Unió dos fichas de miembros', importarMiembros: 'Importó miembros', completarMiembros: 'Completó fichas de miembros',
  saveDiezmo: 'Guardó un diezmo', saveDiezmosLote: 'Registró diezmos', importarDiezmos: 'Importó diezmos', deleteDiezmo: 'Eliminó un diezmo',
  saveIntegrante: 'Guardó un integrante', deleteIntegrante: 'Eliminó un integrante', agregarMiembrosIntegrantes: 'Agregó integrantes',
  saveAsistencia: 'Guardó una asistencia', deleteAsistencia: 'Eliminó una asistencia', saveAsistenciaMinisterio: 'Guardó una asistencia de ministerio', deleteAsistenciaMinisterio: 'Eliminó una asistencia de ministerio',
  saveVisita: 'Guardó una visita', deleteVisita: 'Eliminó una visita',
  saveGrupoHogar: 'Guardó un discipulado', deleteGrupoHogar: 'Eliminó un discipulado', savePersonaHogar: 'Guardó una persona de discipulado', deletePersonaHogar: 'Eliminó una persona de discipulado',
  saveAsistenciaHogar: 'Guardó una asistencia de discipulado', deleteAsistenciaHogar: 'Eliminó una asistencia de discipulado',
  saveActividad: 'Guardó una actividad', deleteActividad: 'Eliminó una actividad', cerrarActividad: 'Cerró una actividad', reabrirActividad: 'Reabrió una actividad', setConfirmados: 'Actualizó inscritos', registrarPagoCuota: 'Registró el pago de una cuota', anularPagoCuota: 'Anuló el pago de una cuota',
  saveMinisterio: 'Guardó un ministerio', saveUsuario: 'Guardó un usuario', deleteUsuario: 'Eliminó un usuario', saveConfig: 'Cambió la configuración',
  confirmarCelular: 'Confirmó un celular para WhatsApp',
  saveCompromiso: 'Guardó un compromiso pro templo', deleteCompromiso: 'Eliminó un compromiso pro templo',
  saveAporteTemplo: 'Registró un aporte pro templo', saveAportesTemploLote: 'Registró aportes pro templo', deleteAporteTemplo: 'Eliminó un aporte pro templo',
  saveProTemplo: 'Cambió los datos del préstamo del templo',
  saveInscripcionGeneral: 'Actualizó un inscrito', deleteInscripcionGeneral: 'Quitó un inscrito',
  quitarAportesTemploDeCaja: 'Quitó de la caja los aportes pro templo', actualizarCategoriasGasto: 'Actualizó los tipos de gasto', cerrarSesiones: 'Cerró sus sesiones abiertas'
};
const CAMPOS = {
  monto: 'Monto', mes: 'Mes', fecha: 'Fecha', miembroId: 'Hermano', conyugeId: 'Cónyuge', miembroId2: 'Cónyuge', categoria: 'Categoría', descripcion: 'Descripción',
  especial: 'Especial', notas: 'Notas', medio: 'Medio', estado: 'Estado', nombre: 'Nombre', ministerioId: 'Ministerio', tipo: 'Tipo', valor: 'Valor', rol: 'Rol',
  celular: 'Celular', email: 'Correo', email2: 'Correo alternativo', activo: 'Activo', archivoId: 'Comprobante', habilitadoDiezmo: 'Habilitado para diezmar', habilitadoDesde: 'Habilitado desde',
  fechaIngreso: 'Fecha de ingreso', fechaBaja: 'Fecha de baja', itemMensual: 'Ítem mensual', presupuestoMensual: 'Presupuesto', presentes: 'Presentes', cuota: 'Cuota',
  comentarioLider: 'Comentario del líder', comentarioTesorero: 'Comentario del tesorero', pagoMonto: 'Pago', fechaPago: 'Fecha de pago', ministerioIds: 'Ministerios', grupoId: 'Discipulado',
  compromisoId: 'Compromiso', desde: 'Desde', hasta: 'Hasta', movGeneralId: 'Ingreso en la caja', actividadId: 'Actividad', refId: 'Referencia', origen: 'Origen',
  fechaFin: 'Fecha de término', partes: 'Partes', sinPartes: 'No va a', nino: 'Niño', cargoDe: 'A cargo de', cargasAdultos: 'Adultos a su cargo', cargasNinos: 'Niños a su cargo', ninosDistinta: 'Otra cuota para niños', cuotaNinos: 'Cuota de niños'
};
const OP = { crear: 'Creó', editar: 'Editó', borrar: 'Eliminó' };
const ROL = { admin: 'Administrador', tesorero: 'Tesorero', pastor: 'Pastor', secretaria: 'Secretaría', lider: 'Líder', discipulado: 'Líder de discipulado' };
const nombreCampo = (k) => CAMPOS[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ Id$/, '');
const cuando = (t) => { const d = new Date(t); const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return `${fecha(local)}, ${d.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })}`; };
// nombres internos de la configuración, en palabras
const CONFIG = { presupuestoCategorias: 'presupuesto por tipo de gasto', presupuestosGenerales: 'presupuesto mensual', presupuestoGeneral: 'presupuesto mensual', proTemplo: 'préstamo del templo', saldoInicial: 'saldo inicial', fechaSaldoInicial: 'fecha del saldo inicial' };
// El servidor guarda la fecha como 21-12-2026: aquí se muestra como en el resto de la app (sirve también para lo ya guardado)
const etiquetaTexto = (e) => String(e || '').replace(/^Configuración: (\w+)$/, (t, k) => (CONFIG[k] ? `Configuración: ${CONFIG[k]}` : t))
  .replace(/ · (\d{2})-(\d{2})-(\d{4})$/, (t, d, m, y) => ` · ${fecha(`${y}-${m}-${d}`)}`);
export const accionTexto = (a) => ACCIONES[a] || 'Modificó datos';

function valor(k, v) {
  if (v === '') return '<i class="muted">vacío</i>';
  // registros antiguos: traían los datos internos de las partes
  if (k === 'partes' && String(v).startsWith('[')) return 'lista de partes';
  if (k === 'sinPartes') v = String(v).replace(/(noche|dia|desayuno|almuerzo|cena)-\d{4}-(\d{2})-(\d{2})/g, (t, tipo, m, d) => `${tipo === 'dia' ? 'Por el día' : cap(tipo)} ${d}-${m}`).replace(/,(?! )/g, ', ');
  if (k === 'actividadId' && /^[0-9a-f]{14}$/.test(v)) return 'una actividad';
  if (k === 'presentes') return `${String(v).split(',').filter(Boolean).length} presentes`;
  if (k === 'archivoId') return v ? 'adjunto' : 'sin adjunto';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return esc(fecha(v));
  if (typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) return esc(cap(mesLargo(v)));
  if (v === true || v === 'si') return 'sí';
  if (v === false || v === 'no') return 'no';
  if (k === 'monto' || k === 'itemMensual' || k === 'presupuestoMensual' || k === 'cuota' || k === 'cuotaNinos' || k === 'pagoMonto') return `$${Number(v).toLocaleString('es-CL')}`;
  return esc(v);
}

function detalleHtml(c) {
  const resto = (c.n || 0) - (c.detalle || []).length;
  return `<ul class="hc-det">${(c.detalle || []).map((d) => `
    <li><b>${OP[d.op] || d.op}</b> ${esc(etiquetaTexto(d.etiqueta))}
      ${d.campos && d.campos.some(([k]) => k !== 'movId') ? `<ul>${d.campos.filter(([k]) => k !== 'movId').map(([k, a, b]) => `<li><span class="muted">${esc(nombreCampo(k))}:</span> ${d.op === 'editar' ? `${valor(k, a)} → <b>${valor(k, b)}</b>` : valor(k, d.op === 'crear' ? b : a)}</li>`).join('')}</ul>` : ''}
    </li>`).join('')}</ul>${resto > 0 ? `<p class="muted small">… y ${resto} cambio${resto === 1 ? '' : 's'} más en la misma acción.</p>` : ''}`;
}

const filaHtml = (c) => `
  <details class="hc-item">
    <summary>
      <span class="hc-ico">${icon(c.accion && c.accion.startsWith('delete') || /anular/i.test(c.accion) ? 'trash' : 'edit', 15)}</span>
      <span class="hc-main"><b>${esc(c.usuario || '—')}</b> <small class="muted">${esc(ROL[c.rol] || c.rol || '')}</small><br><span>${esc(accionTexto(c.accion))}${c.detalle && c.detalle[0] ? ` · ${esc(etiquetaTexto(c.detalle[0].etiqueta))}` : ''}${c.n > 1 ? ` <span class="tag tag-gris">${c.n} cambios</span>` : ''}</span></span>
      <small class="hc-t muted">${esc(cuando(c.t))}<span class="hc-chev">${icon('chevR', 14)}</span></small>
    </summary>
    ${detalleHtml(c)}
  </details>`;

// Pestaña de Configuración: todos los cambios, los más recientes primero
export function renderHistorial(body, ctx) {
  const st = { lista: [], fin: false, q: '', usuario: '', corte: null };
  body.innerHTML = `
  <article class="card">
    <header class="card-head wrap"><div><h3>Historial de cambios</h3><p class="muted">Cada modificación queda registrada con el usuario que la hizo, la fecha y lo que cambió (antes → después). Se registra desde el 28 de noviembre de 2026.</p></div></header>
    <div class="filters">
      <div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar (hermano, monto, acción…)" data-hq></div>
      <select data-hu><option value="">Todos los usuarios</option></select>
    </div>
    <div data-hl><p class="muted small">Cargando…</p></div>
    <div class="hc-mas"><button class="btn btn-ghost btn-sm" data-hm hidden>Cargar más antiguos</button></div>
    <p class="muted small" data-hnota hidden>La búsqueda y el filtro revisan los cambios ya cargados: para buscar más atrás, presiona «Cargar más antiguos».</p>
  </article>`;
  const cont = body.querySelector('[data-hl]'), mas = body.querySelector('[data-hm]'), selU = body.querySelector('[data-hu]');
  const pintar = () => {
    const q = sinTildes(st.q);
    const vis = st.lista.filter((c) => (!st.usuario || c.usuario === st.usuario) &&
      (!q || coincide(`${c.usuario} ${accionTexto(c.accion)} ${(c.detalle || []).map((d) => `${d.etiqueta} ${etiquetaTexto(d.etiqueta)} ${(d.campos || []).flat().join(' ')}`).join(' ')}`, q)));
    cont.innerHTML = vis.length ? `<div class="hc-lista">${vis.map(filaHtml).join('')}</div>` : emptyState(st.lista.length ? 'Ningún cambio coincide con la búsqueda' : 'Aún no hay cambios registrados', 'clock');
    mas.hidden = st.fin;
    body.querySelector('[data-hnota]').hidden = st.fin || !(st.q || st.usuario);
    const us = [...new Set(st.lista.map((c) => c.usuario).filter(Boolean))].sort();
    selU.innerHTML = `<option value="">Todos los usuarios</option>${us.map((u) => `<option ${u === st.usuario ? 'selected' : ''}>${esc(u)}</option>`).join('')}`;
  };
  const cargar = async () => {
    mas.disabled = true;
    try {
      // la página sigue desde el último leído (fecha e id), aunque algunos no se muestren a este rol
      const { cambios, leidos } = await call('getCambios', { limite: 100, antesDe: st.corte ? st.corte.t : '', antesId: st.corte ? st.corte.id : '' });
      st.lista.push(...cambios);
      const n = leidos ?? cambios.length;
      st.fin = n < 100;
      if (cambios.length) st.corte = cambios[cambios.length - 1];
      pintar();
    } catch (e) { cont.innerHTML = `<p class="muted small">${esc(e.message)}</p>`; }
    mas.disabled = false;
  };
  const qi = body.querySelector('[data-hq]');
  qi.addEventListener('input', () => { clearTimeout(qi._t); qi._t = setTimeout(() => { st.q = qi.value; pintar(); }, 200); });
  selU.addEventListener('change', () => { st.usuario = selU.value; pintar(); });
  mas.addEventListener('click', cargar);
  cargar();
}

// Cambios de un registro (p. ej. un diezmo)
export function verCambiosDe(id, titulo) {
  return modal({
    title: `Historial · ${esc(titulo)}`,
    body: '<div data-hl><p class="muted small">Cargando…</p></div>',
    hideFooter: true,
    async onOpen(f) {
      const cont = f.querySelector('[data-hl]');
      try {
        const { cambios } = await call('getCambios', { registro: id, limite: 50 });
        cont.innerHTML = cambios.length
          ? `<div class="hc-lista">${cambios.map((c) => { const det = (c.detalle || []).filter((d) => d.id === id); return filaHtml(det.length ? { ...c, detalle: det, n: 1 } : { ...c, detalle: [], n: c.n }); }).join('')}</div>`
          : '<p class="muted small">No hay cambios registrados para este registro (el registro de cambios funciona desde el 28 de noviembre de 2026).</p>';
        cont.querySelectorAll('details').forEach((d) => { d.open = true; });
      } catch (e) { cont.innerHTML = `<p class="muted small">${esc(e.message)}</p>`; }
    }
  });
}
