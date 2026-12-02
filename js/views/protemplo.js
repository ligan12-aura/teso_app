// Ofrenda pro templo: hermanos comprometidos a ofrendar un monto mensual para pagar el préstamo de la ampliación
// del templo, lo que entrega cada uno mes a mes y cuánto cubre de la cuota del banco (solo tesorería).
import { icon, esc, money, moneyShort, modal, formData, toast, confirmar, emptyState, fecha, chart, COLOR, pesos, formatoPesos, cap, mesLargo, monthPicker, bindMonthPicker, mostrarMesGrilla, sinTildes, coincide } from '../ui.js';
import { call } from '../api.js';
import { numeroWsp } from './diezmosWsp.js';

const MESES_C = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const pad = (n) => String(n).padStart(2, '0');
const sumarMes = (mes, n) => { const t = +mes.slice(0, 4) * 12 + (+mes.slice(5, 7) - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };
const vista = { q: '', filtro: 'activos' };

export const CAT_TEMPLO = 'Ofrenda pro-templo';
export const CAT_CUOTA = 'Cuota préstamo templo';
const vigenteEn = (c, mes) => c.desde <= mes && (!c.hasta || mes <= c.hasta);
const datosPrestamo = (data) => { try { return JSON.parse(data.config.proTemplo || '{}') || {}; } catch { return {}; } };

function nombreCompromiso(c, porId) {
  if (!c.miembroId) return c.nombre || '—'; // no es miembro de la iglesia
  const a = porId[c.miembroId], b = c.conyugeId && porId[c.conyugeId];
  return `${a ? a.nombre : '—'}${b ? ` y ${b.nombre}` : ''}`;
}

export function render(root, ctx) {
  const { data } = ctx;
  const hoyMes = data.hoy.slice(0, 7);
  const mes = ctx.mes || hoyMes;
  const anio = mes.slice(0, 4);
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  const comps = (data.compromisosTemplo || []).map((c) => ({ ...c, nombre: nombreCompromiso(c, porId) })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const aportes = data.aportesTemplo || [];
  const pr = datosPrestamo(data);
  const deComp = {};
  aportes.forEach((a) => { ((deComp[a.compromisoId] ||= {})[a.mes] ||= []).push(a); });
  const dado = (c, m) => (deComp[c.id]?.[m] || []).reduce((s, a) => s + a.monto, 0);
  const vigentes = (m) => comps.filter((c) => vigenteEn(c, m));

  // ---- cifras ----
  const activos = comps.filter((c) => c.activo === 'si' || c.activo === true);
  const mensual = vigentes(hoyMes).reduce((s, c) => s + c.monto, 0);
  const compMes = vigentes(mes).reduce((s, c) => s + c.monto, 0);
  const recMes = aportes.filter((a) => a.mes === mes).reduce((s, a) => s + a.monto, 0);
  const pctMes = compMes ? Math.round((recMes / compMes) * 100) : 0;
  const mesesAnio = Array.from({ length: 12 }, (_, i) => `${anio}-${pad(i + 1)}`);
  const recAnio = aportes.filter((a) => a.mes.startsWith(anio)).reduce((s, a) => s + a.monto, 0);
  const recTotal = aportes.reduce((s, a) => s + a.monto, 0);
  const cajaAnio = data.movGenerales.filter((m) => m.tipo === 'ingreso' && m.categoria === CAT_TEMPLO && m.mes.startsWith(anio));
  const sueltasAnio = cajaAnio.filter((m) => m.origen !== 'protemplo').reduce((s, m) => s + m.monto, 0);
  // aportes que se sumaron a la caja antes de que pro templo fuera un fondo aparte (solo admin y tesorero pueden quitarlos)
  const enCaja = data.movGenerales.filter((m) => m.origen === 'protemplo');
  const puedeQuitarCaja = ['admin', 'tesorero'].includes(ctx.user?.rol);
  const cuotasPagadas = data.movGenerales.filter((m) => m.tipo === 'gasto' && m.categoria === CAT_CUOTA);
  const totalCuotas = cuotasPagadas.reduce((s, m) => s + m.monto, 0);
  const cobertura = pr.cuota ? Math.round((mensual / pr.cuota) * 100) : null;
  // atraso: meses vencidos (anteriores al actual) del compromiso sin el monto completo
  const atrasoDe = (c) => {
    let n = 0, deuda = 0;
    for (let m = c.desde; m < hoyMes && (!c.hasta || m <= c.hasta); m = sumarMes(m, 1)) {
      const d = dado(c, m);
      if (d < c.monto) { n++; deuda += c.monto - d; }
    }
    return { n, deuda };
  };
  const pendientesMes = mes <= hoyMes ? vigentes(mes).filter((c) => dado(c, mes) < c.monto) : [];

  const q = sinTildes(vista.q);
  const filas = comps.filter((c) => (vista.filtro === 'todos' || (vista.filtro === 'activos' ? c.activo === 'si' || c.activo === true : vista.filtro === 'atrasados' && atrasoDe(c).n > 0)) && (!q || coincide(c.nombre, q)));
  const maxCelda = Math.max(1, ...comps.map((c) => c.monto));

  root.innerHTML = `
  <section class="page-head">
    <div><span class="eyebrow">Mayordomía</span><h1>Ofrenda pro templo</h1></div>
    <div class="head-actions">
      ${monthPicker(mes)}
      <button class="btn btn-ghost" data-prestamo>${icon('church', 16)} Préstamo</button>
      <button class="btn btn-ghost" data-recordar ${comps.some((c) => c.activo === true || c.activo === 'si') ? '' : 'disabled'}>${icon('send', 16)} Recordatorio por WhatsApp</button>
      <button class="btn btn-ghost" data-nuevo ${data.miembros.length ? '' : 'disabled'}>${icon('plus', 16)} Nuevo comprometido</button>
      <button class="btn btn-primary" data-lote ${vigentes(mes).length ? '' : 'disabled'}>${icon('plus', 16)} Registrar aportes</button>
    </div>
  </section>

  <section class="kpis kpis-4">
    <article class="kpi"><span class="kpi-label">${icon('users', 15)} Comprometidos</span><strong class="kpi-value">${activos.length}</strong><span class="kpi-sub">compromiso mensual: <b>${money(mensual)}</b></span></article>
    <article class="kpi"><span class="kpi-label">${icon('heart', 15)} Recaudado en ${esc(mesLargo(mes).split(' ')[0])}</span><strong class="kpi-value">${money(recMes)} ${compMes ? `<small class="kpi-pct">${pctMes}%</small>` : ''}</strong><span class="kpi-sub">de ${money(compMes)} comprometidos ese mes${pendientesMes.length ? ` · ${pendientesMes.length} sin completar` : ''}</span></article>
    <article class="kpi"><span class="kpi-label">${icon('wallet', 15)} Recaudado en ${anio}</span><strong class="kpi-value">${money(recAnio)}</strong><span class="kpi-sub">de los comprometidos · desde el inicio ${money(recTotal)}${sueltasAnio ? `<br>además ${money(sueltasAnio)} de ofrendas pro templo sueltas en la caja` : ''}</span></article>
    <article class="kpi kpi-dark"><span class="kpi-label">${icon('church', 15)} Cuota del préstamo</span><strong class="kpi-value">${pr.cuota ? money(pr.cuota) : '—'}</strong><span class="kpi-sub">${pr.cuota ? `los compromisos cubren el <b>${cobertura}%</b>${pr.cuotas ? ` · pagadas ${cuotasPagadas.length} de ${pr.cuotas}` : cuotasPagadas.length ? ` · ${cuotasPagadas.length} pagadas` : ''}` : 'Registra los datos del préstamo en «Préstamo»'}</span></article>
  </section>

  <section class="grid-2-1">
    <article class="card">
      <header class="card-head"><div><h3>Mes a mes · ${anio}</h3><p class="muted">Lo comprometido y lo que entregaron los hermanos comprometidos cada mes</p></div></header>
      ${comps.length || aportes.length ? '<div class="chart-box"><canvas id="ch-templo"></canvas></div>' : emptyState('El gráfico aparecerá cuando agregues comprometidos', 'church')}
    </article>
    <article class="card">
      <header class="card-head"><div><h3>Préstamo</h3><p class="muted">Datos del préstamo de la ampliación</p></div></header>
      ${pr.prestamo || pr.cuota ? `<ul class="pt-datos">
        ${pr.prestamo ? `<li><span>Monto del préstamo</span><b>${money(pr.prestamo)}</b></li>` : ''}
        ${pr.cuota ? `<li><span>Cuota mensual</span><b>${money(pr.cuota)}</b></li>` : ''}
        ${pr.cuotas ? `<li><span>Cuotas pagadas</span><b>${cuotasPagadas.length} de ${pr.cuotas}</b></li>` : ''}
        ${pr.primeraCuota ? `<li><span>Primera cuota</span><b>${esc(cap(mesLargo(pr.primeraCuota)))}</b></li>` : ''}
        <li><span>Pagado al banco</span><b>${money(totalCuotas)}</b></li>
        <li><span>Recaudado (comprometidos)</span><b>${money(recTotal)}</b></li>
      </ul>${pr.nota ? `<p class="muted small">${esc(pr.nota)}</p>` : ''}
      <p class="muted small">Las cuotas pagadas se cuentan con los gastos de la categoría «${CAT_CUOTA}» en Tesorería.</p>` : `<p class="muted small">Aún no hay datos del préstamo. Presiona «Préstamo» para registrar el monto, la cuota mensual y la cantidad de cuotas.</p>`}
    </article>
  </section>

  ${mes <= hoyMes && pendientesMes.length ? `<article class="card">
    <header class="card-head"><div><h3>Sin completar en ${esc(mesLargo(mes))}</h3><p class="muted">Toca un nombre para registrar su aporte de ese mes</p></div></header>
    <div class="dm-chips">${pendientesMes.map((c) => `<button class="dm-chip" data-aporte="${esc(c.id)}" data-mes="${mes}">${esc(c.nombre)} <small class="muted">${dado(c, mes) ? `${money(dado(c, mes))} de ` : ''}${money(c.monto)}</small></button>`).join('')}</div>
  </article>` : ''}

  <article class="card">
    <header class="card-head wrap"><div><h3>Comprometidos · ${anio}</h3><p class="muted">Toca una celda para registrar o corregir el aporte de ese mes. Verde = completo, ámbar = parcial, rojo = vencido sin aporte.</p></div></header>
    <div class="filters">
      <div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar hermano…" value="${esc(vista.q)}" data-q></div>
      <div class="seg seg-sm">${[['activos', 'Vigentes'], ['atrasados', 'Atrasados'], ['todos', 'Todos']].map(([k, l]) => `<label><input type="radio" name="fpt" value="${k}" ${vista.filtro === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    </div>
    ${filas.length ? `<div class="table-wrap diezmo-wrap"><table class="table diezmo-grid">
      <thead><tr><th class="dg-nombre">Hermano</th>${MESES_C.map((m, i) => `<th class="num ${mesesAnio[i] > hoyMes ? 'futuro' : ''} ${mesesAnio[i] === mes ? 'sel' : ''}">${m}</th>`).join('')}<th class="num">Total ${anio}</th><th>Estado</th></tr></thead>
      <tbody>${filas.map((c) => {
        const at = atrasoDe(c);
        const tot = mesesAnio.reduce((s, m) => s + dado(c, m), 0);
        return `<tr class="${c.activo === 'si' || c.activo === true ? '' : 'inactive'}">
          <td class="dg-nombre"><button class="link-btn dg-ficha" data-editar="${esc(c.id)}">${c.conyugeId ? '💍 ' : ''}${esc(c.nombre)}</button>${c.miembroId ? '' : ' <span class="tag tag-gris">No miembro</span>'}<small class="dg-baja">${money(c.monto)} al mes · desde ${esc(MESES_C[+c.desde.slice(5, 7) - 1].toLowerCase())} ${c.desde.slice(0, 4)}${c.hasta ? ` · hasta ${esc(MESES_C[+c.hasta.slice(5, 7) - 1].toLowerCase())} ${c.hasta.slice(0, 4)}` : ''}</small></td>
          ${mesesAnio.map((m) => {
            const v = dado(c, m), vig = vigenteEn(c, m);
            const cls = !vig ? (v ? 'con' : 'baja') : v >= c.monto ? 'con' : v ? 'pt-parcial' : m < hoyMes ? 'pt-pend' : '';
            return `<td class="num dg-celda ${cls} ${m > hoyMes ? 'futuro' : ''} ${m === mes ? 'sel' : ''}" data-aporte="${esc(c.id)}" data-mes="${m}" ${v ? `style="--int:${(0.3 + 0.7 * Math.min(1, v / maxCelda)).toFixed(2)}"` : ''} title="${esc(c.nombre)} · ${MESES_C[+m.slice(5, 7) - 1]}${v ? ': ' + money(v) : ''}${vig ? ` de ${money(c.monto)}` : ' (fuera del compromiso)'}">${v ? moneyShort(v) : vig && m <= hoyMes ? '·' : ''}</td>`;
          }).join('')}
          <td class="num strong">${tot ? money(tot) : '—'}</td>
          <td>${c.activo === 'si' || c.activo === true ? (at.n ? `<span class="badge st-obs" title="Falta ${money(at.deuda)}">${at.n} mes${at.n === 1 ? '' : 'es'} atrasado${at.n === 1 ? '' : 's'}</span>` : '<span class="badge st-ok">Al día</span>') : '<span class="badge st-open">Terminado</span>'}</td>
        </tr>`;
      }).join('')}</tbody>
      <tfoot><tr><td class="dg-nombre"><b>Total</b></td>${mesesAnio.map((m) => { const v = aportes.filter((a) => a.mes === m).reduce((s, a) => s + a.monto, 0); return `<td class="num ${m === mes ? 'sel' : ''}"><b>${v ? moneyShort(v) : ''}</b></td>`; }).join('')}<td class="num"><b>${money(recAnio)}</b></td><td></td></tr></tfoot>
    </table></div>` : emptyState(comps.length ? 'Nadie coincide con los filtros' : 'Aún no hay hermanos comprometidos: agrégalos con «Nuevo comprometido»', 'users')}
    ${enCaja.length && puedeQuitarCaja ? `<div class="note warn pt-nota">${icon('alert', 16)}<span>Hay <b>${enCaja.length} aporte${enCaja.length === 1 ? '' : 's'}</b> de comprometidos por <b>${money(enCaja.reduce((s, m) => s + m.monto, 0))}</b> que se ${enCaja.length === 1 ? 'sumó' : 'sumaron'} a la caja de la tesorería general antes de que la ofrenda pro templo pasara a ser un fondo aparte. <button type="button" class="link-btn" data-quitar-caja>Quitarlos de la caja</button></span></div>` : ''}
    ${sueltasAnio ? `<p class="muted small pt-nota">En la tesorería general hay ${money(sueltasAnio)} registrados como «${CAT_TEMPLO}» en ${anio} (ofrendas anotadas directamente en el libro, no son aportes de comprometidos).</p>` : ''}
  </article>`;

  // ---- eventos ----
  mostrarMesGrilla(root, `protemplo|${mes}`);
  root.querySelector('[data-quitar-caja]')?.addEventListener('click', async () => {
    const tot = enCaja.reduce((s, m) => s + m.monto, 0);
    if (!(await confirmar(`Saldrán de la caja de la tesorería general <b>${enCaja.length} ingreso${enCaja.length === 1 ? '' : 's'}</b> por <b>${money(tot)}</b>. Los aportes siguen registrados aquí, en el fondo pro templo.`, { titulo: 'Quitar aportes de la caja', boton: 'Quitar de la caja', danger: true }))) return;
    try { const r = await call('quitarAportesTemploDeCaja', {}); toast(`${r.quitados} ingreso${r.quitados === 1 ? '' : 's'} quitado${r.quitados === 1 ? '' : 's'} de la caja (${money(r.monto)})`); await ctx.refresh(); }
    catch (e) { toast(e.message, 'err'); }
  });
  bindMonthPicker(root, mes, ctx.setMes);
  root.querySelector('[data-prestamo]').addEventListener('click', () => editarPrestamo(ctx, pr));
  root.querySelector('[data-recordar]')?.addEventListener('click', () => abrirRecordatorios(ctx, comps, dado));
  root.querySelector('[data-nuevo]')?.addEventListener('click', () => editarCompromiso(ctx, null));
  root.querySelector('[data-lote]')?.addEventListener('click', () => registrarLote(ctx, mes, vigentes(mes), dado));
  root.querySelectorAll('[data-editar]').forEach((b) => b.addEventListener('click', () => editarCompromiso(ctx, comps.find((c) => c.id === b.dataset.editar))));
  root.querySelectorAll('.dg-celda.baja[data-aporte]').forEach((b) => { b.title = 'Fuera del compromiso'; b.removeAttribute('tabindex'); });
  root.querySelectorAll('[data-aporte]').forEach((b) => b.addEventListener('click', () => {
    if (b.classList.contains('baja')) return; // mes fuera del compromiso: no se registra aporte ahí
    const c = comps.find((x) => x.id === b.dataset.aporte);
    if (b.classList.contains('futuro') && b.dataset.mes > sumarMes(hoyMes, 12)) return;
    if (c) aporteDelMes(ctx, c, b.dataset.mes, deComp[c.id]?.[b.dataset.mes] || []);
  }));
  root.querySelectorAll('[name=fpt]').forEach((r) => r.addEventListener('change', () => { vista.filtro = r.value; render(root, ctx); }));
  const qi = root.querySelector('[data-q]');
  qi?.addEventListener('input', () => {
    clearTimeout(qi._t);
    qi._t = setTimeout(() => { vista.q = qi.value; render(root, ctx); const n = root.querySelector('[data-q]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250);
  });

  // ---- gráfico ----
  const compPorMes = mesesAnio.map((m) => vigentes(m).reduce((s, c) => s + c.monto, 0));
  const recPorMes = mesesAnio.map((m) => aportes.filter((a) => a.mes === m).reduce((s, a) => s + a.monto, 0));
  const hasta = Math.max(...mesesAnio.map((m, i) => (m <= hoyMes || recPorMes[i] ? i + 1 : 0)), 1);
  const canvasT = root.querySelector('#ch-templo');
  if (canvasT) chart(canvasT, {
    type: 'bar',
    data: { labels: MESES_C.slice(0, hasta), datasets: [
      { label: 'Comprometido', data: compPorMes.slice(0, hasta), backgroundColor: COLOR.navy + '40', borderRadius: 5, maxBarThickness: 22, order: 2 },
      { label: 'Recaudado', data: recPorMes.slice(0, hasta), backgroundColor: COLOR.ingreso, borderRadius: 5, maxBarThickness: 22, order: 1 }
    ] },
    options: {
      interaction: { mode: 'index', intersect: false },
      plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${money(c.raw)}` } } },
      scales: { x: { grid: { display: false } }, y: { beginAtZero: true, suggestedMax: 10000, ticks: { callback: (v) => moneyShort(v), precision: 0 }, border: { display: false } } }
    }
  });
}

