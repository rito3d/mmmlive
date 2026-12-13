// =============================================================
//  MMMlive — Conexión con OBS (obs-websocket 5, viene dentro de OBS 28 o más nuevo)
//  MMMlive no transmite por sí mismo: le da órdenes a OBS, que hace el trabajo pesado.
//  - Usa el "modo estudio" de OBS: Próxima = vista previa, Al aire = programa.
//  - Cada cámara es una escena de OBS. Las escenas que crea MMMlive llevan encima
//    la fuente de gráficos (banners, logo mosca), que es una página de este programa.
// =============================================================
const { OBSWebSocket, EventSubscription } = require('obs-websocket-js/json');

const GRAFICOS = 'MMMlive · Gráficos';            // fuente de navegador con banners y logo
const AYUDANTE = 'MMMlive · No borrar';            // escena donde vive la fuente de gráficos
// transiciones de MMMlive → tipo de transición de OBS (el nombre cambia según el idioma de OBS)
const TIPOS_TRANSICION = {
  corte: ['cut_transition'],
  fundido: ['fade_transition'],
  barrido: ['wipe_transition', 'slide_transition', 'swipe_transition'],
  pagina: ['swipe_transition', 'slide_transition']
};
// tipos de fuente de OBS para cada clase de cámara
const TIPOS_CAMARA = {
  celular: { kind: 'ffmpeg_source' },
  hdmi: { kind: 'dshow_input', lista: 'video_device_id' },
  usb: { kind: 'dshow_input', lista: 'video_device_id' },   // webcam o cámara con capturadora USB
  ndi: { kind: 'ndi_source', lista: 'ndi_source_name' }
};

