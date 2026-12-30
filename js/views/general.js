import { pesos, formatoPesos, icon, esc, money, moneyShort, cap, mesLargo, mesCorto, fecha, chart, COLOR, monthPicker, bindMonthPicker, modal, formData, toast, confirmar, verArchivo, emptyState, sinTildes, coincide } from '../ui.js';
import { call } from '../api.js';
import { split, saldoGeneralHasta, monthsBack, serieGeneral, porGrupo, grupoDe, presupuestoGeneralMensual, lideraMinisterio, presupuestoPorTipo, actividadesAbiertas, cuentaEnPresupuesto } from '../calc.js';
import { PALETA } from '../ui.js';
import { abrirFormMovimiento } from './movform.js';
import { renderSeccion as renderActividades, tabsTesoreria, actividadesGenerales } from './actividadesGeneral.js';

const filtros = { periodo: 'mes', tipo: '', categoria: '', grupo: '', q: '' };

export const nuevoMovGeneral = (ctx, tipo = 'ingreso', mov = null) =>
  abrirFormMovimiento({ ctx, ambito: 'general', tipo, mov, action: mov ? 'updateMovGeneral' : 'addMovGeneral', titulo: mov ? 'Editar movimiento' : 'Nuevo movimiento · Tesorería general' });

export function registrarCulto(ctx) {
  // Los diezmos se registran solo en su apartado (Diezmos), por hermano
  const cats = ['Ofrendas', 'Ofrenda misionera', 'Ofrenda pro-templo'];
  return modal({
    title: 'Registrar culto',
    wide: true,
    body: `<p class="muted">Ingresa las ofrendas recaudadas en un culto. Se crea un ingreso por cada monto.</p>
      <div class="note">${icon('heart', 16)}<span>Los <b>diezmos</b> se registran en el apartado <a class="link" href="#/diezmos">Diezmos</a>, por hermano: ahí entran a la caja.</span></div>
      <div class="form-row">
        <label class="field"><span>Fecha del culto</span><input type="date" name="fecha" value="${ctx.data.hoy}" max="${ctx.data.hoy}" required></label>
        <label class="field"><span>Medio</span><select name="medio">${ctx.data.medios.map((m) => `<option>${m}</option>`).join('')}</select></label>
      </div>
      <div class="culto-grid">
        ${cats.map((c, i) => `<label class="field"><span>${c}</span><input name="m${i}" inputmode="numeric" class="input-money culto-monto" placeholder="0"></label>`).join('')}
      </div>
      <label class="field"><span>Descripción</span><input name="descripcion" value="Culto dominical"></label>
      <div class="culto-total">Total: <strong data-total>$0</strong></div>`,
    submitLabel: 'Registrar ingresos',
    onOpen(form) {
      const inputs = [...form.querySelectorAll('.culto-monto')];
      const upd = () => {
        let t = 0;
        inputs.forEach((i) => { const n = pesos(i.value); i.value = n ? n.toLocaleString('es-CL') : ''; t += n; });
        form.querySelector('[data-total]').textContent = money(t);
      };
      inputs.forEach((i) => i.addEventListener('input', upd));
      form.querySelector('.note a')?.addEventListener('click', () => form.closest('.modal-wrap')?.querySelector('[data-close]')?.click());
    },
    async onSubmit(form) {
      const d = formData(form);
      const items = cats.map((c, i) => ({ categoria: c, monto: pesos(d['m' + i]) })).filter((x) => x.monto > 0);
      if (!items.length) throw new Error('Ingresa al menos un monto');
      const r = await call('addMovGeneralLote', { fecha: d.fecha, medio: d.medio, descripcion: d.descripcion, items });
      toast(`${r.creados} ingreso${r.creados > 1 ? 's' : ''} registrado${r.creados > 1 ? 's' : ''}`);
      await ctx.refresh();
    }
  });
}

