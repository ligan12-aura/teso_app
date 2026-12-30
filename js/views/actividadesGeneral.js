// Actividades de la tesorería general (aniversario, retiro, venta…): cuota, confirmados (miembros de la iglesia),
// pagos y gastos. Cada actividad lleva sus propias cuentas, aparte del presupuesto y de la caja; al cerrarla pasa a la
// caja un solo movimiento con el resultado (ver separarActividades en js/calc.js y cerrarActividad en backend/Core.js).
import { icon, esc, money, fecha, modal, formData, toast, confirmar, emptyState, pesos, formatoPesos, cap, sinTildes, coincide } from '../ui.js';
import { call } from '../api.js';
import { netoParaCaja } from '../calc.js';
import { abrirFormMovimiento } from './movform.js';
import { activoHoy } from './miembros.js';

export const actividadesGenerales = (data) => (data.actividades || []).filter((a) => !a.ministerioId);

// cuota de una persona (niño: la de niños si la actividad la tiene) y la de un adulto con sus cargas
// actividad de varios días: partes (noches, comidas u otros cobros) y a cuáles asiste cada inscrito
export const partesDe = (a) => { try { const l = JSON.parse(a.partes || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
export const asiste = (x, parte) => !String(x.sinPartes || '').split(',').includes(parte.id);
// "Por el día (sin alojar)": se cobra cada día solo a quien no aloja, o sea, a quien no duerme ahí ni la noche
// anterior ni la de ese mismo día (misma regla que alojaEnDia en backend/Core.js)
export const alojaEnDia = (partes, x, dia) => { const previa = sumarDia(dia, -1); return partes.some((pt) => pt.tipo === 'noche' && (pt.fecha === dia || pt.fecha === previa) && asiste(x, pt)); };
export const seCobra = (partes, x, pt) => asiste(x, pt) && !(pt.tipo === 'dia' && pt.fecha && alojaEnDia(partes, x, pt.fecha));
const precioParte = (x, parte) => (x.nino === 'si' && parte.precioNino !== null && parte.precioNino !== undefined ? parte.precioNino : parte.precio);
export const cuotaPersona = (a, x) => {
  const partes = partesDe(a);
  if (partes.length) return partes.filter((pt) => seCobra(partes, x, pt)).reduce((s, pt) => s + precioParte(x, pt), 0);
  return x.nino === 'si' && a.ninosDistinta === 'si' ? (a.cuotaNinos || 0) : (a.cuota || 0);
};
export const cargasDe = (ins, x) => ins.filter((h) => h.cargoDe === x.id);
// cargas sin nombre: cantidad de adultos y niños a cargo de un miembro (van a las mismas partes que él)
export const nCargas = (x) => (Number(x.cargasAdultos) || 0) + (Number(x.cargasNinos) || 0);
export const textoCargas = (x) => {
  const ad = Number(x.cargasAdultos) || 0, ni = Number(x.cargasNinos) || 0;
  return [ad ? `${ad} adulto${ad === 1 ? '' : 's'}` : '', ni ? `${ni} niño${ni === 1 ? '' : 's'}` : ''].filter(Boolean).join(' y ');
};
export const cuotaCargas = (a, x) => (Number(x.cargasAdultos) || 0) * cuotaPersona(a, { ...x, nino: '' }) + (Number(x.cargasNinos) || 0) * cuotaPersona(a, { ...x, nino: 'si' });
export const cuotaTotal = (a, ins, x) => cuotaPersona(a, x) + cuotaCargas(a, x) + cargasDe(ins, x).reduce((s, h) => s + cuotaPersona(a, h) + cuotaCargas(a, h), 0);
// invitados de un inscrito: un grupo asociado a él (cargoDe) con su propia asistencia. La fila cuenta como una
// persona (niño si son todos niños) y las demás van en cargasAdultos y cargasNinos
export const cantidadGrupo = (x) => ({ cargasAdultos: (x.nino === 'si' ? 0 : 1) + (Number(x.cargasAdultos) || 0), cargasNinos: (x.nino === 'si' ? 1 : 0) + (Number(x.cargasNinos) || 0) });
export const esGrupo = (x) => !!x.cargoDe && !x.miembroId;
export const textoGrupo = (x) => textoCargas(cantidadGrupo(x));
// personas a cargo de un inscrito: sus cargas sin nombre y sus invitados
export const personasACargo = (ins, x) => nCargas(x) + cargasDe(ins, x).reduce((s, h) => s + 1 + nCargas(h), 0);
export const textoCuota = (a) => {
  const partes = partesDe(a);
  if (partes.length) return `por partes (${partes.length}) · completo ${money(cuotaPersona(a, {}))}${partes.some((pt) => pt.tipo === 'dia') && partes.some((pt) => pt.tipo === 'noche') ? ` · sin alojar ${money(partes.find((pt) => pt.tipo === 'dia').precio)} por día` : ''}`;
  return (a.cuota ? `${money(a.cuota)} por persona` : 'sin cuota') + (a.ninosDistinta === 'si' ? ` · niños ${a.cuotaNinos ? money(a.cuotaNinos) : 'gratis'}` : '');
};

export function resumenActividadGeneral(data, a) {
  const ins = (data.inscripciones || []).filter((x) => x.actividadId === a.id);
  const movs = (data.movActividades || []).filter((x) => x.actividadId === a.id);
  const suma = (l) => l.reduce((s, x) => s + x.monto, 0);
  const cuotas = suma(movs.filter((x) => x.origen === 'cuota'));
  const otrosIngresos = suma(movs.filter((x) => x.tipo === 'ingreso' && x.origen !== 'cuota'));
  const gastos = suma(movs.filter((x) => x.tipo === 'gasto'));
  // quien está a cargo de un adulto queda pagado cuando paga el adulto
  const porId = Object.fromEntries(ins.map((x) => [x.id, x]));
  const pagado = (x) => !!(x.movId || (x.cargoDe && porId[x.cargoDe]?.movId));
  // sin cuota (cuota total 0 y sin pago): no queda pendiente ni cuenta para "Cuotas pagadas"
  const responsable = (x) => (x.cargoDe && porId[x.cargoDe]) || x;
  const sinCuota = (x) => { const y = responsable(x); return !y.movId && cuotaTotal(a, ins, y) === 0; };
  // se cuentan personas (cada inscrito y sus cargas); quien pagó solo una parte todavía no cuenta como pagado
  const personas = (l) => l.reduce((s, x) => s + 1 + nCargas(x), 0);
  const completo = (x) => { const y = responsable(x); return !!y.movId && (Number(y.pagoMonto) || 0) >= cuotaTotal(a, ins, y); };
  const conCuota = personas(ins.filter((x) => !sinCuota(x)));
  const pagados = personas(ins.filter(completo));
  // lo que falta: las cuotas no pagadas y, si cambió la actividad después de un pago, la diferencia de quien pagó de menos
  const porCobrar = ins.filter((x) => !x.cargoDe || !porId[x.cargoDe]).reduce((s, x) => s + (x.movId ? Math.max(0, cuotaTotal(a, ins, x) - (Number(x.pagoMonto) || 0)) : cuotaTotal(a, ins, x)), 0);
  return { ins, movs, cuotas, otrosIngresos, gastos, pagados, pagado, sinCuota, conCuota, van: personas(ins), ingresos: cuotas + otrosIngresos, resultado: cuotas + otrosIngresos - gastos, porCobrar };
}

// Pestañas de la tesorería general (Libro · Actividades)
export function tabsTesoreria(activo) {
  const t = [['', 'Movimientos', 'wallet'], ['actividades', 'Actividades', 'calendar']];
  return `<nav class="min-tabs" aria-label="Secciones de la tesorería">${t.map(([k, l, ic]) => `<a href="#/general${k ? '/' + k : ''}" class="${activo === k ? 'active' : ''}">${icon(ic, 16)} ${l}</a>`).join('')}</nav>`;
}
const cabecera = (activo, titulo, acciones = '', volver = false) => `
  ${volver ? `<a class="back" href="#/general/actividades">${icon('chevL', 16)} Actividades</a>` : ''}
  <section class="page-head">
    <div><span class="eyebrow">Tesorería general</span><h1>${titulo}</h1></div>
    <div class="head-actions">${acciones}</div>
  </section>
  ${tabsTesoreria(activo)}`;

export function renderSeccion(root, ctx) {
  const [sub, id] = ctx.params || [];
  if (sub === 'actividad' && id) return renderActividad(root, ctx, id);
  return renderLista(root, ctx);
}

function renderLista(root, ctx) {
  const { data } = ctx;
  const acts = actividadesGenerales(data).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const res = acts.map((a) => ({ a, r: resumenActividadGeneral(data, a) }));
  const tot = res.reduce((s, x) => ({ ing: s.ing + x.r.ingresos, gas: s.gas + x.r.gastos }), { ing: 0, gas: 0 });
  root.innerHTML = `
  ${cabecera('actividades', 'Actividades', `<button class="btn btn-primary" data-nueva>${icon('plus', 16)} Nueva actividad</button>`)}
  <section class="kpis kpis-4">
    <article class="kpi"><span class="kpi-label">${icon('calendar', 15)} Actividades</span><strong class="kpi-value">${acts.length}</strong><span class="kpi-sub">${acts.filter((a) => a.estado !== 'cerrada').length} abierta${acts.filter((a) => a.estado !== 'cerrada').length === 1 ? '' : 's'}</span></article>
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:var(--green)"></i> Entradas</span><strong class="kpi-value">${money(tot.ing)}</strong><span class="kpi-sub">cuotas y otros ingresos</span></article>
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:var(--rose)"></i> Salidas</span><strong class="kpi-value">${money(tot.gas)}</strong><span class="kpi-sub">gastos de las actividades</span></article>
    <article class="kpi kpi-dark"><span class="kpi-label">Resultado</span><strong class="kpi-value">${money(tot.ing - tot.gas)}</strong><span class="kpi-sub">de todas, abiertas y cerradas</span></article>
  </section>
  ${acts.length ? `<section class="act-grid">${res.map(({ a, r }) => `
    <a class="card act-card" href="#/general/actividad/${a.id}">
      <div class="act-top"><div><h3>${esc(a.nombre)}</h3><span class="muted">${fecha(a.fecha)} · cuota ${esc(textoCuota(a))}</span></div>${a.estado === 'cerrada' ? '<span class="badge st-open">Cerrada</span>' : '<span class="badge st-ok">Abierta</span>'}</div>
      <div class="act-stats">
        <div><span>Personas</span><b>${r.van}</b></div>
        <div><span>Pagaron</span><b>${r.conCuota ? `${r.pagados}/${r.conCuota}` : r.van ? 'sin cuota' : '—'}</b></div>
        <div><span>Entradas</span><b class="ingreso">${money(r.ingresos)}</b></div>
        <div><span>Salidas</span><b class="gasto">${money(r.gastos)}</b></div>
      </div>
      <div class="act-res ${r.resultado < 0 ? 'neg' : ''}"><span>Resultado</span><b>${money(r.resultado)}</b></div>
    </a>`).join('')}</section>`
    : `<article class="card">${emptyState('Aún no hay actividades de la iglesia. Crea una con <b>Nueva actividad</b> (aniversario, retiro, venta…): defines la cuota, eliges a los miembros confirmados y registras quién pagó. Sus gastos e ingresos van aparte del presupuesto, y al cerrarla el resultado pasa a la caja.', 'calendar')}</article>`}`;
  root.querySelector('[data-nueva]').addEventListener('click', () => editarActividad(ctx));
}

// ---------------- Cerrar / reabrir ----------------
// Al cerrar, el resultado (a favor o en contra) pasa a la caja como un solo movimiento; al reabrir, se quita
function cerrarActividad(ctx, a, r) {
  const desde = ctx.data.config.fechaSaldoInicial || '';
  const ultima = r.movs.reduce((m, x) => (x.fecha > m ? x.fecha : m), desde);
  const aCaja = netoParaCaja(ctx.data, r.movs);
  return modal({
    title: `Cerrar · ${esc(a.nombre)}`,
    body: `
      <div class="act-tot">
        <div><span>Entradas</span><b class="ingreso">${money(r.ingresos)}</b></div>
        <div><span>Salidas</span><b class="gasto">${money(r.gastos)}</b></div>
        <div class="${r.resultado < 0 ? 'neg' : ''}"><span>Resultado</span><b>${money(r.resultado)}</b></div>
      </div>
      ${r.porCobrar ? `<div class="note warn">${icon('alert', 16)}<span>Faltan <b>${money(r.porCobrar)}</b> por cobrar en cuotas. Si los van a pagar, regístralos antes de cerrar.</span></div>` : ''}
      <p class="muted">${aCaja ? `${aCaja < 0 ? 'Saldrán de' : 'Entrarán a'} la caja de tesorería <b>${money(Math.abs(aCaja))}</b> en un solo movimiento. No cuenta en el presupuesto.` : r.resultado ? 'No pasa nada a la caja.' : 'No pasa nada a la caja: las entradas y salidas son iguales.'}${aCaja !== r.resultado ? ` Los pagos y gastos anteriores al ${fecha(desde)} ya están incluidos en el saldo inicial de la caja.` : ''}</p>
      <label class="field"><span>Fecha en que pasa a la caja</span><input type="date" name="fecha" value="${ctx.data.hoy}" ${ultima ? `min="${ultima}"` : ''} max="${ctx.data.hoy}" required></label>`,
    submitLabel: 'Cerrar actividad',
    async onSubmit(f) {
      if (!f.fecha.value) throw new Error('Elige la fecha');
      await call('cerrarActividad', { id: a.id, fecha: f.fecha.value });
      toast(aCaja ? 'Actividad cerrada: el resultado pasó a la caja' : 'Actividad cerrada');
      await ctx.refresh();
    }
  });
}
async function reabrirActividad(ctx, a, resCaja, r) {
  const txt = resCaja ? `Se quitará de la caja su resultado de <b class="monto">${money(resCaja.tipo === 'gasto' ? -resCaja.monto : resCaja.monto)}</b> del ${fecha(resCaja.fecha)}, y volverá a pasar cuando la cierres.` : r.movs.some((x) => ctx.data.movGenerales.some((y) => y.id === x.id)) ? 'Sus pagos y gastos están en la caja en las fechas en que se hicieron. Al reabrirla salen de la caja, así que <b>cambian los saldos de esos meses</b>, y al cerrarla entra un solo movimiento con el resultado.' : 'Podrás cambiar sus inscritos, pagos y gastos.';
  if (!(await confirmar(`¿Reabrir <b>${esc(a.nombre)}</b>? ${txt}`, { boton: 'Reabrir' }))) return;
  try { await call('reabrirActividad', { id: a.id }); toast('Actividad reabierta'); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
}

// ---------------- Crear / editar actividad ----------------
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const TIPOS_PARTE = [['noche', 'Alojamiento (por noche)', 'Noche'], ['dia', 'Por el día (quien no aloja)', 'Por el día'], ['desayuno', 'Desayuno', 'Desayuno'], ['almuerzo', 'Almuerzo', 'Almuerzo'], ['cena', 'Cena', 'Cena']];
const diaTxt = (f) => { const d = new Date(f + 'T12:00:00'); return `${DIAS[d.getDay()]} ${d.getDate()}`; };
const sumarDia = (f, n) => { const d = new Date(f + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
// todas las partes posibles del rango (y cuáles van marcadas al principio): el primer día solo cena y noche,
// el último solo desayuno y almuerzo; los días del medio, todo
function partesPosibles(desde, hasta, tipos) {
  const out = [];
  if (!desde || !hasta || hasta < desde) return out;
  const dias = [];
  for (let f = desde; f <= hasta && dias.length < 15; f = sumarDia(f, 1)) dias.push(f);
  dias.forEach((f, i) => {
    const primero = i === 0, ultimo = i === dias.length - 1, unDia = dias.length === 1;
    const pon = (tipo, defecto) => { if (tipos.includes(tipo)) { const t = TIPOS_PARTE.find(([k]) => k === tipo); out.push({ id: `${tipo}-${f}`, tipo, fecha: f, nombre: `${t[2]} ${diaTxt(f)}`, defecto }); } };
    pon('dia', true);
    pon('desayuno', unDia || !primero);
    pon('almuerzo', unDia || !primero);
    pon('cena', unDia || !ultimo);
    if (!ultimo) pon('noche', true);
  });
  return out;
}

// Días que se corrió la actividad (0 = no es un traslado): misma duración en otra fecha, o fechas que no se tocan con
// las anteriores. Misma regla que corrimiento en backend/Core.js
function corrimiento(desde0, hasta0, desde1, hasta1) {
  if (!desde0 || !desde1 || !hasta1) return 0;
  const dias = (x, y) => Math.round((new Date(y + 'T12:00:00') - new Date(x + 'T12:00:00')) / 864e5);
  const fin0 = hasta0 || desde0, dif = dias(desde0, desde1);
  return dif && (dias(desde0, fin0) === dias(desde1, hasta1) || desde1 > fin0 || hasta1 < desde0) ? dif : 0;
}

// cerrada: solo el nombre y la descripción
function editarTextos(ctx, a) {
  return modal({
    title: 'Editar actividad',
    body: `
      <label class="field"><span>Nombre</span><input name="nombre" maxlength="80" required value="${esc(a.nombre)}"></label>
      <label class="field"><span>Descripción (opcional)</span><input name="descripcion" maxlength="300" value="${esc(a.descripcion || '')}"></label>
      <p class="muted small">Está cerrada: para cambiar las fechas o los precios, reábrela primero.</p>`,
    submitLabel: 'Guardar',
    async onSubmit(f) {
      const d = formData(f);
      await call('saveActividad', { id: a.id, general: true, nombre: d.nombre, descripcion: d.descripcion });
      toast('Actividad actualizada');
      await ctx.refresh();
    }
  });
}

function editarActividad(ctx, a = null) {
  if (a?.estado === 'cerrada') return editarTextos(ctx, a);
  const partesAct = a ? partesDe(a) : [];
  const varios = partesAct.length > 0;
  // precios por tipo (de la actividad que se edita) y otros cobros
  const precioTipo = {}, ninoTipo = {};
  partesAct.forEach((pt) => { if (pt.tipo && pt.tipo !== 'otro' && precioTipo[pt.tipo] === undefined) { precioTipo[pt.tipo] = pt.precio; ninoTipo[pt.tipo] = pt.precioNino; } });
  let extras = partesAct.filter((pt) => !pt.tipo || pt.tipo === 'otro').map((pt) => ({ ...pt }));
  const elegidasIni = new Set(partesAct.map((pt) => pt.id));
  // partes que venían marcadas por la regla del primer/último día: si no están, se quitaron a propósito
  const posiblesIni = new Set(varios ? partesPosibles(a.fecha, a.fechaFin, [...new Set(partesAct.map((pt) => pt.tipo))]).filter((pt) => pt.defecto).map((pt) => pt.id) : []);
  const fmt = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('es-CL'));
  return modal({
    title: a ? 'Editar actividad' : 'Nueva actividad de la iglesia',
    wide: true,
    body: `
      <label class="field"><span>Nombre</span><input name="nombre" maxlength="80" required placeholder="Ej: Paseo de la iglesia, retiro, aniversario…" value="${esc(a?.nombre || '')}"></label>
      <div class="seg" role="radiogroup">
        <label><input type="radio" name="modo" value="uno" ${varios ? '' : 'checked'}><span>${icon('calendar', 15)} Un día · cuota única</span></label>
        <label><input type="radio" name="modo" value="varios" ${varios ? 'checked' : ''}><span>${icon('calendar', 15)} Varios días · cobro por partes</span></label>
      </div>
      <div data-modo-uno ${varios ? 'hidden' : ''}>
        <div class="form-row">
          <label class="field"><span>Fecha de la actividad</span><input type="date" name="fecha" value="${esc(a?.fecha || ctx.data.hoy)}"></label>
          <label class="field"><span>Cuota por persona ($)</span><input name="cuota" inputmode="numeric" placeholder="0 = sin cuota" value="${a?.cuota ? a.cuota.toLocaleString('es-CL') : ''}"></label>
        </div>
        <label class="check"><input type="checkbox" name="ninosDistinta" ${a?.ninosDistinta === 'si' ? 'checked' : ''}> Los niños tienen otra cuota</label>
        <label class="field" data-cuota-ninos ${a?.ninosDistinta === 'si' ? '' : 'hidden'}><span>Cuota por niño ($)</span><input name="cuotaNinos" inputmode="numeric" placeholder="0 = gratis" value="${a?.cuotaNinos ? a.cuotaNinos.toLocaleString('es-CL') : ''}"><small class="hint">Sin esta opción, los niños pagan la misma cuota que un adulto.</small></label>
      </div>
      <div data-modo-varios ${varios ? '' : 'hidden'}>
        <div class="form-row">
          <label class="field"><span>Desde</span><input type="date" name="desde" value="${esc(a?.fecha || ctx.data.hoy)}"></label>
          <label class="field"><span>Hasta</span><input type="date" name="hasta" value="${esc(a?.fechaFin || '')}"></label>
        </div>
        <h4 class="act-sub">¿Qué incluye y cuánto cuesta?</h4>
        <table class="table act-tipos"><thead><tr><th></th><th class="num">Precio</th><th class="num">Niños</th></tr></thead><tbody>
          ${TIPOS_PARTE.map(([k, l]) => `<tr><td><label class="check"><input type="checkbox" data-tipo="${k}" ${precioTipo[k] !== undefined ? 'checked' : ''}> ${l}</label></td>
            <td class="num"><input class="pres-input" data-precio="${k}" inputmode="numeric" placeholder="0" value="${fmt(precioTipo[k])}"></td>
            <td class="num"><input class="pres-input" data-nino="${k}" inputmode="numeric" placeholder="igual" value="${fmt(ninoTipo[k])}"></td></tr>`).join('')}
        </tbody></table>
        <p class="muted small">En “Niños” deja vacío si pagan lo mismo; 0 = gratis. “Por el día” se cobra cada día solo a quien no duerme en el lugar; a quien aloja no se le suma.</p>
        <h4 class="act-sub">Partes de la actividad</h4>
        <p class="muted small">Marca las que corresponden (por ejemplo, si el primer día se llega en la tarde, sin almuerzo). Cada inscrito queda con todas las marcadas y después le quitas las que no use. Quien ya pagó no queda inscrito en las partes que agregues después.</p>
        <ul class="act-partes" data-partes></ul>
        <div data-extras></div>
        <button type="button" class="link-btn" data-extra>${icon('plus', 14)} Agregar otro cobro (transporte, polera…)</button>
        <p class="act-total" data-total></p>
      </div>
      <label class="field"><span>Descripción (opcional)</span><input name="descripcion" maxlength="300" value="${esc(a?.descripcion || '')}"></label>
      `,
    submitLabel: a ? 'Guardar' : 'Crear actividad',
    onOpen(f) {
      formatoPesos(f.cuota); formatoPesos(f.cuotaNinos);
      f.querySelectorAll('[data-precio]').forEach((i) => formatoPesos(i));
      f.querySelectorAll('[data-nino]').forEach((i) => formatoPesos(i, { cero: true }));
      f.ninosDistinta.addEventListener('change', () => { f.querySelector('[data-cuota-ninos]').hidden = !f.ninosDistinta.checked; });
      const modo = () => f.querySelector('[name=modo]:checked').value;
      f.querySelectorAll('[name=modo]').forEach((r) => r.addEventListener('change', () => {
        f.querySelector('[data-modo-uno]').hidden = modo() !== 'uno';
        f.querySelector('[data-modo-varios]').hidden = modo() !== 'varios';
      }));
      // parte marcada o no: lo que eligió el usuario manda; si no tocó, la regla del primer/último día
      const marcadas = new Map();
      const tipos = () => [...f.querySelectorAll('[data-tipo]:checked')].map((c) => c.dataset.tipo);
      const precio = (k) => pesos(f.querySelector(`[data-precio="${k}"]`).value);
      const nino = (k) => { const v = f.querySelector(`[data-nino="${k}"]`).value.trim(); return v === '' ? null : pesos(v); };
      const posibles = () => partesPosibles(f.desde.value, f.hasta.value, tipos());
      const diasRango = () => (f.desde.value && f.hasta.value ? Math.round((new Date(f.hasta.value + 'T12:00:00') - new Date(f.desde.value + 'T12:00:00')) / 864e5) + 1 : 0);
      // si la actividad se trasladó, cada parte equivale a la misma de las fechas anteriores
      const idAntes = (id) => {
        const dif = varios ? corrimiento(a.fecha, a.fechaFin, f.desde.value, f.hasta.value) : 0;
        return dif ? id.replace(/\d{4}-\d{2}-\d{2}$/, (d) => sumarDia(d, -dif)) : id;
      };
      const pintar = () => {
        const lista = posibles();
        f.querySelector('[data-partes]').innerHTML = lista.length ? lista.map((pt) => {
          const ant = idAntes(pt.id);
          const on = marcadas.has(ant) ? marcadas.get(ant) : (elegidasIni.has(ant) || (!posiblesIni.has(ant) && pt.defecto));
          return `<li><label class="check"><input type="checkbox" data-parte="${pt.id}" ${on ? 'checked' : ''}> ${esc(pt.nombre)}</label><span class="muted">${money(precio(pt.tipo))}${nino(pt.tipo) !== null ? ` · niños ${nino(pt.tipo) ? money(nino(pt.tipo)) : 'gratis'}` : ''}</span></li>`;
        }).join('') + (diasRango() > 15 ? `<li class="act-aviso">${icon('alert', 14)} La actividad puede durar hasta 15 días.</li>` : '') : `<li class="muted">${f.hasta.value ? 'Marca qué incluye la actividad.' : 'Elige la fecha de término.'}</li>`;
        f.querySelectorAll('[data-parte]').forEach((c) => c.addEventListener('change', () => { marcadas.set(idAntes(c.dataset.parte), c.checked); total(); }));
        f.querySelector('[data-extras]').innerHTML = extras.map((x, i) => `<div class="form-row act-extra">
          <label class="field"><span>Otro cobro</span><input data-ex-nombre="${i}" maxlength="60" value="${esc(x.nombre || '')}" placeholder="Ej: Transporte"></label>
          <label class="field"><span>Precio</span><input data-ex-precio="${i}" inputmode="numeric" value="${fmt(x.precio)}" placeholder="0"></label>
          <label class="field"><span>Niños</span><input data-ex-nino="${i}" inputmode="numeric" value="${fmt(x.precioNino)}" placeholder="igual"></label>
          <button type="button" class="icon-btn sm danger" data-ex-quitar="${i}" aria-label="Quitar">${icon('trash', 14)}</button></div>`).join('');
        f.querySelectorAll('[data-ex-precio]').forEach((i) => formatoPesos(i));
        f.querySelectorAll('[data-ex-nino]').forEach((i) => formatoPesos(i, { cero: true }));
        f.querySelectorAll('[data-ex-nombre]').forEach((i) => i.addEventListener('input', () => { extras[+i.dataset.exNombre].nombre = i.value; }));
        f.querySelectorAll('[data-ex-precio]').forEach((i) => i.addEventListener('input', () => { extras[+i.dataset.exPrecio].precio = pesos(i.value); total(); }));
        f.querySelectorAll('[data-ex-nino]').forEach((i) => i.addEventListener('input', () => { const v = i.value.trim(); extras[+i.dataset.exNino].precioNino = v === '' ? null : pesos(v); }));
        f.querySelectorAll('[data-ex-quitar]').forEach((b) => b.addEventListener('click', () => { extras.splice(+b.dataset.exQuitar, 1); pintar(); }));
        total();
      };
      const elegidas = () => posibles().filter((pt) => f.querySelector(`[data-parte="${pt.id}"]`)?.checked)
        .map((pt) => ({ id: pt.id, tipo: pt.tipo, fecha: pt.fecha, nombre: pt.nombre, precio: precio(pt.tipo), precioNino: nino(pt.tipo) }));
      const total = () => {
        const el = elegidas(), ex = extras.reduce((s, x) => s + (x.precio || 0), 0);
        const suma = (x) => el.filter((pt) => seCobra(el, x, pt)).reduce((s, pt) => s + pt.precio, 0) + ex;
        const noches = el.filter((pt) => pt.tipo === 'noche'), n = el.length + extras.length;
        f.querySelector('[data-total]').innerHTML = !n ? '' : noches.length && el.some((pt) => pt.tipo === 'dia')
          ? `Actividad completa por persona: <b>${money(suma({}))}</b> alojando · <b>${money(suma({ sinPartes: noches.map((pt) => pt.id).join(',') }))}</b> sin alojar`
          : `Actividad completa por persona: <b>${money(suma({}))}</b> (${n} parte${n === 1 ? '' : 's'})`;
      };
      f._sinNombre = () => extras.some((x) => !String(x.nombre || '').trim() && (x.precio || x.precioNino));
      f._partes = () => [...elegidas(), ...extras.filter((x) => String(x.nombre || '').trim()).map((x, i) => ({ id: x.id || `otro-${Date.now().toString(36)}-${i}`, tipo: 'otro', nombre: x.nombre, precio: x.precio || 0, precioNino: x.precioNino ?? null }))];
      f.querySelector('[data-extra]').addEventListener('click', () => { extras.push({ nombre: '', precio: 0, precioNino: null }); pintar(); });
      [f.desde, f.hasta].forEach((i) => i.addEventListener('change', pintar));
      f.querySelectorAll('[data-tipo]').forEach((c) => c.addEventListener('change', pintar));
      f.querySelectorAll('[data-precio], [data-nino]').forEach((i) => i.addEventListener('input', pintar));
      pintar();
    },
    async onSubmit(f) {
      const d = formData(f);
      const varios2 = f.querySelector('[name=modo]:checked').value === 'varios';
      const out = { nombre: d.nombre, descripcion: d.descripcion, general: true };
      if (a) out.id = a.id;
      if (varios2) {
        if (!d.desde || !d.hasta) throw new Error('Elige el rango de fechas');
        if (d.hasta < d.desde) throw new Error('La fecha de término debe ser igual o posterior a la de inicio');
        if (Math.round((new Date(d.hasta + 'T12:00:00') - new Date(d.desde + 'T12:00:00')) / 864e5) + 1 > 15) throw new Error('La actividad puede durar hasta 15 días');
        if (f._sinNombre()) throw new Error('Escribe el nombre del otro cobro, o quítalo');
        const partes = f._partes();
        if (!partes.length) throw new Error('Marca al menos una parte de la actividad');
        Object.assign(out, { fecha: d.desde, fechaFin: d.hasta, partes, cuota: 0 });
      } else {
        if (!d.fecha) throw new Error('Elige la fecha');
        Object.assign(out, { fecha: d.fecha, cuota: pesos(d.cuota), ninosDistinta: f.ninosDistinta.checked, cuotaNinos: pesos(d.cuotaNinos), partes: [] });
      }
      const r = await call('saveActividad', out);
      const nf = r.pagadosFuera || 0;
      toast(!a ? 'Actividad creada' : nf ? `Actividad actualizada. ${nf === 1 ? '1 persona que ya pagó no quedó' : `${nf} personas que ya pagaron no quedaron`} en lo que agregaste. Si corresponde cobrarlo, anula el pago y regístralo de nuevo.` : 'Actividad actualizada');
      // primero se recargan los datos y después se abre la actividad nueva (así ya existe al mostrarla)
      await ctx.refresh();
      if (!a) location.hash = `#/general/actividad/${r.id}`;
    }
  });
}

function renderActividad(root, ctx, aid) {
  const { data } = ctx;
  const a = actividadesGenerales(data).find((x) => x.id === aid);
  if (!a) { root.innerHTML = `${cabecera('actividades', 'Actividades', '', true)}${emptyState('Actividad no encontrada', 'alert')}`; return; }
  const r = resumenActividadGeneral(data, a);
  // personas que van: cada inscrito más sus cargas (adultos y niños)
  const personasTot = r.ins.reduce((t, x) => {
    const ad = (x.nino === 'si' ? 0 : 1) + (Number(x.cargasAdultos) || 0), ni = (x.nino === 'si' ? 1 : 0) + (Number(x.cargasNinos) || 0);
    return { adultos: t.adultos + ad, ninos: t.ninos + ni, total: t.total + ad + ni };
  }, { adultos: 0, ninos: 0, total: 0 });
  const mb = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const nombreIns = (x) => (x.miembroId ? mb[x.miembroId]?.nombre : x.nombre) || '—';
  // cada adulto seguido de las personas a su cargo
  const porNombre = (l) => [...l].sort((x, y) => nombreIns(x).localeCompare(nombreIns(y), 'es'));
  const ins = porNombre(r.ins.filter((x) => !x.cargoDe || !r.ins.some((y) => y.id === x.cargoDe))).flatMap((x) => [x, ...porNombre(cargasDe(r.ins, x))]);
  const titulares = r.ins.filter((x) => !x.cargoDe || !r.ins.some((y) => y.id === x.cargoDe)).length;
  const cuotasMovs = r.movs.filter((x) => x.origen === 'cuota');
  const otros = r.movs.filter((x) => x.origen !== 'cuota').sort((x, y) => (y.fecha + y.creadoEn).localeCompare(x.fecha + x.creadoEn));

  // cerrada: sus pagos y gastos no se cambian sin reabrirla
  const resCaja = data.movGenerales.find((x) => x.origen === 'actividad' && x.refId === a.id);
  const cerrada = a.estado === 'cerrada';
  const partesAct = partesDe(a);
  root.innerHTML = `
  ${cabecera('actividades', esc(a.nombre), `
    <button class="btn ${cerrada ? 'btn-ghost' : 'btn-primary'}" data-cierre>${icon(cerrada ? 'transfer' : 'check', 16)} ${cerrada ? 'Reabrir' : 'Cerrar actividad'}</button>
    <button class="btn btn-ghost" data-editar>${icon('edit', 16)} Editar</button>
    <button class="btn btn-ghost danger-txt" data-eliminar>${icon('trash', 16)} Eliminar</button>`, true)}
  <p class="act-meta"><span class="am-item">${icon('clock', 15)} ${cap(fecha(a.fecha))}${a.fechaFin && a.fechaFin !== a.fecha ? ` al ${fecha(a.fechaFin)}` : ''}</span><span class="am-item am-txt">Cuota <b>${esc(textoCuota(a))}</b></span><span class="am-item">${a.estado === 'cerrada' ? '<span class="badge st-open">Cerrada</span>' : '<span class="badge st-ok">Abierta</span>'}</span>${a.descripcion ? `<span class="am-desc muted">${esc(a.descripcion)}</span>` : ''}</p>
  ${cerrada ? `<div class="note">${icon('lock', 16)}<span>Esta actividad está cerrada. Para cambiar inscritos, asistencia, cuotas, pagos o gastos, usa <b>Reabrir</b>.</span></div>` : ''}
  <section class="kpis kpis-4">
    <article class="kpi"><span class="kpi-label">${icon('users', 15)} Personas que van</span><strong class="kpi-value">${personasTot.total}</strong><span class="kpi-sub">${r.ins.length ? `${personasTot.adultos} adulto${personasTot.adultos === 1 ? '' : 's'}${personasTot.ninos ? ` · ${personasTot.ninos} niño${personasTot.ninos === 1 ? '' : 's'}` : ''} · ${titulares} inscrito${titulares === 1 ? '' : 's'}${personasTot.total > titulares ? ` y ${personasTot.total - titulares} a su cargo` : ''}` : 'aún no hay inscritos'}</span></article>
    <article class="kpi"><span class="kpi-label">${icon('checkCircle', 15)} Cuotas pagadas</span><strong class="kpi-value">${r.pagados} <small class="kpi-pct">de ${r.conCuota} persona${r.conCuota === 1 ? '' : 's'}</small></strong><span class="kpi-sub">recaudado ${money(r.cuotas)}${r.porCobrar ? ` · <span class="monto">falta <b>${money(r.porCobrar)}</b></span>` : ''}</span></article>
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:var(--rose)"></i> Gastos</span><strong class="kpi-value">${money(r.gastos)}</strong><span class="kpi-sub">${r.otrosIngresos ? `otros ingresos ${money(r.otrosIngresos)}` : 'asociados a la actividad'}</span></article>
    <article class="kpi kpi-dark"><span class="kpi-label">Resultado de la actividad</span><strong class="kpi-value">${money(r.resultado)}</strong><span class="kpi-sub">${resCaja ? `${resCaja.monto !== Math.abs(r.resultado) ? `${money(resCaja.monto)} ` : ''}${resCaja.tipo === 'gasto' ? 'salió de' : 'entró a'} la caja el ${fecha(resCaja.fecha)}` : cerrada ? 'entradas menos salidas' : 'pasa a la caja al cerrar la actividad'}</span></article>
  </section>

  <section class="grid-2-1 act-dos">
    <article class="card">
      <header class="card-head wrap"><div><h3>Confirmados</h3><p class="muted">${cerrada ? 'Quiénes fueron y sus pagos' : 'Registra el pago cuando cada uno entregue su cuota: entra a las cuentas de la actividad con esa fecha'}</p></div>
        <div class="head-actions"><button class="btn btn-primary btn-sm" data-confirmar>${icon('users', 16)} Elegir miembros</button><button class="btn btn-ghost btn-sm" data-nomiembro>${icon('plus', 15)} No miembro</button></div></header>
      ${ins.length ? `<div class="pick-tools"><div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar confirmado…" value="${esc(buscaConf.id === a.id ? buscaConf.q : '')}" data-buscar-conf aria-label="Buscar confirmado"></div></div>
      <p class="muted small" data-sin-conf hidden>Nadie coincide con la búsqueda.</p>
      <ul class="ins-list ins-scroll" aria-label="Confirmados">${ins.map((x) => {
        const m = mb[x.miembroId];
        const adulto = x.cargoDe && r.ins.find((y) => y.id === x.cargoDe);
        const cargas = cargasDe(r.ins, x);
        const total = cuotaTotal(a, r.ins, x);
        const invitados = cargas.reduce((s, h) => s + 1 + nCargas(h), 0);
        const etiquetas = adulto && esGrupo(x) ? (/^invitad/i.test(x.nombre) ? '' : ' <span class="tag tag-gris">Invitados</span>') : `${x.nino === 'si' ? ' <span class="tag tag-ambar">Niño</span>' : ''}${!x.miembroId ? ' <span class="tag tag-gris">No miembro</span>' : ''}`;
        const conCargas = [textoCargas(x), invitados ? `${invitados} invitado${invitados === 1 ? '' : 's'}` : ''].filter(Boolean).join(' y ');
        const sub = adulto ? `${esGrupo(x) ? `${esc(textoGrupo(x))} · ${money(cuotaPersona(a, x) + cuotaCargas(a, x))} · ` : ''}a cargo de ${esc(nombreIns(adulto))}` : conCargas ? `con ${esc(conCargas)} a su cargo · cuota total ${money(total)}` : (m?.celular ? esc(m.celular) : '');
        const pago = adulto
          ? `<div class="ins-pago">${adulto.movId ? `<span class="badge st-ok">${icon('check', 13)} Pagado con ${esc(nombreIns(adulto).split(' ')[0])}</span>` : `<span class="badge st-open">Lo paga ${esc(nombreIns(adulto).split(' ')[0])}</span>`}</div>`
          : x.movId ? `<div class="ins-pago"><div class="ins-est"><span class="badge st-ok" title="Último pago: ${fecha(x.fechaPago)}">${icon('check', 13)} Pagó ${money(x.pagoMonto)}</span>${total > (Number(x.pagoMonto) || 0) ? `<span class="badge st-obs" title="Lo pagado es menos que su cuota actual">Falta ${money(total - x.pagoMonto)}</span>` : total < (Number(x.pagoMonto) || 0) ? `<span class="badge st-open" title="Lo pagado es más que su cuota actual">Pagó ${money(x.pagoMonto - total)} de más</span>` : ''}<small class="muted">${fecha(x.fechaPago)}</small></div><div class="ins-acc">${total > (Number(x.pagoMonto) || 0) ? `<button class="btn btn-soft-green btn-sm" data-resto="${x.id}">${icon('down', 15)} Registrar el resto</button>` : ''}<button class="link-btn" data-anular="${x.id}" aria-label="Anular el pago de ${esc(nombreIns(x))}">Anular</button></div></div>`
          : !total ? `<div class="ins-pago"><span class="badge st-open">Sin cuota</span></div>`
          : `<div class="ins-pago"><span class="badge st-obs">Pendiente · ${money(total)}</span><button class="btn btn-soft-green btn-sm" data-pagar="${x.id}">${icon('down', 15)} Registrar pago</button></div>`;
        return `<li class="${adulto ? 'ins-carga' : ''}${partesAct.length ? ' ins-toca' : ''}" data-ins="${x.id}" data-nombre="${esc(sinTildes(nombreIns(x) + (adulto ? ' ' + nombreIns(adulto) : '')))}">
          <div><b>${adulto ? icon('dentro', 14) + ' ' : ''}${esc(nombreIns(x))}</b>${etiquetas}<button class="icon-btn sm" data-editar-ins="${x.id}" title="${adulto && esGrupo(x) ? 'Cantidad y nombre' : 'Niño, cargas y nombre'}" aria-label="Editar a ${esc(nombreIns(x))}">${icon('edit', 14)}</button>${!x.movId && !(adulto && adulto.movId) ? `<button class="icon-btn sm danger" data-quitar-ins="${x.id}" title="Quitar de la actividad" aria-label="Quitar a ${esc(nombreIns(x))} de la actividad">${icon('trash', 14)}</button>` : ''}${sub ? `<br><small class="muted">${sub}</small>` : ''}${partesAct.length ? `<br><button type="button" class="link-btn ins-asis" data-asistencia="${x.id}" aria-label="Asistencia de ${esc(nombreIns(x))}: ${textoAsistencia(partesAct, x)}">${icon({ 'Va a todo': 'checkCircle', 'No va a ninguna parte': 'alert' }[textoAsistencia(partesAct, x)] || 'calendar', 14)} ${textoAsistencia(partesAct, x)}</button>${!x.cargoDe && !x.movId ? `<button type="button" class="link-btn ins-asis ins-invitar" data-invitar="${x.id}" aria-label="Agregar invitados de ${esc(nombreIns(x))}">${icon('plus', 14)} Invitados</button>` : ''}` : ''}</div>
          ${pago}
        </li>`;
      }).join('')}</ul>` : emptyState('Aún no hay confirmados. Usa <b>Elegir miembros</b> o agrega a quien <b>no es miembro</b>.', 'users')}
    </article>

    <article class="card">
      <header class="card-head wrap"><div><h3>Entradas y salidas</h3><p class="muted">Son las cuentas de la actividad: no cuentan en el presupuesto de la iglesia</p></div>
        <div class="head-actions"><button class="btn btn-primary btn-sm" data-mov="gasto">${icon('camera', 15)} Gasto</button><button class="btn btn-soft-green btn-sm" data-mov="ingreso">${icon('plus', 15)} Otro ingreso</button></div></header>
      <ul class="mov-list">
        ${cuotasMovs.length ? `<li><span class="ml-ico ingreso">${icon('users', 16)}</span><div class="ml-main"><strong>Cuotas pagadas</strong><span>${cuotasMovs.length} pago${cuotasMovs.length > 1 ? 's' : ''}</span></div><div class="ml-right"><b class="ingreso">+${money(r.cuotas)}</b></div></li>` : ''}
        ${otros.map((x) => `<li>
          <span class="ml-ico ${x.tipo}">${icon(x.tipo === 'ingreso' ? 'down' : 'up', 16)}</span>
          <div class="ml-main"><strong>${esc(x.descripcion || x.categoria)}</strong><span>${esc(x.categoria)} · ${fecha(x.fecha)}</span></div>
          <div class="ml-right"><b class="${x.tipo}">${x.tipo === 'ingreso' ? '+' : '−'}${money(x.monto)}</b>
            <div class="ml-actions">${x.origen === 'manual' || x.origen === 'importado' ? `<button class="icon-btn sm" data-edit="${x.id}" title="Editar">${icon('edit', 15)}</button><button class="icon-btn sm danger" data-del="${x.id}" title="Eliminar">${icon('trash', 15)}</button>` : ''}</div></div>
        </li>`).join('')}
      </ul>
      ${!r.movs.length ? emptyState('Sin entradas ni salidas todavía', 'receipt') : ''}
      <div class="act-tot">
        <div><span>Entradas</span><b class="ingreso">${money(r.ingresos)}</b></div>
        <div><span>Salidas</span><b class="gasto">${money(r.gastos)}</b></div>
        <div class="${r.resultado < 0 ? 'neg' : ''}"><span>Resultado</span><b>${money(r.resultado)}</b></div>
      </div>
    </article>
  </section>
  ${resumenAlojamiento(a, r)}
  ${resumenCocina(a, r)}
  ${tablaPartes(a, r, ins, nombreIns)}`;

  const accion = async (act, payload, ok) => {
    try { await call(act, payload); toast(ok); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
  };
  if (cerrada) {
    root.querySelectorAll('[data-mov], [data-pagar], [data-resto], [data-anular], [data-edit], [data-del], [data-invitar], [data-confirmar], [data-nomiembro], [data-editar-ins], [data-quitar-ins]').forEach((b) => b.remove());
    root.querySelectorAll('[data-asiste]').forEach((c) => { c.disabled = true; });
    root.querySelectorAll('.ins-toca').forEach((li) => li.classList.remove('ins-toca'));
    root.querySelectorAll('[data-asistencia]').forEach((b) => { const s = document.createElement('small'); s.className = 'muted ins-asis'; s.innerHTML = b.innerHTML; b.replaceWith(s); });
  }
  root.querySelector('[data-cierre]').addEventListener('click', () => (cerrada ? reabrirActividad(ctx, a, resCaja, r) : cerrarActividad(ctx, a, r)));
  root.querySelector('[data-editar]').addEventListener('click', () => editarActividad(ctx, a));
  root.querySelector('[data-eliminar]').addEventListener('click', async () => {
    if (r.movs.length && cerrada) return toast('La actividad está cerrada y tiene pagos o gastos: reábrela, anúlalos o elimínalos, y después bórrala.', 'err');
    if (r.movs.length) return toast('La actividad tiene pagos o gastos registrados. Anúlalos o elimínalos antes de borrarla.', 'err');
    if (!(await confirmar(`¿Eliminar la actividad <b>${esc(a.nombre)}</b> y su lista de confirmados?`, { boton: 'Eliminar', danger: true }))) return;
    try { await call('deleteActividad', { id: a.id }); toast('Actividad eliminada'); location.hash = '#/general/actividades'; await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
  });
  root.querySelector('[data-confirmar]')?.addEventListener('click', () => elegirConfirmados(ctx, a, r));
  root.querySelector('[data-nomiembro]')?.addEventListener('click', () => editarInscrito(ctx, a, r, null, nombreIns));
  // asistencia por partes: marcar o quitar una parte a un inscrito
  // copiar el resumen de porciones (para mandarlo a quien cocina y hace las compras)
  root.querySelector('[data-copiar-cocina]')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(textoCocina(a, r)); toast('Resumen copiado: pégalo en WhatsApp o donde quieras'); }
    catch { toast('No se pudo copiar. Mantén presionado el texto para copiarlo.', 'err'); }
  });
  // copiar el resumen de alojamiento (para coordinar y pagar al lugar)
  root.querySelector('[data-copiar-noches]')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(textoAlojamiento(a, r)); toast('Resumen copiado: pégalo en WhatsApp o donde quieras'); }
    catch { toast('No se pudo copiar. Mantén presionado el texto para copiarlo.', 'err'); }
  });
  // buscador de los confirmados
  const buscarC = root.querySelector('[data-buscar-conf]');
  if (buscarC) {
    const filtrarC = () => {
      const q = buscarC.value;
      buscaConf = { id: a.id, q };
      const filas = [...root.querySelectorAll('.ins-list li')];
      filas.forEach((li) => { li.hidden = !!q && !coincide(li.dataset.nombre, q); });
      root.querySelector('[data-sin-conf]').hidden = !q || filas.some((li) => !li.hidden);
    };
    const listaC = root.querySelector('.ins-scroll');
    buscarC.addEventListener('input', () => { filtrarC(); listaC.scrollTop = 0; });
    if (buscarC.value) filtrarC();
    if (posConf.id === a.id) listaC.scrollTop = posConf.top;
    listaC.addEventListener('scroll', () => { posConf = { id: a.id, top: listaC.scrollTop }; }, { passive: true });
  }
  // tocar a un confirmado abre su asistencia por partes (los botones de la fila siguen haciendo lo suyo)
  root.querySelectorAll('.ins-toca').forEach((li) => li.addEventListener('click', (e) => {
    if (e.target.closest('button') && !e.target.closest('[data-asistencia]')) return;
    asistenciaInscrito(ctx, a, r, r.ins.find((y) => y.id === li.dataset.ins), nombreIns);
  }));
  // buscador de la asistencia por partes
  const buscarP = root.querySelector('[data-buscar-partes]');
  if (buscarP) {
    const filtrar = () => {
      const q = buscarP.value;
      buscaPartes = { id: a.id, q };
      const filas = [...root.querySelectorAll('.act-grid-partes tbody tr')];
      filas.forEach((tr) => { tr.hidden = !!q && !coincide(tr.dataset.nombre, q); });
      root.querySelector('[data-sin-resultados]').hidden = !q || filas.some((tr) => !tr.hidden);
    };
    const tablaP = root.querySelector('.partes-scroll');
    buscarP.addEventListener('input', () => { filtrar(); tablaP.scrollTop = 0; });
    if (buscarP.value) filtrar();
    if (posPartes.id === a.id) { tablaP.scrollTop = posPartes.top; tablaP.scrollLeft = posPartes.left; }
    tablaP.addEventListener('scroll', () => { posPartes = { id: a.id, top: tablaP.scrollTop, left: tablaP.scrollLeft }; }, { passive: true });
  }
  root.querySelectorAll('[data-asiste]').forEach((c) => c.addEventListener('change', async () => {
    const x = r.ins.find((y) => y.id === c.dataset.asiste);
    const sin = new Set(String(x.sinPartes || '').split(',').filter(Boolean));
    if (c.checked) sin.delete(c.dataset.parte); else sin.add(c.dataset.parte);
    c.disabled = true;
    const t = c.closest('.partes-scroll');
    posPartes = { id: a.id, top: t.scrollTop, left: t.scrollLeft };
    try {
      await call('saveInscripcionGeneral', { actividadId: a.id, id: x.id, nombre: x.miembroId ? '' : x.nombre, nino: x.nino === 'si', cargoDe: x.cargoDe || '', sinPartes: [...sin] });
      await ctx.refresh();
    } catch (e) { toast(e.message, 'err'); c.checked = !c.checked; c.disabled = false; }
  }));
  // quitar a un confirmado (miembro o no) que aún no pagó
  root.querySelectorAll('[data-quitar-ins]').forEach((b) => b.addEventListener('click', async () => {
    const x = r.ins.find((y) => y.id === b.dataset.quitarIns);
    if (!(await confirmarQuitar(r, x, nombreIns))) return;
    await accion('deleteInscripcionGeneral', { id: x.id }, 'Quitado de la actividad');
  }));
  root.querySelectorAll('[data-editar-ins]').forEach((b) => b.addEventListener('click', () => {
    const x = r.ins.find((y) => y.id === b.dataset.editarIns), adulto = esGrupo(x) && r.ins.find((y) => y.id === x.cargoDe);
    if (adulto) editarInvitados(ctx, a, r, adulto, x, nombreIns); else editarInscrito(ctx, a, r, x, nombreIns);
  }));
  root.querySelectorAll('[data-invitar]').forEach((b) => b.addEventListener('click', () => editarInvitados(ctx, a, r, r.ins.find((y) => y.id === b.dataset.invitar), null, nombreIns)));
  root.querySelectorAll('[data-pagar]').forEach((b) => b.addEventListener('click', () => {
    const x = r.ins.find((y) => y.id === b.dataset.pagar);
    registrarPago(ctx, a, x, nombreIns(x), cuotaTotal(a, r.ins, x), personasACargo(r.ins, x));
  }));
  root.querySelectorAll('[data-resto]').forEach((b) => b.addEventListener('click', () => {
    const x = r.ins.find((y) => y.id === b.dataset.resto);
    registrarPago(ctx, a, x, nombreIns(x), cuotaTotal(a, r.ins, x) - x.pagoMonto, 0, true);
  }));
  root.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', async () => {
    const x = r.ins.find((y) => y.id === b.dataset.anular);
    if (!(await confirmar(`Se anulará el pago de <b>${esc(nombreIns(x))}</b> por <b>${money(x.pagoMonto)}</b> ${r.movs.filter((m) => m.origen === 'cuota' && m.refId === x.id).length > 1 ? 'y se quitarán sus pagos de la actividad (pagó en partes).' : `y se quitará su ingreso del ${fecha(x.fechaPago)} de la actividad.`}`, { boton: 'Anular pago', danger: true }))) return;
    await accion('anularPagoCuota', { inscripcionId: x.id }, 'Pago anulado');
  }));
  const formMov = (tipo, mov) => abrirFormMovimiento({
    ctx, ambito: 'general', tipo, mov, extra: mov ? undefined : { actividadId: a.id }, // al editar se puede cambiar de actividad
    action: mov ? 'updateMovGeneral' : 'addMovGeneral',
    titulo: mov ? 'Editar movimiento' : tipo === 'gasto' ? `Gasto · ${a.nombre}` : `Ingreso · ${a.nombre}`
  });
  root.querySelectorAll('[data-mov]').forEach((b) => b.addEventListener('click', () => formMov(b.dataset.mov)));
  root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => formMov(null, r.movs.find((x) => x.id === b.dataset.edit))));
  root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const x = r.movs.find((y) => y.id === b.dataset.del);
    if (!(await confirmar(`Se eliminará <b>${esc(x.descripcion || x.categoria)}</b> por <b>${money(x.monto)}</b> de la actividad.`, { boton: 'Eliminar', danger: true }))) return;
    await accion('deleteMovGeneral', { id: x.id }, 'Movimiento eliminado');
  }));
}

