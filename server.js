// =============================================================
//  MMMlive — Servidor local
//  - Sirve la pantalla de Control (PC y tableta por WiFi) y la página de gráficos
//    que OBS muestra encima de las cámaras (banners de nombre y cargo, logo mosca).
//  - Habla con OBS por obs.js.
//  Ejecutar sin el programa:  node server.js   →  http://localhost:3300
// =============================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { crearOBS } = require('./obs');

const PUERTO = +process.env.PUERTO || 3300;
const VERSION = require('./package.json').version;
const RAIZ = process.env.MMMLIVE_CARPETA || __dirname;
const PUBLICO = path.join(__dirname, 'public');
const DATOS = path.join(RAIZ, 'datos');
const LOGOS = path.join(DATOS, 'logos');
const MEDIOS = path.join(DATOS, 'medios');   // fotos y videos (intro, ofrendas, cortinillas)
const ARCH_AJUSTES = path.join(DATOS, 'ajustes.json');
const ARCH_GRAFICOS = path.join(DATOS, 'graficos.json');
for (const d of [DATOS, LOGOS, MEDIOS]) fs.mkdirSync(d, { recursive: true });

// ---------- datos guardados ----------
function leerJSON(arch, def) { try { return Object.assign(def, JSON.parse(fs.readFileSync(arch, 'utf8'))); } catch { return def; } }
function escribirJSON(arch, obj) { const tmp = arch + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 2)); fs.renameSync(tmp, arch); }

let ajustes = leerJSON(ARCH_AJUSTES, { obsUrl: 'ws://127.0.0.1:4455', obsClave: '', camaras: {}, medios: [], duracion: 1000 });
if (!Array.isArray(ajustes.medios)) ajustes.medios = [];
const guardarAjustes = cambios => { Object.assign(ajustes, cambios); escribirJSON(ARCH_AJUSTES, ajustes); };

// Gráficos que se ven encima de las cámaras
let graficos = leerJSON(ARCH_GRAFICOS, {
  banners: [
    { id: 'b1', nombre: 'Nombre del predicador', cargo: 'Pastor principal' },
    { id: 'b2', nombre: 'Culto Dominical', cargo: 'Bienvenidos' }
  ],
  bannerVisible: null,          // id del banner en pantalla
  estiloBanner: 'dorado',       // dorado | cristal | cinta
  bannerAuto: 0,                // segundos que se queda el banner (0 = hasta quitarlo)
  logo: { visible: false, archivo: '', esquina: 'arriba-derecha', opacidad: 85, tamano: 9 },
  // gráficos de cada escena: { "Púlpito": { permitidos: null | ['b1', 'logo'], activos: ['b1', 'logo'] } }
  // «activos» se ponen solos cuando esa escena sale al aire; null en permitidos = todos
  escenas: {}
});
if (!graficos.escenas || typeof graficos.escenas !== 'object') graficos.escenas = {};
const guardarGraficos = () => escribirJSON(ARCH_GRAFICOS, graficos);

// ---------- avisos en vivo (Server-Sent Events) ----------
const clientes = new Set();
function enviar(tipo, datos) {
  const msg = `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`;
  for (const r of clientes) { try { r.write(msg); } catch {} }
}
setInterval(() => { for (const r of clientes) { try { r.write(': latido\n\n'); } catch {} } }, 25000);