function crearOBS({ urlGraficos, alCambio, leerAjustes, guardarAjustes, alTerminarMedio, alNiveles }) {
  const obs = new OBSWebSocket();
  const estado = {
    conectado: false, error: '', escenas: [], programa: '', previa: '',
    transiciones: [], audios: [], vivo: false, grabando: false, tiempo: '', tiempoGrab: '', lienzo: { ancho: 1920, alto: 1080 },
    musicas: [],  // música de fondo: [{ nombre, estado, pos, dur }] para sus botones play/pausa
    medio: null   // video al aire: { estado: 'play'|'pausa'|'parado'|'fin', pos, dur } en milisegundos
  };
  let reintento = null, refrescando = null, leyendoAudio = null, anteriorPrograma = '';
  const avisar = () => { try { alCambio(estado); } catch {} };

  // ---------- conexión (se reintenta sola cada 3 s si OBS está cerrado) ----------
  async function conectar() {
    clearTimeout(reintento);
    const { obsUrl, obsClave } = leerAjustes();
    try {
      await obs.connect(obsUrl || 'ws://127.0.0.1:4455', obsClave || undefined,
        { eventSubscriptions: EventSubscription.All | EventSubscription.InputVolumeMeters });
      estado.conectado = true; estado.error = '';
      await preparar();
      await asegurarGraficos().catch(() => {});
      const em = leerAjustes().emision;
      if (em && em.clave) await ponerEmision(em).catch(() => {});
      await refrescar();
      await leerAudio().catch(() => {});
    } catch (e) {
      estado.conectado = false;
      estado.error = mensajeError(e);
      try { await obs.disconnect(); } catch {}
      avisar();
      reintento = setTimeout(conectar, 3000);
    }
  }
  function mensajeError(e) {
    const m = String(e && (e.message || e.code) || e);
    if (/auth/i.test(m) || (e && e.code === 4009)) return 'La contraseña del servidor WebSocket de OBS no es correcta.';
    if (/ECONNREFUSED|connect|closed|1006/i.test(m)) return 'El motor de video todavía no responde.';
    return m;
  }
  obs.on('ConnectionClosed', () => {
    if (!estado.conectado) return;
    estado.conectado = false; estado.error = 'Se cerró la conexión con OBS. Reintentando…';
    avisar();
    reintento = setTimeout(conectar, 3000);
  });

  // cualquier cambio en OBS → leer todo de nuevo (agrupado para no repetir)
  const cambio = () => { clearTimeout(refrescando); refrescando = setTimeout(() => refrescar().catch(() => {}), 120); };
  ['CurrentProgramSceneChanged', 'CurrentPreviewSceneChanged', 'SceneListChanged', 'SceneCreated', 'SceneRemoved',
    'SceneNameChanged', 'StreamStateChanged', 'RecordStateChanged', 'StudioModeStateChanged', 'CurrentSceneTransitionChanged']
    .forEach(ev => obs.on(ev, cambio));
  // ---------- audio ----------
  const cambioAudio = () => { clearTimeout(leyendoAudio); leyendoAudio = setTimeout(() => leerAudio().catch(() => {}), 150); };
  ['InputCreated', 'InputRemoved', 'InputNameChanged'].forEach(ev => obs.on(ev, cambioAudio));
  obs.on('InputVolumeChanged', ({ inputName, inputVolumeDb }) => {
    const a = estado.audios.find(x => x.nombre === inputName); if (!a) return;
    a.db = Math.round(Math.max(-100, inputVolumeDb) * 10) / 10; avisar();
  });
  obs.on('InputMuteStateChanged', ({ inputName, inputMuted }) => {
    const a = estado.audios.find(x => x.nombre === inputName); if (!a) return;
    a.mudo = !!inputMuted; avisar();
  });
  // niveles (la barrita que se mueve con el sonido): OBS los manda unas 20 veces por segundo
  obs.on('InputVolumeMeters', ({ inputs }) => {
    if (!alNiveles) return;
    const n = {};
    // __mezcla = [izquierda, derecha]: lo más alto de los canales que suenan (para las barras del centro)
    let izq = 0, der = 0;
    for (const i of inputs || []) {
      let pico = 0;
      const canales = i.inputLevelsMul || [];
      for (const canal of canales) pico = Math.max(pico, canal[1] || 0);
      n[i.inputName] = Math.round(pico * 1000) / 1000;
      const a = estado.audios.find(x => x.nombre === i.inputName);
      if (a && a.mudo) continue;
      izq = Math.max(izq, (canales[0] || [])[1] || 0);
      der = Math.max(der, (canales[1] || canales[0] || [])[1] || 0);
    }
    n.__mezcla = [Math.round(izq * 1000) / 1000, Math.round(der * 1000) / 1000];
    try { alNiveles(n); } catch {}
  });

  // para «volver a la cámara anterior» cuando termina un video
  obs.on('CurrentProgramSceneChanged', ({ sceneName }) => { if (sceneName !== estado.programa && estado.programa) anteriorPrograma = estado.programa; });
  obs.on('MediaInputPlaybackEnded', ({ inputName }) => { try { alTerminarMedio && alTerminarMedio(inputName); } catch {} });
  obs.on('StudioModeStateChanged', ({ studioModeEnabled }) => { if (!studioModeEnabled) obs.call('SetStudioModeEnabled', { studioModeEnabled: true }).catch(() => {}); });

  // ---------- primera vez: modo estudio y fuente de gráficos ----------
  async function preparar() {
    await obs.call('SetStudioModeEnabled', { studioModeEnabled: true }).catch(() => {});
    const v = await obs.call('GetVideoSettings');
    estado.lienzo = { ancho: v.baseWidth, alto: v.baseHeight };
    const { inputs } = await obs.call('GetInputList');
    const ajustesGraficos = { url: urlGraficos(), width: v.baseWidth, height: v.baseHeight, fps: 30, reroute_audio: false, shutdown: false, restart_when_active: false };
    if (!inputs.some(i => i.inputName === GRAFICOS)) {
      const { scenes } = await obs.call('GetSceneList');
      if (!scenes.some(s => s.sceneName === AYUDANTE)) await obs.call('CreateScene', { sceneName: AYUDANTE });
      await obs.call('CreateInput', { sceneName: AYUDANTE, inputName: GRAFICOS, inputKind: 'browser_source', inputSettings: ajustesGraficos });
    } else {
      // la dirección puede cambiar (otro puerto): se actualiza siempre
      await obs.call('SetInputSettings', { inputName: GRAFICOS, inputSettings: ajustesGraficos }).catch(() => {});
    }
  }

  // fuentes que van en TODAS las escenas: los gráficos y los micrófonos/consolas que agregó MMMlive
  const fuentesGlobales = () => [...(leerAjustes().audios || []), GRAFICOS];

  // Los gráficos (banners, logo) van encima de TODAS las escenas, también las que ya existían en OBS
  async function asegurarGraficos() {
    if (!estado.conectado) return;
    const { scenes } = await obs.call('GetSceneList');
    for (const s of scenes) {
      if (s.sceneName === AYUDANTE) continue;
      try {
        const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: s.sceneName });
        for (const fuente of fuentesGlobales()) {
          if (!sceneItems.some(i => i.sourceName === fuente)) await obs.call('CreateSceneItem', { sceneName: s.sceneName, sourceName: fuente }).catch(() => {});
        }
      } catch {}
    }
  }
  obs.on('SceneCreated', ({ isGroup }) => { if (!isGroup) setTimeout(() => asegurarGraficos().catch(() => {}), 400); });

  // ---------- leer el estado de OBS ----------
  async function refrescar() {
    if (!estado.conectado) return;
    const [lista, trans, stream, rec] = await Promise.all([
      obs.call('GetSceneList'), obs.call('GetSceneTransitionList'),
      obs.call('GetStreamStatus').catch(() => ({})), obs.call('GetRecordStatus').catch(() => ({}))
    ]);
    const camaras = leerAjustes().camaras || {};
    // OBS da las escenas de abajo hacia arriba: se invierte para mostrarlas en el mismo orden que en OBS
    estado.escenas = lista.scenes.slice().reverse().map(s => s.sceneName).filter(n => n !== AYUDANTE)
      .map(n => Object.assign({ nombre: n }, camaras[n] || {}));
    estado.programa = lista.currentProgramSceneName || '';
    estado.previa = lista.currentPreviewSceneName || '';
    estado.transiciones = trans.transitions.map(t => ({ nombre: t.transitionName, tipo: t.transitionKind }));
    estado.vivo = !!stream.outputActive; estado.tiempo = stream.outputTimecode || '';
    estado.grabando = !!rec.outputActive;
    avisar();
  }
  // el reloj de "En vivo" se actualiza cada segundo mientras se transmite
  setInterval(async () => {
    if (!estado.conectado || !estado.vivo) return;
    try { const s = await obs.call('GetStreamStatus'); estado.tiempo = s.outputTimecode || ''; estado.vivo = !!s.outputActive; avisar(); } catch {}
  }, 1000);
  // el reloj de "Grabando" también
  setInterval(async () => {
    if (!estado.conectado || !estado.grabando) { if (estado.tiempoGrab) { estado.tiempoGrab = ''; avisar(); } return; }
    try { const r = await obs.call('GetRecordStatus'); estado.tiempoGrab = r.outputTimecode || ''; estado.grabando = !!r.outputActive; avisar(); } catch {}
  }, 1000);

  // video al aire: cada segundo se lee si está sonando, en qué segundo va y cuánto dura (para los botones play/pausa)
  const videoAlAire = () => { const m = (leerAjustes().medios || []).find(x => x.escena === estado.programa && x.tipo === 'video'); return m && m.fuente; };
  const ESTADOS_MEDIO = { OBS_MEDIA_STATE_PLAYING: 'play', OBS_MEDIA_STATE_PAUSED: 'pausa', OBS_MEDIA_STATE_STOPPED: 'parado', OBS_MEDIA_STATE_ENDED: 'fin', OBS_MEDIA_STATE_OPENING: 'play', OBS_MEDIA_STATE_BUFFERING: 'play' };
  const leerEstadoMedio = async fuente => {
    const r = await obs.call('GetMediaInputStatus', { inputName: fuente });
    return { estado: ESTADOS_MEDIO[r.mediaState] || 'parado', pos: Math.max(0, r.mediaCursor || 0), dur: Math.max(0, r.mediaDuration || 0) };
  };
  async function leerMedio() {
    const fuente = estado.conectado && videoAlAire();
    let nuevo = null;
    if (fuente) { try { nuevo = await leerEstadoMedio(fuente); } catch {} }
    // también la música o el audio de fondo (suena aunque no haya video al aire)
    const musicas = [];
    if (estado.conectado) for (const m of (leerAjustes().musicas || [])) {
      try { musicas.push({ nombre: m.nombre, ...(await leerEstadoMedio(m.nombre)) }); } catch {}
    }
    if (JSON.stringify(nuevo) !== JSON.stringify(estado.medio) || JSON.stringify(musicas) !== JSON.stringify(estado.musicas)) {
      estado.medio = nuevo; estado.musicas = musicas; avisar();
    }
  }
  setInterval(() => { leerMedio().catch(() => {}); }, 1000);
  // sin «fuente» manda al video al aire; con «fuente», a esa música de fondo
  async function controlMedio(accion, valor, musica) {
    exige();
    const fuente = musica || videoAlAire(); if (!fuente) throw new Error('No hay ningún video al aire.');
    const A = { play: 'PLAY', pausa: 'PAUSE', reiniciar: 'RESTART', detener: 'STOP' };
    if (A[accion]) await obs.call('TriggerMediaInputAction', { inputName: fuente, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_' + A[accion] });
    else if (accion === 'saltar') await obs.call('OffsetMediaInputCursor', { inputName: fuente, mediaCursorOffset: Math.round(+valor || 0) });
    else if (accion === 'ir') await obs.call('SetMediaInputCursor', { inputName: fuente, mediaCursor: Math.max(0, Math.round(+valor || 0)) });
    else throw new Error('Acción desconocida.');
    await leerMedio();
  }

  // ---------- acciones ----------
  const exige = () => { if (!estado.conectado) throw new Error('OBS no está conectado.'); };

  async function ponerPrevia(escena) { exige(); await obs.call('SetCurrentPreviewScene', { sceneName: escena }); }

  // Pasa la Próxima al aire con la transición elegida
  async function transicion(tipo, duracion) {
    exige();
    const tipos = TIPOS_TRANSICION[tipo] || TIPOS_TRANSICION.fundido;
    let t = null;
    for (const k of tipos) { t = estado.transiciones.find(x => x.tipo === k); if (t) break; }
    let aviso = '';
    if (!t) {
      t = estado.transiciones.find(x => x.tipo === 'fade_transition') || estado.transiciones[0];
      aviso = tipo === 'barrido' ? 'OBS no tiene la transición «Barrido» (Luma Wipe/Deslizar). Se usó Fundido.'
        : tipo === 'pagina' ? 'OBS no tiene la transición «Barrer» (Swipe). Se usó Fundido.' : '';
    }
    if (!t) throw new Error('OBS no tiene transiciones.');
    await obs.call('SetCurrentSceneTransition', { transitionName: t.nombre });
    if (t.tipo !== 'cut_transition') await obs.call('SetCurrentSceneTransitionDuration', { transitionDuration: Math.max(50, Math.min(5000, +duracion || 1000)) }).catch(() => {});
    await obs.call('TriggerStudioModeTransition');
    return { aviso };
  }

  // Nueva cámara: crea la escena, la fuente y le pone encima los gráficos
  async function agregarCamara(tipo, nombreQuerido) {
    exige();
    const def = TIPOS_CAMARA[tipo];
    if (!def) throw new Error('Tipo de cámara desconocido.');
    const { scenes } = await obs.call('GetSceneList');
    const usados = new Set(scenes.map(s => s.sceneName));
    const base = (String(nombreQuerido || '').trim() || { celular: 'Celular', hdmi: 'Cámara HDMI', ndi: 'Cámara NDI', usb: 'Cámara' }[tipo]).slice(0, 40);
    let nombre = base, n = 2;
    while (usados.has(nombre)) nombre = `${base} ${n++}`;

    const ajustes = leerAjustes();
    const camaras = Object.assign({}, ajustes.camaras);
    const info = { tipo };
    let inputSettings = {};
    if (tipo === 'celular') {
      const puertos = new Set(Object.values(camaras).map(c => c.puerto).filter(Boolean));
      let p = 9000; while (puertos.has(p)) p++;
      info.puerto = p;
      inputSettings = { is_local_file: false, input: `srt://0.0.0.0:${p}?mode=listener`, input_format: 'mpegts', reconnect_delay_sec: 2, restart_on_activate: false, close_when_inactive: false, hw_decode: true, buffering_mb: 1 };
    }
    const fuente = `${nombre} (${{ celular: 'SRT', hdmi: 'HDMI', ndi: 'NDI', usb: 'USB' }[tipo]})`;
    await obs.call('CreateScene', { sceneName: nombre });
    const { sceneItemId } = await obs.call('CreateInput', { sceneName: nombre, inputName: fuente, inputKind: def.kind, inputSettings });
    // que llene la pantalla
    await obs.call('SetSceneItemTransform', {
      sceneName: nombre, sceneItemId,
      sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: estado.lienzo.ancho, boundsHeight: estado.lienzo.alto }
    }).catch(() => {});
    // gráficos encima (si SceneCreated ya los puso, no se repiten)
    const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: nombre });
    if (!sceneItems.some(i => i.sourceName === GRAFICOS)) await obs.call('CreateSceneItem', { sceneName: nombre, sourceName: GRAFICOS }).catch(() => {});
    info.fuente = fuente;
    camaras[nombre] = info;
    guardarAjustes({ camaras });
    // para HDMI, USB y NDI: lista para elegir el aparato
    const opciones = def.lista ? await listaAparatos(fuente, def.lista) : [];
    await refrescar();
    return { nombre, fuente, puerto: info.puerto || null, opciones, lista: def.lista || null };
  }

  // lista de aparatos (cámaras, capturadoras, NDI). Windows a veces tarda en mostrarlos: se reintenta.
  async function listaAparatos(fuente, propiedad, intentos = 3) {
    for (let i = 0; i < intentos; i++) {
      try {
        const r = await obs.call('GetInputPropertiesListPropertyItems', { inputName: fuente, propertyName: propiedad });
        const l = r.propertyItems.filter(x => x.itemEnabled !== false && x.itemValue !== '').map(x => ({ nombre: x.itemName, valor: x.itemValue }));
        if (l.length) return l;
      } catch {}
      if (i < intentos - 1) await new Promise(r => setTimeout(r, 700));
    }
    return [];
  }

  // aparatos de una cámara que ya existe, para cambiarla o volver a buscar
  async function aparatosDe(escena) {
    exige();
    const info = (leerAjustes().camaras || {})[escena];
    const def = info && TIPOS_CAMARA[info.tipo];
    if (!def || !def.lista) throw new Error('Esta escena no tiene un aparato que elegir.');
    const opciones = await listaAparatos(info.fuente, def.lista);
    let actual = '', resolucion = '';
    try {
      const { inputSettings: s } = await obs.call('GetInputSettings', { inputName: info.fuente });
      actual = s[def.lista] || '';
      if (s.res_type === 1 && s.resolution) resolucion = s.resolution;
    } catch {}
    return { nombre: escena, fuente: info.fuente, lista: def.lista, opciones, actual, resolucion, tipo: info.tipo };
  }

  async function elegirAparato(fuente, propiedad, valor, resolucion) {
    exige();
    if (!['video_device_id', 'ndi_source_name', 'device_id'].includes(propiedad)) throw new Error('Propiedad no permitida.');
    const ajuste = { [propiedad]: valor };
    // cámaras USB y capturadoras: algunas salen en negro con el formato automático; se puede fijar la resolución
    if (propiedad === 'video_device_id' && resolucion !== undefined) {
      if (/^\d{3,4}x\d{3,4}$/.test(resolucion)) Object.assign(ajuste, { res_type: 1, resolution: resolucion, video_format: 0 });
      else Object.assign(ajuste, { res_type: 0 });
    }
    // una capturadora solo la puede abrir una fuente: si otra cámara ya la tenía, se la quitamos (si no, sale negra)
    let aviso = '';
    if (propiedad === 'video_device_id' && valor) {
      const { inputs } = await obs.call('GetInputList', { inputKind: 'dshow_input' }).catch(() => ({ inputs: [] }));
      const otras = [];
      for (const i of inputs) {
        if (i.inputName === fuente) continue;
        const { inputSettings: s } = await obs.call('GetInputSettings', { inputName: i.inputName }).catch(() => ({ inputSettings: {} }));
        if (s.video_device_id === valor) {
          await obs.call('SetInputSettings', { inputName: i.inputName, inputSettings: { video_device_id: '' } }).catch(() => {});
          otras.push(i.inputName.replace(/ \((HDMI|USB)\)$/, ''));
        }
      }
      if (otras.length) aviso = `Esa capturadora la tenía «${otras.join('», «')}». Ahora es de esta cámara.`;
    }
    await obs.call('SetInputSettings', { inputName: fuente, inputSettings: ajuste });
    return { aviso };
  }

  // apagar y prender la cámara (cuando se queda en negro)
  async function reiniciarAparato(fuente) {
    exige();
    await obs.call('SetInputSettings', { inputName: fuente, inputSettings: { active: false } });
    await new Promise(r => setTimeout(r, 800));
    await obs.call('SetInputSettings', { inputName: fuente, inputSettings: { active: true } });
  }

  async function quitarCamara(nombre) {
    exige();
    const camaras = Object.assign({}, leerAjustes().camaras);
    const info = camaras[nombre];
    await obs.call('RemoveScene', { sceneName: nombre });
    if (info && info.fuente) await obs.call('RemoveInput', { inputName: info.fuente }).catch(() => {});
    delete camaras[nombre];
    guardarAjustes({ camaras });
    await refrescar();
  }

  // quitar una escena cualquiera (no la que está al aire ni la última que queda)
  async function quitarEscena(nombre) {
    exige();
    if (nombre === estado.programa) throw new Error('Esa escena está al aire. Primero saca otra al aire y después quítala.');
    if (estado.escenas.length <= 1) throw new Error('Es la única escena: no se puede quitar.');
    if ((leerAjustes().camaras || {})[nombre]) return quitarCamara(nombre);
    await obs.call('RemoveScene', { sceneName: nombre });
    await refrescar();
  }

  // cambiar el nombre de una escena (también en la lista de cámaras de MMMlive)
  async function renombrarEscena(viejo, nuevo) {
    exige();
    if (!nuevo || nuevo === viejo) return;
    if (estado.escenas.some(e => e.nombre === nuevo)) throw new Error(`Ya hay una escena que se llama «${nuevo}».`);
    await obs.call('SetSceneName', { sceneName: viejo, newSceneName: nuevo });
    const camaras = Object.assign({}, leerAjustes().camaras);
    if (camaras[viejo]) { camaras[nuevo] = camaras[viejo]; delete camaras[viejo]; guardarAjustes({ camaras }); }
    await refrescar();
  }

  // ---------- fotos y videos ----------
  async function nombreLibre(base) {
    const { scenes } = await obs.call('GetSceneList');
    const usados = new Set(scenes.map(s => s.sceneName));
    let nombre = base, n = 2;
    while (usados.has(nombre)) nombre = `${base} ${n++}`;
    return nombre;
  }
  async function agregarMedio({ nombre, ruta, tipo, bucle }) {
    exige();
    const escena = await nombreLibre(String(nombre || 'Video').slice(0, 40));
    const fuente = `${escena} (${tipo === 'video' ? 'video' : 'foto'})`;
    const inputSettings = tipo === 'video'
      ? { is_local_file: true, local_file: ruta, looping: !!bucle, restart_on_activate: true, close_when_inactive: true, clear_on_media_end: false, hw_decode: true }
      : { file: ruta };
    await obs.call('CreateScene', { sceneName: escena });
    const { sceneItemId } = await obs.call('CreateInput', { sceneName: escena, inputName: fuente, inputKind: tipo === 'video' ? 'ffmpeg_source' : 'image_source', inputSettings });
    await obs.call('SetSceneItemTransform', {
      sceneName: escena, sceneItemId,
      sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: estado.lienzo.ancho, boundsHeight: estado.lienzo.alto }
    }).catch(() => {});
    const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: escena });
    if (!sceneItems.some(i => i.sourceName === GRAFICOS)) await obs.call('CreateSceneItem', { sceneName: escena, sourceName: GRAFICOS }).catch(() => {});
    await refrescar();
    return { escena, fuente };
  }
  async function quitarMedio(escena, fuente) {
    exige();
    await obs.call('RemoveScene', { sceneName: escena }).catch(() => {});
    if (fuente) await obs.call('RemoveInput', { inputName: fuente }).catch(() => {});
    await refrescar();
  }
  async function bucleMedio(fuente, bucle) { exige(); await obs.call('SetInputSettings', { inputName: fuente, inputSettings: { looping: !!bucle } }); }
  async function volverAnterior() {
    if (!anteriorPrograma || !estado.escenas.some(e => e.nombre === anteriorPrograma)) return;
    await obs.call('SetCurrentPreviewScene', { sceneName: anteriorPrograma });
    await transicion('fundido');
  }

  async function vivo(encender) { exige(); await obs.call(encender ? 'StartStream' : 'StopStream'); }
  async function grabar(encender) { exige(); await obs.call(encender ? 'StartRecord' : 'StopRecord'); }

  // Foto pequeña de una escena para la vista previa del Control
  async function captura(escena, ancho) {
    exige();
    const w = Math.max(160, Math.min(960, +ancho || 480));
    const r = await obs.call('GetSourceScreenshot', { sourceName: escena, imageFormat: 'jpg', imageWidth: w, imageCompressionQuality: 60 });
    return Buffer.from(String(r.imageData).replace(/^data:image\/\w+;base64,/, ''), 'base64');
  }

  // ---------- audio: lee todas las fuentes de OBS que tienen sonido ----------
  async function leerAudio() {
    if (!estado.conectado) return;
    const { inputs } = await obs.call('GetInputList');
    const aj = leerAjustes();
    const propios = new Set(aj.audios || []);
    // qué canales se ven en el mezclador: los que eligió el usuario (al principio: micrófonos y los de MMMlive)
    const visibles = Array.isArray(aj.audioVisibles) ? new Set(aj.audioVisibles) : null;
    const lista = [];
    await Promise.all(inputs.filter(i => i.inputName !== GRAFICOS).map(async i => {
      try {
        const [v, m] = await Promise.all([
          obs.call('GetInputVolume', { inputName: i.inputName }),
          obs.call('GetInputMute', { inputName: i.inputName })
        ]);
        const tipo = i.unversionedInputKind || i.inputKind || '';
        const visible = visibles ? visibles.has(i.inputName) : (propios.has(i.inputName) || tipo === 'wasapi_input_capture');
        lista.push({ nombre: i.inputName, tipo, db: Math.round(Math.max(-100, v.inputVolumeDb) * 10) / 10, mudo: !!m.inputMuted, propio: propios.has(i.inputName), visible });
      } catch { /* no tiene sonido (fotos, gráficos…) */ }
    }));
    const orden = n => inputs.findIndex(i => i.inputName === n);
    estado.audios = lista.sort((a, b) => orden(a.nombre) - orden(b.nombre));
    avisar();
  }
  async function volumenAudio(nombre, db) {
    exige();
    await obs.call('SetInputVolume', { inputName: nombre, inputVolumeDb: Math.max(-100, Math.min(20, +db || 0)) });
  }
  // mostrar u ocultar un canal en el mezclador (no cambia nada en OBS)
  async function verAudio(nombre, ver) {
    const actuales = estado.audios.filter(a => a.visible).map(a => a.nombre).filter(n => n !== nombre);
    guardarAjustes({ audioVisibles: ver ? [...actuales, nombre] : actuales });
    await leerAudio();
  }
  async function mudoAudio(nombre, mudo) { exige(); await obs.call('SetInputMute', { inputName: nombre, inputMuted: !!mudo }); }

  // Micrófono o consola (entrada de audio de Windows) que suena en todas las cámaras
  async function agregarAudio(nombreQuerido) {
    exige();
    const { inputs } = await obs.call('GetInputList');
    const usados = new Set(inputs.map(i => i.inputName));
    const base = (String(nombreQuerido || '').trim() || 'Micrófono').slice(0, 40);
    let nombre = base, n = 2;
    while (usados.has(nombre)) nombre = `${base} ${n++}`;
    const { scenes } = await obs.call('GetSceneList');
    if (!scenes.some(s => s.sceneName === AYUDANTE)) await obs.call('CreateScene', { sceneName: AYUDANTE });
    await obs.call('CreateInput', { sceneName: AYUDANTE, inputName: nombre, inputKind: 'wasapi_input_capture', inputSettings: {} });
    const vis = estado.audios.filter(a => a.visible).map(a => a.nombre);
    guardarAjustes({ audios: [...(leerAjustes().audios || []), nombre], audioVisibles: [...vis, nombre] });
    await asegurarGraficos().catch(() => {});
    let opciones = [];
    try {
      const r = await obs.call('GetInputPropertiesListPropertyItems', { inputName: nombre, propertyName: 'device_id' });
      opciones = r.propertyItems.filter(x => x.itemEnabled !== false).map(x => ({ nombre: x.itemName, valor: x.itemValue }));
    } catch {}
    await leerAudio().catch(() => {});
    return { nombre, fuente: nombre, opciones, lista: 'device_id' };
  }
  // música o audio de fondo desde un archivo: suena en todas las escenas (va en la escena ayudante, como el micrófono)
  // empieza en silencio y en pausa; al activarlo en el mezclador empieza a sonar
  async function agregarMusica({ nombre: nombreQuerido, ruta }) {
    exige();
    const { inputs } = await obs.call('GetInputList');
    const usados = new Set(inputs.map(i => i.inputName));
    const base = (String(nombreQuerido || '').trim() || 'Música').slice(0, 40);
    let nombre = base, n = 2;
    while (usados.has(nombre)) nombre = `${base} ${n++}`;
    const { scenes } = await obs.call('GetSceneList');
    if (!scenes.some(s => s.sceneName === AYUDANTE)) await obs.call('CreateScene', { sceneName: AYUDANTE });
    await obs.call('CreateInput', { sceneName: AYUDANTE, inputName: nombre, inputKind: 'ffmpeg_source',
      inputSettings: { is_local_file: true, local_file: ruta, looping: true, restart_on_activate: false, close_when_inactive: false, clear_on_media_end: false } });
    await obs.call('SetInputMute', { inputName: nombre, inputMuted: true }).catch(() => {});
    await obs.call('TriggerMediaInputAction', { inputName: nombre, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE' }).catch(() => {});
    const vis = estado.audios.filter(a => a.visible).map(a => a.nombre);
    guardarAjustes({ audios: [...(leerAjustes().audios || []), nombre], audioVisibles: [...vis, nombre] });
    await asegurarGraficos().catch(() => {});
    await leerAudio().catch(() => {});
    return nombre;
  }
  async function accionFuente(fuente, accion) {
    exige();
    await obs.call('TriggerMediaInputAction', { inputName: fuente, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_' + accion });
  }

  async function quitarAudio(nombre) {
    exige();
    const propios = leerAjustes().audios || [];
    if (!propios.includes(nombre)) throw new Error('Esa fuente de audio no la creó MMMlive. Quítala desde OBS.');
    await obs.call('RemoveInput', { inputName: nombre }).catch(() => {});
    guardarAjustes({ audios: propios.filter(n => n !== nombre), audioVisibles: estado.audios.filter(a => a.visible && a.nombre !== nombre).map(a => a.nombre) });
    await leerAudio().catch(() => {});
  }

  // a dónde se transmite: YouTube, Facebook u otro servidor RTMP
  const SERVIDORES = { youtube: 'rtmp://a.rtmp.youtube.com/live2', facebook: 'rtmps://live-api-s.facebook.com:443/rtmp/' };
  async function ponerEmision({ servicio, servidor, clave }) {
    exige();
    const server = servicio === 'otro' ? servidor : SERVIDORES[servicio] || SERVIDORES.youtube;
    if (!server || !clave) return;
    await obs.call('SetStreamServiceSettings', { streamServiceType: 'rtmp_custom', streamServiceSettings: { server, key: clave, use_auth: false } });
  }

  async function reconectar() {
    estado.conectado = false;
    try { await obs.disconnect(); } catch {}
    conectar();
  }

  conectar();
  return { estado, agregarMusica, accionFuente, controlMedio, renombrarEscena, ponerPrevia, transicion, agregarCamara, aparatosDe, elegirAparato, reiniciarAparato, quitarCamara, quitarEscena, vivo, grabar, captura, reconectar, refrescar, agregarMedio, quitarMedio, bucleMedio, volverAnterior, volumenAudio, mudoAudio, verAudio, ponerEmision, agregarAudio, quitarAudio, GRAFICOS };
}

module.exports = { crearOBS, GRAFICOS, AYUDANTE, TIPOS_TRANSICION };