async function elegirConfirmados(ctx, a, r) {
  let nuevos = [];
  const ya = new Map(r.ins.map((x) => [x.miembroId, x]));
  const lista = ctx.data.miembros.filter((m) => activoHoy(m, ctx.data.hoy) || ya.has(m.id)).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  if (!lista.length) return toast('Primero registra a los miembros de la iglesia', 'err');
  const ok = await modal({
    title: `Confirmados · ${esc(a.nombre)}`,
    body: `
      <div class="pick-tools"><div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar…" data-buscar></div>
        <button type="button" class="link-btn" data-todos>Marcar visibles</button><button type="button" class="link-btn" data-ninguno>Ninguno</button></div>
      <ul class="pick-list">${lista.map((m) => {
        const x = ya.get(m.id);
        return `<li data-nombre="${esc(sinTildes(m.nombre))}" class="pick-con-cargas"><label class="check"><input type="checkbox" name="i" value="${m.id}" ${x ? 'checked' : ''} ${x?.movId ? 'disabled' : ''}> ${esc(m.nombre)}${x?.movId ? ' <small class="muted">· ya pagó</small>' : ''}${m.estado !== 'activo' ? ` <small class="muted">· ${esc(m.estado)}</small>` : ''}</label>
          <span class="pick-cargas" ${x ? '' : 'hidden'} title="Personas a su cargo (sin nombre): su cuota la paga este hermano">+ <input type="number" min="0" max="20" data-c-ad="${m.id}" value="${Number(x?.cargasAdultos) || 0}" ${x?.movId ? 'disabled' : ''} aria-label="Adultos a su cargo"> ad. <input type="number" min="0" max="20" data-c-ni="${m.id}" value="${Number(x?.cargasNinos) || 0}" ${x?.movId ? 'disabled' : ''} aria-label="Niños a su cargo"> niños</span></li>`;
      }).join('')}</ul>
      <p class="muted small" data-cuenta></p>`,
    submitLabel: 'Guardar confirmados',
    onOpen(f) {
      const cajas = [...f.querySelectorAll('[name=i]')];
      const contar = () => {
        cajas.forEach((c) => { c.closest('li').querySelector('.pick-cargas').hidden = !c.checked; });
        const marcados = cajas.filter((c) => c.checked);
        const cargas = marcados.reduce((s, c) => s + (+f.querySelector(`[data-c-ad="${c.value}"]`).value || 0) + (+f.querySelector(`[data-c-ni="${c.value}"]`).value || 0), 0);
        f.querySelector('[data-cuenta]').textContent = `${marcados.length} confirmado${marcados.length === 1 ? '' : 's'}${cargas ? ` · ${cargas} carga${cargas === 1 ? '' : 's'} (${marcados.length + cargas} personas entre los miembros elegidos y sus cargas; quienes no son miembros se suman aparte)` : ''}`;
      };
      f.querySelectorAll('[data-c-ad], [data-c-ni]').forEach((i) => i.addEventListener('input', contar));
      cajas.forEach((c) => c.addEventListener('change', contar)); contar();
      f.querySelector('[data-buscar]').addEventListener('input', (e) => {
        const q = sinTildes(e.target.value);
        f.querySelectorAll('.pick-list li').forEach((li) => { li.hidden = q && !coincide(li.dataset.nombre, q); });
      });
      f.querySelector('[data-todos]').addEventListener('click', () => { cajas.forEach((c) => { if (!c.closest('li').hidden) c.checked = true; }); contar(); });
      f.querySelector('[data-ninguno]').addEventListener('click', () => { cajas.forEach((c) => { if (!c.disabled && !c.closest('li').hidden) c.checked = false; }); contar(); });
    },
    async onSubmit(f) {
      const ids = [...f.querySelectorAll('[name=i]')].filter((c) => c.checked).map((c) => c.value);
      const cargas = Object.fromEntries(ids.map((id) => [id, { adultos: +f.querySelector(`[data-c-ad="${id}"]`).value || 0, ninos: +f.querySelector(`[data-c-ni="${id}"]`).value || 0 }]));
      const res = await call('setConfirmados', { actividadId: a.id, miembroIds: ids, cargas });
      const sueltos = r.ins.filter((x) => x.miembroId && !ids.includes(x.miembroId)).reduce((s, x) => s + cargasDe(r.ins, x).reduce((t, h) => t + 1 + nCargas(h), 0), 0);
      toast(`${res.confirmados} confirmado${res.confirmados === 1 ? '' : 's'}${sueltos ? `. ${sueltos === 1 ? 'Un invitado de quien quitaste sigue inscrito y pagará' : `${sueltos} invitados de quienes quitaste siguen inscritos y pagarán`} su propia cuota` : ''}`);
      await ctx.refresh();
      nuevos = ctx.data.inscripciones.filter((x) => x.actividadId === a.id && ids.includes(x.miembroId) && !ya.has(x.miembroId)).map((x) => x.id);
    }
  });
  if (ok) await pedirAsistencia(ctx, a.id, nuevos);
}

