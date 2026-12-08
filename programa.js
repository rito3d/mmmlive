// =============================================================
//  MMMlive — Programa de Windows (.exe)
//  Enciende el servidor dentro del programa y abre el Control en su ventana.
//  Los datos (cámaras, banners, logos) quedan en:  Documentos\MMMlive
//  Necesita OBS abierto (Herramientas → Ajustes del servidor WebSocket → activado).
// =============================================================
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const path = require('path');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const NOMBRE = 'MMMlive';
const CARPETA = path.join(app.getPath('documents'), 'MMMlive');
let ventana = null, puerto = 3300;

function encenderServidor() {
  return new Promise((ok, mal) => {
    process.env.MMMLIVE_CARPETA = CARPETA;
    const s = require('./server.js');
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

function crearMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'MMMlive', submenu: [
      { label: 'Abrir el Control en el navegador', click: () => shell.openExternal(`http://localhost:${puerto}/control.html`) },
      { label: 'Abrir la carpeta de datos', click: () => shell.openPath(CARPETA) },
      { label: 'Buscar actualizaciones', click: () => {
        if (!actualizador) return dialog.showMessageBox(ventana, { type: 'info', title: NOMBRE, message: 'Las actualizaciones funcionan en el programa instalado.' });
        buscandoAMano = true; actualizador.checkForUpdates().catch(() => {});
      } },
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
  ventana.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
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
});
app.on('window-all-closed', () => app.quit());