// ---------- varias plataformas a la vez ----------
const { crearReemisor } = require('./reemisor');
const PLATAFORMAS = {
  youtube: { nombre: 'YouTube', servidor: 'rtmp://a.rtmp.youtube.com/live2' },
  facebook: { nombre: 'Facebook', servidor: 'rtmps://live-api-s.facebook.com:443/rtmp/' },
  instagram: { nombre: 'Instagram', servidor: '' },   // Instagram da su propio servidor y clave en cada transmisión
  tiktok: { nombre: 'TikTok', servidor: '' },
  twitch: { nombre: 'Twitch', servidor: 'rtmp://live.twitch.tv/app' },
  kick: { nombre: 'Kick', servidor: '' },
  otro: { nombre: 'Otro', servidor: '' }
};
const servidorDe = d => (PLATAFORMAS[d.plataforma] || {}).servidor || d.servidor || '';
// lo que había antes (una sola plataforma) pasa a ser el primer destino
if (!Array.isArray(ajustes.destinos)) {
  const em = ajustes.emision || {};
  const servicio = em.servicio === 'otro' && /127\.0\.0\.1/.test(em.servidor || '') ? 'youtube' : (em.servicio || 'youtube');
  ajustes.destinos = em.clave && !/127\.0\.0\.1/.test(em.servidor || '') ? [{ id: 'd1', plataforma: PLATAFORMAS[servicio] ? servicio : 'otro', servidor: em.servidor || '', clave: em.clave, activo: true }] : [];
}
const destinosActivos = () => (ajustes.destinos || []).filter(d => d.activo && d.clave && servidorDe(d)).map(d => ({ ...d, servidor: servidorDe(d) }));
const reemisor = crearReemisor({ alCambio: () => enviar('todo', estadoCompleto()) });
// a dónde manda el motor: directo a la plataforma (si es una) o a MMMlive para repartir (si son varias)
function emisionEfectiva() {
  const act = destinosActivos();
  if (act.length >= 2) return { servicio: 'otro', servidor: reemisor.LOCAL.servidor, clave: reemisor.LOCAL.clave };
  if (act.length === 1) return { servicio: 'otro', servidor: act[0].servidor, clave: act[0].clave };
  return null;
}

// ---------- OBS ----------
let ultimoNivel = 0;
const urlGraficos = () => `http://127.0.0.1:${PUERTO}/grafico.html`;
let ultimoPrograma = null;
const obs = crearOBS({
  urlGraficos, leerAjustes: () => ajustes, guardarAjustes,
  alCambio: e => {
    // cuando cambia la escena al aire, se ponen sus banners y su logo
    if (e.conectado && e.programa && e.programa !== ultimoPrograma) {
      const primera = ultimoPrograma === null;
      ultimoPrograma = e.programa;
      // una escena que nunca se tocó se queda con lo que ya está en pantalla (y sus botoncitos lo muestran)
      if (!primera) { if (!aplicarEscena(e.programa)) anotarEnAire(); guardarGraficos(); enviar('graficos', graficos); }
    }
    enviar('obs', e);
  },
  // niveles de audio: como mucho 10 veces por segundo para no cargar la tableta
  alNiveles: n => {
    const ahora = Date.now();
    if (ahora - ultimoNivel < 100) return;
    ultimoNivel = ahora; enviar('niveles', n);
  },
  // un video con «volver a la cámara anterior» terminó estando al aire
  alTerminarMedio: fuente => {
    const m = ajustes.medios.find(x => x.fuente === fuente);
    if (m && m.volver && obs.estado.programa === m.escena) obs.volverAnterior().catch(() => {});
  }
});
const enviarMedios = () => enviar('medios', ajustes.medios);

function estadoCompleto() {
  const arr = module.exports.arranqueOBS ? module.exports.arranqueOBS() : {};
  const em = ajustes.emision || {};
  return { arranque: arr.estado || '', progreso: arr.progreso || 0, obs: obs.estado, graficos, medios: ajustes.medios,
    ajustes: { obsUrl: ajustes.obsUrl, hayClave: !!ajustes.obsClave, duracion: ajustes.duracion, obsAuto: ajustes.obsAuto !== false, motor: ajustes.motor || 'mmmlive',
      emision: { servicio: em.servicio || 'youtube', servidor: em.servidor || '', hayClave: !!em.clave }, audioApodos: ajustes.audioApodos || {}, musicas: (ajustes.musicas || []).map(m => m.nombre),
      destinos: (ajustes.destinos || []).map(d => ({ id: d.id, plataforma: d.plataforma, nombre: d.nombre || '', servidor: d.servidor || '', activo: !!d.activo, hayClave: !!d.clave })) },
    plataformas: PLATAFORMAS, reemision: reemisor.estado,
    red: red(), version: VERSION };
}
function red() {
  const ips = [];
  for (const lista of Object.values(os.networkInterfaces())) for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  return { ips, puerto: PUERTO };
}