function registrarPago(ctx, a, ins, nombre, total, nCargas, resto = false) {
  return modal({
    title: `${resto ? 'Resto de la cuota' : 'Pago de cuota'} · ${esc(nombre)}`,
    body: `
      ${resto ? `<p class="muted">Ya pagó <b>${money(ins.pagoMonto)}</b> y le falta <b>${money(total)}</b>.</p>` : ''}
      ${nCargas ? `<p class="muted">Incluye la cuota de ${nCargas} persona${nCargas === 1 ? '' : 's'} a su cargo: total <b>${money(total)}</b>.</p>` : ''}
      <div class="form-row">
        <label class="field"><span>Monto ($)</span><input name="monto" inputmode="numeric" class="input-money" value="${total ? total.toLocaleString('es-CL') : ''}" required></label>
        <label class="field"><span>Fecha en que pagó</span><input type="date" name="fecha" value="${ctx.data.hoy}" max="${ctx.data.hoy}" required></label>
      </div>
      <label class="field"><span>Medio</span><select name="medio">${ctx.data.medios.map((x) => `<option>${x}</option>`).join('')}</select></label>
      <p class="muted small">Entra a las cuentas de la actividad en esa fecha. Pasa a la caja cuando se cierra la actividad.</p>`,
    submitLabel: 'Registrar pago',
    onOpen(f) { formatoPesos(f.monto); },
    async onSubmit(f) {
      const d = formData(f);
      const monto = pesos(d.monto);
      if (!monto) throw new Error('Ingresa el monto');
      await call('registrarPagoCuota', { inscripcionId: ins.id, monto, fecha: d.fecha, medio: d.medio, resto });
      toast('Pago registrado');
      await ctx.refresh();
    }
  });
}

