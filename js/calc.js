// Cálculos y agregaciones sobre los datos cargados
const sum = (arr) => arr.reduce((a, x) => a + (Number(x.monto) || 0), 0);
export const total = sum;

export function monthsBack(mes, n) {
  const out = [];
  let m = mes;
  for (let i = 0; i < n; i++) { out.unshift(m); m = TesoCore.prevMonth(m); }
  return out;
}

export function split(movs) {
  const ing = movs.filter((m) => m.tipo === 'ingreso');
  const gas = movs.filter((m) => m.tipo === 'gasto');
  return { ingresos: sum(ing), gastos: sum(gas), neto: sum(ing) - sum(gas) };
}

export function porCategoria(movs, tipo) {
  const map = new Map();
  movs.filter((m) => m.tipo === tipo).forEach((m) => map.set(m.categoria, (map.get(m.categoria) || 0) + m.monto));
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

// Agrupa por tipo de gasto/ingreso (grupo) → [[grupo, total, [[categoria, total], ...]], ...]
export function porGrupo(movs, tipo) {
  const map = new Map();
  movs.filter((m) => m.tipo === tipo).forEach((m) => {
    const g = TesoCore.grupoDe(tipo, m.categoria);
    if (!map.has(g)) map.set(g, { total: 0, cats: new Map() });
    const e = map.get(g);
    e.total += m.monto;
    e.cats.set(m.categoria, (e.cats.get(m.categoria) || 0) + m.monto);
  });
  return [...map.entries()].map(([g, e]) => [g, e.total, [...e.cats.entries()].sort((a, b) => b[1] - a[1])]).sort((a, b) => b[1] - a[1]);
}
export const grupoDe = (tipo, cat) => TesoCore.grupoDe(tipo, cat);

// ---------------- Cuentas de las actividades ----------------
// Cada actividad de la tesorería general lleva sus propias cuentas: sus movimientos quedan en data.movActividades y salen
// de data.movGenerales (caja, libro, presupuesto e informes). Al cerrarla, el servidor deja en la caja un solo movimiento
// con el resultado (origen "actividad"). Las que se cerraron antes de existir esto (sin ese movimiento) siguen en la caja.
// lo que pasa a la caja: sin lo anterior a la fecha del saldo inicial, que ya está en ese saldo (igual en cerrarActividad)
export const netoParaCaja = (data, movs) => split(movs.filter((m) => !data.config?.fechaSaldoInicial || m.fecha >= data.config.fechaSaldoInicial)).neto;
export function separarActividades(data) {
  if (!data.movGenerales || !data.actividades) return data;
  const acts = data.actividades.filter((a) => !a.ministerioId);
  const ids = new Set(acts.map((a) => a.id));
  const esDeActividad = (m) => m.actividadId && m.origen !== 'actividad' && ids.has(m.actividadId);
  const movActividades = data.movGenerales.filter(esDeActividad);
  const conResultado = new Set(data.movGenerales.filter((m) => m.origen === 'actividad').map((m) => m.refId));
  const aparte = new Set(acts.filter((a) => a.estado !== 'cerrada' || conResultado.has(a.id) || !netoParaCaja(data, movActividades.filter((m) => m.actividadId === a.id))).map((a) => a.id));
  return { ...data, movActividades, movGenerales: data.movGenerales.filter((m) => !esDeActividad(m) || !aparte.has(m.actividadId)) };
}
// lo que llevan las actividades abiertas (entradas menos salidas), que todavía no pasa a la caja
export function actividadesAbiertas(data) {
  const abiertas = (data.actividades || []).filter((a) => !a.ministerioId && a.estado !== 'cerrada' && (data.movActividades || []).some((m) => m.actividadId === a.id));
  const ids = new Set(abiertas.map((a) => a.id));
  return { abiertas, neto: netoParaCaja(data, (data.movActividades || []).filter((m) => ids.has(m.actividadId))) };
}
// gastos que cuentan en el presupuesto: los de las actividades no
export const cuentaEnPresupuesto = (m) => m.tipo === 'gasto' && !m.actividadId;

// ---------------- Tesorería general ----------------
function movsVigentes(data) {
  const desde = data.config.fechaSaldoInicial || '';
  return data.movGenerales.filter((m) => !desde || m.fecha >= desde);
}
export function saldoGeneralHasta(data, mes) {
  const movs = movsVigentes(data).filter((m) => m.mes <= mes);
  return (Number(data.config.saldoInicial) || 0) + split(movs).neto;
}
export function saldoGeneralActual(data) {
  return (Number(data.config.saldoInicial) || 0) + split(movsVigentes(data)).neto;
}
export function serieGeneral(data, meses) {
  return meses.map((mes) => {
    const movs = data.movGenerales.filter((m) => m.mes === mes);
    return { mes, ...split(movs), saldo: saldoGeneralHasta(data, mes) };
  });
}
export function movsGeneralesMes(data, mes) {
  return data.movGenerales.filter((m) => m.mes === mes);
}

// ---------------- Ministerios ----------------
export function movsMinisterio(data, mid) {
  return data.movMinisterios.filter((m) => m.ministerioId === mid);
}
// ---------------- Presupuestos ----------------
// Ministerio: presupuesto mensual fijo definido por el tesorero (independiente del ítem). 0 = sin límite
export function presupuestoMinisterio(data, mid, mes, excluirId = '') {
  const m = data.ministerios.find((x) => x.id === mid);
  const gastado = data.movMinisterios.reduce((a, x) => (x.ministerioId === mid && x.mes === mes && x.id !== excluirId && x.tipo === 'gasto' ? a + x.monto : a), 0);
  const limite = m ? Number(m.presupuestoMensual) || 0 : 0;
  return { limite, gastado, disponible: limite - gastado };
}
// Tesorería general: un presupuesto mensual para todos sus gastos, incluidos los ítems (0 = sin límite)
// El presupuesto puede cambiar: cada cambio rige desde un mes en adelante (los meses anteriores conservan el suyo)
export const presupuestoGeneralMensual = (data, mes = data.hoy.slice(0, 7)) =>
  TesoCore.presupuestoVigente(data.config.presupuestosGenerales, data.config.presupuestoGeneral, mes);
export function presupuestoGeneral(data, mes, excluirId = '') {
  const limite = presupuestoGeneralMensual(data, mes);
  const gastado = data.movGenerales.reduce((a, x) => (x.mes === mes && cuentaEnPresupuesto(x) && x.id !== excluirId ? a + x.monto : a), 0);
  return { limite, gastado, disponible: limite - gastado };
}
export const totalItems = (data) => data.ministerios.filter((m) => m.activo).reduce((a, m) => a + m.itemMensual, 0);
export function gastoGeneralPromedio(data, meses) {
  return Math.round(meses.reduce((a, mm) => a + data.movGenerales.reduce((b, x) => (x.mes === mm && cuentaEnPresupuesto(x) ? b + x.monto : b), 0), 0) / (meses.length || 1));
}

export function resumenMinisterio(data, mid, mes) {
  const movs = movsMinisterio(data, mid);
  const antes = movs.filter((m) => m.mes < mes);
  const delMes = movs.filter((m) => m.mes === mes);
  const saldoInicial = split(antes).neto;
  const s = split(delMes);
  const item = sum(delMes.filter((m) => m.origen === 'transferencia'));
  const sinBoleta = delMes.filter((m) => m.tipo === 'gasto' && !m.archivoId).length;
  const boletas = delMes.filter((m) => m.archivoId).length;
  const p = presupuestoMinisterio(data, mid, mes);
  return {
    movs: delMes, saldoInicial, ...s, item, sinBoleta, boletas,
    saldoFinal: saldoInicial + s.neto,
    presupuesto: p.limite, disponiblePres: p.disponible,
    sinPresupuesto: !p.limite,
    uso: p.limite > 0 ? s.gastos / p.limite : 0
  };
}
export function saldoMinisterio(data, mid) {
  return split(movsMinisterio(data, mid)).neto;
}
export function rendicionDe(data, mid, mes) {
  return data.rendiciones.find((r) => r.ministerioId === mid && r.mes === mes) || null;
}
export const estadoDe = (data, mid, mes) => rendicionDe(data, mid, mes)?.estado || 'abierta';
export function transferenciaDe(data, mid, mes) {
  return data.transferencias.find((t) => t.ministerioId === mid && t.mes === mes) || null;
}
// líder de ministerio, o tesorero / pastor / administrador que "también lidera" ese ministerio
export const lideraMinisterio = (u, mid) => (u.rol === 'lider' ? (u.ministerioIds?.length ? u.ministerioIds : [u.ministerioId]) : ['admin', 'tesorero', 'pastor'].includes(u.rol) ? (u.ministerioIds || []) : []).includes(mid);
// Líder(es) de un ministerio: si son dos (p. ej. un matrimonio) se muestran los dos nombres
export function liderDe(data, mid) {
  const ls = data.usuarios.filter((u) => lideraMinisterio(u, mid) && u.activo);
  if (!ls.length) return null;
  return ls.length === 1 ? ls[0] : { ...ls[0], nombre: ls.map((u) => u.nombre).join(' y '), lideres: ls };
}

// Presupuesto por tipo de gasto (informativo): cada tipo suma el presupuesto mensual de sus categorías.
// meses: los meses del período (p. ej. solo el mes, o de enero al mes elegido para el acumulado del año).
export function presupuestoPorTipo(data, meses) {
  const pc = data.config.presupuestoCategorias || {};
  const ms = new Set(meses);
  const gastos = data.movGenerales.filter((m) => cuentaEnPresupuesto(m) && ms.has(m.mes));
  return (data.grupos?.gasto || []).map(([g, cats]) => {
    const filas = cats.map((c) => ({
      categoria: c,
      presupuesto: (pc[c] || 0) * meses.length,
      gastado: gastos.filter((m) => m.categoria === c).reduce((a, m) => a + m.monto, 0)
    }));
    // gastos con categorías que ya no están en la lista, dentro del tipo que les corresponde
    const otras = gastos.filter((m) => !cats.includes(m.categoria) && TesoCore.grupoDe('gasto', m.categoria) === g);
    if (otras.length) filas.push({ categoria: 'Otras categorías', presupuesto: 0, gastado: otras.reduce((a, m) => a + m.monto, 0) });
    const usadas = filas.filter((f) => f.presupuesto || f.gastado);
    return { grupo: g, presupuesto: usadas.reduce((a, f) => a + f.presupuesto, 0), gastado: usadas.reduce((a, f) => a + f.gastado, 0), filas: usadas };
  }).filter((t) => t.presupuesto || t.gastado);
}