// ---------- banners y logo de cada escena ----------
let quitarBanner = null;
function ponerBanner(id) {
  graficos.bannerVisible = id && graficos.banners.some(b => b.id === id) ? id : null;
  clearTimeout(quitarBanner);
  if (graficos.bannerVisible && graficos.bannerAuto > 0) {
    const vid = graficos.bannerVisible;
    quitarBanner = setTimeout(() => {
      if (graficos.bannerVisible !== vid) return;
      graficos.bannerVisible = null;
      const g = graficos.escenas[obs.estado.programa];
      if (g) g.activos = g.activos.filter(x => x !== vid);
      guardarGraficos(); enviar('graficos', graficos);
    }, graficos.bannerAuto * 1000);
  }
}
const datosEscena = n => graficos.escenas[n] || (graficos.escenas[n] = { permitidos: null, activos: [] });
// pone en pantalla lo que tiene marcado la escena (si nunca se marcó nada, no cambia nada)
function aplicarEscena(n) {
  const g = graficos.escenas[n]; if (!g) return false;
  const banner = g.activos.find(x => x !== 'logo' && graficos.banners.some(b => b.id === x)) || null;
  if (banner !== graficos.bannerVisible) ponerBanner(banner);
  graficos.logo.visible = g.activos.includes('logo') && !!graficos.logo.archivo;
  return true;
}
// lo que se prende o apaga con los botones generales también queda en la escena al aire
function anotarEnAire() {
  const n = obs.estado.programa; if (!n) return;
  const g = datosEscena(n);
  g.activos = (graficos.bannerVisible ? [graficos.bannerVisible] : []).concat(graficos.logo.visible ? ['logo'] : []);
}