// ---------------- Compromiso de un hermano ----------------
function opcionesMiembros(data, sel) {
  return data.miembros.filter((m) => m.estado === 'activo' || m.id === sel).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .map((m) => `<option value="${esc(m.id)}" ${m.id === sel ? 'selected' : ''}>${esc(m.nombre)}</option>`).join('');
}
function editarCompromiso(ctx, c) {
  const { data } = ctx;
  const hoyMes = data.hoy.slice(0, 7);
  const vigente = !c || c.activo === 'si' || c.activo === true;
  return modal({
    title: c ? 'Compromiso pro templo' : 'Nuevo comprometido',
    body: `<p class="muted">Hermano que se comprometió a ofrendar un monto voluntario todos los meses para pagar el préstamo de la ampliación del templo.</p>
      <label class="check"><input type="checkbox" name="noMiembro" ${c && !c.miembroId ? 'checked' : ''}> No es miembro de la iglesia (no tiene ficha)</label>
      <label class="field" data-nombre-nm ${c && !c.miembroId ? '' : 'hidden'}><span>Nombre</span><input name="nombreNm" maxlength="120" value="${esc(c && !c.miembroId ? c.nombre : '')}" placeholder="Nombre y apellido"></label>
      <label class="field" data-hermano ${c && !c.miembroId ? 'hidden' : ''}><span>Hermano</span>
        <div class="search pt-buscar">${icon('search', 16)}<input type="search" data-buscar-mb placeholder="Escribe el nombre para buscar…" autocomplete="off" aria-label="Buscar hermano"></div>
        <select name="miembroId" size="6" class="pt-lista-mb"><option value="">Elige…</option>${opcionesMiembros(data, c?.miembroId)}</select>
        <small class="muted" data-buscar-n></small></label>
      <label class="check"><input type="checkbox" name="pareja" ${c?.conyugeId ? 'checked' : ''}> Es un compromiso del matrimonio <small class="muted" data-cy></small></label>
      <div class="form-row">
        <label class="field"><span>Monto mensual</span><input name="monto" inputmode="numeric" class="input-money" value="${c ? Number(c.monto).toLocaleString('es-CL') : ''}" placeholder="0" required></label>
        <label class="field"><span>Desde</span><input type="month" name="desde" value="${esc(c?.desde || hoyMes)}" required></label>
      </div>
      <label class="check"><input type="checkbox" name="vigente" ${vigente ? 'checked' : ''}> Compromiso vigente</label>
      <label class="field" data-hasta ${vigente && !c?.hasta ? 'hidden' : ''}><span>Hasta (último mes del compromiso)</span><input type="month" name="hasta" value="${esc(c?.hasta || '')}"></label>
      <label class="field"><span>Notas (opcional)</span><input name="notas" maxlength="300" value="${esc(c?.notas || '')}"></label>
      ${c ? `<div class="pt-borrar"><button type="button" class="btn btn-ghost btn-sm danger" data-borrar>${icon('trash', 15)} Eliminar compromiso</button></div>` : ''}`,
    submitLabel: c ? 'Guardar' : 'Agregar',
    onOpen(f) {
      formatoPesos(f.monto);
      const cy = () => {
        const m = data.miembros.find((x) => x.id === f.miembroId.value);
        const c2 = m && m.conyugeId && data.miembros.find((x) => x.id === m.conyugeId);
        f.pareja.disabled = !c2;
        if (!c2) f.pareja.checked = false;
        f.querySelector('[data-cy]').textContent = c2 ? `(con ${c2.nombre})` : m ? '(sin cónyuge en su ficha)' : '';
      };
      f.miembroId.addEventListener('change', cy); cy();
      const syncNm = () => {
        const nm = f.noMiembro.checked;
        f.querySelector('[data-nombre-nm]').hidden = !nm;
        f.querySelector('[data-hermano]').hidden = nm;
        f.querySelector('[data-cy]').closest('label').hidden = nm;
      };
      f.noMiembro.addEventListener('change', syncNm); syncNm();
      // buscador: filtra la lista por palabras, sin tildes ni mayúsculas (como los demás buscadores)
      const todas = [...f.miembroId.options].slice(1).map((o) => ({ v: o.value, t: o.textContent }));
      const bus = f.querySelector('[data-buscar-mb]');
      bus.addEventListener('input', () => {
        const q = sinTildes(bus.value.trim());
        const elegido = f.miembroId.value;
        const vis = q ? todas.filter((o) => coincide(o.t, q)) : todas;
        f.miembroId.innerHTML = `<option value="">${vis.length ? 'Elige…' : 'Nadie coincide'}</option>` + vis.map((o) => `<option value="${esc(o.v)}" ${o.v === elegido ? 'selected' : ''}>${esc(o.t)}</option>`).join('');
        if (vis.length === 1) f.miembroId.value = vis[0].v;
        f.querySelector('[data-buscar-n]').textContent = q ? `${vis.length} coincidencia${vis.length === 1 ? '' : 's'}` : '';
        cy();
      });
      bus.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { e.preventDefault(); f.miembroId.focus(); } if (e.key === 'Enter') e.preventDefault(); });
      if (!c) setTimeout(() => bus.focus(), 50);
      f.vigente.addEventListener('change', () => { f.querySelector('[data-hasta]').hidden = f.vigente.checked && !f.hasta.value; if (!f.vigente.checked && !f.hasta.value) f.hasta.value = hoyMes; });
      f.querySelector('[data-borrar]')?.addEventListener('click', async () => {
        if (!(await confirmar('Se eliminará este compromiso. Solo se puede si no tiene aportes registrados; si ya entregó, márcalo como terminado.', { titulo: 'Eliminar compromiso', boton: 'Eliminar', danger: true }))) return;
        try { await call('deleteCompromiso', { id: c.id }); toast('Compromiso eliminado'); f.closest('.modal-wrap')?.querySelector('[data-close]')?.click(); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
      });
    },
    async onSubmit(f) {
      const d = formData(f);
      const nm = f.noMiembro.checked;
      const m = nm ? null : data.miembros.find((x) => x.id === d.miembroId);
      if (nm && !String(d.nombreNm || '').trim()) throw new Error('Escribe el nombre');
      if (!nm && !m) throw new Error('Elige al hermano');
      if (!(pesos(d.monto) > 0)) throw new Error('Indica el monto mensual');
      if (!f.vigente.checked && !d.hasta) throw new Error('Indica el último mes del compromiso');
      await call('saveCompromiso', { id: c?.id, miembroId: m ? m.id : '', nombre: nm ? d.nombreNm : '', conyugeId: m && f.pareja.checked ? m.conyugeId : '', monto: pesos(d.monto), desde: d.desde, hasta: d.hasta || '', notas: d.notas, activo: f.vigente.checked });
      toast(c ? 'Compromiso guardado' : 'Comprometido agregado');
      await ctx.refresh();
    }
  });
}

