// Descarga de la planilla tipo (Excel profesional) con los datos actuales de la página.
import { toast, modal } from './ui.js';
import { saldoGeneralHasta, presupuestoGeneralMensual } from './calc.js';
import { construirPlanilla } from './planilla.js';
import { hojasDiezmos, hojaProTemplo, hojaMiembros, hojaActividades } from './planillaExtra.js';

const EXCELJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
const pad = (n) => String(n).padStart(2, '0');

export function cargarExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = EXCELJS_URL;
    s.integrity = 'sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz'; s.crossOrigin = 'anonymous';
    s.onload = () => res(window.ExcelJS);
    s.onerror = () => rej(new Error('No se pudo cargar el generador de planillas. Revisa tu conexión.'));
    document.head.appendChild(s);
  });
}

function generadoAhora() {
  const d = new Date();
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Pregunta el año (solo si hay más de uno con datos)
function elegirAnio(data, movs) {
  const actual = Number(data.hoy.slice(0, 4));
  const anios = [...new Set([actual, ...movs.map((m) => Number(m.fecha.slice(0, 4)))])].filter((y) => y > 2000).sort((a, b) => b - a);
  if (anios.length === 1) return Promise.resolve(anios[0]);
  return modal({
    title: 'Descargar planilla',
    body: `<label class="field"><span>Año</span><select name="anio">${anios.map((y) => `<option ${y === actual ? 'selected' : ''}>${y}</option>`).join('')}</select></label>
      <p class="muted small">La planilla incluye todos los movimientos de ese año, el resumen mensual y el flujo de caja.</p>`,
    submitLabel: 'Descargar',
    onSubmit: (f) => Number(f.anio.value)
  });
}

async function guardar(wb, nombre) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nombre;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// Contenido que se puede elegir al descargar (tesorería, diezmos, pro templo, miembros)
const SECCIONES = [
  ['tesoreria', 'Tesorería general', 'Resumen, flujo de caja, movimientos y presupuesto por tipo'],
  ['diezmos', 'Diezmos', 'Control por hermano y mes, y el detalle de cada diezmo'],
  ['protemplo', 'Ofrenda pro templo', 'Comprometidos, aportes por mes y atrasos'],
  ['actividades', 'Actividades de la iglesia', 'Inscritos, asistencia, pagos y las entradas y salidas de cada una'],
  ['miembros', 'Miembros', 'Ficha de todos los miembros (datos personales)']
];
const CLAVE_SEL = 'teso_planilla_secciones';

function elegirContenido(data) {
  const actual = Number(data.hoy.slice(0, 4));
  const conAnio = [...data.movGenerales.map((m) => m.fecha), ...(data.diezmos || []).map((d) => d.mes || d.fecha), ...(data.aportesTemplo || []).map((a) => a.mes), ...(data.actividades || []).filter((a) => !a.ministerioId).map((a) => a.fecha)];
  const anios = [...new Set([actual, ...conAnio.map((f) => Number(String(f).slice(0, 4)))])].filter((y) => y > 2000).sort((a, b) => b - a);
  let previas = ['tesoreria'];
  try { const v = JSON.parse(localStorage.getItem(CLAVE_SEL) || 'null'); if (Array.isArray(v) && v.length) previas = v; } catch { /* sin almacenamiento */ }
  const disponible = (k) => k === 'tesoreria' || (k === 'diezmos' ? !!(data.diezmos || []).length || !!data.miembros?.length : k === 'protemplo' ? !!(data.compromisosTemplo || []).length : k === 'actividades' ? (data.actividades || []).some((a) => !a.ministerioId) : !!data.miembros?.length);
  return modal({
    title: 'Descargar planilla',
    body: `<p class="muted">Elige qué incluir. Cada parte queda en sus propias hojas del mismo archivo Excel.</p>
      <div class="desc-secciones">${SECCIONES.map(([k, t, d]) => `<label class="check desc-sec"><input type="checkbox" name="sec" value="${k}" ${previas.includes(k) && disponible(k) ? 'checked' : ''} ${disponible(k) ? '' : 'disabled'}> <span><b>${t}</b>${disponible(k) ? '' : ' <small class="muted">· sin datos todavía</small>'}<br><small class="muted">${d}</small></span></label>`).join('')}</div>
      <label class="field"><span>Año</span><select name="anio">${anios.map((y) => `<option ${y === actual ? 'selected' : ''}>${y}</option>`).join('')}</select><small class="hint">La ficha de miembros no depende del año.</small></label>`,
    submitLabel: 'Descargar',
    onSubmit: (f) => {
      const secciones = [...f.querySelectorAll('[name=sec]:checked')].map((c) => c.value);
      if (!secciones.length) throw new Error('Elige al menos una parte');
      try { localStorage.setItem(CLAVE_SEL, JSON.stringify(secciones)); } catch { /* sin almacenamiento */ }
      return { anio: Number(f.anio.value), secciones };
    }
  });
}

export async function descargarPlanillaGeneral(data) {
  const elegido = await elegirContenido(data);
  if (!elegido) return;
  const { anio, secciones } = elegido;
  toast('Generando planilla…');
  const ExcelJS = await cargarExcelJS();
  let wb;
  if (secciones.includes('tesoreria')) {
    const desde = data.config.fechaSaldoInicial || '';
    const nomAct = Object.fromEntries((data.actividades || []).map((a) => [a.id, a.nombre]));
    const movs = data.movGenerales
      .filter((m) => m.fecha.startsWith(String(anio)) && (!desde || m.fecha >= desde))
      .map((m) => ({
        id: m.id, fecha: m.fecha, tipo: m.tipo, categoria: m.categoria, descripcion: m.descripcion, monto: m.monto, medio: m.medio,
        boleta: !!m.archivoId, actividad: m.actividadId ? nomAct[m.actividadId] || 'Actividad' : '', observacion: m.origen === 'actividad' ? 'Resultado de una actividad' : m.origen === 'transferencia' ? 'Transferencia de ítem' : m.origen === 'diezmo' ? 'Diezmo registrado por hermano' : m.origen === 'importado' ? 'Importado del historial' : ''
      }));
    wb = construirPlanilla(ExcelJS, {
      ambito: 'general', titulo: 'Tesorería general', iglesia: data.config.nombreIglesia, anio, generado: generadoAhora(),
      saldoInicial: saldoGeneralHasta(data, `${anio - 1}-12`), presupuestoMensual: presupuestoGeneralMensual(data, `${anio}-12` < data.hoy.slice(0, 7) ? `${anio}-12` : data.hoy.slice(0, 7)),
      presupuestosMes: Array.from({ length: 12 }, (_, i) => presupuestoGeneralMensual(data, `${anio}-${String(i + 1).padStart(2, '0')}`)),
      grupos: data.grupos, movimientos: movs,
      // presupuesto por ítem de gasto (hoja "Presupuesto por tipo") y meses transcurridos del año
      presupuestoCategorias: data.config.presupuestoCategorias || {},
      mesesTranscurridos: String(anio) < data.hoy.slice(0, 4) ? 12 : String(anio) > data.hoy.slice(0, 4) ? 0 : +data.hoy.slice(5, 7)
    });
  } else {
    wb = new ExcelJS.Workbook();
    wb.creator = 'App de administración · ' + (data.config.nombreIglesia || '');
    wb.created = new Date();
    wb.calcProperties.fullCalcOnLoad = true;
  }
  if (secciones.includes('diezmos')) hojasDiezmos(wb, data, anio);
  if (secciones.includes('protemplo')) hojaProTemplo(wb, data, anio);
  if (secciones.includes('actividades')) hojaActividades(wb, data, anio);
  if (secciones.includes('miembros')) hojaMiembros(wb, data);
  const nombres = { tesoreria: 'Tesorería', diezmos: 'Diezmos', protemplo: 'Pro templo', actividades: 'Actividades', miembros: 'Miembros' };
  const titulo = secciones.length === SECCIONES.length ? 'completa' : secciones.map((k) => nombres[k]).join(', ');
  await guardar(wb, `Planilla ${titulo} ${anio}.xlsx`.replace(/[\\/:*?"<>|]/g, ''));
}

export async function descargarPlanillaMinisterio(data, mid) {
  const m = data.ministerios.find((x) => x.id === mid);
  if (!m) throw new Error('Ministerio no encontrado');
  const propios = data.movMinisterios.filter((x) => x.ministerioId === mid);
  const anio = await elegirAnio(data, propios);
  if (!anio) return;
  toast('Generando planilla…');
  const ExcelJS = await cargarExcelJS();
  const saldoInicial = propios.filter((x) => x.mes < `${anio}-01`).reduce((a, x) => a + (x.tipo === 'ingreso' ? x.monto : -x.monto), 0);
  const movs = propios.filter((x) => x.fecha.startsWith(String(anio))).map((x) => ({
    id: x.id, fecha: x.fecha, tipo: x.tipo, categoria: x.categoria, descripcion: x.descripcion, monto: x.monto,
    boleta: !!x.archivoId, observacion: x.origen === 'transferencia' ? 'Transferido por tesorería' : x.origen === 'importado' ? 'Importado del historial' : ''
  }));
  const rendiciones = Object.fromEntries(data.rendiciones.filter((r) => r.ministerioId === mid).map((r) => [r.mes, r.estado]));
  const wb = construirPlanilla(ExcelJS, {
    ambito: 'ministerio', titulo: m.nombre, ministerioId: m.id, iglesia: data.config.nombreIglesia, anio, generado: generadoAhora(),
    saldoInicial, presupuestoMensual: m.presupuestoMensual || 0, itemMensual: m.itemMensual || 0, color: m.color,
    categorias: data.categorias.ministerio, movimientos: movs, rendiciones
  });
  await guardar(wb, `Planilla ${m.nombre} ${anio}.xlsx`.replace(/[\\/:*?"<>|]/g, ''));
}