function confirmarQuitar(r, x, nombreIns) {
  const n = nCargas(x), inv = cargasDe(r.ins, x).reduce((s, h) => s + 1 + nCargas(h), 0);
  const extra = esGrupo(x) ? ` (${esc(textoGrupo(x))})` : n ? ` junto con ${n === 1 ? 'su carga' : `sus ${n} cargas`}` : '';
  const aviso = inv ? `<br><small class="muted">${inv === 1 ? 'Su invitado queda inscrito y pagará su propia cuota.' : `Sus ${inv} invitados quedan inscritos y pagarán su propia cuota.`} Si tampoco van, quítalos primero.</small>` : '';
  return confirmar(`¿Quitar a <b>${esc(nombreIns(x))}</b>${extra} de la actividad?${aviso}`, { boton: 'Quitar', danger: true });
}

// Invitados de un inscrito (miembro o no): cuántos adultos y niños. Tienen su propia asistencia por partes y su cuota
// la paga ese inscrito. Una persona puede tener más de un grupo (por ejemplo, unos alojan y otros van por el día)
async function editarInvitados(ctx, a, r, adulto, x, nombreIns) {
  const de = nombreIns(adulto), c = x ? cantidadGrupo(x) : { cargasAdultos: 1, cargasNinos: 0 };
  const pagado = !!adulto.movId, dis = pagado ? 'disabled' : '';
  let nuevo = '';
  const ok = await modal({
    title: x ? esc(nombreIns(x)) : `Invitados de ${esc(de)}`,
    body: `
      <p class="muted small">${pagado ? 'La cuota ya está pagada: para cambiar la cantidad, anula el pago primero.' : `Su cuota la paga ${esc(de)}. ${x ? 'Todos los de este grupo van a las mismas partes.' : 'Al agregarlos eliges a qué partes van; si unos van a partes distintas de otros, agrégalos en grupos separados.'}`}</p>
      <div class="form-row">
        <label class="field"><span>Adultos</span><input type="number" name="adultos" min="0" max="20" value="${c.cargasAdultos}" ${dis}></label>
        <label class="field"><span>Niños</span><input type="number" name="ninos" min="0" max="20" value="${c.cargasNinos}" ${dis}></label>
      </div>
      <label class="field"><span>Nombre del grupo (opcional)</span><input name="nombre" maxlength="80" placeholder="Invitados de ${esc(de)}" value="${esc(x?.nombre || '')}"></label>
      ${x && !pagado ? '<label class="check"><input type="checkbox" name="soltar"> Que paguen su propia cuota, aparte</label>' : ''}`,
    submitLabel: x ? 'Guardar' : 'Agregar',
    async onSubmit(f) {
      const ad = Math.round(+f.adultos.value || 0), ni = Math.round(+f.ninos.value || 0);
      if (ad < 0 || ni < 0 || ad > 20 || ni > 20) throw new Error('Hasta 20 adultos y 20 niños por grupo');
      if (!ad && !ni) throw new Error('Indica cuántos invitados van');
      const res = await call('saveInscripcionGeneral', {
        actividadId: a.id, id: x?.id, nombre: f.nombre.value.trim() || `Invitados de ${de}`.slice(0, 80), cargoDe: f.soltar?.checked ? '' : adulto.id,
        nino: !ad, cargasAdultos: ad ? ad - 1 : 0, cargasNinos: ad ? ni : ni - 1
      });
      if (!x) nuevo = res.id;
      toast(x ? 'Invitados actualizados' : 'Invitados agregados');
      await ctx.refresh();
    }
  });
  if (ok && nuevo) await pedirAsistencia(ctx, a.id, [nuevo]);
}

