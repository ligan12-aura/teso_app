// Hojas adicionales de la planilla descargable: control de diezmos, ofrenda pro templo y ficha de miembros.
// Usan los mismos estilos que la planilla de la tesorería (planilla.js).
import { C, PESOS, PESOS_OSCURO, FUENTE, fill, abajo, banda, encabezado, MESES_C } from './planilla.js';
import { esEspecial, diezmanJuntos, montoPara, resumenDiezmos, CATEG_DIEZMO } from './views/diezmos.js';
import { edad, estadoCivilTexto, aniosInactivo } from './views/miembros.js';
import { partesDe, asiste, seCobra, cuotaPersona, cuotaTotal, nCargas, textoCargas, esGrupo, textoGrupo } from './views/actividadesGeneral.js';

const pad = (n) => String(n).padStart(2, '0');
const fechaXL = (s) => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const sumarMes = (mes, n) => { const t = +mes.slice(0, 4) * 12 + (+mes.slice(5, 7) - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };

function filaDatos(row, n, { zebra = false, numDesde = 2, numHasta = n, bold = false, color = C.ink, bg = null, fmt = PESOS } = {}) {
  for (let i = 1; i <= n; i++) {
    const c = row.getCell(i);
    c.font = { name: FUENTE, size: 10, bold, color: { argb: color } };
    c.border = abajo();
    c.alignment = { vertical: 'middle', indent: i === 1 ? 1 : 0 };
    if (bg) c.fill = fill(bg); else if (zebra) c.fill = fill(C.zebra);
    if (i >= numDesde && i <= numHasta && typeof c.value !== 'string') c.numFmt = fmt;
  }
}

// ---------------- Diezmos ----------------
export function hojasDiezmos(wb, data, anio) {
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const mesDe = (d) => d.mes || d.fecha.slice(0, 7);
  const delAnio = data.diezmos.filter((d) => mesDe(d).startsWith(String(anio)));
  const regulares = delAnio.filter((d) => !esEspecial(d));
  const { porMiembro } = resumenDiezmos(data, Number(anio), true);
  // filas como en la página: un matrimonio que diezma junto en una sola fila
  const filas = [], usados = new Set();
  data.miembros.filter((m) => m.habilitadoDiezmo !== 'no' && (m.estado === 'activo' || regulares.some((d) => d.miembroId === m.id || d.conyugeId === m.id)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).forEach((m) => {
      if (usados.has(m.id)) return;
      usados.add(m.id);
      const c = m.conyugeId && porId[m.conyugeId];
      const junto = c && diezmanJuntos(m, c) && c.habilitadoDiezmo !== 'no';
      if (junto) usados.add(c.id);
      const ids = junto ? [m.id, c.id] : [m.id];
      const meses = Array(12).fill(0);
      regulares.forEach((d) => {
        if (!ids.includes(d.miembroId) && !ids.includes(d.conyugeId)) return;
        meses[+mesDe(d).slice(5, 7) - 1] += junto ? d.monto : montoPara(d, m.id, porId);
      });
      const esp = delAnio.filter((d) => esEspecial(d) && (ids.includes(d.miembroId) || ids.includes(d.conyugeId))).reduce((a, d) => a + d.monto, 0);
      const cat = porMiembro[m.id]?.cat;
      filas.push({ nombre: junto ? `${m.nombre} y ${c.nombre}` : m.nombre, meses, esp, estado: cat ? CATEG_DIEZMO[cat].label : (m.estado !== 'activo' ? 'Inactivo' : '') });
    });

  const ws = wb.addWorksheet('Diezmos', { properties: { tabColor: { argb: C.green } }, views: [{ state: 'frozen', xSplit: 1, ySplit: 4, showGridLines: false }] });
  ws.columns = [{ width: 38 }, ...Array.from({ length: 12 }, () => ({ width: 11 })), { width: 14 }, { width: 10 }, { width: 13 }, { width: 13 }];
  banda(ws, 'A1:Q1', `Control de diezmos · ${anio}`, { size: 16, height: 30 });
  const nota = ws.getCell('A2');
  nota.value = 'Diezmo regular de cada hermano en el mes al que corresponde (un matrimonio que diezma junto, en una sola fila). Los diezmos especiales van aparte.';
  nota.font = { name: FUENTE, size: 9.5, italic: true, color: { argb: C.grey } };
  encabezado(ws, 4, ['Hermano', ...MESES_C, 'Total', 'Meses', 'Especiales', 'Estado']);
  let r = 5;
  filas.forEach((f, k) => {
    const row = ws.getRow(r);
    const total = f.meses.reduce((a, v) => a + v, 0);
    row.values = [f.nombre, ...f.meses.map((v) => v || null), { formula: `SUM(B${r}:M${r})`, result: total }, f.meses.filter((v) => v > 0).length, f.esp || null, f.estado];
    filaDatos(row, 17, { zebra: k % 2 === 1, numHasta: 16 });
    row.getCell(15).numFmt = '0';
    r++;
  });
  const tot = ws.getRow(r);
  tot.values = ['TOTAL', ...MESES_C.map((_, i) => ({ formula: `SUM(${String.fromCharCode(66 + i)}5:${String.fromCharCode(66 + i)}${r - 1})` })), { formula: `SUM(N5:N${r - 1})` }, '', { formula: `SUM(P5:P${r - 1})` }, ''];
  filaDatos(tot, 17, { bold: true, color: C.white, bg: C.navy, numHasta: 16, fmt: PESOS_OSCURO });

  // detalle: cada diezmo del año
  const det = wb.addWorksheet('Diezmos detalle', { properties: { tabColor: { argb: C.green } }, views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  det.columns = [{ width: 13 }, { width: 13 }, { width: 40 }, { width: 13 }, { width: 10 }, { width: 14 }, { width: 10 }, { width: 40 }];
  banda(det, 'A1:H1', `Diezmos registrados · ${anio}`, { size: 16, height: 30 });
  encabezado(det, 4, ['Entregado', 'Corresponde a', 'Hermano', 'Monto', 'Especial', 'Medio', 'En la caja', 'Notas']);
  let rd = 5;
  [...delAnio].sort((a, b) => mesDe(a).localeCompare(mesDe(b)) || a.fecha.localeCompare(b.fecha)).forEach((d, k) => {
    const row = det.getRow(rd++);
    const quien = (porId[d.miembroId]?.nombre || '—') + (d.conyugeId ? ' y ' + (porId[d.conyugeId]?.nombre || '—') : '');
    row.values = [fechaXL(d.fecha), mesDe(d), quien, d.monto, esEspecial(d) ? 'Sí' : '', d.medio || '', d.movGeneralId ? 'Sí' : 'No', d.notas || ''];
    filaDatos(row, 8, { zebra: k % 2 === 1, numDesde: 4, numHasta: 4 });
    row.getCell(1).numFmt = 'dd-mm-yyyy';
  });
}

// ---------------- Ofrenda pro templo ----------------
export function hojaProTemplo(wb, data, anio) {
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const hoyMes = data.hoy.slice(0, 7);
  const comps = (data.compromisosTemplo || []).map((c) => ({
    ...c,
    nombre: c.miembroId ? `${porId[c.miembroId]?.nombre || '—'}${c.conyugeId ? ' y ' + (porId[c.conyugeId]?.nombre || '—') : ''}` : `${c.nombre || '—'} (no miembro)`
  })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const aportes = data.aportesTemplo || [];
  const dado = (c, m) => aportes.filter((a) => a.compromisoId === c.id && a.mes === m).reduce((s, a) => s + a.monto, 0);
  const vigente = (c) => c.activo === true || c.activo === 'si';
  const ws = wb.addWorksheet('Pro templo', { properties: { tabColor: { argb: C.gold } }, views: [{ state: 'frozen', xSplit: 1, ySplit: 4, showGridLines: false }] });
  ws.columns = [{ width: 40 }, { width: 13 }, { width: 11 }, { width: 11 }, ...Array.from({ length: 12 }, () => ({ width: 11 })), { width: 14 }, { width: 22 }];
  banda(ws, 'A1:R1', `Ofrenda pro templo · ${anio}`, { size: 16, height: 30 });
  let pr = {}; try { pr = JSON.parse(data.config.proTemplo || '{}') || {}; } catch { pr = {}; }
  const nota = ws.getCell('A2');
  nota.value = `Aportes de los hermanos comprometidos, por el mes al que corresponden. La ofrenda pro templo se lleva en un fondo aparte.${pr.nota ? ' ' + pr.nota : ''}`;
  nota.font = { name: FUENTE, size: 9.5, italic: true, color: { argb: C.grey } };
  encabezado(ws, 4, ['Comprometido', 'Mensual', 'Desde', 'Hasta', ...MESES_C, `Total ${anio}`, 'Estado']);
  let r = 5;
  comps.forEach((c, k) => {
    const meses = Array.from({ length: 12 }, (_, i) => dado(c, `${anio}-${pad(i + 1)}`));
    let atr = 0;
    for (let m = c.desde; m < hoyMes && (!c.hasta || m <= c.hasta); m = sumarMes(m, 1)) if (dado(c, m) < c.monto) atr++;
    const row = ws.getRow(r);
    row.values = [c.nombre, c.monto, c.desde, c.hasta || '', ...meses.map((v) => v || null), { formula: `SUM(E${r}:P${r})`, result: meses.reduce((a, v) => a + v, 0) }, !vigente(c) ? 'Terminado' : atr ? `${atr} mes${atr === 1 ? '' : 'es'} atrasado${atr === 1 ? '' : 's'}` : 'Al día'];
    filaDatos(row, 18, { zebra: k % 2 === 1, numHasta: 17 });
    row.getCell(18).font = { name: FUENTE, size: 10, bold: true, color: { argb: !vigente(c) ? C.grey : atr ? C.rose : C.green } };
    r++;
  });
  const tot = ws.getRow(r);
  const col = (i) => String.fromCharCode(65 + i);
  tot.values = ['TOTAL', { formula: `SUMPRODUCT((R5:R${r - 1}<>"Terminado")*B5:B${r - 1})` }, '', '', ...MESES_C.map((_, i) => ({ formula: `SUM(${col(4 + i)}5:${col(4 + i)}${r - 1})` })), { formula: `SUM(Q5:Q${r - 1})` }, ''];
  filaDatos(tot, 18, { bold: true, color: C.white, bg: C.navy, numHasta: 17, fmt: PESOS_OSCURO });
}

// ---------------- Ficha de miembros ----------------
export function hojaMiembros(wb, data) {
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const ws = wb.addWorksheet('Miembros', { properties: { tabColor: { argb: C.navy } }, views: [{ state: 'frozen', xSplit: 1, ySplit: 4, showGridLines: false }] });
  const cols = [['Nombre', 34], ['RUT', 13], ['Estado', 11], ['Estado civil', 12], ['Cónyuge', 30], ['Fecha de nacimiento', 13], ['Edad', 7], ['Celular', 16], ['Correo', 28], ['Domicilio', 32], ['Miembro desde', 13], ['Baja / traslado', 13], ['Trasladado a', 20], ['Habilitado para diezmar', 12], ['Habilitado desde', 13], ['Diezman por separado', 11], ['Tercera edad', 10], ['Años inactivo', 12], ['Notas', 36]];
  ws.columns = cols.map(([, w]) => ({ width: w }));
  banda(ws, `A1:${String.fromCharCode(64 + cols.length)}1`, 'Ficha de miembros', { size: 16, height: 30 });
  const nota = ws.getCell('A2');
  nota.value = `${data.miembros.length} personas registradas · ${data.miembros.filter((m) => m.estado === 'activo').length} activas. Contiene datos personales: compártela solo con quien corresponda.`;
  nota.font = { name: FUENTE, size: 9.5, italic: true, color: { argb: C.grey } };
  encabezado(ws, 4, cols.map(([t]) => t));
  const EST = { activo: 'Activo', inactivo: 'Inactivo', trasladado: 'Trasladado', fallecido: 'Fallecido' };
  let r = 5;
  [...data.miembros].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')).forEach((m, k) => {
    const row = ws.getRow(r++);
    row.values = [m.nombre, m.rut || '', EST[m.estado] || m.estado || '', estadoCivilTexto(m.estadoCivil) || '', porId[m.conyugeId]?.nombre || '', fechaXL(m.fechaNacimiento), m.fechaNacimiento ? edad(m.fechaNacimiento, data.hoy) : '', m.celular || '', m.email || '', m.domicilio || '', fechaXL(m.fechaIngreso), fechaXL(m.fechaBaja), m.trasladoA || '', m.habilitadoDiezmo === 'no' ? 'No' : 'Sí', m.habilitadoDiezmo !== 'no' ? fechaXL(m.habilitadoDesde) : '', m.diezmoSeparado === 'si' ? 'Sí' : '', m.terceraEdad === 'si' ? 'Sí' : '', aniosInactivo(m).join(', '), m.notas || ''];
    filaDatos(row, cols.length, { zebra: k % 2 === 1, numDesde: 99 });
    [6, 11, 12, 15].forEach((i) => { row.getCell(i).numFmt = 'dd-mm-yyyy'; });
  });
  ws.autoFilter = { from: 'A4', to: `${String.fromCharCode(64 + cols.length)}4` };
}

// ---------------- Actividades de la tesorería general ----------------
export function hojaActividades(wb, data, anio) {
  const acts = (data.actividades || []).filter((a) => !a.ministerioId && String(a.fecha).startsWith(String(anio))).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const ws = wb.addWorksheet('Actividades', { properties: { tabColor: { argb: C.gold } }, views: [{ showGridLines: false }] });
  ws.columns = [{ width: 36 }, { width: 8 }, { width: 28 }, ...Array.from({ length: 20 }, () => ({ width: 12 }))];
  banda(ws, 'A1:J1', `Actividades de la iglesia · ${anio}`, { size: 16, height: 30 });
  let r = 3;
  if (!acts.length) { ws.getCell('A3').value = 'No hay actividades en este año.'; return; }
  acts.forEach((a) => {
    const ins = (data.inscripciones || []).filter((x) => x.actividadId === a.id);
    const partes = partesDe(a);
    const nombre = (x) => (x.miembroId ? porId[x.miembroId]?.nombre : x.nombre) || '—';
    const insId = Object.fromEntries(ins.map((x) => [x.id, x]));
    const t = ws.getRow(r++);
    t.getCell(1).value = `${a.nombre} · ${a.fecha}${a.fechaFin ? ' al ' + a.fechaFin : ''}`;
    t.getCell(1).font = { name: FUENTE, size: 12, bold: true, color: { argb: C.navy } };
    const cols = ['Inscrito', 'Niño', 'Cargas / a cargo de', ...(partes.length ? partes.map((pt) => `${pt.nombre} ($${Number(pt.precio || 0).toLocaleString('es-CL')})`) : ['Cuota']), 'Cuota con cargas', 'Pagado', 'Diferencia'];
    encabezado(ws, r++, cols, { height: 34 });
    const orden = [...ins].sort((x, y) => (x.cargoDe ? nombre(insId[x.cargoDe] || {}) + '1' : nombre(x) + '0').localeCompare(y.cargoDe ? nombre(insId[y.cargoDe] || {}) + '1' : nombre(y) + '0', 'es'));
    orden.forEach((x, k) => {
      const row = ws.getRow(r++);
      const adulto = x.cargoDe && insId[x.cargoDe];
      const total = cuotaTotal(a, ins, x), dif = x.movId ? total - (Number(x.pagoMonto) || 0) : 0;
      const vals = [(adulto ? '   ↳ ' : '') + nombre(x), x.nino === 'si' && !(adulto && esGrupo(x)) ? 'Sí' : '', adulto ? (esGrupo(x) ? textoGrupo(x) + ', ' : '') + 'a cargo de ' + nombre(adulto) : nCargas(x) ? '+ ' + textoCargas(x) : '',
        ...(partes.length ? partes.map((pt) => (seCobra(partes, x, pt) ? '✓' : pt.tipo === 'dia' && asiste(x, pt) ? 'aloja' : '')) : [cuotaPersona(a, x)]),
        adulto ? '' : total,
        x.movId ? x.pagoMonto : adulto ? (adulto.movId ? 'pagado con ' : 'lo paga ') + nombre(adulto).split(' ')[0] : total ? 'Pendiente' : 'Sin cuota',
        dif ? `${dif > 0 ? 'Falta' : 'De más'} $${Math.abs(dif).toLocaleString('es-CL')}` : ''];
      row.values = vals;
      for (let i = 1; i <= vals.length; i++) {
        const c = row.getCell(i);
        c.font = { name: FUENTE, size: 10, color: { argb: C.ink } };
        c.border = abajo();
        if (k % 2) c.fill = fill(C.zebra);
        if (typeof c.value === 'number') c.numFmt = PESOS;
        if (i > 3 && i <= 3 + partes.length) c.alignment = { horizontal: 'center' };
      }
    });
    if (partes.length) {
      const row = ws.getRow(r++);
      row.values = ['Van (con cargas)', '', '', ...partes.map((pt) => ins.filter((x) => seCobra(partes, x, pt)).reduce((s, x) => s + 1 + nCargas(x), 0)), '', '', ''];
      for (let i = 1; i <= 6 + partes.length; i++) { const c = row.getCell(i); c.font = { name: FUENTE, size: 10, bold: true, color: { argb: C.navy } }; c.fill = fill(C.goldSoft); c.alignment = { horizontal: i > 3 ? 'center' : 'left' }; }
    }
    // cuentas de la actividad: cuotas, otros ingresos y gastos, y el resultado que pasa a la caja al cerrarla
    const movs = (data.movActividades || []).filter((x) => x.actividadId === a.id).sort((x, y) => x.fecha.localeCompare(y.fecha));
    if (movs.length) {
      r++;
      const suma = (l) => l.reduce((s, x) => s + (x.tipo === 'ingreso' ? 1 : -1) * x.monto, 0);
      const cuotas = movs.filter((x) => x.origen === 'cuota');
      encabezado(ws, r++, ['Entradas y salidas', '', 'Categoría', 'Fecha', 'Monto'], { height: 22 });
      const filas = [...(cuotas.length ? [[`Cuotas pagadas (${cuotas.length})`, '', 'Actividades', '', suma(cuotas)]] : []),
        ...movs.filter((x) => x.origen !== 'cuota').map((x) => [x.descripcion || x.categoria, '', x.categoria, x.fecha.split('-').reverse().join('-'), suma([x])]),
        [a.estado === 'cerrada' ? (data.movGenerales.some((x) => x.origen === 'actividad' && x.refId === a.id) ? 'Resultado (pasó a la caja)' : data.movGenerales.some((x) => x.actividadId === a.id) ? 'Resultado (su detalle está en la caja)' : 'Resultado') : 'Resultado hasta ahora (aún no pasa a la caja)', '', '', '', suma(movs)]];
      filas.forEach((v, k) => {
        const row = ws.getRow(r++), ultima = k === filas.length - 1;
        row.values = v;
        for (let i = 1; i <= 5; i++) { const c = row.getCell(i); c.font = { name: FUENTE, size: 10, bold: ultima, color: { argb: ultima ? C.navy : C.ink } }; c.border = abajo(); if (ultima) c.fill = fill(C.goldSoft); if (i === 5) c.numFmt = PESOS; }
      });
    }
    r++;
  });
}
