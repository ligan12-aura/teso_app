// Ofrenda pro templo: hermanos comprometidos a ofrendar un monto mensual para pagar el préstamo de la ampliación
// del templo, lo que entrega cada uno mes a mes y cuánto cubre de la cuota del banco (solo tesorería).
import { icon, esc, money, moneyShort, modal, formData, toast, confirmar, emptyState, fecha, chart, COLOR, pesos, formatoPesos, cap, mesLargo, monthPicker, bindMonthPicker, mostrarMesGrilla, sinTildes, coincide } from '../ui.js';
import { call } from '../api.js';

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
  const cajaTotalAnio = cajaAnio.reduce((s, m) => s + m.monto, 0);
  const sueltasAnio = cajaAnio.filter((m) => m.origen !== 'protemplo').reduce((s, m) => s + m.monto, 0);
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
    ${cajaTotalAnio ? `<p class="muted small pt-nota">En la tesorería general entraron ${money(cajaTotalAnio)} en «${CAT_TEMPLO}» en ${anio} (ofrendas de los cultos y aportes de comprometidos sumados a la caja).</p>` : ''}
  </article>`;

  // ---- eventos ----
  mostrarMesGrilla(root, `protemplo|${mes}`);
  bindMonthPicker(root, mes, ctx.setMes);
  root.querySelector('[data-prestamo]').addEventListener('click', () => editarPrestamo(ctx, pr));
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
      ${regs.length ? `<ul class="diezmo-regs">${regs.map((a) => `<li><span>${esc(fecha(a.fecha))}${a.medio ? ` · ${esc(a.medio)}` : ''}${a.movGeneralId ? ' <span class="tag tag-verde">En la caja</span>' : ''}${a.notas ? `<br><small class="muted">${esc(a.notas)}</small>` : ''}</span><b>${money(a.monto)}</b><button type="button" class="icon-btn sm" data-ed="${esc(a.id)}" title="Corregir">${icon('edit', 15)}</button><button type="button" class="icon-btn sm danger" data-del="${esc(a.id)}" title="Eliminar">${icon('trash', 15)}</button></li>`).join('')}</ul>` : ''}
      <div class="form-row">
        <label class="field"><span>Monto</span><input name="monto" inputmode="numeric" class="input-money" value="${(falta || c.monto).toLocaleString('es-CL')}" required></label>
        <label class="field"><span>Fecha de entrega</span><input type="date" name="fecha" value="${data.hoy}" max="${data.hoy}" required></label>
      </div>
      <div class="form-row">
        <label class="field"><span>Medio</span><select name="medio">${data.medios.map((x) => `<option ${x === 'Transferencia' ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        <label class="field"><span>Notas (opcional)</span><input name="notas" maxlength="200"></label>
      </div>
      <label class="check"><input type="checkbox" name="caja" checked> Sumar a la caja (ingreso «${CAT_TEMPLO}» en Tesorería)</label>
      <p class="muted small">Si este aporte ya está dentro de la ofrenda pro templo registrada en un culto, desmarca «Sumar a la caja» para no contarlo dos veces.</p>`,
    submitLabel: 'Registrar aporte',
    onOpen(f) {
      formatoPesos(f.monto);
      f.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => {
        const a = regs.find((x) => x.id === b.dataset.ed);
        f.dataset.editId = a.id;
        f.monto.value = Number(a.monto).toLocaleString('es-CL'); f.fecha.value = a.fecha; f.medio.value = a.medio || f.medio.value; f.notas.value = a.notas || ''; f.caja.checked = !!a.movGeneralId;
        f.querySelector('[type=submit]').textContent = 'Guardar corrección';
      }));
      f.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
        const a = regs.find((x) => x.id === b.dataset.del);
        if (!(await confirmar(`Se eliminará el aporte de ${money(a.monto)}${a.movGeneralId ? ' y su ingreso en la caja' : ''}.`, { titulo: 'Eliminar aporte', boton: 'Eliminar', danger: true }))) return;
        try { await call('deleteAporteTemplo', { id: a.id }); toast('Aporte eliminado'); f.closest('.modal-wrap')?.querySelector('[data-close]')?.click(); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
      }));
    },
    async onSubmit(f) {
      const d = formData(f);
      if (!(pesos(d.monto) > 0)) throw new Error('Ingresa el monto');
      await call('saveAporteTemplo', { id: f.dataset.editId || undefined, compromisoId: c.id, mes, monto: pesos(d.monto), fecha: d.fecha, medio: d.medio, notas: d.notas, sumarACaja: f.caja.checked });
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
      <label class="check"><input type="checkbox" name="caja" checked> Sumar a la caja (un ingreso «${CAT_TEMPLO}» por hermano)</label>
      <p class="muted small">Si ya registraste la ofrenda pro templo del culto con estos sobres incluidos, desmarca «Sumar a la caja».</p>`,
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
      const r = await call('saveAportesTemploLote', { items, fecha: d.fecha, medio: d.medio, mes, sumarACaja: f.caja.checked });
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