// Inscrito: alguien que no es miembro (solo el nombre), si es niño y a cargo de qué adulto (su cuota se suma a la del adulto)
async function editarInscrito(ctx, a, r, x, nombreIns) {
  let nuevo = '';
  const noMiembro = !x || !x.miembroId;
  const adultoAntiguo = x?.cargoDe && r.ins.find((y) => y.id === x.cargoDe);
  const precioNino = partesDe(a).length ? 'según las partes a las que va' : a.ninosDistinta === 'si' ? `cuota de niños: ${a.cuotaNinos ? money(a.cuotaNinos) : 'gratis'}` : 'paga la cuota de adulto';
  const ok = await modal({
    title: x ? `Inscrito · ${esc(nombreIns(x))}` : `Agregar quien no es miembro · ${esc(a.nombre)}`,
    body: `
      ${noMiembro ? `<label class="field"><span>Nombre</span><input name="nombre" maxlength="80" required placeholder="Nombre y apellido" value="${esc(x?.nombre || '')}"></label>` : ''}
      <label class="check"><input type="checkbox" name="nino" ${x?.nino === 'si' ? 'checked' : ''}> Es niño <small class="muted">(${precioNino})</small></label>
      ${!x?.cargoDe ? `<h4 class="act-sub">Cargas</h4>
        <p class="muted small">Personas que vienen con ${noMiembro ? 'esta persona y cuya cuota paga ella (familia, invitados…)' : 'este hermano y cuya cuota paga él (hijos, cónyuge…)'}. No hace falta escribir sus nombres.${partesDe(a).length ? ' Van a las mismas partes; si alguien va a otras, agrégalo con <b>Invitados</b> en la lista.' : ''}</p>
        <div class="form-row">
          <label class="field"><span>Adultos a su cargo</span><input type="number" name="cargasAdultos" min="0" max="20" value="${Number(x?.cargasAdultos) || 0}"></label>
          <label class="field"><span>Niños a su cargo</span><input type="number" name="cargasNinos" min="0" max="20" value="${Number(x?.cargasNinos) || 0}"></label>
        </div>
        <p class="act-total" data-total-carga></p>` : ''}
      ${adultoAntiguo ? `<p class="muted small">Está a cargo de ${esc(nombreIns(adultoAntiguo))}. <label class="check"><input type="checkbox" name="soltarCargo"> Que pague su propia cuota</label></p>` : ''}
      ${x && !x.miembroId ? `<div class="pt-borrar"><button type="button" class="btn btn-ghost btn-sm danger" data-quitar-ins>${icon('trash', 15)} Quitar de la actividad</button></div>` : ''}`,
    submitLabel: x ? 'Guardar' : 'Agregar',
    onOpen(f) {
      const tot = f.querySelector('[data-total-carga]');
      const calc = () => {
        if (!tot) return;
        const y = { ...x, id: x?.id || 'nuevo', nino: f.nino.checked ? 'si' : '', cargasAdultos: +f.cargasAdultos.value || 0, cargasNinos: +f.cargasNinos.value || 0 };
        tot.innerHTML = nCargas(y) ? `Cuota total que paga: <b>${money(cuotaTotal(a, r.ins, y))}</b>` : '';
      };
      ['cargasAdultos', 'cargasNinos', 'nino'].forEach((n) => f[n]?.addEventListener('input', calc));
      f.nino.addEventListener('change', calc);
      calc();
      f.querySelector('[data-quitar-ins]')?.addEventListener('click', async () => {
        if (!(await confirmarQuitar(r, x, nombreIns))) return;
        try { await call('deleteInscripcionGeneral', { id: x.id }); toast('Quitado de la actividad'); f.closest('.modal-wrap')?.querySelector('[data-close]')?.click(); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
      });
    },
    async onSubmit(f) {
      const d = formData(f);
      const out = { actividadId: a.id, id: x?.id, nombre: d.nombre || '', nino: f.nino.checked, cargoDe: f.soltarCargo?.checked ? '' : (x?.cargoDe || '') };
      if (f.cargasAdultos) { out.cargasAdultos = +f.cargasAdultos.value || 0; out.cargasNinos = +f.cargasNinos.value || 0; }
      const res = await call('saveInscripcionGeneral', out);
      if (!x) nuevo = res.id;
      toast(x ? 'Inscrito actualizado' : 'Agregado a la actividad');
      await ctx.refresh();
    }
  });
  if (ok && nuevo) await pedirAsistencia(ctx, a.id, [nuevo]);
}

// Recién agregados a una actividad por partes: pide de inmediato a qué partes va cada uno, uno tras otro.
// Ya están guardados y van a todo: "Va a todo" sigue con el próximo; al cerrar la ventana, los que faltan quedan así
async function pedirAsistencia(ctx, actividadId, ids) {
  const a = ctx.data.actividades.find((y) => y.id === actividadId);
  if (!a || !partesDe(a).length || !ids.length) return;
  const r = resumenActividadGeneral(ctx.data, a);
  const nombreIns = (x) => (x.miembroId ? ctx.data.miembros.find((m) => m.id === x.miembroId)?.nombre : x.nombre) || '—';
  const cola = r.ins.filter((x) => ids.includes(x.id)).sort((p, q) => nombreIns(p).localeCompare(nombreIns(q), 'es'));
  let cambios = false;
  for (let i = 0; i < cola.length; i++) {
    const res = await asistenciaInscrito(ctx, a, r, cola[i], nombreIns, { pos: i + 1, total: cola.length, faltan: cola.slice(i + 1) });
    if (!res) break;
    cambios = cambios || res.cambio;
    if (res.todos) break;
  }
  if (cambios) { toast('Asistencia guardada'); await ctx.refresh(); }
}

// lo buscado en los confirmados (se mantiene al guardar, porque la página se vuelve a dibujar)
let buscaConf = { id: '', q: '' };
// hasta dónde se deslizó la lista de confirmados (para no volver al principio después de guardar)
let posConf = { id: '', top: 0 };
// "Va a todo" o "No va a 2 partes" (los cobros por el día no cuentan para quien aloja). Se dice cuántas faltan y no
// "3 de 5", porque el total cambia según la persona y parecía un error
function textoAsistencia(partes, x) {
  const cuentan = partes.filter((pt) => !(pt.tipo === 'dia' && pt.fecha && alojaEnDia(partes, x, pt.fecha)));
  const va = cuentan.filter((pt) => asiste(x, pt)).length;
  return va === cuentan.length ? 'Va a todo' : va ? `No va a ${cuentan.length - va} parte${cuentan.length - va === 1 ? '' : 's'}` : 'No va a ninguna parte';
}
// Asistencia de un inscrito como lista, agrupada por día (más cómoda en el celular que la tabla)
// nuevo = { pos, total, faltan } cuando se acaba de agregar (ver pedirAsistencia)
function asistenciaInscrito(ctx, a, r, x, nombreIns, nuevo = null) {
  const faltan = nuevo?.faltan || [];
  const partes = partesDe(a);
  const adulto = x.cargoDe && r.ins.find((y) => y.id === x.cargoDe);
  const pagado = !!(x.movId || adulto?.movId);
  const sin = new Set(String(x.sinPartes || '').split(',').filter(Boolean));
  const dias = [...new Set(partes.map((pt) => pt.fecha || ''))].sort((p, q) => (p || '9').localeCompare(q || '9'));
  const corto = (pt) => { const t = pt.fecha && TIPOS_PARTE.find(([k]) => k === pt.tipo); return t ? (pt.tipo === 'dia' ? 'Por el día, sin alojar' : t[2]) : pt.nombre; };
  let vaATodo = false; // botón "Va a todo": vale solo para quien está en pantalla (cerrar con la X termina la ronda)
  return modal({
    title: `Asistencia · ${esc(nombreIns(x))}`,
    body: `
      ${nuevo ? `<p class="muted small">${nuevo.total > 1 ? `<b>${nuevo.pos} de ${nuevo.total}</b> · ` : ''}${esGrupo(x) ? 'Ya están en la lista. Desmarca las partes a las que no van.' : 'Ya está en la lista. Desmarca las partes a las que no va.'}</p>` : ''}
      ${pagado ? `<p class="asis-aviso">${icon('alert', 15)} <span>La cuota ya está pagada${x.movId ? '' : ` con la de ${esc(nombreIns(adulto))}`}. Para cambiar la asistencia, anula el pago primero.</span></p>` : ''}
      ${esGrupo(x) && adulto ? `<p class="muted small"><b>${esc(textoGrupo(x))}</b>, a cargo de ${esc(nombreIns(adulto))}. Lo que marques aquí no cambia la asistencia de esa persona.</p>` : nCargas(x) ? `<p class="muted small">Sus cargas (${esc(textoCargas(x))}) van a las mismas partes.</p>` : ''}
      ${dias.map((f) => `${dias.length > 1 ? `<h4 class="act-sub">${f ? cap(diaTxt(f)) : 'Otros cobros'}</h4>` : ''}<ul class="asis-lista">${partes.filter((pt) => (pt.fecha || '') === f).map((pt) => `<li><label><input type="checkbox" data-pt="${esc(pt.id)}" ${pagado ? 'disabled' : ''}><span>${esc(corto(pt))}</span><span class="muted" data-precio-pt></span></label></li>`).join('')}</ul>`).join('')}
      ${faltan.length ? `<label class="check"><input type="checkbox" name="todos"> Aplicar lo mismo ${faltan.length === 1 ? 'a la persona que falta' : `a las ${faltan.length} personas que faltan`}</label>` : ''}
      <p class="act-total asis-total" data-total-asis aria-live="polite"></p>`,
    submitLabel: faltan.length ? 'Guardar y seguir' : 'Guardar',
    hideFooter: pagado,
    onOpen(f) {
      if (nuevo) {
        const b = f.querySelector('.modal-foot [data-close]');
        b.textContent = esGrupo(x) ? 'Van a todo' : 'Va a todo';
        b.addEventListener('click', () => { vaATodo = true; }, true);
      }
      f.todos?.addEventListener('change', () => { f.querySelector('[type=submit]').textContent = f.todos.checked ? 'Guardar para todos' : 'Guardar y seguir'; });
      const pintar = () => {
        const y = { ...x, sinPartes: [...sin].join(',') };
        f.querySelectorAll('[data-pt]').forEach((c) => {
          const pt = partes.find((q) => q.id === c.dataset.pt);
          const aloja = pt.tipo === 'dia' && pt.fecha && alojaEnDia(partes, y, pt.fecha);
          c.checked = !aloja && !sin.has(pt.id);
          c.disabled = pagado || aloja;
          c.closest('li').classList.toggle('no-aplica', !!aloja);
          const p = precioParte(x, pt);
          const txt = aloja ? 'aloja, no se cobra' : p ? money(p) : 'gratis';
          c.closest('label').querySelector('[data-precio-pt]').textContent = txt;
          c.setAttribute('aria-label', `${pt.nombre}, ${txt}`);
        });
        const total = cuotaPersona(a, y) + cuotaCargas(a, y);
        f.querySelector('[data-total-asis]').innerHTML = `Cuota${esGrupo(x) ? ' del grupo' : nCargas(x) ? ' con sus cargas' : ''}: <b>${money(total)}</b>${adulto ? ` <span class="muted">(la paga ${esc(nombreIns(adulto))})</span>` : ''}`;
      };
      f.querySelectorAll('[data-pt]').forEach((c) => c.addEventListener('change', () => { if (c.checked) sin.delete(c.dataset.pt); else sin.add(c.dataset.pt); pintar(); }));
      pintar();
    },
    async onSubmit(f) {
      const guardar = (y) => call('saveInscripcionGeneral', { actividadId: a.id, id: y.id, nombre: y.miembroId ? '' : y.nombre, nino: y.nino === 'si', cargoDe: y.cargoDe || '', sinPartes: [...sin] });
      if (nuevo) {
        const todos = !!f.todos?.checked;
        // quien va a todo ya está guardado así
        if (sin.size) for (const y of [x, ...(todos ? faltan : [])]) await guardar(y);
        return { cambio: sin.size > 0, todos };
      }
      await guardar(x);
      toast('Asistencia guardada');
      await ctx.refresh();
      document.querySelector(`[data-asistencia="${x.id}"]`)?.focus({ preventScroll: true });
    }
  }).then((res) => res || (vaATodo ? { cambio: false, todos: false } : res));
}

// Tabla de asistencia de una actividad de varios días: una fila por inscrito y una columna por parte,
// con el total de cada uno y, abajo, cuántos van a cada parte (para saber comidas y camas)
// lo buscado en la asistencia por partes (se mantiene al marcar, porque la página se vuelve a dibujar)
let buscaPartes = { id: '', q: '' };
// hasta dónde se deslizó la tabla (cada casilla que se marca vuelve a dibujar la página)
let posPartes = { id: '', top: 0, left: 0 };
function tablaPartes(a, r, ins, nombreIns) {
  const partes = partesDe(a);
  const q = buscaPartes.id === a.id ? buscaPartes.q : '';
  if (!partes.length) return '';
  const porId = Object.fromEntries(r.ins.map((x) => [x.id, x]));
  const bloqueado = (x) => !!(x.movId || (x.cargoDe && porId[x.cargoDe]?.movId));
  const corto = (pt) => pt.nombre.replace(/^(Desayuno|Almuerzo|Cena|Noche|Por el día) /, (m, t) => ({ 'Por el día': 'Día', Desayuno: 'Des.', Almuerzo: 'Alm.', Cena: 'Cena', Noche: 'Noche' }[t] + ' ')).replace(/ (\d+)$/, '\u00a0$1');
  return `<article class="card">
    <header class="card-head"><div><h3>Asistencia por partes</h3><p class="muted">Marca a qué partes va cada persona: su cuota se calcula sola.${partes.some((pt) => pt.tipo === 'dia') ? ' Al quitarle las noches a alguien se le cobra por el día; desmarca los días que no vaya.' : ''} No se puede cambiar a quien ya pagó (anula el pago primero).</p></div></header>
    ${ins.length ? `<div class="pick-tools"><div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar inscrito…" value="${esc(q)}" data-buscar-partes aria-label="Buscar inscrito"></div></div>
    <p class="muted small" data-sin-resultados hidden>Nadie coincide con la búsqueda.</p>
    <div class="table-wrap partes-scroll"><table class="table act-grid-partes">
      <thead><tr><th>Inscrito</th>${partes.map((pt) => `<th class="num" title="${esc(pt.nombre)} · ${money(pt.precio)}">${esc(corto(pt))}<br><small class="muted">${money(pt.precio)}</small></th>`).join('')}<th class="num">Cuota</th></tr></thead>
      <tbody>${ins.map((x) => `<tr class="${x.cargoDe ? 'ins-carga' : ''}" data-nombre="${esc(sinTildes(nombreIns(x) + (porId[x.cargoDe] ? ' ' + nombreIns(porId[x.cargoDe]) : '')))}">
        <td>${x.cargoDe ? icon('dentro', 13) + ' ' : ''}${esc(nombreIns(x))}${x.nino === 'si' && !esGrupo(x) ? ' <span class="tag tag-ambar">Niño</span>' : ''}${esGrupo(x) ? `<br><small class="muted">${esc(textoGrupo(x))}</small>` : nCargas(x) ? `<br><small class="muted">+ ${esc(textoCargas(x))} a su cargo</small>` : ''}</td>
        ${partes.map((pt) => pt.tipo === 'dia' && pt.fecha && alojaEnDia(partes, x, pt.fecha) ? `<td class="num"><small class="muted" title="Aloja en el lugar: no se le cobra por el día">aloja</small></td>` : `<td class="num"><input type="checkbox" data-asiste="${x.id}" data-parte="${esc(pt.id)}" ${asiste(x, pt) ? 'checked' : ''} ${bloqueado(x) ? 'disabled' : ''} aria-label="${esc(nombreIns(x))}: ${esc(pt.nombre)}"></td>`).join('')}
        <td class="num strong">${money(cuotaPersona(a, x) + cuotaCargas(a, x))}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td><b>Van</b></td>${partes.map((pt) => { const van = r.ins.filter((x) => seCobra(partes, x, pt)); const total = van.reduce((s2, x) => s2 + 1 + nCargas(x), 0); const ni = van.reduce((s2, x) => s2 + (x.nino === 'si' ? 1 : 0) + (Number(x.cargasNinos) || 0), 0); return `<td class="num"><b>${total}</b>${ni ? `<br><small class="muted">${ni} niño${ni === 1 ? '' : 's'}</small>` : ''}</td>`; }).join('')}<td class="num"><b>${money(r.ins.reduce((s2, x) => s2 + cuotaPersona(a, x) + cuotaCargas(a, x), 0))}</b></td></tr></tfoot>
    </table></div>` : emptyState('Agrega a los inscritos para marcar a qué partes van.', 'users')}
  </article>`;
}

// ---------------- Resumen para la cocina ----------------
// Porciones de cada comida (desayunos, almuerzos y cenas), contando a los inscritos y sus cargas, con adultos y niños
const COMIDAS = [['desayuno', 'Desayunos'], ['almuerzo', 'Almuerzos'], ['cena', 'Cenas']];
function porcionesDe(r, pt, partes) {
  let adultos = 0, ninos = 0;
  r.ins.filter((x) => seCobra(partes, x, pt)).forEach((x) => {
    if (x.nino === 'si') ninos++; else adultos++;
    adultos += Number(x.cargasAdultos) || 0;
    ninos += Number(x.cargasNinos) || 0;
  });
  return { adultos, ninos, total: adultos + ninos };
}
// valor de las porciones o noches de una parte: adultos por su precio y niños por el precio de niños (si tiene)
const precioNinoParte = (pt) => (pt.precioNino !== null && pt.precioNino !== undefined && pt.precioNino !== '' ? Number(pt.precioNino) || 0 : Number(pt.precio) || 0);
const valorParte = (x) => x.adultos * (Number(x.pt.precio) || 0) + x.ninos * precioNinoParte(x.pt);
const tipoComida = (pt) => (COMIDAS.find(([k]) => k === pt.tipo) ? pt.tipo : '');
function datosCocina(a, r) {
  const partes = partesDe(a).filter(tipoComida);
  return COMIDAS.map(([k, titulo]) => {
    const lista = partes.filter((pt) => pt.tipo === k).map((pt) => ({ pt, ...porcionesDe(r, pt, partes) }));
    return { k, titulo, lista, total: lista.reduce((s2, x) => s2 + x.total, 0), valor: lista.reduce((s2, x) => s2 + valorParte(x), 0) };
  }).filter((g) => g.lista.length);
}
function resumenCocina(a, r) {
  const grupos = datosCocina(a, r);
  if (!grupos.length) return '';
  return `<article class="card">
    <header class="card-head wrap"><div><h3>Resumen para la cocina</h3><p class="muted">Porciones de cada comida según quiénes van (inscritos y sus cargas). Se actualiza al cambiar la asistencia por partes.</p></div>
      <button class="btn btn-ghost btn-sm" data-copiar-cocina>${icon('file', 15)} Copiar resumen</button></header>
    <div class="cocina-grid">${grupos.map((g) => `<section class="cocina-grupo">
      <h4>${esc(g.titulo)} <span class="muted">· ${g.total} porci${g.total === 1 ? 'ón' : 'ones'} · ${money(g.valor)}</span></h4>
      <ul>${g.lista.map((x) => `<li><span>${esc(x.pt.nombre)}</span><b>${x.total}</b><span class="valor-parte">${money(valorParte(x))}</span><small class="muted">${x.adultos} adulto${x.adultos === 1 ? '' : 's'}${x.ninos ? ` · ${x.ninos} niño${x.ninos === 1 ? '' : 's'}` : ''}</small></li>`).join('')}</ul>
    </section>`).join('')}</div>
  </article>`;
}
function textoCocina(a, r) {
  const grupos = datosCocina(a, r);
  const lineas = [`${a.nombre} · porciones para la cocina`];
  grupos.forEach((g) => {
    lineas.push('', `${g.titulo} (${g.total} porci${g.total === 1 ? 'ón' : 'ones'} · ${money(g.valor)}):`);
    g.lista.forEach((x) => lineas.push(`• ${x.pt.nombre}: ${x.total} (${x.adultos} adulto${x.adultos === 1 ? '' : 's'}${x.ninos ? `, ${x.ninos} niño${x.ninos === 1 ? '' : 's'}` : ''}) · ${money(valorParte(x))}`));
  });
  return lineas.join('\n');
}

// ---------------- Resumen de alojamiento ----------------
// Personas que duermen cada noche y, si se cobra, quienes van por el día sin alojar (inscritos y sus cargas, adultos
// y niños), para saber cuánto pagar al lugar
const GRUPOS_LUGAR = [['noche', 'Noches', 'noche'], ['dia', 'Por el día, sin alojar', 'día']];
const gruposLugar = (a, r) => GRUPOS_LUGAR.map(([tipo, titulo, unidad]) => ({ titulo, unidad, ...datosLugar(a, r, tipo) })).filter((g) => g.lista.length);
const txtUnidad = (g) => `${g.total} ${g.unidad}${g.total === 1 ? '' : 's'}-persona`;
function datosLugar(a, r, tipo) {
  const partes = partesDe(a);
  const lista = partes.filter((pt) => pt.tipo === tipo).map((pt) => ({ pt, ...porcionesDe(r, pt, partes) }));
  const sum = (k) => lista.reduce((s2, x) => s2 + x[k], 0);
  return { lista, total: sum('total'), adultos: sum('adultos'), ninos: sum('ninos'), valor: lista.reduce((s2, x) => s2 + valorParte(x), 0) };
}
const txtAdNi = (x, sep) => `${x.adultos} adulto${x.adultos === 1 ? '' : 's'}${x.ninos ? `${sep}${x.ninos} niño${x.ninos === 1 ? '' : 's'}` : ''}`;
function resumenAlojamiento(a, r) {
  const grupos = gruposLugar(a, r);
  if (!grupos.length) return '';
  const conDia = grupos.some((g) => g.unidad === 'día');
  return `<article class="card">
    <header class="card-head wrap"><div><h3>Resumen de alojamiento</h3><p class="muted">Personas que se quedan cada noche${conDia ? ' y las que van por el día sin alojar' : ''} (inscritos y sus cargas), para saber cuánto pagar al lugar. Se actualiza al cambiar la asistencia por partes.</p></div>
      <button class="btn btn-ghost btn-sm" data-copiar-noches>${icon('file', 15)} Copiar resumen</button></header>
    <div class="cocina-grid${grupos.length === 1 ? ' noches' : ''}">${grupos.map((g) => `<section class="cocina-grupo">
      <h4>${g.titulo} <span class="muted">· ${txtUnidad(g)} (${txtAdNi(g, ' · ')}) · ${money(g.valor)}</span></h4>
      <ul>${g.lista.map((x) => `<li><span>${esc(x.pt.nombre)}</span><b>${x.total}</b><span class="valor-parte">${money(valorParte(x))}</span><small class="muted">${txtAdNi(x, ' · ')}</small></li>`).join('')}</ul>
    </section>`).join('')}</div>
    ${grupos.length > 1 ? `<p class="act-total">Total del lugar: <b>${money(grupos.reduce((s, g) => s + g.valor, 0))}</b></p>` : ''}
  </article>`;
}
function textoAlojamiento(a, r) {
  const grupos = gruposLugar(a, r);
  const lineas = [`${a.nombre} · alojamiento`];
  grupos.forEach((g) => {
    lineas.push('', `${g.titulo} (${txtUnidad(g)} · ${money(g.valor)}):`);
    g.lista.forEach((x) => lineas.push(`• ${x.pt.nombre}: ${x.total} persona${x.total === 1 ? '' : 's'} (${txtAdNi(x, ', ')}) · ${money(valorParte(x))}`));
  });
  lineas.push('', `Total: ${money(grupos.reduce((s, g) => s + g.valor, 0))}`);
  return lineas.join('\n');
}