// ---------- acciones del Control ----------
// cortinilla: la página de gráficos la reproduce encima de todo y avisa cuándo cortar (a la mitad)
let cortinilla = null;
function cortarCortinilla(token) {
  if (!cortinilla || cortinilla.token !== token) return;
  clearTimeout(cortinilla.reserva); cortinilla = null;
  obs.transicion('corte').catch(() => {});
}
const limpio = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
async function accion(a) {
  switch (a.tipo) {
    case 'previa': await obs.ponerPrevia(limpio(a.escena, 200)); return {};
    case 'transicion': return obs.transicion(a.transicion, a.duracion || ajustes.duracion);
    case 'duracion': guardarAjustes({ duracion: Math.max(100, Math.min(5000, +a.duracion || 1000)) }); return {};
    case 'vivo': {
      if (a.encender) {
        const act = destinosActivos();
        if (!act.length) throw new Error('Primero pon en Ajustes la clave de transmisión de al menos una plataforma.');
        const ef = emisionEfectiva(); guardarAjustes({ emision: ef });
        await obs.ponerEmision(ef);
        if (act.length >= 2) await reemisor.encender(act);
        await obs.vivo(true);
      } else {
        await obs.vivo(false);
        reemisor.apagar();
      }
      return {};
    }
    case 'grabar': await obs.grabar(!!a.encender); return {};
    case 'agregarCamara': return obs.agregarCamara(a.clase, limpio(a.nombre, 40));
    case 'elegirAparato': return obs.elegirAparato(limpio(a.fuente, 200), a.propiedad, limpio(a.valor, 500), a.resolucion === undefined ? undefined : limpio(a.resolucion, 12));
    case 'aparatos': return obs.aparatosDe(limpio(a.escena, 200));
    case 'reiniciarAparato': await obs.reiniciarAparato(limpio(a.fuente, 200)); return {};
    case 'quitarCamara': await obs.quitarCamara(limpio(a.escena, 200)); return {};
    case 'renombrarEscena': {
      const viejo = limpio(a.escena, 200), nuevo = limpio(a.nuevo, 60);
      if (!nuevo) throw new Error('Escribe un nombre.');
      await obs.renombrarEscena(viejo, nuevo);
      let cambio = false;
      ajustes.medios.forEach(m => { if (m.escena === viejo) { m.escena = nuevo; cambio = true; } });
      if (cambio) { guardarAjustes({ medios: ajustes.medios }); enviarMedios(); }
      if (graficos.escenas && graficos.escenas[viejo]) { graficos.escenas[nuevo] = graficos.escenas[viejo]; delete graficos.escenas[viejo]; guardarGraficos(); enviar('graficos', graficos); }
      return {};
    }
    case 'medioControl': {
      // a.fuente = nombre de una música de fondo; sin él, el video al aire.
      // En la música, play/pausa también la activan/silencian en el mezclador (como el botón del parlante)
      const acc = String(a.accion || ''), fuente = limpio(a.fuente, 200);
      const musica = fuente && (ajustes.musicas || []).some(m => m.nombre === fuente) ? fuente : '';
      if (fuente && !musica) throw new Error('Esa música ya no está.');
      if (musica && (acc === 'play' || acc === 'reiniciar')) await obs.mudoAudio(musica, false);
      await obs.controlMedio(acc, +a.valor || 0, musica);
      if (musica && (acc === 'pausa' || acc === 'detener')) await obs.mudoAudio(musica, true);
      return {};
    }
    case 'quitarEscena': {   // cámara, foto, video o escena suelta
      const nombre = limpio(a.escena, 200);
      const m = ajustes.medios.find(x => x.escena === nombre);
      if (m) {
        if (nombre === obs.estado.programa) throw new Error('Esa escena está al aire. Primero saca otra al aire y después quítala.');
        await obs.quitarMedio(m.escena, m.fuente).catch(() => {});
        try { fs.unlinkSync(path.join(MEDIOS, m.archivo)); } catch {}
        guardarAjustes({ medios: ajustes.medios.filter(x => x.id !== m.id) }); enviarMedios();
      } else await obs.quitarEscena(nombre);
      if (graficos.escenas && graficos.escenas[nombre]) { delete graficos.escenas[nombre]; guardarGraficos(); enviar('graficos', graficos); }
      return {};
    }
    case 'audioVolumen': await obs.volumenAudio(limpio(a.nombre, 200), +a.db); return {};
    case 'audioVer': await obs.verAudio(limpio(a.nombre, 200), !!a.ver); return {};
    case 'audioMudo': {
      const nombre = limpio(a.nombre, 200);
      await obs.mudoAudio(nombre, !!a.mudo);
      // la música de fondo se pausa al silenciarla y sigue donde quedó al activarla
      if ((ajustes.musicas || []).some(m => m.nombre === nombre)) await obs.accionFuente(nombre, a.mudo ? 'PAUSE' : 'PLAY').catch(() => {});
      return {};
    }
    case 'audioApodo': {   // nombre que el usuario le pone a un canal (solo en MMMlive; el canal de OBS no cambia)
      const nombre = limpio(a.nombre, 200), apodo = limpio(a.apodo, 40), ap = { ...(ajustes.audioApodos || {}) };
      if (apodo && apodo !== nombre) ap[nombre] = apodo; else delete ap[nombre];
      guardarAjustes({ audioApodos: ap }); enviar('todo', estadoCompleto()); return {};
    }
    case 'agregarAudio': return obs.agregarAudio(limpio(a.nombre, 40));
    case 'quitarAudio': {
      const nombre = limpio(a.nombre, 200);
      await obs.quitarAudio(nombre);
      const m = (ajustes.musicas || []).find(x => x.nombre === nombre);
      if (m) { try { fs.unlinkSync(path.join(MEDIOS, m.archivo)); } catch {} guardarAjustes({ musicas: ajustes.musicas.filter(x => x !== m) }); enviar('todo', estadoCompleto()); }
      return {};
    }
    case 'obsAuto': guardarAjustes({ obsAuto: !!a.valor }); return {};
    case 'motor': {
      const m = ['mmmlive', 'obs', 'mano'].includes(a.motor) ? a.motor : 'mmmlive';
      guardarAjustes({ motor: m === 'obs' ? 'obs' : 'mmmlive', obsAuto: m !== 'mano' }); return {};
    }
    case 'destinoCambio': {   // desde la ventana principal: prender/apagar una plataforma o cambiarle el nombre
      const d = (ajustes.destinos || []).find(x => x.id === a.id); if (!d) throw new Error('Esa plataforma ya no existe.');
      if ('activo' in a) {
        if (obs.estado.vivo) throw new Error('Para prender o apagar una plataforma, primero apaga la transmisión.');
        d.activo = !!a.activo;
      }
      if ('nombre' in a) d.nombre = limpio(a.nombre, 40);
      const ef = emisionEfectiva();
      guardarAjustes({ destinos: ajustes.destinos, emision: ef || {} });
      if (ef && obs.estado.conectado) await obs.ponerEmision(ef).catch(() => {});
      if (destinosActivos().length >= 2 && !reemisor.hayFfmpeg()) reemisor.descargar().catch(() => {});
      enviar('todo', estadoCompleto()); return {};
    }
    case 'destinos': {   // las plataformas a las que se transmite (pueden ser varias a la vez)
      if (obs.estado.vivo) throw new Error('Apaga la transmisión antes de cambiar las plataformas.');
      const antes = Object.fromEntries((ajustes.destinos || []).map(d => [d.id, d]));
      const lista = (Array.isArray(a.destinos) ? a.destinos : []).slice(0, 8).map((d, i) => {
        const id = limpio(d.id, 20) || ('d' + Date.now().toString(36) + i);
        const plataforma = PLATAFORMAS[d.plataforma] ? d.plataforma : 'otro';
        const clave = d.clave ? limpio(d.clave, 300) : ((antes[id] || {}).clave || '');
        return { id, plataforma, nombre: limpio(d.nombre == null ? ((antes[id] || {}).nombre || '') : d.nombre, 40), servidor: PLATAFORMAS[plataforma].servidor ? '' : limpio(d.servidor, 300), clave, activo: d.activo !== false };
      });
      const ef = (() => { ajustes.destinos = lista; return emisionEfectiva(); })();
      guardarAjustes({ destinos: lista, emision: ef || {} });
      if (ef && obs.estado.conectado) await obs.ponerEmision(ef).catch(() => {});
      if (destinosActivos().length >= 2 && !reemisor.hayFfmpeg()) reemisor.descargar().catch(() => {});
      enviar('todo', estadoCompleto()); return {};
    }
    case 'emision': {
      const servicio = ['youtube', 'facebook', 'otro'].includes(a.servicio) ? a.servicio : 'youtube';
      const antes = ajustes.emision || {};
      const em = { servicio, servidor: servicio === 'otro' ? limpio(a.servidor, 300) : '', clave: a.clave == null || a.clave === '' ? (antes.clave || '') : limpio(a.clave, 300) };
      guardarAjustes({ emision: em });
      if (obs.estado.conectado) await obs.ponerEmision(em);
      enviar('todo', estadoCompleto()); return {};
    }
    case 'conexion':
      guardarAjustes({ obsUrl: limpio(a.url, 200) || 'ws://127.0.0.1:4455', obsClave: a.clave == null ? ajustes.obsClave : limpio(a.clave, 200) });
      obs.reconectar(); return {};
    // ---- fotos y videos ----
    case 'medioAjustar': {
      const m = ajustes.medios.find(x => x.id === a.id); if (!m) throw new Error('No existe.');
      if ('bucle' in a) { m.bucle = !!a.bucle; await obs.bucleMedio(m.fuente, m.bucle).catch(() => {}); }
      if ('volver' in a) m.volver = !!a.volver;
      if ('cortinilla' in a) { ajustes.medios.forEach(x => { x.cortinilla = false; }); m.cortinilla = !!a.cortinilla; }
      guardarAjustes({ medios: ajustes.medios }); enviarMedios(); return {};
    }
    case 'medioBorrar': {
      const m = ajustes.medios.find(x => x.id === a.id); if (!m) return {};
      await obs.quitarMedio(m.escena, m.fuente).catch(() => {});
      try { fs.unlinkSync(path.join(MEDIOS, m.archivo)); } catch {}
      guardarAjustes({ medios: ajustes.medios.filter(x => x.id !== a.id) }); enviarMedios(); return {};
    }
    case 'cortinilla': {
      const m = ajustes.medios.find(x => x.cortinilla);
      if (!m) throw new Error('Primero marca una foto o un video como cortinilla (botón ⋯ en Fotos y videos).');
      if (!obs.estado.conectado) throw new Error('OBS no está conectado.');
      if (!obs.estado.previa || obs.estado.previa === obs.estado.programa) throw new Error('Primero prepara en Próxima lo que quieres poner al aire.');
      if (cortinilla) return {};
      const token = crypto.randomBytes(6).toString('hex');
      cortinilla = { token, reserva: setTimeout(() => cortarCortinilla(token), m.tipo === 'video' ? 7000 : 1000) };
      enviar('cortinilla', { token, archivo: m.archivo, tipo: m.tipo });
      return {};
    }
    case 'cortinillaCorte': cortarCortinilla(String(a.token || '')); return {};
    // ---- banners ----
    case 'bannerMostrar':
      ponerBanner(graficos.bannerVisible === a.id ? null : a.id);
      anotarEnAire();
      break;
    // botoncitos de cada escena: prender o apagar un banner (o el logo) en esa escena
    case 'escenaGrafico': {
      const n = limpio(a.escena, 200), id = String(a.grafico || '');
      if (!n) throw new Error('Falta la escena.');
      if (id === 'logo' && !graficos.logo.archivo) throw new Error('Primero sube el logo (Logo mosca → Subir imagen o video).');
      if (id !== 'logo' && !graficos.banners.some(b => b.id === id)) throw new Error('Ese banner ya no existe.');
      const g = datosEscena(n);
      if (g.activos.includes(id)) g.activos = g.activos.filter(x => x !== id);
      else g.activos = (id === 'logo' ? g.activos : g.activos.filter(x => x === 'logo')).concat(id);   // un banner a la vez
      if (n === obs.estado.programa) aplicarEscena(n);
      break;
    }
    case 'escenaPermitidos': {
      const n = limpio(a.escena, 200); if (!n) throw new Error('Falta la escena.');
      const g = datosEscena(n);
      g.permitidos = Array.isArray(a.permitidos) ? a.permitidos.map(String).filter(x => x === 'logo' || graficos.banners.some(b => b.id === x)) : null;
      if (g.permitidos) g.activos = g.activos.filter(x => g.permitidos.includes(x));
      if (n === obs.estado.programa) aplicarEscena(n);
      break;
    }
    case 'bannerEstilo':
      if (['dorado', 'cristal', 'cinta'].includes(a.estilo)) graficos.estiloBanner = a.estilo;
      if ('auto' in a) graficos.bannerAuto = [0, 8, 15, 30].includes(+a.auto) ? +a.auto : 0;
      break;
    case 'bannerGuardar': {
      const datos = { nombre: limpio(a.nombre, 80), cargo: limpio(a.cargo, 80) };
      if (!datos.nombre) throw new Error('Escribe el nombre del banner.');
      const b = graficos.banners.find(x => x.id === a.id);
      if (b) Object.assign(b, datos); else graficos.banners.push(Object.assign({ id: 'b' + crypto.randomBytes(4).toString('hex') }, datos));
      break;
    }
    case 'bannerBorrar':
      graficos.banners = graficos.banners.filter(b => b.id !== a.id);
      if (graficos.bannerVisible === a.id) ponerBanner(null);
      for (const g of Object.values(graficos.escenas)) {
        g.activos = g.activos.filter(x => x !== a.id);
        if (g.permitidos) g.permitidos = g.permitidos.filter(x => x !== a.id);
      }
      break;
    // ---- logo mosca ----
    case 'logo': {
      const l = graficos.logo;
      if ('visible' in a) { l.visible = !!a.visible; anotarEnAire(); }
      if (['arriba-izquierda', 'arriba-derecha', 'abajo-izquierda', 'abajo-derecha'].includes(a.esquina)) l.esquina = a.esquina;
      if ('opacidad' in a) l.opacidad = Math.max(10, Math.min(100, +a.opacidad || 85));
      if ('tamano' in a) l.tamano = Math.max(3, Math.min(30, +a.tamano || 9));
      if ('archivo' in a) { const f = path.basename(String(a.archivo)); if (!f || fs.existsSync(path.join(LOGOS, f))) l.archivo = f; }
      break;
    }
    default: throw new Error('Acción desconocida.');
  }
  guardarGraficos();
  enviar('graficos', graficos);
  return {};
}