// ---------------- Aporte de un mes ----------------
function aporteDelMes(ctx, c, mes, regs) {
  const { data } = ctx;
  const ya = regs.reduce((s, a) => s + a.monto, 0);
  const falta = Math.max(0, c.monto - ya);
  return modal({
    title: `${esc(c.nombre)} · ${esc(cap(mesLargo(mes)))}`,
    body: `<p class="muted">Compromiso de <b>${money(c.monto)}</b> al mes${ya ? ` · entregado ${money(ya)}${falta ? `, falta ${money(falta)}` : ' (completo)'}` : ''}.</p>
      ${regs.length ? `<ul class="diezmo-regs">${regs.map((a) => `<li><span>${esc(fecha(a.fecha))}${a.medio ? ` · ${esc(a.medio)}` : ''}${a.notas ? `<br><small class="muted">${esc(a.notas)}</small>` : ''}</span><b>${money(a.monto)}</b><button type="button" class="icon-btn sm" data-ed="${esc(a.id)}" title="Corregir">${icon('edit', 15)}</button><button type="button" class="icon-btn sm danger" data-del="${esc(a.id)}" title="Eliminar">${icon('trash', 15)}</button></li>`).join('')}</ul>` : ''}
      <div class="form-row">
        <label class="field"><span>Monto</span><input name="monto" inputmode="numeric" class="input-money" value="${(falta || c.monto).toLocaleString('es-CL')}" required></label>
        <label class="field"><span>Fecha de entrega</span><input type="date" name="fecha" value="${data.hoy}" max="${data.hoy}" required></label>
      </div>
      <div class="form-row">
        <label class="field"><span>Medio</span><select name="medio">${data.medios.map((x) => `<option ${x === 'Transferencia' ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="field"><span>Notas (opcional)</span><input name="notas" maxlength="200"></label>
      </div>
      <p class="muted small">La ofrenda pro templo se lleva en un fondo aparte: los aportes no se suman a la caja de Tesorería.</p>`,
    submitLabel: 'Registrar aporte',
    onOpen(f) {
      formatoPesos(f.monto);
      f.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => {
        const a = regs.find((x) => x.id === b.dataset.ed);
        f.dataset.editId = a.id;
        f.monto.value = Number(a.monto).toLocaleString('es-CL'); f.fecha.value = a.fecha; f.medio.value = a.medio || f.medio.value; f.notas.value = a.notas || '';
        f.querySelector('[type=submit]').textContent = 'Guardar corrección';
      }));
      f.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
        const a = regs.find((x) => x.id === b.dataset.del);
        if (!(await confirmar(`Se eliminará el aporte de ${money(a.monto)}.`, { titulo: 'Eliminar aporte', boton: 'Eliminar', danger: true }))) return;
        try { await call('deleteAporteTemplo', { id: a.id }); toast('Aporte eliminado'); f.closest('.modal-wrap')?.querySelector('[data-close]')?.click(); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
      }));
    },
    async onSubmit(f) {
      const d = formData(f);
      if (!(pesos(d.monto) > 0)) throw new Error('Ingresa el monto');
      await call('saveAporteTemplo', { id: f.dataset.editId || undefined, compromisoId: c.id, mes, monto: pesos(d.monto), fecha: d.fecha, medio: d.medio, notas: d.notas });
      toast(f.dataset.editId ? 'Aporte corregido' : 'Aporte registrado');
      await ctx.refresh();
    }
  });
}

// ---------------- Varios aportes a la vez ----------------
function registrarLote(ctx, mes, vig, dado) {
  const { data } = ctx;
  const lista = vig.filter((c) => dado(c, mes) < c.monto);
  if (!lista.length) return toast(`Todos los comprometidos completaron ${mesLargo(mes)}`);
  return modal({
    title: `Registrar aportes · ${esc(cap(mesLargo(mes)))}`,
    wide: true,
    body: `<p class="muted">Escribe lo que entregó cada hermano para <b>${esc(mesLargo(mes))}</b>. Deja en blanco a quien no entregó.</p>
      <div class="form-row">
        <label class="field"><span>Fecha de entrega</span><input type="date" name="fecha" value="${data.hoy}" max="${data.hoy}" required></label>
        <label class="field"><span>Medio</span><select name="medio">${data.medios.map((x) => `<option>${x}</option>`).join('')}</select></label>
      </div>
      <ul class="pt-lote">${lista.map((c) => `<li><span>${esc(c.nombre)}<small class="muted"> · ${money(c.monto)}${dado(c, mes) ? `, ya entregó ${money(dado(c, mes))}` : ''}</small></span><input name="m_${esc(c.id)}" inputmode="numeric" class="input-money" placeholder="0" aria-label="Monto de ${esc(c.nombre)}"></li>`).join('')}</ul>
      <div class="culto-total">Total: <strong data-total>$0</strong></div>
      <p class="muted small">La ofrenda pro templo se lleva en un fondo aparte: los aportes no se suman a la caja de Tesorería.</p>`,
    submitLabel: 'Registrar aportes',
    onOpen(f) {
      const ins = [...f.querySelectorAll('.pt-lote input')];
      const upd = () => { let t = 0; ins.forEach((i) => { const n = pesos(i.value); i.value = n ? n.toLocaleString('es-CL') : ''; t += n; }); f.querySelector('[data-total]').textContent = money(t); };
      ins.forEach((i) => i.addEventListener('input', upd));
    },
    async onSubmit(f) {
      const d = formData(f);
      const items = lista.map((c) => ({ compromisoId: c.id, mes, monto: pesos(d['m_' + c.id]) })).filter((x) => x.monto > 0);
      if (!items.length) throw new Error('Escribe al menos un monto');
      const r = await call('saveAportesTemploLote', { items, fecha: d.fecha, medio: d.medio, mes });
      toast(`${r.creados} aporte${r.creados === 1 ? '' : 's'} registrado${r.creados === 1 ? '' : 's'}`);
      await ctx.refresh();
    }
  });
}

// ---------------- Datos del préstamo ----------------
function editarPrestamo(ctx, pr) {
  return modal({
    title: 'Préstamo de la ampliación del templo',
    body: `<p class="muted">Con estos datos la página muestra cuánto de la cuota cubren los compromisos y cuántas cuotas se han pagado. Las cuotas pagadas se registran en Tesorería como gasto «${CAT_CUOTA}».</p>
      <div class="form-row">
        <label class="field"><span>Monto del préstamo</span><input name="prestamo" inputmode="numeric" class="input-money" value="${pr.prestamo ? Number(pr.prestamo).toLocaleString('es-CL') : ''}" placeholder="0"></label>
        <label class="field"><span>Cuota mensual</span><input name="cuota" inputmode="numeric" class="input-money" value="${pr.cuota ? Number(pr.cuota).toLocaleString('es-CL') : ''}" placeholder="0"></label>
      </div>
      <div class="form-row">
        <label class="field"><span>Cantidad de cuotas</span><input name="cuotas" inputmode="numeric" value="${esc(pr.cuotas || '')}" placeholder="0"></label>
        <label class="field"><span>Primera cuota</span><input type="month" name="primeraCuota" value="${esc(pr.primeraCuota || '')}"></label>
      </div>
      <label class="field"><span>Nota (opcional: banco, tasa, etc.)</span><input name="nota" maxlength="300" value="${esc(pr.nota || '')}"></label>`,
    submitLabel: 'Guardar',
    onOpen(f) { formatoPesos(f.prestamo); formatoPesos(f.cuota); },
    async onSubmit(f) {
      const d = formData(f);
      await call('saveProTemplo', { prestamo: pesos(d.prestamo), cuota: pesos(d.cuota), cuotas: Number(d.cuotas) || 0, primeraCuota: d.primeraCuota, nota: d.nota });
      toast('Datos del préstamo guardados');
      await ctx.refresh();
    }
  });
}

// ---------------- Recordatorio por WhatsApp a los comprometidos ----------------
// Plantilla para Meta (envío automático): {{1}} nombre, {{2}} monto mensual, {{3}} lo pendiente con sus meses
export const PLANTILLA_TEMPLO_META = `Hola {{1}}, bendiciones. Te escribimos de la Tesorería de la Iglesia Bautista El Redentor para recordarte tu compromiso con la ofrenda pro templo de {{2}} mensuales para la ampliación del templo. Según nuestros registros tienes pendiente {{3}}. Si ya lo entregaste, por favor avísale al tesorero para revisarlo. ¡Gracias por tu fidelidad!

Este es un mensaje automático y las respuestas a este número no se revisan. Ante cualquier duda o consulta, contactar directamente al tesorero Miguel Argomedo: +56 9 8519 5729.`;
const MENSAJE_TEMPLO = 'Hola {nombre}, bendiciones. Te escribimos de la Tesorería de la Iglesia Bautista El Redentor para recordarte, con cariño, tu compromiso con la ofrenda pro templo de {monto} mensuales para la ampliación del templo. Según nuestros registros tienes pendiente {pendiente}. Si ya lo entregaste, por favor avísanos para revisarlo. ¡Gracias por tu fidelidad y tu aporte! Dios te bendiga.';
const CLAVE_MSG = 'teso_msg_templo';
// a un matrimonio se le habla en plural
const PLURAL_T = [
  [/\b(T|t)e escribimos\b/g, (m, t) => (t === 'T' ? 'Les' : 'les') + ' escribimos'],
  [/\brecordarte\b/g, 'recordarles'], [/\btienes\b/g, 'tienen'], [/\bentregaste\b/g, 'entregaron'],
  [/\bavísanos\b/g, 'avísennos'], [/\bestás\b/g, 'están'], [/\bavísale\b/g, 'avísenle'], [/\bDios te bendiga\b/g, 'Dios los bendiga'],
  [/\b(T|t)us\b/g, (m, t) => (t === 'T' ? 'Sus' : 'sus')], [/\b(T|t)u\b/g, (m, t) => (t === 'T' ? 'Su' : 'su')]
];
const enPluralT = (t) => PLURAL_T.reduce((a, [re, por]) => a.replace(re, por), t);
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const listaMeses = (ms) => { const n = ms.map((m) => MESES_L[+m.slice(5, 7) - 1] + (m.slice(0, 4) !== ms[ms.length - 1].slice(0, 4) ? ' ' + m.slice(0, 4) : '')); return n.length > 1 ? n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1] : n[0] || ''; };

function abrirRecordatorios(ctx, comps, dado) {
  const { data } = ctx;
  const hoyMes = data.hoy.slice(0, 7);
  const porId = Object.fromEntries(data.miembros.map((m) => [m.id, m]));
  let filtro = 'atrasados';
  const srv = { activo: false, enviados: {}, estados: {} };
  const local = () => { try { return JSON.parse(localStorage.getItem('teso_templo_env_' + hoyMes) || '{}'); } catch { return {}; } };
  const marcarLocal = (k) => { try { const e = local(); e[k] = data.hoy; localStorage.setItem('teso_templo_env_' + hoyMes, JSON.stringify(e)); } catch { /* sin almacenamiento */ } };
  const enviados = () => (srv.activo ? srv.enviados : local());
  let plantilla = (() => { try { return localStorage.getItem(CLAVE_MSG) || MENSAJE_TEMPLO; } catch { return MENSAJE_TEMPLO; } })();
  // comprometidos vigentes con lo que deben (meses vencidos sin el monto completo)
  const filas = comps.filter((c) => c.activo === true || c.activo === 'si').map((c) => {
    const meses = []; let deuda = 0;
    for (let m = c.desde; m < hoyMes && (!c.hasta || m <= c.hasta); m = sumarMes(m, 1)) {
      const d = dado(c, m);
      if (d < c.monto) { meses.push(m); deuda += c.monto - d; }
    }
    const personas = [c.miembroId, c.conyugeId].filter(Boolean).map((id) => porId[id]).filter(Boolean)
      .map((p) => ({ id: p.id, nombre: p.nombre, numero: numeroWsp(p.celular), revisar: p.celularRevisar === 'si' }));
    return { c, meses, deuda, personas, matrimonio: personas.length > 1, saludo: personas.length ? personas.map((p) => p.nombre.split(' ')[0]).join(' y ') : (c.nombre || '').split(' ')[0] };
  });
  const pendienteTxt = (f) => `${money(f.deuda)} (${f.meses.length === 1 ? 'el mes de ' : 'los meses de '}${listaMeses(f.meses)})`;
  const mensaje = (f) => {
    // a quien está al día no se le menciona lo pendiente
    const base = f.meses.length ? plantilla : plantilla.replace(/Según nuestros registros tienes pendiente \{pendiente\}\.?/, 'Según nuestros registros estás al día.').replace(/\s*Si ya lo entregaste[^.]*\./, '');
    const t = base.replace(/\{nombre\}/g, f.saludo).replace(/\{monto\}/g, money(f.c.monto)).replace(/\{pendiente\}/g, f.meses.length ? pendienteTxt(f) : 'ningún mes atrasado');
    return f.matrimonio ? enPluralT(t) : t;
  };
  const parametros = (f) => [f.saludo, money(f.c.monto), f.meses.length ? pendienteTxt(f) : 'ningún mes atrasado'];
  return modal({
    title: 'Recordatorio pro templo por WhatsApp',
    wide: true,
    hideFooter: true,
    body: `<p class="muted">Recordatorio para los comprometidos con la ofrenda pro templo. Por defecto se muestran los <b>atrasados</b> (meses vencidos sin el aporte completo).</p>
      <div class="note" data-modo-t>${icon('info', 16)}<span>Cargando…</span></div>
      <div class="filters"><div class="seg seg-sm">${[['atrasados', 'Atrasados'], ['todos', 'Todos los vigentes']].map(([k, l]) => `<label><input type="radio" name="frt" value="${k}" ${k === filtro ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
        <button type="button" class="btn btn-soft-green btn-sm" data-todos-t hidden>${icon('send', 14)} Enviar a todos los de la lista</button></div>
      <details class="wsp-editar" data-editar-t><summary>${icon('edit', 14)} Editar el mensaje</summary>
        <textarea rows="6" data-plantilla-t>${esc(plantilla)}</textarea>
        <p class="muted small">Puedes usar <code>{nombre}</code> <code>{monto}</code> <code>{pendiente}</code>. A un matrimonio se le escribe en plural. <button type="button" class="link-btn" data-restaurar-t>Volver al mensaje original</button></p></details>
      <div class="wsp-vista" data-vista-t hidden></div>
      <ul class="wsp-lista" data-lista-t></ul>`,
    onOpen(f) {
      const lista = f.querySelector('[data-lista-t]'), vista = f.querySelector('[data-vista-t]');
      const pintar = () => {
        const env = enviados();
        const vis = filas.filter((x) => filtro === 'todos' || x.meses.length);
        lista.innerHTML = vis.length ? vis.map((x) => `<li>
          <div class="wsp-quien"><b>${x.matrimonio ? '💍 ' : ''}${esc(x.c.nombre)}</b><small class="muted">${x.meses.length ? `<span class="wsp-cat irregular">${x.meses.length} mes${x.meses.length === 1 ? '' : 'es'} atrasado${x.meses.length === 1 ? '' : 's'}</span> falta ${money(x.deuda)} · ${esc(listaMeses(x.meses))}` : '<span class="wsp-cat constante">Al día</span>'} · ${money(x.c.monto)} al mes</small></div>
          <div class="wsp-acciones">
            <button type="button" class="link-btn" data-ver-t="${esc(x.c.id)}">${icon('eye', 14)} Ver</button>
            ${x.personas.length ? x.personas.map((p) => {
              const k = x.c.id + ':' + p.id;
              if (!p.numero) return `<span class="muted small">${icon('alert', 13)} ${esc(p.nombre.split(' ')[0])} sin celular válido</span>`;
              if (srv.activo && !x.meses.length) return '<span class="muted small">Al día: no se envía</span>';
              if (p.revisar && srv.activo) return `<span class="muted small" title="Confírmalo en Diezmos → Reportes por WhatsApp">${icon('alert', 13)} Celular por confirmar</span>`;
              return `<button type="button" class="btn btn-sm ${env[k] ? 'btn-ghost' : 'btn-soft-green'}" data-enviar-t="${esc(x.c.id)}" data-persona="${p.id}" title="+${esc(p.numero)}">${env[k] ? `${icon('check', 14)} Enviado` : `${icon('send', 14)} Enviar`}${x.personas.length > 1 ? ` a ${esc(p.nombre.split(' ')[0])}` : ''}</button>`;
            }).join('') : `<span class="muted small">${icon('alert', 13)} No es miembro: sin celular registrado</span>`}
          </div></li>`).join('') : `<li class="muted">${filtro === 'atrasados' ? '¡Nadie está atrasado!' : 'No hay comprometidos vigentes'}</li>`;
        f.querySelector('[data-todos-t]').hidden = !srv.activo || !vis.some((x) => x.personas.some((p) => p.numero && !p.revisar));
        lista.querySelectorAll('[data-ver-t]').forEach((b) => b.addEventListener('click', () => {
          const x = filas.find((y) => y.c.id === b.dataset.verT);
          const texto = srv.activo ? PLANTILLA_TEMPLO_META.replace(/\{\{(\d)\}\}/g, (m, n) => parametros(x)[+n - 1] ?? m) : mensaje(x);
          vista.hidden = false;
          vista.innerHTML = `<header><b>Mensaje para ${esc(x.c.nombre)}</b><button type="button" class="icon-btn sm" data-cerrar-v aria-label="Cerrar">${icon('x', 15)}</button></header><pre>${esc(srv.activo && x.matrimonio ? enPluralT(texto) : texto)}</pre>`;
          vista.querySelector('[data-cerrar-v]').addEventListener('click', () => { vista.hidden = true; });
        }));
        lista.querySelectorAll('[data-enviar-t]').forEach((b) => b.addEventListener('click', async () => {
          const x = filas.find((y) => y.c.id === b.dataset.enviarT);
          const p = x.personas.find((y) => y.id === b.dataset.persona);
          await enviarUno(x, p, b);
          pintar();
        }));
      };
      const enviarUno = async (x, p, b) => {
        const k = x.c.id + ':' + p.id;
        if (srv.activo) {
          if (enviados()[k] && !confirm(`A ${p.nombre} ya se le envió el recordatorio este mes. ¿Enviarlo de nuevo?`)) return false;
          if (b) { b.disabled = true; b.classList.add('loading'); }
          try {
            const r = await call('enviarRecordatorioTemplo', { mes: hoyMes, clave: k, miembroId: p.id, parametros: parametros(x) });
            srv.enviados[k] = r.fecha; toast(`Recordatorio enviado a ${p.nombre}`); return true;
          } catch (er) { toast(er.message, 'err'); return false; }
        }
        window.open(`https://wa.me/${p.numero}?text=${encodeURIComponent(mensaje(x))}`, '_blank', 'noopener');
        marcarLocal(k);
        return true;
      };
      f.querySelector('[data-todos-t]').addEventListener('click', async (e) => {
        const b = e.currentTarget;
        const vis = filas.filter((x) => filtro === 'todos' || x.meses.length);
        const env = enviados();
        const pend = vis.filter((x) => x.meses.length).flatMap((x) => x.personas.filter((p) => p.numero && !p.revisar && !env[x.c.id + ':' + p.id]).map((p) => ({ x, p })));
        if (!pend.length) return toast('Todos los de la lista ya recibieron el recordatorio este mes');
        if (!confirm(`Se enviará el recordatorio por WhatsApp a ${pend.length} celular${pend.length === 1 ? '' : 'es'}. ¿Continuar?`)) return;
        b.disabled = true; let ok = 0;
        for (const [i, { x, p }] of pend.entries()) { b.textContent = `Enviando ${i + 1} de ${pend.length}…`; if (await enviarUno(x, p)) ok++; }
        b.disabled = false; b.innerHTML = `${icon('send', 14)} Enviar a todos los de la lista`;
        toast(`${ok} recordatorio${ok === 1 ? '' : 's'} enviado${ok === 1 ? '' : 's'}`);
        pintar();
      });
      f.querySelectorAll('[name=frt]').forEach((r) => r.addEventListener('change', () => { filtro = r.value; pintar(); }));
      const ta = f.querySelector('[data-plantilla-t]');
      ta.addEventListener('input', () => { plantilla = ta.value; try { localStorage.setItem(CLAVE_MSG, plantilla); } catch { /* */ } });
      f.querySelector('[data-restaurar-t]').addEventListener('click', () => { plantilla = MENSAJE_TEMPLO; ta.value = plantilla; try { localStorage.removeItem(CLAVE_MSG); } catch { /* */ } });
      const modo = f.querySelector('[data-modo-t]');
      const ponerModo = () => {
        modo.querySelector('span').innerHTML = srv.activo
          ? 'Envío <b>automático</b> desde el WhatsApp de la iglesia con la plantilla aprobada por Meta.'
          : '«Enviar» abre WhatsApp con el mensaje listo para mandarlo desde tu teléfono. El envío automático se activa cuando Meta apruebe la plantilla del recordatorio.';
        f.querySelector('[data-editar-t]').hidden = srv.activo;
      };
      pintar(); ponerModo();
      call('temploEstado', { mes: hoyMes }).then((r) => { Object.assign(srv, { activo: !!r.activo, enviados: r.enviados || {}, estados: r.estados || {} }); ponerModo(); pintar(); }).catch(() => { /* demo o sin servidor: modo manual */ });
    }
  });
}
