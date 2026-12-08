// =============================================================
//  MMMlive — Programa de Windows (.exe)
//  Enciende el servidor dentro del programa y abre el Control en su ventana.
//  Los datos (cámaras, banners, logos) quedan en:  Documentos\MMMlive
//  Trae su propio motor de video (OBS portátil, escondido): no hace falta instalar OBS.
// =============================================================
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const NOMBRE = 'MMMlive';
const CARPETA = path.join(app.getPath('documents'), 'MMMlive');
let ventana = null, puerto = 3300, servidor = null;

// =============================================================
//  Motor de video: MMMlive usa OBS por dentro, pero el suyo propio.
//  La primera vez lo descarga (unos 180 MB, una sola vez), lo deja en
//  %LOCALAPPDATA%\MMMlive\motor en «modo portátil» (con su propia configuración,
//  sin tocar el OBS que la PC ya tenga) y lo abre escondido.
//  Usa otro puerto (4466) para no chocar con un OBS instalado.
// =============================================================
const ARCH_AJUSTES = path.join(CARPETA, 'datos', 'ajustes.json');
const MOTOR_VERSION = '32.2.1';
const MOTOR_API = (32 << 24) + (2 << 16) + 1;     // LIBOBS_API_VER de esa versión (evita las ventanas de «primera vez»)
const MOTOR_ZIP = `https://github.com/obsproject/obs-studio/releases/download/${MOTOR_VERSION}/OBS-Studio-${MOTOR_VERSION}-Windows-x64.zip`;
const MOTOR_SHA256 = 'db64a2934f8261f85b1410b84be011207a0afda5400d008289f1f1e211bcc7de';
const MOTOR_BASE = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'MMMlive', 'motor');
const MOTOR_DIR = path.join(MOTOR_BASE, 'obs-' + MOTOR_VERSION);
const MOTOR_EXE = path.join(MOTOR_DIR, 'bin', '64bit', 'obs64.exe');
const PUERTO_MOTOR = 4466;
let obsProceso = null;           // OBS abierto por MMMlive
let estadoArranque = '';         // para explicar en el Control qué está pasando
let progresoMotor = 0;           // % de la descarga
const avisarControl = () => { try { servidor && servidor.avisarArranque && servidor.avisarArranque(); } catch {} };
const ponerArranque = (e, p) => { estadoArranque = e; if (p != null) progresoMotor = p; avisarControl(); };

function leerAjustes() { try { return JSON.parse(fs.readFileSync(ARCH_AJUSTES, 'utf8')); } catch { return {}; } }
function guardarAjustes(cambios) {
  fs.mkdirSync(path.dirname(ARCH_AJUSTES), { recursive: true });
  fs.writeFileSync(ARCH_AJUSTES, JSON.stringify(Object.assign(leerAjustes(), cambios), null, 2));
}
const ejecutar = (cmd, args, opc = {}) => new Promise((ok, mal) => execFile(cmd, args, Object.assign({ windowsHide: true, maxBuffer: 1 << 20 }, opc), (e, out) => e ? mal(e) : ok(String(out))));