// ---------- archivos ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const LOGO_OK = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.mp4', '.webm', '.mov'];

function servirArchivo(res, arch, req) {
  fs.stat(arch, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('No encontrado'); }
    const tipo = TIPOS[path.extname(arch).toLowerCase()] || 'application/octet-stream';
    const rango = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    if (rango && tipo.startsWith('video/')) {
      const ini = rango[1] ? +rango[1] : 0, fin = rango[2] ? Math.min(+rango[2], st.size - 1) : st.size - 1;
      res.writeHead(206, { 'Content-Type': tipo, 'Content-Range': `bytes ${ini}-${fin}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': fin - ini + 1 });
      return fs.createReadStream(arch, { start: ini, end: fin }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(arch).pipe(res);
  });
}
function leerCuerpo(req, max) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { mal(new Error('El archivo es muy grande.')); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', mal);
  });
}
// guarda un archivo subido directo al disco (los videos pueden ser grandes)
function guardarSubida(req, destino, max) {
  return new Promise((ok, mal) => {
    let n = 0;
    const f = fs.createWriteStream(destino);
    req.on('data', c => { n += c.length; if (n > max) { req.destroy(); f.destroy(); mal(new Error('El archivo es muy grande.')); } });
    req.on('error', mal); f.on('error', mal);
    f.on('finish', () => ok(n));
    req.pipe(f);
  });
}
const json = (res, cod, obj) => { res.writeHead(cod, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };

// ---------- servidor ----------
const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ruta = decodeURIComponent(url.pathname);
  try {
    if (ruta === '/' || ruta === '/control') { res.writeHead(302, { Location: '/control.html' }); return res.end(); }
    if (ruta === '/api/estado') return json(res, 200, estadoCompleto());
    if (ruta === '/api/eventos') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: todo\ndata: ${JSON.stringify(estadoCompleto())}\n\n`);
      clientes.add(res); req.on('close', () => clientes.delete(res));
      return;
    }
    if (ruta === '/api/accion' && req.method === 'POST') {
      let a; try { a = JSON.parse((await leerCuerpo(req, 64 * 1024)).toString('utf8')); } catch { return json(res, 400, { error: 'Pedido no válido.' }); }
      try { return json(res, 200, Object.assign({ ok: true }, await accion(a || {}))); }
      catch (e) { return json(res, 400, { error: e.message || String(e) }); }
    }
    if (ruta === '/api/logo' && req.method === 'POST') {
      const nombre = path.basename(String(req.headers['x-nombre'] || 'logo.png'));
      const ext = path.extname(nombre).toLowerCase();
      if (!LOGO_OK.includes(ext)) return json(res, 400, { error: 'Usa una imagen (PNG, JPG, WebP, GIF, SVG) o un video (MP4, WebM, MOV).' });
      const cuerpo = await leerCuerpo(req, 200 * 1024 * 1024);
      const archivo = Date.now().toString(36) + '-' + nombre.replace(/[^\w.\-]+/g, '_').slice(-60);
      fs.writeFileSync(path.join(LOGOS, archivo), cuerpo);
      graficos.logo.archivo = archivo; graficos.logo.visible = true; anotarEnAire();
      guardarGraficos(); enviar('graficos', graficos);
      return json(res, 200, { ok: true, archivo });
    }
    if (ruta === '/api/medio' && req.method === 'POST') {
      const original = decodeURIComponent(String(req.headers['x-nombre'] || 'archivo'));
      const ext = path.extname(original).toLowerCase();
      const tipo = ['.mp4', '.webm', '.mov', '.mkv'].includes(ext) ? 'video' : ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext) ? 'imagen' : null;
      if (!tipo) return json(res, 400, { error: 'Usa una foto (PNG, JPG, WebP, GIF) o un video (MP4, WebM, MOV, MKV).' });
      if (!obs.estado.conectado) return json(res, 400, { error: 'OBS no está conectado.' });
      const archivo = Date.now().toString(36) + '-' + path.basename(original).replace(/[^\w.\-]+/g, '_').slice(-60);
      const destino = path.join(MEDIOS, archivo);
      try { await guardarSubida(req, destino, 4 * 1024 * 1024 * 1024); }
      catch (e) { try { fs.unlinkSync(destino); } catch {} return json(res, 400, { error: e.message }); }
      const nombre = limpio(path.basename(original, ext).replace(/[_-]+/g, ' '), 40) || (tipo === 'video' ? 'Video' : 'Foto');
      try {
        const { escena, fuente } = await obs.agregarMedio({ nombre, ruta: destino, tipo, bucle: false });
        const m = { id: 'm' + crypto.randomBytes(4).toString('hex'), nombre: escena, archivo, tipo, escena, fuente, bucle: false, volver: false, cortinilla: false };
        guardarAjustes({ medios: ajustes.medios.concat(m) }); enviarMedios();
        return json(res, 200, { ok: true, medio: m });
      } catch (e) { try { fs.unlinkSync(destino); } catch {} return json(res, 400, { error: e.message || String(e) }); }
    }
    if (ruta === '/api/musica' && req.method === 'POST') {   // música o audio de fondo
      const original = decodeURIComponent(String(req.headers['x-nombre'] || 'musica'));
      const ext = path.extname(original).toLowerCase();
      if (!['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.wma', '.opus'].includes(ext)) return json(res, 400, { error: 'Usa un archivo de audio (MP3, WAV, M4A, AAC, OGG, FLAC).' });
      if (!obs.estado.conectado) return json(res, 400, { error: 'El motor de video no está listo.' });
      const archivo = Date.now().toString(36) + '-' + path.basename(original).replace(/[^\w.\-]+/g, '_').slice(-60);
      const destino = path.join(MEDIOS, archivo);
      try { await guardarSubida(req, destino, 1024 * 1024 * 1024); }
      catch (e) { try { fs.unlinkSync(destino); } catch {} return json(res, 400, { error: e.message }); }
      try {
        const nombre = await obs.agregarMusica({ nombre: limpio(path.basename(original, ext).replace(/[_-]+/g, ' '), 40) || 'Música', ruta: destino });
        guardarAjustes({ musicas: (ajustes.musicas || []).concat({ nombre, archivo }) });
        enviar('todo', estadoCompleto());
        return json(res, 200, { ok: true, nombre });
      } catch (e) { try { fs.unlinkSync(destino); } catch {} return json(res, 400, { error: e.message || String(e) }); }
    }
    if (ruta.startsWith('/medios/')) return servirArchivo(res, path.join(MEDIOS, path.basename(ruta)), req);
    if (ruta === '/api/logos') return json(res, 200, { logos: fs.readdirSync(LOGOS).filter(f => LOGO_OK.includes(path.extname(f).toLowerCase())) });
    if (ruta.startsWith('/logos/')) return servirArchivo(res, path.join(LOGOS, path.basename(ruta)), req);
    if (ruta === '/api/captura') {
      try {
        const img = await obs.captura(url.searchParams.get('e') || '', url.searchParams.get('w'));
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); return res.end(img);
      } catch { res.writeHead(204); return res.end(); }
    }
    // archivos de la carpeta public (sin salir de ella)
    const arch = path.normalize(path.join(PUBLICO, ruta));
    if (!arch.startsWith(PUBLICO + path.sep)) { res.writeHead(403); return res.end(); }
    return servirArchivo(res, arch, req);
  } catch (e) {
    json(res, 500, { error: e.message || String(e) });
  }
});

servidor.on('error', e => {
  console.log(e.code === 'EADDRINUSE' ? `\n   ⚠ El puerto ${PUERTO} ya está en uso: ¿MMMlive ya está abierto?\n` : e.message);
  if (module.exports.alError) module.exports.alError(e);
});
servidor.listen(PUERTO, '0.0.0.0', () => {
  console.log(`\n   MMMlive listo:  http://localhost:${PUERTO}`);
  for (const ip of red().ips) console.log(`   Tableta (WiFi): http://${ip}:${PUERTO}`);
  console.log('');
  if (module.exports.alListo) module.exports.alListo();
});

module.exports = {
  PUERTO, alListo: null, alError: null, estadoOBS: () => obs.estado, arranqueOBS: null,
  // el programa avisa cómo va el motor de video (descargando, abriendo…)
  avisarArranque: () => enviar('todo', estadoCompleto()),
  // el programa abrió el motor: conectarse a él
  usarMotor: (url, clave) => { guardarAjustes({ obsUrl: url, obsClave: clave, obsClaveAuto: clave }); obs.reconectar(); enviar('todo', estadoCompleto()); }
};
