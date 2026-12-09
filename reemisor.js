// Reemisor: transmitir a varias plataformas a la vez (YouTube, Facebook, Instagram…).
// El motor de video manda UNA sola señal a este equipo (rtmp://127.0.0.1:19350/mmm/envio) y FFmpeg la copia,
// sin volver a codificar (casi no usa el procesador), a cada plataforma. Si una falla, las demás siguen.
// FFmpeg se descarga una sola vez (~29 MB) la primera vez que se usan dos plataformas o más.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');

const PUERTO = 19350;
const LOCAL = { servidor: `rtmp://127.0.0.1:${PUERTO}/mmm`, clave: 'envio' };
const FFMPEG_URL = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-win32-x64.gz';
const FFMPEG_SHA256 = 'e9fd5e711debab9d680955fc1e38a2c1160fd280b144476cc3f62bc43ef49db1';   // del ffmpeg.exe ya descomprimido

function crearReemisor({ alCambio }) {
  const base = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'MMMlive', 'motor', 'ffmpeg') : path.join(require('os').tmpdir(), 'mmmlive-ffmpeg');
  const exe = process.env.MMMLIVE_FFMPEG || path.join(base, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const estado = { descarga: null, activo: false, destinos: {} };   // destinos: id → 'conectando' | 'ok' | 'error'
  let proceso = null, quiere = null, bajando = null;
  const avisar = () => { try { alCambio(estado); } catch {} };

  const hayFfmpeg = () => fs.existsSync(exe);
  // descarga FFmpeg (una vez) y comprueba que llegó entero
  function descargar() {
    if (hayFfmpeg()) return Promise.resolve();
    if (bajando) return bajando;
    bajando = (async () => {
      fs.mkdirSync(base, { recursive: true });
      estado.descarga = 0; avisar();
      const r = await fetch(FFMPEG_URL);
      if (!r.ok || !r.body) throw new Error('No se pudo descargar lo necesario para transmitir a varias plataformas (' + r.status + ').');
      const total = +r.headers.get('content-length') || 28900000;
      const tmp = exe + '.tmp', hash = crypto.createHash('sha256');
      const gunzip = zlib.createGunzip(), salida = fs.createWriteStream(tmp);
      gunzip.on('data', t => hash.update(t));
      const fin = new Promise((ok, mal) => { salida.on('finish', ok); salida.on('error', mal); gunzip.on('error', mal); });
      gunzip.pipe(salida);
      let n = 0;
      for await (const trozo of r.body) {
        n += trozo.length;
        if (!gunzip.write(trozo)) await new Promise(ok => gunzip.once('drain', ok));
        const p = Math.min(99, Math.floor(n / total * 100));
        if (p !== estado.descarga) { estado.descarga = p; avisar(); }
      }
      gunzip.end(); await fin;
      if (hash.digest('hex') !== FFMPEG_SHA256) { try { fs.unlinkSync(tmp); } catch {} throw new Error('La descarga llegó dañada. Inténtalo otra vez.'); }
      fs.renameSync(tmp, exe);
      if (process.platform !== 'win32') fs.chmodSync(exe, 0o755);
    })().finally(() => { bajando = null; estado.descarga = null; avisar(); });
    return bajando;
  }

  // en la lista de FFmpeg los caracteres | [ ] tienen significado: se escapan
  const esc = u => u.replace(/[\\|\[\]]/g, m => '\\' + m);
  const destinoUrl = d => d.servidor.replace(/\/+$/, '') + '/' + d.clave;

  function lanzar() {
    if (!quiere || !quiere.length) return;
    const lista = quiere.map(d => `[f=flv:onfail=ignore:flvflags=no_duration_filesize]${esc(destinoUrl(d))}`).join('|');
    const args = ['-hide_banner', '-loglevel', 'warning', '-listen', '1', '-i', `${LOCAL.servidor}/${LOCAL.clave}`,
      '-map', '0', '-c', 'copy', '-f', 'tee', lista];
    quiere.forEach(d => { estado.destinos[d.id] = 'conectando'; });
    estado.activo = true; avisar();
    const p = spawn(exe, args, { windowsHide: true });
    proceso = p;
    let llego = false;
    p.stderr.on('data', b => {
      const t = String(b);
      // cada destino que falla aparece en el registro con su dirección
      quiere && quiere.forEach(d => {
        let host = ''; try { host = new URL(d.servidor).host; } catch {}
        if (host && t.includes(host) && /error|failed|refused|denied|timed out|Broken/i.test(t)) estado.destinos[d.id] = 'error';
      });
      avisar();
    });
    // cuando empieza a llegar la señal, los destinos que no fallaron se marcan como «enviando»
    const vigilar = setInterval(() => {
      if (proceso !== p) return clearInterval(vigilar);
      if (!llego) { llego = true; }
      quiere && quiere.forEach(d => { if (estado.destinos[d.id] === 'conectando') estado.destinos[d.id] = 'ok'; });
      avisar();
    }, 6000);
    p.on('exit', () => {
      clearInterval(vigilar);
      if (proceso === p) proceso = null;
      // si se cortó mientras se transmite, vuelve a escuchar (el motor de video se reconecta solo)
      if (quiere) setTimeout(() => { if (quiere && !proceso) lanzar(); }, 1500);
      else { estado.activo = false; estado.destinos = {}; avisar(); }
    });
    p.on('error', () => { estado.activo = false; avisar(); });
  }

  async function encender(destinos) {
    await descargar();
    quiere = destinos.slice();
    if (proceso) { const p = proceso; proceso = null; p.kill(); }
    lanzar();
    await new Promise(ok => setTimeout(ok, 900));   // que FFmpeg ya esté escuchando antes de que el motor mande la señal
  }
  function apagar() {
    quiere = null;
    if (proceso) { const p = proceso; setTimeout(() => { try { p.kill(); } catch {} }, 1500); }
    else { estado.activo = false; estado.destinos = {}; avisar(); }
  }
  return { estado, LOCAL, encender, apagar, descargar, hayFfmpeg };
}

module.exports = { crearReemisor };