// ---------- OBS instalado en la PC (solo si el usuario lo elige en Ajustes → Avanzado) ----------
function buscarOBSInstalado() {
  const a = leerAjustes();
  const lugares = [a.obsRuta,
    process.env.ProgramW6432 && path.join(process.env.ProgramW6432, 'obs-studio', 'bin', '64bit', 'obs64.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'obs-studio', 'bin', '64bit', 'obs64.exe'),
    'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe',
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam', 'steamapps', 'common', 'OBS Studio', 'bin', '64bit', 'obs64.exe')];
  return lugares.find(x => x && fs.existsSync(x)) || null;
}
function obsYaAbierto() {
  return ejecutar('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH']).then(out => /obs64\.exe/i.test(out), () => false);
}

// ---------- archivos .ini de OBS ----------
function iniPoner(arch, seccion, valores, soloSiFalta = false) {
  let t = ''; try { t = fs.readFileSync(arch, 'utf8').replace(/^\ufeff/, ''); } catch {}
  const lineas = t ? t.split(/\r?\n/) : [];
  let ini0 = lineas.findIndex(l => l.trim() === `[${seccion}]`);
  if (ini0 < 0) { if (lineas.length && lineas[lineas.length - 1].trim()) lineas.push(''); lineas.push(`[${seccion}]`); ini0 = lineas.length - 1; }
  let fin = lineas.findIndex((l, i) => i > ini0 && /^\[.*\]$/.test(l.trim())); if (fin < 0) fin = lineas.length;
  for (const [k, v] of Object.entries(valores)) {
    const i = lineas.slice(ini0 + 1, fin).findIndex(l => l.startsWith(k + '='));
    if (i >= 0) { if (!soloSiFalta) lineas[ini0 + 1 + i] = `${k}=${v}`; }
    else { let pos = fin; while (pos - 1 > ini0 && !lineas[pos - 1].trim()) pos--; lineas.splice(pos, 0, `${k}=${v}`); fin++; }
  }
  fs.mkdirSync(path.dirname(arch), { recursive: true });
  fs.writeFileSync(arch, lineas.join('\r\n').replace(/(\r\n)*$/, '\r\n'));
}
// deja activado el servidor WebSocket con la contraseña de MMMlive (OBS cerrado)
function configurarWebSocket(base, clave, puertoWs) {
  const arch = path.join(base, 'plugin_config', 'obs-websocket', 'config.json');
  let c = {}; try { c = JSON.parse(fs.readFileSync(arch, 'utf8')); } catch {}
  Object.assign(c, { server_enabled: true, server_port: puertoWs, auth_required: true, server_password: clave, alerts_enabled: false, first_load: false });
  try { fs.mkdirSync(path.dirname(arch), { recursive: true }); fs.writeFileSync(arch, JSON.stringify(c, null, 2)); } catch {}
  // OBS vuelve a copiar los ajustes viejos de global.ini / user.ini al abrir (migración): se dejan iguales
  for (const ini of ['global.ini', 'user.ini']) {
    const f = path.join(base, ini);
    let t; try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
    if (!/^\[OBSWebSocket\]/m.test(t)) continue;
    try { iniPoner(f, 'OBSWebSocket', { ServerEnabled: 'true', ServerPort: String(puertoWs), AuthRequired: 'true', ServerPassword: clave, AlertsEnabled: 'false', FirstLoad: 'false' }); } catch {}
  }
}

// ---------- descargar el motor (una sola vez) ----------
async function descargarMotor() {
  fs.mkdirSync(MOTOR_BASE, { recursive: true });
  const zip = path.join(MOTOR_BASE, 'descarga.zip');
  const tmp = MOTOR_DIR + '.tmp';
  ponerArranque('descargando', 0);
  const r = await fetch(MOTOR_ZIP);
  if (!r.ok || !r.body) throw new Error('No se pudo descargar el motor de video (' + r.status + ').');
  const total = +r.headers.get('content-length') || 184000000;
  const hash = crypto.createHash('sha256');
  const salida = fs.createWriteStream(zip);
  let n = 0, ultimo = 0;
  for await (const trozo of r.body) {
    n += trozo.length; hash.update(trozo);
    if (!salida.write(trozo)) await new Promise(ok => salida.once('drain', ok));
    const p = Math.min(99, Math.floor(n / total * 100));
    if (p !== ultimo) { ultimo = p; ponerArranque('descargando', p); }
  }
  await new Promise((ok, mal) => salida.end(e => e ? mal(e) : ok()));
  if (hash.digest('hex') !== MOTOR_SHA256) { try { fs.unlinkSync(zip); } catch {} throw new Error('La descarga del motor llegó dañada. Se intentará otra vez.'); }
  ponerArranque('preparando');
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  try { await ejecutar('tar', ['-xf', zip, '-C', tmp]); }
  catch { await ejecutar('powershell', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${tmp.replace(/'/g, "''")}' -Force`]); }
  // el zip puede traer las carpetas sueltas o dentro de una carpeta
  let raiz = tmp;
  if (!fs.existsSync(path.join(raiz, 'bin', '64bit', 'obs64.exe'))) {
    const sub = fs.readdirSync(tmp).map(d => path.join(tmp, d)).find(d => fs.existsSync(path.join(d, 'bin', '64bit', 'obs64.exe')));
    if (!sub) throw new Error('El motor descargado no está completo.');
    raiz = sub;
  }
  fs.rmSync(MOTOR_DIR, { recursive: true, force: true });
  fs.renameSync(raiz, MOTOR_DIR);
  fs.rmSync(tmp, { recursive: true, force: true });
  try { fs.unlinkSync(zip); } catch {}
}

// ---------- configuración del motor (escenas, transiciones, sin asistentes) ----------
function configurarMotor(clave) {
  const cfg = path.join(MOTOR_DIR, 'config', 'obs-studio');
  // si había una versión anterior del motor, se trae su configuración (escenas, clave de YouTube…)
  if (!fs.existsSync(cfg)) {
    try {
      const vieja = fs.readdirSync(MOTOR_BASE).filter(d => /^obs-/.test(d) && !d.endsWith('.tmp') && path.join(MOTOR_BASE, d) !== MOTOR_DIR)
        .map(d => path.join(MOTOR_BASE, d, 'config')).find(d => fs.existsSync(d));
      if (vieja) fs.cpSync(vieja, path.join(MOTOR_DIR, 'config'), { recursive: true });
    } catch {}
  }
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(path.join(MOTOR_DIR, 'portable_mode.txt'), '');
  // sin asistente de primera vez ni ventana de novedades
  iniPoner(path.join(cfg, 'global.ini'), 'General', { FirstRun: 'true', LastVersion: String(MOTOR_API), EnableAutoUpdates: 'false' });
  iniPoner(path.join(cfg, 'user.ini'), 'General', { FirstRun: 'true', LastVersion: String(MOTOR_API), EnableAutoUpdates: 'false', WarnBeforeStoppingStream: 'false', WarnBeforeStartingStream: 'false', WarnBeforeStoppingRecord: 'false' });
  iniPoner(path.join(cfg, 'user.ini'), 'BasicWindow', { SysTrayEnabled: 'true', SysTrayMinimizeToTray: 'true' });
  iniPoner(path.join(cfg, 'user.ini'), 'Basic', { Profile: 'MMMlive', ProfileDir: 'MMMlive', SceneCollection: 'MMMlive', SceneCollectionFile: 'MMMlive' }, true);
  // perfil: 1080p a 30 imágenes por segundo
  const perfil = path.join(cfg, 'basic', 'profiles', 'MMMlive', 'basic.ini');
  if (!fs.existsSync(perfil)) {
    iniPoner(perfil, 'General', { Name: 'MMMlive' });
    iniPoner(perfil, 'Video', { BaseCX: '1920', BaseCY: '1080', OutputCX: '1920', OutputCY: '1080', FPSType: '0', FPSCommon: '30' });
    iniPoner(perfil, 'Output', { Mode: 'Simple' });
    iniPoner(perfil, 'SimpleOutput', { VBitrate: '4500', ABitrate: '160', FilePath: app.getPath('videos'), RecFormat2: 'mp4' });
  }
  // escenas: una «Pantalla de inicio» (negra, con el logo y los banners encima) y las transiciones Barrer y Deslizar ya agregadas (Barrido y Página)
  const escenas = path.join(cfg, 'basic', 'scenes', 'MMMlive.json');
  const INICIO = 'Pantalla de inicio';
  if (!fs.existsSync(escenas)) {
    fs.mkdirSync(path.dirname(escenas), { recursive: true });
    fs.writeFileSync(escenas, JSON.stringify({
      name: 'MMMlive', current_scene: INICIO, current_program_scene: INICIO, scene_order: [{ name: INICIO }],
      sources: [{ id: 'scene', versioned_id: 'scene', name: INICIO, uuid: crypto.randomUUID(), settings: { id_counter: 0, custom_size: false, items: [] },
        mixers: 0, sync: 0, flags: 0, volume: 1.0, balance: 0.5, enabled: true, muted: false, hotkeys: {}, private_settings: {} }],
      groups: [], quick_transitions: [],
      transitions: [{ id: 'swipe_transition', name: 'Barrer', settings: {} }, { id: 'slide_transition', name: 'Deslizar', settings: {} }],
      transition_duration: 1000, saved_projectors: [], modules: {}
    }, null, 2));
  }
  configurarWebSocket(cfg, clave, PUERTO_MOTOR);
  copiarNDI();
}
// NDI: el complemento DistroAV instalado en la PC se copia al motor (en modo portátil no lo busca solo)
function copiarNDI() {
  const bases = [process.env.ProgramData && path.join(process.env.ProgramData, 'obs-studio', 'plugins'),
    process.env.ProgramW6432 && path.join(process.env.ProgramW6432, 'obs-studio')].filter(Boolean);
  for (const nombre of ['distroav', 'obs-ndi']) {
    for (const base of bases) {
      try {
        const plug = path.join(base, nombre);
        const dll = path.join(plug, 'bin', '64bit', nombre + '.dll');
        if (fs.existsSync(dll)) {
          fs.cpSync(path.join(plug, 'bin', '64bit'), path.join(MOTOR_DIR, 'obs-plugins', '64bit'), { recursive: true, force: true });
          if (fs.existsSync(path.join(plug, 'data'))) fs.cpSync(path.join(plug, 'data'), path.join(MOTOR_DIR, 'data', 'obs-plugins', nombre), { recursive: true, force: true });
          return;
        }
        // instalación vieja: dentro de la carpeta de OBS
        const dll2 = path.join(base, 'obs-plugins', '64bit', nombre + '.dll');
        if (fs.existsSync(dll2)) {
          fs.copyFileSync(dll2, path.join(MOTOR_DIR, 'obs-plugins', '64bit', nombre + '.dll'));
          const datos = path.join(base, 'data', 'obs-plugins', nombre);
          if (fs.existsSync(datos)) fs.cpSync(datos, path.join(MOTOR_DIR, 'data', 'obs-plugins', nombre), { recursive: true, force: true });
          return;
        }
      } catch {}
    }
  }
}
// cierra un motor que quedó abierto de una vez anterior (si MMMlive se cerró mal)
function cerrarMotorViejo() {
  const ruta = MOTOR_BASE.replace(/'/g, "''") + '\\*';
  return ejecutar('powershell', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-Process obs64 -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${ruta}' } | Stop-Process -Force`]).catch(() => {});
}

function abrirConParametros(exe, puertoWs, clave, extra) {
  obsProceso = spawn(exe, [...extra, '--minimize-to-tray', '--disable-shutdown-check', '--disable-updater', '--disable-missing-files-check',
    '--websocket_port', String(puertoWs), '--websocket_password', clave], { cwd: path.dirname(exe), detached: false, stdio: 'ignore' });
  obsProceso.on('exit', () => { obsProceso = null; });
}

async function arrancarMotor() {
  if (process.platform !== 'win32') return;
  const a = leerAjustes();
  if (a.obsAuto === false) return;                 // el usuario conecta su propio OBS a mano
  const clave = a.obsClaveAuto || crypto.randomBytes(12).toString('base64url');

  // opción avanzada: usar el OBS instalado en la PC (como antes)
  if (a.motor === 'obs') {
    if (await obsYaAbierto()) { ponerArranque('ya-abierto'); return; }
    const exe = buscarOBSInstalado();
    if (!exe) { ponerArranque('sin-obs'); return; }
    guardarAjustes({ obsClaveAuto: clave });
    configurarWebSocket(path.join(app.getPath('appData'), 'obs-studio'), clave, 4455);
    ponerArranque('abierto-por-mmmlive');
    abrirConParametros(exe, 4455, clave, []);
    servidor.usarMotor('ws://127.0.0.1:4455', clave);
    return;
  }

  // lo normal: el motor propio de MMMlive
  for (let intento = 1; !fs.existsSync(MOTOR_EXE); intento++) {
    try { await descargarMotor(); }
    catch (e) {
      ponerArranque('sin-internet');
      if (intento >= 3) return;
      await new Promise(ok => setTimeout(ok, 15000 * intento));
    }
  }
  ponerArranque('preparando');
  await cerrarMotorViejo();
  guardarAjustes({ obsClaveAuto: clave });
  configurarMotor(clave);
  ponerArranque('abierto-por-mmmlive');
  abrirConParametros(MOTOR_EXE, PUERTO_MOTOR, clave, ['--portable', '--multi']);
  servidor.usarMotor(`ws://127.0.0.1:${PUERTO_MOTOR}`, clave);
}
function cerrarOBS() {
  if (!obsProceso || !obsProceso.pid) return;
  const pid = obsProceso.pid;
  // primero se le pide que cierre bien (guarda sus escenas); si no responde, se cierra a la fuerza
  execFile('taskkill', ['/PID', String(pid)], { windowsHide: true }, () => {});
  setTimeout(() => { try { process.kill(pid); } catch {} }, 8000).unref();
}

function encenderServidor() {
  return new Promise((ok, mal) => {
    process.env.MMMLIVE_CARPETA = CARPETA;
    const s = require('./server.js');
    servidor = s;
    s.arranqueOBS = () => ({ estado: estadoArranque, progreso: progresoMotor });
    puerto = s.PUERTO;
    s.alListo = ok; s.alError = mal;
  });
}

// ---------- actualizaciones automáticas (GitHub: rito3d/mmmlive) ----------
// Se descargan solas y se instalan al CERRAR el programa: nunca en medio del culto.
let actualizador = null, buscandoAMano = false;
function prepararActualizador() {
  if (!app.isPackaged) return;
  try { actualizador = require('electron-updater').autoUpdater; } catch { return; }
  actualizador.autoDownload = true;
  actualizador.autoInstallOnAppQuit = true;
  actualizador.on('update-downloaded', info => {
    dialog.showMessageBox(ventana, {
      type: 'info', title: NOMBRE, buttons: ['Después (al cerrar el programa)', 'Instalar ahora'], defaultId: 0, cancelId: 0,
      message: `Hay una versión nueva lista: ${info.version}`,
      detail: 'Se instalará sola cuando cierres el programa.\nSi estás transmitiendo, elige «Después».'
    }).then(r => { if (r.response === 1) actualizador.quitAndInstall(true, true); });
  });
  actualizador.on('update-not-available', () => {
    if (buscandoAMano) dialog.showMessageBox(ventana, { type: 'info', title: NOMBRE, message: `Ya tienes la última versión (${app.getVersion()}).` });
    buscandoAMano = false;
  });
  actualizador.on('error', () => {
    if (buscandoAMano) dialog.showMessageBox(ventana, { type: 'warning', title: NOMBRE, message: 'No se pudo buscar actualizaciones', detail: 'Revisa que la PC tenga internet.' });
    buscandoAMano = false;
  });
  const buscar = () => actualizador.checkForUpdates().catch(() => {});
  setTimeout(buscar, 15000);
  setInterval(buscar, 6 * 60 * 60 * 1000);
}

function buscarAMano() {
  if (!actualizador) return dialog.showMessageBox(ventana, { type: 'info', title: NOMBRE, message: 'Las actualizaciones funcionan en el programa instalado.' });
  buscandoAMano = true; actualizador.checkForUpdates().catch(() => {});
}

function crearMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'MMMlive', submenu: [
      { label: 'Abrir el Control en el navegador', click: () => shell.openExternal(`http://localhost:${puerto}/control.html`) },
      { label: 'Abrir la carpeta de datos', click: () => shell.openPath(CARPETA) },
      { label: 'Buscar actualizaciones', click: () => buscarAMano() },
      { type: 'separator' },
      { label: `Versión ${app.getVersion()}`, enabled: false },
      { role: 'quit', label: 'Salir' }
    ] },
    { label: 'Ver', submenu: [{ role: 'reload', label: 'Recargar' }, { role: 'togglefullscreen', label: 'Pantalla completa' }, { role: 'toggleDevTools', label: 'Herramientas de desarrollo' }] }
  ]));
}

