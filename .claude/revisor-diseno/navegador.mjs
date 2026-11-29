// Ayudante del agente revisor de diseño: maneja Edge sin ventana (headless) por CDP
// para sacar capturas de la app en modo demo, en claro, oscuro y celular.
//
// Uso (desde un script en el scratchpad):
//   import { abrir } from 'file:///C:/Users/jorge/OneDrive/Documentos/Iglesia/Teso%20APP/.claude/revisor-diseno/navegador.mjs';
//   const b = await abrir({ salida: '<carpeta de capturas>', puerto: 9400 });
//   await b.entrar('tesorero');            // botones rápidos de la demo
//   await b.ir('#/diezmos');               // cambia de pantalla y cierra modales abiertos
//   await b.captura('diezmos');            // lo que se ve
//   await b.completa('diezmos-entera');    // la página entera (agranda la ventana; no deforma los gráficos)
//   await b.tema('dark');                  // 'light' | 'dark'
//   await b.celular();                     // 390×844 (b.escritorio() vuelve a 1440×900)
//   const v = await b.js(`document.title`); // ejecuta JavaScript en la página
//   console.log(b.errores());              // errores de la consola de la página
//   await b.cerrar();
//
// Reglas: usa un puerto y una carpeta de salida NUEVOS en cada corrida (Edge puede quedar vivo y
// bloquear la carpeta anterior). Solo abre la app con ?demo (nunca los datos reales).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const URL_DEMO = 'http://localhost:5520/?demo';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export async function abrir({ salida, puerto = 9400 } = {}) {
  if (!salida) throw new Error('Falta la carpeta de salida');
  mkdirSync(salida, { recursive: true });
  const ok = await fetch(URL_DEMO).then((r) => r.ok).catch(() => false);
  if (!ok) throw new Error('El servidor de pruebas no responde en http://localhost:5520 — inícialo con: python .claude/serve.py (en segundo plano)');

  const proc = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${puerto}`, `--user-data-dir=${salida}/perfil`, '--no-first-run', '--hide-scrollbars', 'about:blank']);
  let pagina;
  for (let i = 0; i < 40 && !pagina; i++) {
    try { pagina = (await (await fetch(`http://127.0.0.1:${puerto}/json`)).json()).find((x) => x.type === 'page'); } catch { /* aún no arranca */ }
    if (!pagina) await esperar(250);
  }
  if (!pagina) { proc.kill(); throw new Error('Edge no arrancó'); }

  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pend = new Map(); const errores = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errores.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errores.push(m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

  let W = 1440, H = 900, MOVIL = false;
  const tamano = (w, h, movil) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: movil });
  const cerrarModales = () => js(`document.querySelectorAll('.modal-wrap').forEach((x) => x.remove())`);
  const foto = async (nombre) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const ruta = `${salida}/${nombre}.png`; writeFileSync(ruta, Buffer.from(r.result.data, 'base64')); return ruta; };

  await send('Runtime.enable'); await send('Page.enable'); await tamano(W, H, MOVIL);
  await send('Page.navigate', { url: URL_DEMO }); await esperar(2500);
  if (!(await js(`!!document.querySelector('[data-u]')`))) { proc.kill(); throw new Error('No aparece la pantalla de ingreso de la demo: revisa que la URL tenga ?demo'); }

  const api = {
    js, errores: () => [...errores],
    async entrar(usuario) {
      await js(`document.querySelector('[data-logout]')?.click()`); await esperar(900);
      const hay = await js(`!!document.querySelector('[data-u="${usuario}"]')`);
      if (!hay) throw new Error(`No hay botón de demo para "${usuario}"`);
      await js(`document.querySelector('[data-u="${usuario}"]').click()`); await esperar(2800); await cerrarModales();
    },
    async ir(hash, ms = 1700) { await js(`location.hash = ${JSON.stringify(hash)}`); await esperar(ms); await cerrarModales(); await js('scrollTo(0, 0)'); },
    async clic(textoOSelector, ms = 1000) {
      const ok = await js(`(() => { const t = ${JSON.stringify(textoOSelector)};
        let el = null; try { el = document.querySelector(t); } catch {}
        if (!el) el = [...document.querySelectorAll('button, a, .tab, summary, [role=button]')].find((b) => b.getClientRects().length && b.textContent.toLowerCase().includes(t.toLowerCase()));
        if (el) el.click(); return !!el; })()`);
      await esperar(ms); return ok;
    },
    cerrarModales,
    captura: foto,
    async completa(nombre, alto = 3400) {
      const h = Math.min(await js('document.documentElement.scrollHeight'), alto);
      await tamano(W, h, MOVIL); await esperar(1100); const ruta = await foto(nombre); await tamano(W, H, MOVIL); await esperar(300); return ruta;
    },
    async tema(t) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: t }] });
      await js(`document.documentElement.dataset.theme = '${t}'`); await esperar(400);
    },
    async celular() { W = 390; H = 844; MOVIL = true; await tamano(W, H, MOVIL); await esperar(500); },
    async escritorio() { W = 1440; H = 900; MOVIL = false; await tamano(W, H, MOVIL); await esperar(500); },
    async tamano(w, h) { W = w; H = h; MOVIL = w < 768; await tamano(W, H, MOVIL); await esperar(500); },
    // Elementos más anchos que su contenedor (desbordes en el celular)
    // Elementos que se salen de la pantalla (ignora lo que está dentro de un contenedor que se desliza de lado, como las tablas anchas)
    desbordes: () => js(`(() => { const desliza = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
      return [...document.querySelectorAll('.view *, .modal *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !desliza(e); }).slice(0, 8).map((e) => e.tagName.toLowerCase() + '.' + [...e.classList].join('.') + ' → ' + Math.round(e.getBoundingClientRect().right) + 'px'); })()`),
    async cerrar() { try { ws.close(); } catch { /* nada */ } proc.kill(); },
  };
  return api;
}