// Transferencia extra a un ministerio (además del ítem): gasto en la tesorería general e ingreso en la caja del ministerio
export function transferirAMinisterio(ctx) {
  const mins = ctx.data.ministerios.filter((m) => m.activo && !(ctx.user && lideraMinisterio(ctx.user, m.id)));
  if (!mins.length) return toast('No hay ministerios activos a los que puedas transferir', 'err');
  return modal({
    title: 'Transferir a un ministerio',
    body: `<p class="muted">Registra dinero que la tesorería entrega a un ministerio, además de su ítem mensual. Queda como <b>gasto</b> en la tesorería general y como <b>ingreso</b> en la caja del ministerio.</p>
      <label class="field"><span>Ministerio</span><select name="ministerioId" required><option value="">Elige un ministerio…</option>${mins.map((m) => `<option value="${esc(m.id)}">${esc(m.icono || '')} ${esc(m.nombre)}</option>`).join('')}</select></label>
      <div class="form-row">
        <label class="field"><span>Monto</span><input name="monto" inputmode="numeric" class="input-money" placeholder="0" required></label>
        <label class="field"><span>Fecha</span><input type="date" name="fecha" value="${ctx.data.hoy}" max="${ctx.data.hoy}" required></label>
      </div>
      <div class="form-row">
        <label class="field"><span>Medio</span><select name="medio">${ctx.data.medios.map((m) => `<option ${m === 'Transferencia' ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
        <label class="field"><span>Motivo (opcional)</span><input name="descripcion" maxlength="200" placeholder="Ej.: apoyo para el campamento"></label>
      </div>
      <p class="muted small">Para el ítem mensual usa el botón <b>Ítem</b> del ministerio. Si te equivocas, anula la transferencia desde este libro de movimientos.</p>`,
    submitLabel: 'Registrar transferencia',
    onOpen(f) { formatoPesos(f.monto); },
    async onSubmit(f) {
      const d = formData(f);
      if (!d.ministerioId) throw new Error('Elige el ministerio');
      if (!(pesos(d.monto) > 0)) throw new Error('Ingresa el monto');
      const m = mins.find((x) => x.id === d.ministerioId);
      await call('transferirAMinisterio', { ministerioId: d.ministerioId, monto: pesos(d.monto), fecha: d.fecha, medio: d.medio, descripcion: d.descripcion });
      toast(`Transferencia a ${m ? m.nombre : 'el ministerio'} registrada`);
      await ctx.refresh();
    }
  });
}

// Aviso de lo que llevan las actividades abiertas, que va aparte del saldo de caja
export function avisoActividades(data) {
  const { abiertas, neto } = actividadesAbiertas(data);
  if (!abiertas.length) return '';
  const una = abiertas.length === 1;
  return `<a class="alert-strip" href="#/general/${una ? `actividad/${abiertas[0].id}` : 'actividades'}">${icon('calendar')} <span>${una ? `La actividad <strong>${esc(abiertas[0].nombre)}</strong> lleva` : `<strong>${abiertas.length} actividades abiertas</strong> llevan`} <strong class="monto">${neto > 0 ? '+' : ''}${money(neto)}</strong>, aparte del saldo de caja. Pasa a la caja al cerrarla${una ? '' : 's'}.</span>${icon('chevR')}</a>`;
}

export function render(root, ctx) {
  // Tesorería → Actividades (y el detalle de una actividad)
  if (['actividades', 'actividad'].includes(ctx.params?.[0])) return renderActividades(root, ctx);
  const { data, mes } = ctx;
  const actCerrada = new Set(actividadesGenerales(data).filter((a) => a.estado === 'cerrada').map((a) => a.id));
  const actNom = Object.fromEntries(actividadesGenerales(data).map((a) => [a.id, a.nombre]));
  const anio = mes.slice(0, 4);
  const enPeriodo = (m) => (filtros.periodo === 'mes' ? m.mes === mes : m.mes.startsWith(anio));
  const periodoMovs = data.movGenerales.filter(enPeriodo);
  const q = sinTildes(filtros.q);
  const lista = periodoMovs
    .filter((m) => (!filtros.tipo || m.tipo === filtros.tipo) && (!filtros.categoria || m.categoria === filtros.categoria) && (!filtros.grupo || grupoDe(m.tipo, m.categoria) === filtros.grupo))
    .filter((m) => !q || coincide(`${m.categoria} ${m.descripcion} ${m.medio}`, q))
    .sort((a, b) => (b.fecha + b.creadoEn).localeCompare(a.fecha + a.creadoEn));
  const s = split(periodoMovs);
  const saldoFinal = filtros.periodo === 'mes' ? saldoGeneralHasta(data, mes) : saldoGeneralHasta(data, `${anio}-12`);
  // Se incluye el filtro activo aunque no tenga movimientos en este período, para que siempre se vea
  const categorias = [...new Set([...periodoMovs.map((m) => m.categoria), filtros.categoria].filter(Boolean))].sort();
  const grupos = [...new Set([...periodoMovs.map((m) => grupoDe(m.tipo, m.categoria)), filtros.grupo].filter(Boolean))].sort();
  const hayFiltros = !!(filtros.tipo || filtros.categoria || filtros.grupo || filtros.q);
  const minName = Object.fromEntries(data.ministerios.map((m) => [m.id, m]));

  // saldo acumulado tras cada movimiento (orden cronológico global)
  const saldoTras = new Map();
  {
    let acc = Number(data.config.saldoInicial) || 0;
    const desde = data.config.fechaSaldoInicial || '';
    [...data.movGenerales].sort((a, b) => (a.fecha + a.creadoEn).localeCompare(b.fecha + b.creadoEn)).forEach((m) => {
      if (desde && m.fecha < desde) return;
      acc += m.tipo === 'ingreso' ? m.monto : -m.monto;
      saldoTras.set(m.id, acc);
    });
  }

  // enlaces de un movimiento (ministerio o actividad): en el celular van bajo la categoría
  const etiquetas = (m) => `${m.origen === 'transferencia' && minName[m.ministerioId] ? ` <a class="tag" href="#/ministerio/${m.ministerioId}">${esc(minName[m.ministerioId].icono)} Ítem</a>` : ''}${m.origen === 'aporte' && minName[m.ministerioId] ? ` <a class="tag" href="#/ministerio/${m.ministerioId}">${esc(minName[m.ministerioId].icono)} ${esc(minName[m.ministerioId].nombre)}</a>` : ''}${m.actividadId && actNom[m.actividadId] ? ` <a class="tag" href="#/general/actividad/${m.actividadId}">${icon('calendar', 12)} ${m.origen === 'actividad' ? 'Ver actividad' : esc(actNom[m.actividadId])}</a>` : ''}`;
  root.innerHTML = `
  <section class="page-head">
    <div><span class="eyebrow">Iglesia</span><h1>Tesorería general</h1></div>
    <div class="head-actions">
      <div class="seg seg-sm">
        <label><input type="radio" name="periodo" value="mes" ${filtros.periodo === 'mes' ? 'checked' : ''}><span>Mes</span></label>
        <label><input type="radio" name="periodo" value="anio" ${filtros.periodo === 'anio' ? 'checked' : ''}><span>Año</span></label>
      </div>
      ${filtros.periodo === 'mes' ? monthPicker(mes) : `<div class="month-picker"><button class="icon-btn" data-y="-1">${icon('chevL')}</button><span class="mp-label">Año ${anio}</span><button class="icon-btn" data-y="1">${icon('chevR')}</button></div>`}
    </div>
  </section>
  ${tabsTesoreria('')}
  ${avisoActividades(data)}

  <section class="kpis kpis-4">
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:${COLOR.ingreso}"></i> Ingresos</span><strong class="kpi-value">${money(s.ingresos)}</strong></article>
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:${COLOR.gasto}"></i> Gastos</span><strong class="kpi-value">${money(s.gastos)}</strong></article>
    <article class="kpi"><span class="kpi-label"><i class="dot" style="background:${COLOR.gold}"></i> Resultado</span><strong class="kpi-value ${s.neto < 0 ? 'neg' : 'pos'}">${s.neto < 0 ? '−' : '+'}${money(Math.abs(s.neto))}</strong></article>
    <article class="kpi kpi-dark"><span class="kpi-label">${icon('wallet', 15)} Saldo al cierre</span><strong class="kpi-value">${money(saldoFinal)}</strong></article>
  </section>

  <article class="card">
    <header class="card-head"><div><h3>${filtros.periodo === 'mes' ? `Pulso de ${mesLargo(mes)}` : `Año ${anio} mes a mes`}</h3><p class="muted">${filtros.periodo === 'mes' ? 'Movimientos por día y saldo de caja' : 'Ingresos, gastos y saldo al cierre de cada mes'}</p></div></header>
    <div class="chart-box"><canvas id="ch-gen"></canvas></div>
  </article>

  ${franjaPresupuesto(data, periodoMovs.filter(cuentaEnPresupuesto).reduce((t, m) => t + m.monto, 0), filtros.periodo === 'mes' ? `de ${mesLargo(mes)}` : `del año ${anio}`, filtros.periodo === 'mes' ? [mes] : Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`))}

  ${tarjetaPresupuestoTipos(data, mes)}

  ${tarjetaTipos(periodoMovs, s.gastos, filtros.periodo === 'mes' ? mesLargo(mes) : `año ${anio}`)}

  <article class="card">
    <header class="card-head wrap">
      <div><h3>Libro de movimientos</h3><p class="muted">${lista.length} movimiento${lista.length === 1 ? '' : 's'}${hayFiltros ? ` de ${periodoMovs.length} · con filtros` : ''}</p></div>
      <div class="head-actions">
        <button class="btn btn-ghost btn-sm" data-culto>${icon('church', 16)} Registrar culto</button>
        <button class="btn btn-ghost btn-sm" data-aporte>${icon('transfer', 16)} A ministerio</button>
        <button class="btn btn-soft-green btn-sm" data-add="ingreso">${icon('plus', 16)} Ingreso</button>
        <button class="btn btn-soft-rose btn-sm" data-add="gasto">${icon('plus', 16)} Gasto</button>
      </div>
    </header>
    <div class="filters">
      <div class="search">${icon('search', 16)}<input type="search" placeholder="Buscar…" value="${esc(filtros.q)}" data-f="q"></div>
      <select data-f="tipo"><option value="">Ingresos y gastos</option><option value="ingreso" ${filtros.tipo === 'ingreso' ? 'selected' : ''}>Solo ingresos</option><option value="gasto" ${filtros.tipo === 'gasto' ? 'selected' : ''}>Solo gastos</option></select>
      <select data-f="grupo"><option value="">Todos los tipos</option>${grupos.map((g) => `<option ${g === filtros.grupo ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>
      <select data-f="categoria"><option value="">Todas las categorías</option>${categorias.map((c) => `<option ${c === filtros.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      ${hayFiltros ? `<button type="button" class="btn btn-ghost btn-sm" data-limpiar>${icon('x', 15)} Quitar filtros</button>` : ''}
    </div>
    ${lista.length ? `
    <div class="table-wrap">
      <table class="table libro-table">
        <thead><tr><th class="l-col">Fecha</th><th>Categoría</th><th class="l-col">Descripción</th><th class="hide-sm">Medio</th><th class="num">Monto</th><th class="num hide-sm">Saldo</th><th></th></tr></thead>
        <tbody>
          ${lista.map((m) => `
          <tr>
            <td class="nowrap l-col">${fecha(m.fecha)}</td>
            <td><span class="cat-pill ${m.tipo}">${esc(m.categoria)}</span><small class="grp">${esc(grupoDe(m.tipo, m.categoria))}</small><small class="l-movil">${m.descripcion ? `${esc(m.descripcion)} · ` : ''}<span class="nowrap">${fecha(m.fecha)}</span>${etiquetas(m)}</small></td>
            <td class="desc l-col">${esc(m.descripcion)}${etiquetas(m)}</td>
            <td class="hide-sm muted">${esc(m.medio)}</td>
            <td class="num ${m.tipo} strong">${m.tipo === 'ingreso' ? '+' : '−'}${money(m.monto)}</td>
            <td class="num hide-sm muted">${saldoTras.has(m.id) ? money(saldoTras.get(m.id)) : ''}</td>
            <td class="row-actions">
              ${m.archivoId ? `<button class="icon-btn sm" data-ver="${m.id}" title="Ver comprobante">${icon('receipt', 16)}</button>` : ''}
              ${m.origen === 'protemplo' ? `<a class="icon-btn sm ghost" href="#/protemplo" title="Aporte de un hermano comprometido: se corrige en Pro templo">${icon('lock', 15)}</a>` : m.origen !== 'actividad' && actCerrada.has(m.actividadId) ? `<a class="icon-btn sm ghost" href="#/general/actividad/${m.actividadId}" title="Es de una actividad cerrada: para cambiarlo, reabre la actividad">${icon('lock', 15)}</a>` : m.origen === 'aporte' ? `<button class="icon-btn sm danger" data-anular-aporte="${m.id}" title="Anular transferencia al ministerio">${icon('trash', 16)}</button>` : !['transferencia', 'diezmo', 'cuota', 'actividad'].includes(m.origen) ? `<button class="icon-btn sm" data-edit="${m.id}" title="Editar">${icon('edit', 16)}</button><button class="icon-btn sm danger" data-del="${m.id}" title="Eliminar">${icon('trash', 16)}</button>` : `<span class="icon-btn sm ghost" title="${m.origen === 'diezmo' ? 'Diezmo por hermano: se corrige en el apartado Diezmos' : m.origen === 'actividad' ? 'Resultado de una actividad cerrada: se cambia reabriendo la actividad' : m.origen === 'cuota' ? 'Cuota de una actividad: se anula desde la actividad' : 'Transferencia de ítem: se anula desde el detalle del ministerio'}">${icon('lock', 15)}</span>`}
            </td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>` : emptyState('No hay movimientos con estos filtros', 'search')}
  </article>`;

  // Eventos
  bindMonthPicker(root, mes, ctx.setMes);
  root.querySelectorAll('[data-y]').forEach((b) => b.addEventListener('click', () => ctx.setMes(`${+anio + +b.dataset.y}${mes.slice(4)}`)));
  root.querySelectorAll('[name=periodo]').forEach((r) => r.addEventListener('change', () => { filtros.periodo = r.value; filtros.categoria = ''; filtros.grupo = ''; ctx.setMes(mes); }));
  root.querySelectorAll('[data-f]').forEach((el) => {
    const ev = el.tagName === 'INPUT' ? 'input' : 'change';
    el.addEventListener(ev, () => {
      filtros[el.dataset.f] = el.value;
      if (el.tagName === 'INPUT') { clearTimeout(el._t); el._t = setTimeout(() => { ctx.setMes(mes); const s2 = document.querySelector('[data-f=q]'); s2?.focus(); s2?.setSelectionRange(s2.value.length, s2.value.length); }, 300); }
      else ctx.setMes(mes);
    });
  });
  root.querySelector('[data-culto]').addEventListener('click', () => registrarCulto(ctx));
  root.querySelector('[data-aporte]').addEventListener('click', () => transferirAMinisterio(ctx));
  root.querySelectorAll('[data-anular-aporte]').forEach((b) => b.addEventListener('click', async () => {
    const m = data.movGenerales.find((x) => x.id === b.dataset.anularAporte);
    const nom = minName[m.ministerioId]?.nombre || 'el ministerio';
    if (!(await confirmar(`Se eliminará el gasto de <b>${money(m.monto)}</b> en la tesorería general y el ingreso en la caja de <b>${esc(nom)}</b>.`, { titulo: 'Anular transferencia', boton: 'Anular', danger: true }))) return;
    try { await call('anularAporte', { id: m.id }); toast('Transferencia anulada'); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
  }));
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => nuevoMovGeneral(ctx, b.dataset.add)));
  const byId = (id) => data.movGenerales.find((m) => m.id === id);
  root.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => nuevoMovGeneral(ctx, null, byId(b.dataset.edit))));
  root.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => { const m = byId(b.dataset.ver); verArchivo(m.archivoId, m.descripcion || m.categoria); }));
  root.querySelector('[data-limpiar]')?.addEventListener('click', () => { Object.assign(filtros, { tipo: '', categoria: '', grupo: '', q: '' }); ctx.setMes(mes); });
  // presupuesto por tipo: tocar un tipo muestra sus categorías
  root.querySelectorAll('[data-pt-tipo]').forEach((tr) => tr.addEventListener('click', () => {
    const abierto = tr.classList.toggle('abierto');
    root.querySelectorAll(`[data-pt-de="${CSS.escape(tr.dataset.ptTipo)}"]`).forEach((h) => { h.hidden = !abierto; });
  }));
  root.querySelectorAll('[data-grupo]').forEach((b) => b.addEventListener('click', () => { filtros.grupo = b.dataset.grupo; filtros.tipo = 'gasto'; filtros.categoria = ''; ctx.setMes(mes); setTimeout(() => document.querySelector('.filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }));
  root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const m = byId(b.dataset.del);
    if (!(await confirmar(`Se eliminará <b>${esc(m.categoria)}</b> por <b>${money(m.monto)}</b> del ${fecha(m.fecha)}.`, { boton: 'Eliminar', danger: true }))) return;
    try { await call('deleteMovGeneral', { id: m.id }); toast('Movimiento eliminado'); await ctx.refresh(); } catch (e) { toast(e.message, 'err'); }
  }));

  // Gráfico
  const canvas = root.querySelector('#ch-gen');
  if (filtros.periodo === 'mes') {
    const dias = new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).getDate();
    const ing = Array(dias).fill(0), gas = Array(dias).fill(0);
    periodoMovs.forEach((m) => { const d = +m.fecha.slice(8, 10) - 1; (m.tipo === 'ingreso' ? ing : gas)[d] += m.monto; });
    let acc = saldoGeneralHasta(data, TesoCore.prevMonth(mes));
    const hoy = data.hoy;
    const saldo = ing.map((v, i) => { acc += v - gas[i]; return `${mes}-${String(i + 1).padStart(2, '0')}` > hoy ? null : acc; });
    chart(canvas, {
      data: {
        labels: Array.from({ length: dias }, (_, i) => i + 1),
        datasets: [
          { type: 'bar', label: 'Ingresos', data: ing, backgroundColor: COLOR.ingreso, borderRadius: 4, maxBarThickness: 14 },
          { type: 'bar', label: 'Gastos', data: gas.map((v) => -v), backgroundColor: COLOR.gasto, borderRadius: 4, maxBarThickness: 14 },
          { type: 'line', label: 'Saldo', data: saldo, borderColor: COLOR.gold, tension: 0.3, pointRadius: 0, borderWidth: 2.5, yAxisID: 'y1' }
        ]
      },
      options: {
        interaction: { mode: 'index', intersect: false },
        plugins: { tooltip: { callbacks: { title: (c) => `Día ${c[0].label}`, label: (c) => ` ${c.dataset.label}: ${money(Math.abs(c.raw))}` } } },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, ticks: { callback: (v) => moneyShort(v) }, grid: { color: '#eef0f3' }, border: { display: false } },
          y1: { position: 'right', ticks: { callback: (v) => moneyShort(v) }, grid: { display: false }, border: { display: false } }
        }
      }
    });
  } else {
    const meses = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`);
    const serie = serieGeneral(data, meses);
    chart(canvas, {
      data: {
        labels: meses.map(mesCorto),
        datasets: [
          { type: 'bar', label: 'Ingresos', data: serie.map((x) => x.ingresos), backgroundColor: COLOR.ingreso, borderRadius: 6, maxBarThickness: 22 },
          { type: 'bar', label: 'Gastos', data: serie.map((x) => x.gastos), backgroundColor: COLOR.gasto, borderRadius: 6, maxBarThickness: 22 },
          { type: 'line', label: 'Saldo', data: serie.map((x) => x.saldo), borderColor: COLOR.gold, tension: 0.3, pointRadius: 3, yAxisID: 'y1' }
        ]
      },
      options: {
        interaction: { mode: 'index', intersect: false },
        plugins: { tooltip: { callbacks: { label: (c) => ` ${c.dataset.label}: ${money(c.raw)}` } } },
        scales: { x: { grid: { display: false } }, y: { ticks: { callback: (v) => moneyShort(v) }, grid: { color: '#eef0f3' }, border: { display: false } }, y1: { position: 'right', ticks: { callback: (v) => moneyShort(v) }, grid: { display: false }, border: { display: false } } }
      }
    });
  }
}

// Presupuesto por tipo de gasto (según el presupuesto de la iglesia): el mes elegido y lo acumulado del año hasta ese mes
function tarjetaPresupuestoTipos(data, mes) {
  const pc = data.config.presupuestoCategorias || {};
  if (!Object.values(pc).some((v) => v > 0)) return '';
  const anio = mes.slice(0, 4), n = +mes.slice(5, 7);
  const acumMeses = Array.from({ length: n }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`);
  const delMes = presupuestoPorTipo(data, [mes]);
  const acum = presupuestoPorTipo(data, acumMeses);
  const porG = Object.fromEntries(acum.map((t) => [t.grupo, t]));
  const grupos = [...new Set([...delMes.map((t) => t.grupo), ...acum.map((t) => t.grupo)])];
  const vacio = { presupuesto: 0, gastado: 0, filas: [] };
  const barra = (g, p) => {
    if (!p) return g ? '<span class="pt-pct sin">sin presupuesto</span>' : '<span class="pt-pct">—</span>';
    const pct = g / p, cls = pct > 1 ? 'over' : pct >= 0.9 ? 'near' : '';
    return `<span class="pt-pct ${cls}"><span class="pt-barra"><span style="width:${Math.min(100, pct * 100)}%"></span></span>${Math.round(pct * 100)}%</span>`;
  };
  const tot = (lista, k) => lista.reduce((a, t) => a + t[k], 0);
  const fila = (nombre, m, a, attrs, cls = '') => `<tr ${attrs} class="${cls}">
      <td>${nombre}</td>
      <td class="num">${m.presupuesto ? money(m.presupuesto) : '—'}</td><td class="num strong">${money(m.gastado)}</td><td>${barra(m.gastado, m.presupuesto)}</td>
      <td class="num hide-sm">${a.presupuesto ? money(a.presupuesto) : '—'}</td><td class="num strong hide-sm">${money(a.gastado)}</td><td class="hide-sm">${barra(a.gastado, a.presupuesto)}</td></tr>`;
  return `<article class="card">
    <header class="card-head"><div><h3>Presupuesto por tipo de gasto</h3><p class="muted">${esc(cap(mesLargo(mes)))} y acumulado de enero a ${esc(mesLargo(mes).split(' ')[0])} · según el presupuesto de la iglesia (se edita en Configuración → Presupuesto). Toca un tipo para ver sus ítems.</p></div></header>
    <div class="table-wrap"><table class="table pt-tipos">
      <thead><tr><th>Tipo</th><th class="num">Presupuesto del mes</th><th class="num">Gastado</th><th></th><th class="num hide-sm">Presupuesto acumulado</th><th class="num hide-sm">Gastado acumulado</th><th class="hide-sm"></th></tr></thead>
      <tbody>${grupos.map((g) => {
        const m = delMes.find((t) => t.grupo === g) || vacio, a = porG[g] || vacio;
        const cats = [...new Set([...m.filas.map((f) => f.categoria), ...a.filas.map((f) => f.categoria)])];
        return fila(`<span class="pt-flecha">${icon('chevR', 13)}</span><b>${esc(g)}</b>`, m, a, `data-pt-tipo="${esc(g)}"`, 'pt-fila-tipo') +
          cats.map((c) => fila(`<span class="pt-cat">${esc(c)}</span>`, m.filas.find((f) => f.categoria === c) || vacio, a.filas.find((f) => f.categoria === c) || vacio, `data-pt-de="${esc(g)}" hidden`, 'pt-fila-cat')).join('');
      }).join('')}</tbody>
      <tfoot>${fila('<b>Total</b>', { presupuesto: tot(delMes, 'presupuesto'), gastado: tot(delMes, 'gastado') }, { presupuesto: tot(acum, 'presupuesto'), gastado: tot(acum, 'gastado') }, '')}</tfoot>
    </table></div>
  </article>`;
}

function franjaPresupuesto(data, gastado, etiqueta, meses) {
  // suma del presupuesto vigente en cada mes del período
  const lim = meses.reduce((a, m) => a + presupuestoGeneralMensual(data, m), 0);
  if (!lim) {
    return `<section class="pres-strip"><div class="ps-txt"><span>${icon('wallet', 16)} Presupuesto ${etiqueta}</span><strong>Sin definir</strong><small>no hay límite de gasto</small></div>
      <div class="ps-bar"><p class="muted">Define el presupuesto mensual de la tesorería en Configuración → Presupuesto.</p><a class="btn btn-ghost btn-sm" href="#/admin" style="align-self:flex-start">${icon('settings', 15)} Definir presupuesto</a></div></section>`;
  }
  const pct = gastado / lim;
  const cls = pct > 1 ? 'over' : pct >= 0.9 ? 'near' : '';
  return `<section class="pres-strip ${cls}">
    <div class="ps-txt"><span>${icon('wallet', 16)} Presupuesto ${etiqueta}</span><strong>${money(lim)}</strong><small>todos los gastos e ítems, sin las actividades</small></div>
    <div class="ps-bar">
      <div class="progress"><span style="width:${Math.min(100, pct * 100)}%"></span></div>
      <div class="ps-nums"><span>Gastado <b>${money(gastado)}</b> (${Math.round(pct * 100)}%)</span><span>${lim >= gastado ? `Disponible <b>${money(lim - gastado)}</b>` : `<b class="gasto">Excedido en ${money(gastado - lim)}</b>`}</span></div>
    </div>
  </section>`;
}

function tarjetaTipos(movs, totalGastos, etiqueta) {
  const grupos = porGrupo(movs, 'gasto');
  if (!grupos.length) return '';
  const max = grupos[0][1];
  return `<article class="card">
    <header class="card-head"><div><h3>Gastos por tipo</h3><p class="muted">${etiqueta} · toca un tipo para ver sus movimientos</p></div></header>
    <ul class="tipos">
      ${grupos.map(([g, v, cats], i) => `
      <li>
        <button type="button" class="tipo-row" data-grupo="${esc(g)}">
          <span class="tipo-name"><i style="background:${PALETA[i % PALETA.length]}"></i>${esc(g)}</span>
          <span class="tipo-bar"><span style="width:${Math.max(2, (v / max) * 100)}%;background:${PALETA[i % PALETA.length]}"></span></span>
          <b>${money(v)}</b><small>${Math.round((v / totalGastos) * 100)}%</small>
        </button>
        <div class="tipo-cats">${cats.map(([c, cv]) => `<span>${esc(c)} <b>${money(cv)}</b></span>`).join('')}</div>
      </li>`).join('')}
    </ul>
  </article>`;
}