function abrirVentana() {
  ventana = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, show: false, title: NOMBRE,
    icon: path.join(__dirname, 'icono.png'), backgroundColor: '#bcd4d3', autoHideMenuBar: true
  });
  ventana.loadURL(`http://localhost:${puerto}/control.html`);
  ventana.once('ready-to-show', () => { ventana.maximize(); ventana.show(); });
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (/\/__actualizar$/.test(url)) { buscarAMano(); return { action: 'deny' }; }
    shell.openExternal(url); return { action: 'deny' };
  });
  // al cerrar: avisar si se está transmitiendo
  ventana.on('close', e => {
    const est = servidor && servidor.estadoOBS && servidor.estadoOBS();
    if (est && (est.vivo || est.grabando)) {
      const r = dialog.showMessageBoxSync(ventana, { type: 'warning', buttons: ['Cerrar de todas formas', 'Cancelar'], defaultId: 1, cancelId: 1, title: NOMBRE,
        message: est.vivo ? 'Se está transmitiendo en vivo' : 'Se está grabando', detail: 'Si cierras MMMlive, la transmisión se corta.' });
      if (r !== 0) e.preventDefault();
    }
  });
  ventana.on('closed', () => { ventana = null; app.quit(); });
}

app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });
app.whenReady().then(async () => {
  try { await encenderServidor(); }
  catch (e) {
    dialog.showErrorBox(NOMBRE, e && e.code === 'EADDRINUSE' ? 'MMMlive ya está abierto, o el puerto 3300 está ocupado.' : String(e && e.message || e));
    return app.quit();
  }
  crearMenu();
  abrirVentana();
  prepararActualizador();
  arrancarMotor().catch(e => { console.log(e); ponerArranque('sin-internet'); });
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', cerrarOBS);
