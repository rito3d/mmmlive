// =============================================================
//  MMMlive — Programa de Windows (.exe)
//  Enciende el servidor dentro del programa y abre el Control en su ventana.
//  Los datos (cámaras, banners, logos) quedan en:  Documentos\MMMlive
//  Necesita OBS abierto (Herramientas → Ajustes del servidor WebSocket → activado).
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
//  OBS automático: MMMlive abre OBS escondido (en la bandeja, junto al reloj)
//  con el control remoto (WebSocket) ya configurado, y lo cierra al salir.
// =============================================================
const ARCH_AJUSTES = path.join(CARPETA, 'datos', 'ajustes.json');
let obsProceso = null;           // OBS abierto por MMMlive
let estadoArranque = '';         // para explicar en el Control por qué no conecta
function leerAjustes() { try { return JSON.parse(fs.readFileSync(ARCH_AJUSTES, 'utf8')); } catch { return {}; } }
function guardarAjustes(cambios) {
  fs.mkdirSync(path.dirname(ARCH_AJUSTES), { recursive: true });
  fs.writeFileSync(ARCH_AJUSTES, JSON.stringify(Object.assign(leerAjustes(), cambios), null, 2));
}
function buscarOBS() {
  const a = leerAjustes();
  const lugares = [a.obsRuta,
    process.env.ProgramW6432 && path.join(process.env.ProgramW6432, 'obs-studio', 'bin', '64bit', 'obs64.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'obs-studio', 'bin', '64bit', 'obs64.exe'),
    'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe',
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam', 'steamapps', 'common', 'OBS Studio', 'bin', '64bit', 'obs64.exe')];
  return lugares.find(x => x && fs.existsSync(x)) || null;
}
function obsYaAbierto() {
  return new Promise(ok => execFile('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH'], { windowsHide: true }, (e, out) => ok(!e && /obs64\.exe/i.test(String(out)))));
}
// deja activado el servidor WebSocket de OBS con la contraseña de MMMlive (OBS cerrado)
function configurarWebSocket(clave) {
  const base = path.join(app.getPath('appData'), 'obs-studio');
  const arch = path.join(base, 'plugin_config', 'obs-websocket', 'config.json');
  let c = {}; try { c = JSON.parse(fs.readFileSync(arch, 'utf8')); } catch {}
  Object.assign(c, { server_enabled: true, server_port: 4455, auth_required: true, server_password: clave, alerts_enabled: false, first_load: false });
  try { fs.mkdirSync(path.dirname(arch), { recursive: true }); fs.writeFileSync(arch, JSON.stringify(c, null, 2)); } catch {}
  // OBS vuelve a copiar los ajustes viejos de global.ini / user.ini al abrir (migración):
  // si ahí dice «apagado», se apaga otra vez. Se dejan iguales en los dos lugares.
  for (const ini of ['global.ini', 'user.ini']) {
    const f = path.join(base, ini);
    let t; try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const valores = { ServerEnabled: 'true', ServerPort: '4455', AuthRequired: 'true', ServerPassword: clave, AlertsEnabled: 'false', FirstLoad: 'false' };
    const bom = t.charCodeAt(0) === 0xfeff ? '\ufeff' : '';
    const lineas = t.replace(/^\ufeff/, '').split(/\r?\n/);
    const ini0 = lineas.findIndex(l => l.trim() === '[OBSWebSocket]');
    if (ini0 < 0) continue;                         // sin sección vieja: no hay nada que migrar
    let fin = lineas.findIndex((l, i) => i > ini0 && /^\[.*\]$/.test(l.trim())); if (fin < 0) fin = lineas.length;
    const seccion = lineas.slice(ini0 + 1, fin).filter(l => !Object.keys(valores).some(k => l.startsWith(k + '=')));
    const nueva = ['[OBSWebSocket]', ...Object.entries(valores).map(([k, v]) => `${k}=${v}`), ...seccion.filter(l => l.trim())];
    lineas.splice(ini0, fin - ini0, ...nueva, '');
    try { fs.writeFileSync(f, bom + lineas.join('\r\n')); } catch {}
  }
}
async function abrirOBS() {
  if (process.platform !== 'win32') return;
  const a = leerAjustes();
  if (a.obsAuto === false) return;                 // el usuario prefiere abrir OBS a mano
  if (await obsYaAbierto()) { estadoArranque = 'ya-abierto'; return; }   // ya estaba abierto: se usa tal cual
  const exe = buscarOBS();
  if (!exe) {
    estadoArranque = 'sin-obs';
    dialog.showMessageBox({ type: 'warning', title: NOMBRE, message: 'No se encontró OBS en esta PC',
      detail: 'MMMlive usa OBS por dentro. Instálalo desde obsproject.com y vuelve a abrir MMMlive.' });
    return;
  }
  const clave = a.obsClaveAuto || crypto.randomBytes(12).toString('base64url');
  guardarAjustes({ obsAuto: true, obsClaveAuto: clave, obsClave: clave, obsUrl: 'ws://127.0.0.1:4455' });
  configurarWebSocket(clave);
  estadoArranque = 'abierto-por-mmmlive';
  obsProceso = spawn(exe, ['--minimize-to-tray', '--disable-shutdown-check', '--disable-updater',
    '--websocket_port', '4455', '--websocket_password', clave], { cwd: path.dirname(exe), detached: false, stdio: 'ignore' });
  obsProceso.on('exit', () => { obsProceso = null; });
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
    s.arranqueOBS = () => estadoArranque;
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
        message: est.vivo ? 'Se está transmitiendo en vivo' : 'Se está grabando', detail: 'Si cierras MMMlive, OBS también se cierra y se corta.' });
      if (r !== 0) e.preventDefault();
    }
  });
  ventana.on('closed', () => { ventana = null; app.quit(); });
}

app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });
app.whenReady().then(async () => {
  await abrirOBS().catch(() => {});
  try { await encenderServidor(); }
  catch (e) {
    dialog.showErrorBox(NOMBRE, e && e.code === 'EADDRINUSE' ? 'MMMlive ya está abierto, o el puerto 3300 está ocupado.' : String(e && e.message || e));
    return app.quit();
  }
  crearMenu();
  abrirVentana();
  prepararActualizador();
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', cerrarOBS);
