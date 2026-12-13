// MMMlive — Control (PC y tableta)
{
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tiempoCorto = t => { const m = /^(\d+):(\d+):(\d+)/.exec(t || ''); if (!m) return '0:00'; const h = +m[1]; return (h ? h + ':' + m[2] : +m[2]) + ':' + m[3]; };
  const ICONO_BASURA = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';
  const ICONO_OK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const ICONO_COPIAR = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
  const botonCopiar = txt => `<button class="copiar" data-copiar="${esc(txt)}" title="Toca para copiar"><span class="m-relleno"></span><span class="m-icono">${ICONO_COPIAR}</span><span class="m-txt">${esc(txt)}</span></button>`;
  const BADGES = ['var(--g-naranja)', 'var(--g-morado)', 'var(--g-rosa)', 'var(--g-verde)'];
  let E = { obs: { conectado: false, escenas: [] }, graficos: { banners: [], logo: {} }, medios: [], ajustes: {}, red: { ips: [], puerto: 3300 } };
  const esMedio = n => (E.medios || []).some(m => m.escena === n);
  const camaras = () => (E.obs.escenas || []).filter(c => !esMedio(c.nombre));

  // ---------- avisos ----------
  function aviso(msg, error) {
    const a = $('aviso'); a.textContent = msg; a.className = 'ver' + (error ? ' error' : '');
    clearTimeout(a._t); a._t = setTimeout(() => a.className = '', error ? 5000 : 2800);
  }
  async function accion(datos) {
    try {
      const r = await fetch('/api/accion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo hacer.');
      if (j.aviso) aviso(j.aviso);
      return j;
    } catch (e) { aviso(e.message, true); throw e; }
  }

  // ---------- fecha ----------
  $('fecha').textContent = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase());

  // ---------- pintar ----------
  function infoCamara(c) {
    if (c.tipo === 'celular') return `Celular por SRT, puerto ${c.puerto}`;
    if (c.tipo === 'hdmi') return 'HDMI con capturadora';
    if (c.tipo === 'usb') return 'Cámara USB o capturadora';
    if (c.tipo === 'ndi') return 'Cámara por NDI';
    return 'Escena';
  }
  function pintar() {
    const o = E.obs;
    const eo = $('estadoObs');
    eo.className = 'estado-obs' + (o.conectado ? ' ok' : '');
    let msg = o.error || 'Encendiendo el motor de video…';
    if (!o.conectado) {
      const ar = E.arranque;
      if (ar === 'descargando') msg = `Preparando el motor de video (solo la primera vez): ${E.progreso || 0} %`;
      else if (ar === 'preparando') msg = 'Preparando el motor de video…';
      else if (ar === 'abierto-por-mmmlive') msg = 'Encendiendo el motor de video…';
      else if (ar === 'sin-internet') msg = 'No se pudo descargar el motor de video. Revisa internet y vuelve a abrir MMMlive.';
      else if (ar === 'sin-obs') msg = 'No se encontró OBS en esta PC (Ajustes → Avanzado).';
      else if (ar === 'ya-abierto') msg = 'OBS ya estaba abierto. Toca aquí.';
    }
    eo.querySelector('span').textContent = o.conectado ? 'Listo' : msg;
    eo.title = o.conectado ? '' : (o.error || '');

    const vivo = $('btnVivo');
    if (!vivo.classList.contains('arrastrando')) { vivo.classList.toggle('on', !!o.vivo); vivo.style.removeProperty('--arrastre'); }
    vivo.setAttribute('aria-checked', String(!!o.vivo));
    vivo.querySelector('.txt').textContent = o.vivo ? (o.tiempo || '00:00:00').slice(0, 8) : 'Transmitir';
    vivo.disabled = !o.conectado;
    const gr = $('btnGrabar'); gr.classList.toggle('on', !!o.grabando); gr.disabled = !o.conectado;
    gr.querySelector('span').textContent = o.grabando ? 'Grabando' : 'Grabar';
    $('grabTiempo').textContent = o.grabando ? tiempoCorto(o.tiempoGrab) : '';
    gr.setAttribute('aria-label', o.grabando ? 'Grabando ' + tiempoCorto(o.tiempoGrab) + '. Toca para detener' : 'Grabar');
    document.querySelectorAll('[data-trans], #btnTrans, [data-clase], #anadirMedio, #anadirAudio, #anadirMusica').forEach(b => b.disabled = !o.conectado);

    pintarEscenas();
    pintarVideo();
    pintarMusica();
    pintarDestinosVivo();
    $('statCamaras').textContent = camaras().length;

    // celulares SRT
    const srt = o.escenas.filter(c => c.tipo === 'celular');
    const ip = (E.red.ips || [])[0] || 'IP-de-esta-PC';
    const claveSrt = ip + srt.map(c => c.nombre + c.puerto).join('|');
    if ($('listaSrt').dataset.clave !== claveSrt) $('listaSrt').dataset.clave = claveSrt, $('listaSrt').innerHTML = srt.length ? srt.map(c => `<div class="srt-fila"><b style="color:var(--tinta)">${esc(c.nombre)}</b>${botonCopiar('srt://' + ip + ':' + c.puerto)}</div>`).join('')
      : 'Agrega un celular con Añadir → Celular y aquí verás la dirección que debes poner en la app (Moblin o Larix).';

    // monitores
    $('nomPrevia').textContent = o.previa || '';
    $('nomAire').textContent = o.programa || '';

    pintarAudio();

    // transmisión
    $('statVivo').textContent = o.vivo ? 'En vivo' : 'Apagada';
    $('statTiempo').textContent = (o.tiempo || '0:00:00').slice(0, 8);
    $('statGrabar').textContent = o.grabando ? 'Sí' : 'No';
    $('botVivo').classList.toggle('on', !!o.vivo); $('botGrabar').classList.toggle('on', !!o.grabando);

    // duración
    document.querySelectorAll('[data-dur]').forEach(b => b.classList.toggle('sel', +b.dataset.dur === +(E.ajustes.duracion || 1000)));
    pintarGraficos();
    pintarMedios();
  }

  function pintarGraficos() {
    const g = E.graficos;
    $('banners').innerHTML = g.banners.map(b => `<div class="b banner ${g.bannerVisible === b.id ? 'on' : ''}">
        <div class="muestra"><i></i><div><b>${esc(b.nombre)}</b>${b.cargo ? `<small>${esc(b.cargo)}</small>` : ''}</div></div>
        <div class="fila"><button class="mostrar" data-banner="${esc(b.id)}">${g.bannerVisible === b.id ? 'Quitar de la pantalla' : 'Mostrar'}</button>
        <button class="b editar" data-editar="${esc(b.id)}" aria-label="Editar banner">✎</button></div>
      </div>`).join('') || '<div class="vacio">Sin banners. Crea uno con «+ Nuevo banner».</div>';
    document.querySelectorAll('[data-estilo]').forEach(b => b.classList.toggle('sel', b.dataset.estilo === (g.estiloBanner || 'dorado')));
    $('bannerAuto').value = String(g.bannerAuto || 0);
    pintarEscenas();
    const l = g.logo || {};
    $('logoOn').setAttribute('aria-pressed', l.visible ? 'true' : 'false');
    document.querySelectorAll('[data-esq]').forEach(b => b.classList.toggle('sel', b.dataset.esq === l.esquina));
    if (document.activeElement !== $('logoOpac')) $('logoOpac').value = l.opacidad || 85;
    if (document.activeElement !== $('logoTam')) $('logoTam').value = l.tamano || 9;
    $('logoOpacV').textContent = (l.opacidad || 85) + '%';
    $('logoTamV').textContent = (l.tamano || 9) + '%';
    const vista = $('logoVista');
    if (vista.dataset.archivo !== (l.archivo || '')) {
      vista.dataset.archivo = l.archivo || '';
      vista.textContent = '';
      if (l.archivo) {
        const video = /\.(mp4|webm|mov)$/i.test(l.archivo);
        const m = document.createElement(video ? 'video' : 'img');
        m.src = '/logos/' + encodeURIComponent(l.archivo);
        if (video) { m.muted = true; m.loop = true; m.autoplay = true; m.playsInline = true; } else m.alt = 'Logo';
        vista.appendChild(m);
      } else vista.innerHTML = '<span class="nota" style="margin:0">Sin logo todavía</span>';
    }
  }

  function pintarMedios() {
    const o = E.obs, ms = E.medios || [];
    $('btnCortinilla').disabled = !o.conectado || !ms.some(m => m.cortinilla);
  }

  // ---------- escenas (abajo de las ventanas, como en vMix) ----------
  const escenas = () => E.obs.escenas || [];
  const medioDe = n => (E.medios || []).find(m => m.escena === n);
  const grafEscena = n => ((E.graficos.escenas || {})[n]) || { permitidos: null, activos: [] };
  const ARCO_MAX = 4, ARCO_R = 70;   // menú en arco: botones por página y radio
  // botoncitos de una escena: los banners que puede tener (1, 2, 3…) y M = logo mosca
  function botonesGraficos(n) {
    const g = E.graficos, p = grafEscena(n).permitidos;
    const lista = g.banners.map((b, i) => ({ id: b.id, txt: String(i + 1), titulo: `Banner ${i + 1}: ${b.nombre}` }));
    if (g.logo && g.logo.archivo) lista.push({ id: 'logo', txt: 'M', titulo: 'Logo mosca' });
    return p ? lista.filter(x => p.includes(x.id)) : lista;
  }
  function pintarEscenas() {
    const cont = $('escenas'), o = E.obs, es = escenas();
    const claves = (o.conectado ? 'c' : 'd') + es.map(c => {
      const m = medioDe(c.nombre);
      return c.nombre + '|' + (m ? m.archivo : '') + '|' + botonesGraficos(c.nombre).map(x => x.id + x.titulo).join(',');
    }).join('\n');
    if (cont.dataset.claves !== claves) {
      cont.dataset.claves = claves;
      if (!o.conectado) cont.innerHTML = '<div class="vacio">Esperando al motor de video…</div>';
      else if (!es.length) cont.innerHTML = '<div class="vacio">Todavía no hay escenas. Pasa el mouse por la barra de la izquierda y usa Añadir.</div>';
      else cont.innerHTML = es.map((c, i) => {
        const m = medioDe(c.nombre), n = esc(c.nombre);
        const vista = m ? (m.tipo === 'video' ? `<video src="/medios/${encodeURIComponent(m.archivo)}#t=0.5" muted preload="metadata"></video>` : `<img src="/medios/${encodeURIComponent(m.archivo)}" alt="" loading="lazy">`) : '<img alt="" hidden>';
        return `<div class="escena" data-nombre="${n}"${m ? '' : ' data-cap="1"'}>
          <div class="caja">
            <button class="toca" data-escenatoca="${n}" aria-label="${n}">${vista}<span class="num">${i + 1}</span></button>
            <button class="mas" data-opciones="${n}" aria-label="Opciones de ${n}" title="Opciones">⋯</button>
            <button class="quitar" data-quitaresc="${n}" aria-label="Quitar ${n}" title="Quitar esta escena"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
            ${(bs => bs.length ? `<div class="arco"><button class="mango" data-arco aria-label="Banners y logo de ${n}" aria-expanded="false" title="Banners y logo"><i></i><i></i><i></i><b></b></button>${bs.map((x, k) => `<button class="gb" data-egraf="${esc(x.id)}" data-eesc="${n}" title="${esc(x.titulo)}" aria-label="${esc(x.titulo)}" tabindex="-1">${x.txt}</button>`).join('')}${bs.length > ARCO_MAX ? '<button class="gb sig" data-arcosig tabindex="-1" aria-label="Ver más banners" title="Más">→</button>' : ''}</div>` : '')(botonesGraficos(c.nombre))}
          </div>
          <div class="nom"><span title="${n}">${n}</span><i class="foco" aria-hidden="true"><b></b></i><small class="sr"></small></div>
        </div>`;
      }).join('');
    }
    cont.querySelectorAll('.escena').forEach(d => {
      const n = d.dataset.nombre, aire = n === o.programa, prox = !aire && n === o.previa;
      d.classList.toggle('aire', aire); d.classList.toggle('prox', prox);
      d.querySelector('small').textContent = aire ? 'Al aire' : prox ? 'Próxima' : '';
      d.querySelector('.foco').title = aire ? 'Al aire' : prox ? 'Próxima' : 'Apagada';
      const act = grafEscena(n).activos;
      d.querySelectorAll('.gb[data-egraf]').forEach(b => { const si = act.includes(b.dataset.egraf); b.classList.toggle('on', si); b.setAttribute('aria-pressed', String(si)); });
      const m = d.querySelector('.mango');
      if (m) { const k = d.querySelectorAll('.gb.on').length; m.querySelector('b').textContent = k || ''; m.classList.toggle('hay', k > 0); }
      colocarArco(d);
    });
  }
  // ---------- menú en arco de cada escena (banners 1, 2, 3… y M) ----------
  // Cerrado se ve solo el botoncito ☰ (con un punto naranja si hay banners prendidos).
  // Al pasar el mouse por la escena los botones salen en arco, uno tras otro.
  // En la tableta se abre tocando ☰. Con más de ARCO_MAX, la flecha → muestra los siguientes.
  function colocarArco(d) {
    const bs = [...d.querySelectorAll('.gb[data-egraf]')], sig = d.querySelector('.sig');
    if (!bs.length) return;
    const porPag = sig ? ARCO_MAX - 1 : ARCO_MAX, pags = Math.ceil(bs.length / porPag);
    const pag = Math.min(+(d.dataset.pag || 0), pags - 1), ver = bs.slice(pag * porPag, pag * porPag + porPag);
    if (sig) ver.push(sig);
    // de arriba a la izquierda (120°) hacia abajo a la izquierda (200°): así no tapa ⋯ de arriba a la derecha
    const paso = 80 / (ARCO_MAX - 1);
    bs.forEach(b => b.classList.add('fuera'));
    ver.forEach((b, i) => {
      const a = (120 + i * paso) * Math.PI / 180;
      b.classList.remove('fuera');
      b.style.setProperty('--x', (Math.cos(a) * ARCO_R).toFixed(1) + 'px');
      b.style.setProperty('--y', (-Math.sin(a) * ARCO_R).toFixed(1) + 'px');
      b.style.setProperty('--i', i);
    });
  }
  const cerrarTimers = new WeakMap();
  function arco(d, abrir) {
    if (!d || !d.querySelector('.arco')) return;
    clearTimeout(cerrarTimers.get(d));
    if (abrir) document.querySelectorAll('.escena.abierto').forEach(o => o !== d && arco(o, false));
    d.classList.toggle('abierto', abrir);
    d.querySelector('.mango').setAttribute('aria-expanded', String(abrir));
    d.querySelectorAll('.arco .gb:not(.fuera)').forEach(b => { b.tabIndex = abrir ? 0 : -1; });
  }
  let ultimoPuntero = 'mouse';
  document.addEventListener('pointerdown', e => { ultimoPuntero = e.pointerType || 'mouse'; }, true);
  const contEsc = $('escenas');
  contEsc.addEventListener('pointerover', e => { const d = e.target.closest('.escena'); if (e.pointerType !== 'touch' && d && !d.dataset.cerradoMano) arco(d, true); });
  contEsc.addEventListener('pointerout', e => {
    if (e.pointerType === 'touch') return;
    const d = e.target.closest('.escena'); if (!d || d.contains(e.relatedTarget)) return;
    delete d.dataset.cerradoMano;
    cerrarTimers.set(d, setTimeout(() => arco(d, false), 220));
  });
  contEsc.addEventListener('focusin', e => { if (e.target.closest('.arco') && e.target.matches(':focus-visible')) arco(e.target.closest('.escena'), true); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.escena.abierto')) document.querySelectorAll('.escena.abierto').forEach(d => arco(d, false)); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.escena.abierto').forEach(d => arco(d, false)); });
  // efecto que usa el botón «Transición» (se recuerda en esta PC o tableta)
  let efecto = 'fundido';
  try { efecto = localStorage.getItem('mmmlive.efecto') || 'fundido'; } catch {}
  const pintarEfecto = () => document.querySelectorAll('[data-efecto]').forEach(b => b.classList.toggle('sel', b.dataset.efecto === efecto));
  pintarEfecto();
  const hacerTransicion = () => accion({ tipo: 'transicion', transicion: efecto }).catch(() => {});
  $('btnTrans').onclick = hacerTransicion;

  // opciones de una escena: qué banners y logo puede tener
  let escenaAbierta = null;
  function abrirEscena(n) {
    escenaAbierta = n;
    const g = E.graficos, p = grafEscena(n).permitidos, m = medioDe(n), c = escenas().find(x => x.nombre === n);
    $('escTitulo').textContent = n;
    const items = g.banners.map((b, i) => ({ id: b.id, n: String(i + 1), txt: b.nombre + (b.cargo ? ' · ' + b.cargo : '') }));
    if (g.logo && g.logo.archivo) items.push({ id: 'logo', n: 'M', txt: 'Logo mosca' });
    $('escGraficos').innerHTML = items.length ? items.map(x => `<label><input type="checkbox" value="${esc(x.id)}" ${!p || p.includes(x.id) ? 'checked' : ''}><span class="n">${x.n}</span><span>${esc(x.txt)}</span></label>`).join('')
      : '<p class="nota">Todavía no hay banners ni logo. Crea uno con Añadir → Banner.</p>';
    $('escQuitar').hidden = false;
    $('escQuitar').ponerTexto(c && c.tipo ? 'Quitar cámara' : m ? (m.tipo === 'video' ? 'Quitar video' : 'Quitar foto') : 'Quitar escena');
    $('escMedio').hidden = !m;
    $('escAparato').hidden = !(c && ['usb', 'hdmi', 'ndi'].includes(c.tipo));
    $('dlgEscena').showModal();
  }
  $('escGraficos').onchange = () => {
    const marcados = [...$('escGraficos').querySelectorAll('input')].filter(i => i.checked).map(i => i.value);
    const todos = $('escGraficos').querySelectorAll('input').length;
    accion({ tipo: 'escenaPermitidos', escena: escenaAbierta, permitidos: marcados.length === todos ? null : marcados }).catch(() => {});
  };
  mantener($('escQuitar'), () => accion({ tipo: 'quitarEscena', escena: escenaAbierta }), () => $('dlgEscena').close(),
    () => escenaAbierta === E.obs.programa ? (aviso('Esa escena está al aire. Primero saca otra al aire y después quítala.'), false) : true);
  $('escAparato').onclick = async () => {
    const n = escenaAbierta;
    try { const r = await accion({ tipo: 'aparatos', escena: n }); $('dlgEscena').close(); mostrarListo(Object.assign(r, { existente: true })); } catch {}
  };
  $('escMedio').onclick = () => { const m = medioDe(escenaAbierta); $('dlgEscena').close(); if (m) abrirMedio(m.id); };

  // ---------- botones de vidrio ahumado (referencia del usuario: «Hold to Delete», «Liquid Copy», «Voice Note») ----------
  // burbujitas que suben al terminar
  function burbujas(el) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (let i = 0; i < 3; i++) {
      const b = document.createElement('i'); b.className = 'burbuja';
      b.style.cssText = `right:${6 + i * 9}px;--d:${i * 90}ms;--x:${(i - 1) * 6}px;--t:${5 + (i % 2) * 3}px`;
      el.appendChild(b); setTimeout(() => b.remove(), 1400);
    }
  }
  // «Mantén para borrar»: se llena de rojo mientras se mantiene apretado (1,2 s); si se suelta antes, vuelve.
  // Reemplaza a la ventanita de «¿Seguro?».
  function mantener(btn, hacer, despues, puede) {
    let texto = btn.textContent.trim();
    btn.ponerTexto = t => { texto = t; if (!ini && !hecho) btn.querySelector('.m-txt').textContent = t; btn.setAttribute('aria-label', `${t}: ${btn.dataset.texto.toLowerCase()}`); };
    btn.innerHTML = `<span class="m-relleno"></span><span class="m-icono">${ICONO_BASURA}</span><span class="m-txt">${esc(texto)}</span><span class="m-pct" aria-hidden="true"></span>`;
    btn.title = btn.dataset.texto; btn.setAttribute('aria-label', `${texto}: ${btn.dataset.texto.toLowerCase()}`);
    const DUR = 1200; let ini = 0, raf = 0, hecho = false;
    const pintar = p => { btn.style.setProperty('--p', (p * 100).toFixed(1) + '%'); btn.querySelector('.m-pct').textContent = p > 0.02 && p < 1 ? Math.round(p * 100) + '%' : ''; };
    const paso = () => {
      const p = Math.min(1, (performance.now() - ini) / DUR); pintar(p);
      if (p < 1) { raf = requestAnimationFrame(paso); return; }
      hecho = true; btn.classList.remove('apretando'); btn.classList.add('hecho');
      btn.querySelector('.m-icono').innerHTML = ICONO_OK; btn.querySelector('.m-txt').textContent = btn.dataset.hecho; burbujas(btn);
      Promise.resolve().then(hacer).then(() => setTimeout(() => { despues && despues(); reiniciar(); }, 650), () => reiniciar());
    };
    const empezar = () => {
      if (hecho || btn.disabled || ini) return;
      if (puede && !puede()) return;
      ini = performance.now(); btn.classList.add('apretando'); btn.querySelector('.m-txt').textContent = btn.dataset.texto; raf = requestAnimationFrame(paso);
    };
    const soltar = () => {
      if (hecho || !ini) return;
      cancelAnimationFrame(raf); ini = 0; btn.classList.remove('apretando'); btn.querySelector('.m-txt').textContent = texto;
      btn.classList.add('vuelve'); pintar(0); setTimeout(() => btn.classList.remove('vuelve'), 450);
    };
    function reiniciar() { hecho = false; ini = 0; btn.classList.remove('hecho', 'apretando'); pintar(0); btn.querySelector('.m-icono').innerHTML = ICONO_BASURA; btn.querySelector('.m-txt').textContent = texto; }
    btn.addEventListener('pointerdown', e => { btn.setPointerCapture(e.pointerId); empezar(); });
    btn.addEventListener('pointerup', soltar); btn.addEventListener('pointercancel', soltar); btn.addEventListener('lostpointercapture', soltar);
    btn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); empezar(); } });
    btn.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') soltar(); });
    btn.addEventListener('click', e => e.preventDefault());
    btn.closest('dialog') && btn.closest('dialog').addEventListener('close', reiniciar);
  }
  // «Copiar»: un toque copia el texto; se llena de violeta, dice «Copiada» y sale la cápsula «Lista para pegar»
  async function copiarTexto(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch {}
    const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); return ok;
  }
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-copiar]'); if (!b || b.classList.contains('copiando')) return;
    const t = b.dataset.copiar;
    if (!(await copiarTexto(t))) return aviso('No se pudo copiar. Escríbela a mano: ' + t, true);
    b.classList.add('copiando');
    setTimeout(() => {
      b.classList.add('hecho'); b.querySelector('.m-icono').innerHTML = ICONO_OK; b.querySelector('.m-txt').textContent = 'Copiada';
      const chip = document.createElement('span'); chip.className = 'chip-copia'; chip.innerHTML = `<i></i>Lista para pegar`; b.appendChild(chip); burbujas(b);
    }, 380);
    setTimeout(() => { b.classList.remove('copiando', 'hecho'); b.querySelector('.m-icono').innerHTML = ICONO_COPIAR; b.querySelector('.m-txt').textContent = t; b.querySelector('.chip-copia')?.remove(); }, 2200);
  });

  // ---------- imágenes en vivo de OBS ----------
  let medioCuando = Date.now(), medioUltimo = '';   // cuándo llegó el último estado del motor (para calcular en qué segundo va el video)
  function cargarCaptura(img, escena, ancho) {
    return new Promise(ok => {
      if (!escena || !E.obs.conectado) return ok(false);
      const n = new Image();
      n.onload = () => { img.src = n.src; img.hidden = false; ok(true); };
      n.onerror = () => ok(false);
      n.src = `/api/captura?e=${encodeURIComponent(escena)}&w=${ancho}&t=${Date.now()}`;
    });
  }
  // Un monitor (Próxima o Al aire). Los videos subidos se muestran desde el archivo, también en Al aire:
  // así se ven fluidos (las fotos del motor llegan a pocas por segundo y con retraso).
  // En Al aire el video del archivo sigue al del motor: play, pausa y el segundo en que va.
  async function pintarMonitor(id, escena, ancho, textoVacio) {
    const p = $(id), img = p.querySelector('img'), sin = p.querySelector('.sin');
    const medio = (E.medios || []).find(m => m.escena === escena && m.tipo === 'video');
    let video = p.querySelector('video:not(.nuevo)');
    if (medio) {
      const src = '/medios/' + encodeURIComponent(medio.archivo), alAire = id === 'monAire';
      if (!video) { video = document.createElement('video'); video.muted = true; video.playsInline = true; p.insertBefore(video, sin); }
      video.loop = !alAire || !!medio.bucle;
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; if (!alAire) video.play().catch(() => {}); }
      if (alAire) seguirMotor(video);
      img.hidden = true; sin.hidden = true; return;
    }
    if (video) video.remove();
    if (!escena) { img.hidden = true; sin.textContent = textoVacio; sin.hidden = false; return; }
    const bien = await cargarCaptura(img, escena, ancho);
    if (escena !== (id === 'monPrevia' ? E.obs.previa : E.obs.programa)) return;   // cambió mientras cargaba
    if (bien) sin.hidden = true;
    else { img.hidden = true; sin.textContent = E.obs.conectado ? `Sin imagen de «${escena}»` : 'Esperando al motor de video…'; sin.hidden = false; }
  }
  // el video de Al aire va al mismo segundo que el del motor (se corrige si se aleja más de medio segundo)
  function seguirMotor(v) {
    const m = E.obs.medio; if (!m) { if (v.paused) v.play().catch(() => {}); return; }
    const pos = m.estado === 'play' ? m.pos + (Date.now() - medioCuando) : m.pos;
    if (m.dur && Math.abs(v.currentTime * 1000 - pos) > 500 && v.readyState > 0) v.currentTime = Math.min(pos, m.dur) / 1000;
    if (m.estado === 'play') { if (v.paused) v.play().catch(() => {}); } else if (!v.paused) v.pause();
  }
  // Al cambiar lo que está al aire, la ventana Al aire pasa suave de la imagen anterior a la nueva
  // (con transparencia, sin negro): la imagen vieja se desvanece encima mientras la nueva ya se mueve.
  let aireAnterior = null, aireGracia = 0;
  function fundirAire() {
    const p = $('monAire'), prev = $('monPrevia'), dur = +((E.ajustes || {}).duracion) || 1000;
    p.querySelectorAll('.capa-fundido').forEach(c => c.remove());
    const viejoVid = p.querySelector('video:not(.nuevo)'), viejo = p.querySelector('img');
    let capa = null;
    if (viejoVid && viejoVid.readyState >= 2) {   // lo que salía era un video: se congela su último cuadro
      capa = document.createElement('canvas'); capa.width = viejoVid.videoWidth || 640; capa.height = viejoVid.videoHeight || 360;
      try { capa.getContext('2d').drawImage(viejoVid, 0, 0, capa.width, capa.height); } catch { capa = null; }
    } else if (viejo && !viejo.hidden && viejo.src) { capa = viejo.cloneNode(); capa.removeAttribute('hidden'); }
    if (viejoVid) viejoVid.remove();
    if (capa) {
      capa.className = 'capa-fundido'; capa.style.animationDuration = dur + 'ms';
      p.appendChild(capa); capa.addEventListener('animationend', () => capa.remove());
    }
    // lo nuevo, ya en movimiento: si es un video, sigue desde donde iba en Próxima; si es cámara o foto,
    // se pone la última imagen de Próxima y enseguida siguen llegando las del motor
    const pv = prev.querySelector('video'), pi = prev.querySelector('img');
    p.querySelectorAll('video.nuevo').forEach(v => v.remove());
    if (pv && pv.src) {
      const v = document.createElement('video'); v.className = 'nuevo'; v.muted = true; v.playsInline = true;
      v.src = pv.src; v.dataset.src = pv.dataset.src || ''; v.currentTime = pv.currentTime || 0; v.play().catch(() => {});
      p.insertBefore(v, p.querySelector('.sin')); if (viejo) viejo.hidden = true;
      aireGracia = Date.now() + 1200;   // hasta que el motor diga en qué segundo va
    } else {
      if (pi && !pi.hidden && pi.src && viejo) { viejo.src = pi.src; viejo.hidden = false; p.querySelector('.sin').hidden = true; }
      aireGracia = 0;
    }
  }
  // Próxima y Al aire se actualizan cada una por su lado (antes una esperaba a la otra)
  function bucleAire() {
    if (E.obs.programa !== aireAnterior) { if (aireAnterior !== null && E.obs.programa) fundirAire(); aireAnterior = E.obs.programa; }
    const p = $('monAire');
    if (Date.now() > aireGracia) p.querySelectorAll('video.nuevo').forEach(v => {
      // el video que entró en el fundido se queda como el de Al aire (sin cortes)
      if (!p.querySelector('video:not(.nuevo)') && (E.medios || []).some(m => m.escena === E.obs.programa && m.tipo === 'video')) { v.classList.remove('nuevo'); v.style.cssText = ''; }
      else v.remove();
    });
    const sigue = () => setTimeout(bucleAire, E.obs.conectado ? 15 : 1000);
    if (document.hidden || Date.now() < aireGracia) return sigue();
    pintarMonitor('monAire', E.obs.programa, 640, 'Sin imagen').then(sigue, sigue);
  }
  function buclePrevia() {
    const sigue = () => setTimeout(buclePrevia, E.obs.conectado ? 40 : 1000);
    if (document.hidden) return sigue();
    pintarMonitor('monPrevia', E.obs.previa, 480, 'Toca una escena para prepararla').then(sigue, sigue);
  }
  function bucleMonitores() { bucleAire(); buclePrevia(); }
  // miniaturas de las escenas: una foto por segundo (las fotos y videos subidos se ven desde el archivo)
  async function bucleMiniaturas() {
    if (!document.hidden) for (const d of document.querySelectorAll('#escenas .escena[data-cap]')) {
      await cargarCaptura(d.querySelector('img'), d.dataset.nombre, 240);
    }
    setTimeout(bucleMiniaturas, 1000);
  }

  // ---------- audio ----------
  const NOMBRES_AUDIO = { wasapi_input_capture: 'Micrófono o consola', wasapi_output_capture: 'Sonido de la PC', ffmpeg_source: 'Video o celular', dshow_input: 'Capturadora', ndi_source: 'NDI', coreaudio_input_capture: 'Micrófono', pulse_input_capture: 'Micrófono' };
  // el deslizador va de 0 a 100; 0 = silencio, 80 = 0 dB (volumen normal), 100 = +6 dB
  const dbAPos = db => db <= -60 ? 0 : db <= 0 ? Math.round((db + 60) / 60 * 80) : Math.round(80 + Math.min(6, db) / 6 * 20);
  const posADb = p => p <= 0 ? -100 : p <= 80 ? Math.round((p / 80 * 60 - 60) * 10) / 10 : Math.round((p - 80) / 20 * 6 * 10) / 10;
  const textoDb = db => db <= -60 ? 'Silencio' : (db > 0 ? '+' : '') + db.toFixed(1).replace('.', ',') + ' dB';
  const ICONO_MUDO = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICONO_SONIDO = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';
  let moviendo = null;   // canal que el usuario está arrastrando (no se repinta)
  const visiblesAudio = () => (E.obs.audios || []).filter(a => a.visible);
  // color del riel en ese punto: magenta → violeta → azul (como la referencia del usuario)
  const COLORES_RIEL = [[224, 16, 200], [124, 58, 237], [30, 120, 240]];
  function colorRiel(f) {
    const t = Math.max(0, Math.min(1, f)) * 2, i = Math.min(1, Math.floor(t)), k = t - i;
    const c = COLORES_RIEL[i].map((v, j) => Math.round(v + (COLORES_RIEL[i + 1][j] - v) * k));
    return `rgb(${c.join(',')})`;
  }
  const apodo = nombre => ((E.ajustes || {}).audioApodos || {})[nombre] || nombre;
  function ponerFader(tira, db) {
    const p = dbAPos(db);
    tira.style.setProperty('--vol', p + '%'); tira.style.setProperty('--punto', colorRiel(p / 100));
    const f = tira.querySelector('.fader');
    f.setAttribute('aria-valuenow', String(db)); f.setAttribute('aria-valuetext', textoDb(db));
    const v = tira.querySelector('.valor');
    v.innerHTML = db <= -60 ? '<span>Silencio</span>' : `${(db > 0 ? '+' : '') + db.toFixed(1).replace('.', ',')}<small>dB</small>`;
  }
  function pintarAudio() {
    const cont = $('mezclador'), o = E.obs, au = visiblesAudio();
    $('btnNuevoAudio').disabled = !o.conectado;
    const claves = (o.conectado ? 'c' : 'd') + au.map(a => a.nombre + a.propio + a.tipo + '>' + apodo(a.nombre)).join('|') + '#' + ((E.ajustes || {}).musicas || []).join('|');
    if (cont.dataset.claves !== claves && !cont.querySelector('.apodo-input')) {
      cont.dataset.claves = claves;
      cont.innerHTML = !o.conectado ? '<div class="vacio">Esperando al motor de video…</div>'
        : !au.length ? '<div class="vacio">Todavía no hay canales. Toca «+ Agregar audio» y elige tu micrófono o tu consola.</div>'
        : au.map(a => `<div class="tira" data-audio="${esc(a.nombre)}">
            <div class="tira-nombre">
              <button class="apodo" data-apodo="${esc(a.nombre)}" title="Toca para cambiar el nombre">${esc(apodo(a.nombre))}<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>
              <small>${esc(((E.ajustes || {}).musicas || []).includes(a.nombre) ? 'Música de fondo' : NOMBRES_AUDIO[a.tipo] || 'Audio')}</small>
            </div>
            <button class="b mudo" data-mudo="${esc(a.nombre)}"></button>
            <div class="fader" role="slider" tabindex="0" aria-label="Volumen de ${esc(apodo(a.nombre))}" aria-valuemin="-60" aria-valuemax="6">
              <div class="riel"><i class="fondo"></i><i class="vol"></i><i class="medidor"></i><i class="cero" title="0 dB"></i></div>
              <div class="bola"><i></i></div>
            </div>
            <div class="valor"></div>
            <button class="enlace ocultar" data-ocultaraudio="${esc(a.nombre)}" aria-label="Quitar ${esc(apodo(a.nombre))} del mezclador" title="Quitar del mezclador">×</button>
          </div>`).join('');
      cont.querySelectorAll('.tira').forEach(prepararFader);
    }
    cont.querySelectorAll('.tira').forEach(d => {
      const a = au.find(x => x.nombre === d.dataset.audio); if (!a) return;
      d.classList.toggle('apagado', a.mudo);
      const m = d.querySelector('.mudo');
      m.innerHTML = a.mudo ? ICONO_MUDO : ICONO_SONIDO;
      m.title = a.mudo ? 'Silenciado: toca para activar' : 'Sonando: toca para silenciar';
      m.setAttribute('aria-label', a.mudo ? `Activar ${apodo(a.nombre)}` : `Silenciar ${apodo(a.nombre)}`);
      if (d !== moviendo) ponerFader(d, a.db);
    });
  }
  // cambiar el nombre de un canal: se escribe ahí mismo; Enter guarda, Esc cancela
  function editarApodo(btn) {
    const nombre = btn.dataset.apodo, inp = document.createElement('input');
    inp.className = 'apodo-input'; inp.value = apodo(nombre); inp.maxLength = 40; inp.setAttribute('aria-label', 'Nombre del canal');
    btn.replaceWith(inp); inp.focus(); inp.select();
    let hecho = false;
    const terminar = guardar => {
      if (hecho) return; hecho = true;
      const v = inp.value.trim();
      inp.remove(); $('mezclador').dataset.claves = '';
      if (guardar && v !== apodo(nombre)) accion({ tipo: 'audioApodo', nombre, apodo: v || nombre }).catch(() => {});
      pintarAudio();
    };
    inp.onkeydown = e => { if (e.key === 'Enter') terminar(true); if (e.key === 'Escape') terminar(false); };
    inp.onblur = () => terminar(true);
  }
  // la bola se arrastra de lado con el mouse, el dedo o el lápiz; también con las flechas del teclado
  function prepararFader(tira) {
    const nombre = tira.dataset.audio, f = tira.querySelector('.fader'), riel = tira.querySelector('.riel');
    let espera = null, db = 0;
    const enviarDb = () => { clearTimeout(espera); espera = setTimeout(() => accion({ tipo: 'audioVolumen', nombre, db }).catch(() => {}), 50); };
    const desdeX = x => {
      const r = riel.getBoundingClientRect();
      const p = Math.max(0, Math.min(100, (x - r.left) / r.width * 100));
      db = posADb(Math.round(p)); ponerFader(tira, db); enviarDb();
    };
    f.onpointerdown = e => { moviendo = tira; f.setPointerCapture(e.pointerId); tira.classList.add('tocando'); desdeX(e.clientX); };
    f.onpointermove = e => { if (moviendo === tira) desdeX(e.clientX); };
    f.onpointerup = f.onpointercancel = () => { moviendo = null; tira.classList.remove('tocando'); };
    f.ondblclick = () => { db = 0; ponerFader(tira, 0); enviarDb(); };
    f.onkeydown = e => {
      const pasos = { ArrowUp: 2, ArrowRight: 2, ArrowDown: -2, ArrowLeft: -2, PageUp: 10, PageDown: -10 };
      if (!(e.key in pasos)) return;
      e.preventDefault();
      const actual = dbAPos(+f.getAttribute('aria-valuenow') || 0);
      db = posADb(Math.max(0, Math.min(100, actual + pasos[e.key]))); ponerFader(tira, db); enviarDb();
    };
  }
  // barras de audio del centro (izquierda y derecha), de -60 a 0 dB
  const pctVu = v => v > 0 ? Math.max(0, Math.min(100, (20 * Math.log10(v) + 60) / 60 * 100)) : 0;
  function pintarNiveles(n) {
    const mz = n.__mezcla || [0, 0];
    document.querySelectorAll('#mezclador .tira').forEach(d => {
      const v = n[d.dataset.audio] || 0;
      d.style.setProperty('--nivel', (v > 0 ? dbAPos(20 * Math.log10(v)) : 0) + '%');
    });
  }
  // ventana «Agregar audio»: canales de OBS que no se ven + crear una entrada nueva
  function abrirAgregarAudio() {
    const ocultos = (E.obs.audios || []).filter(a => !a.visible);
    $('listaOcultos').innerHTML = ocultos.length ? ocultos.map(a => `<div class="canal-oculto"><span><b>${esc(a.nombre)}</b><small>${esc(((E.ajustes || {}).musicas || []).includes(a.nombre) ? 'Música de fondo' : NOMBRES_AUDIO[a.tipo] || 'Audio')}</small></span>
        <button class="b pildora" data-veraudio="${esc(a.nombre)}">Mostrar</button></div>`).join('')
      : '<p class="nota">Todos los canales ya están en el mezclador.</p>';
    $('dlgAudio').showModal();
  }
  $('btnNuevoAudio').onclick = abrirAgregarAudio;
  $('btnEntradaNueva').onclick = () => { $('dlgAudio').close(); abrirNuevaCamara('audio'); };

  // ---------- secciones (barra de la izquierda) ----------
  function verVista(v) {
    document.querySelectorAll('nav.lado [data-vista]').forEach(b => {
      const si = b.dataset.vista === v; b.classList.toggle('activo', si);
      if (si) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    $('vistaVivo').hidden = v !== 'vivo';
    $('tituloVista').textContent = v === 'audio' ? 'Audio' : 'Transmisión en vivo';
    $('franjaTexto').textContent = v === 'audio' ? 'AUDIO' : 'EN VIVO';
  }
  document.querySelectorAll('nav.lado [data-vista]').forEach(b => { b.onclick = () => { verVista(b.dataset.vista); cerrarLado(); }; });

  // la barra se abre al pasar el mouse; en pantallas táctiles, tocando MMM
  const lado = $('lado');
  const abrirLado = () => { lado.classList.add('abierto'); $('btnLado').setAttribute('aria-expanded', 'true'); };
  function cerrarLado() { lado.classList.remove('abierto'); $('btnLado').setAttribute('aria-expanded', 'false'); }
  const conMouse = matchMedia('(hover: hover) and (pointer: fine)');
  lado.addEventListener('mouseenter', () => { if (conMouse.matches) abrirLado(); });
  lado.addEventListener('mouseleave', () => { if (conMouse.matches) cerrarLado(); });
  $('btnLado').onclick = () => lado.classList.contains('abierto') ? cerrarLado() : abrirLado();
  const verSub = si => { $('subAnadir').hidden = !si; $('btnAnadir').setAttribute('aria-expanded', String(si)); };
  $('btnAnadir').onclick = () => { const si = $('subAnadir').hidden; verSub(si); if (si) abrirLado(); };
  document.addEventListener('pointerdown', e => { if (!lado.contains(e.target) && !e.target.closest('dialog')) { cerrarLado(); verSub(false); } });
  $('subAnadir').addEventListener('click', e => { if (e.target.closest('button')) { cerrarLado(); verSub(false); } });
  $('anadirMedio').onclick = () => $('archivoMedio').click();
  $('anadirBanner').onclick = () => abrirBanner(null);
  $('anadirAudio').onclick = () => abrirNuevaCamara('audio');
  $('anadirMusica').onclick = () => $('archivoMusica').click();
  $('archivoMusica').onchange = async () => {
    const archivos = [...$('archivoMusica').files]; $('archivoMusica').value = '';
    for (const f of archivos) {
      aviso(`Subiendo «${f.name}»…`);
      try {
        const r = await fetch('/api/musica', { method: 'POST', headers: { 'X-Nombre': encodeURIComponent(f.name) }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo subir.');
        aviso(`«${j.nombre}» está en el audio, en silencio: toca el altavoz para que suene`);
      } catch (e) { aviso(e.message, true); }
    }
  };


  // ---------- eventos del servidor ----------
  function conectar() {
    const es = new EventSource('/api/eventos');
    es.addEventListener('todo', e => { E = JSON.parse(e.data); pintar(); });
    es.addEventListener('obs', e => { E.obs = JSON.parse(e.data); const mm = JSON.stringify(E.obs.medio || null); if (mm !== medioUltimo) { medioUltimo = mm; medioCuando = Date.now(); } pintar(); });
    es.addEventListener('graficos', e => { E.graficos = JSON.parse(e.data); pintarGraficos(); });
    es.addEventListener('medios', e => { E.medios = JSON.parse(e.data); pintar(); });
    es.addEventListener('niveles', e => pintarNiveles(JSON.parse(e.data)));
    es.onerror = () => { es.close(); setTimeout(conectar, 2000); };
  }

  // ---------- efectos: onda al tocar un botón ----------
  const CON_ONDA = 'button.pildora, button.b, .escena .toca, .lado .sub button, .banner .mostrar';
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest(CON_ONDA); if (!t || t.disabled) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cs = getComputedStyle(t);
    if (cs.position === 'static') t.style.position = 'relative';
    t.style.overflow = 'hidden';
    const r = t.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
    const o = document.createElement('span');
    o.className = 'onda';
    o.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    t.appendChild(o);
    setTimeout(() => o.remove(), 650);
  });
  // destello en Corte y Transición
  document.querySelectorAll('.centro .pildora').forEach(b => b.addEventListener('click', () => {
    b.classList.remove('disparo'); void b.offsetWidth; b.classList.add('disparo');
  }));

  // ---------- controles del video al aire (play, pausa, atrás, adelante, detener) ----------
  const mmss = ms => { const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  let vidDato = null, vidCuando = 0;
  function pintarVideo() {
    const m = E.obs.medio, c = $('ctlVideo');
    c.hidden = !m;
    if (!m) { vidDato = null; return; }
    vidDato = m; vidCuando = Date.now();
    const sonando = m.estado === 'play';
    c.classList.toggle('sonando', sonando);
    $('vidPlay').setAttribute('aria-label', sonando ? 'Pausa' : 'Play');
    $('vidPlay').classList.toggle('apretado', !sonando);
    reloj();
  }
  function reloj() {
    const m = vidDato; if (!m) return;
    const pos = m.estado === 'play' ? Math.min(m.dur || Infinity, m.pos + (Date.now() - vidCuando)) : m.pos;
    const f = m.dur ? Math.max(0, Math.min(1, pos / m.dur)) : 0;
    $('vidPos').textContent = mmss(pos); $('vidDur').textContent = m.dur ? mmss(m.dur) : '–:––';
    $('vidRiel').style.setProperty('--f', (f * 100).toFixed(2) + '%');
    $('vidRiel').setAttribute('aria-valuenow', String(Math.round(f * 100)));
  }
  setInterval(reloj, 250);
  // botones del video: la orden va al motor y el estado vuelve en E.obs.medio
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-vid]'); if (!b) return;
    const m = E.obs.medio || {}, a = b.dataset.vid;
    const orden = a === 'play' ? (m.estado === 'play' ? 'pausa' : 'play') : (a === 'atras' || a === 'adelante') ? 'saltar' : a;
    const valor = a === 'atras' ? -10000 : a === 'adelante' ? 10000 : 0;
    accion({ tipo: 'medioControl', accion: orden, valor }).catch(() => {});
  });
  // tocar la barra del tiempo lleva el video a ese punto; flechas: 5 s
  $('vidRiel').addEventListener('pointerdown', e => {
    const m = E.obs.medio; if (!m || !m.dur) return;
    const r = $('vidRiel').getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    vidDato = { ...m, pos: f * m.dur }; vidCuando = Date.now(); reloj();
    accion({ tipo: 'medioControl', accion: 'ir', valor: f * m.dur }).catch(() => {});
  });
  $('vidRiel').addEventListener('keydown', e => {
    const p = { ArrowLeft: -5000, ArrowRight: 5000 }[e.key]; if (!p) return;
    e.preventDefault(); accion({ tipo: 'medioControl', accion: 'saltar', valor: p }).catch(() => {});
  });

  // ---------- música o audio de fondo: play, pausa, atrás, adelante, detener ----------
  // Sale en la columna del medio cuando hay alguna música. Con varias, tocar el nombre pasa a la siguiente.
  let musElegida = '', musDato = null, musCuando = 0;
  const musActual = () => (E.obs.musicas || []).find(m => m.nombre === musElegida) || null;
  function pintarMusica() {
    const lista = E.obs.musicas || [], c = $('ctlMusica');
    if (!lista.some(m => m.nombre === musElegida)) musElegida = (lista.find(m => m.estado === 'play') || lista[0] || {}).nombre || '';
    const m = musActual();
    c.hidden = !m;
    if (!m) { musDato = null; return; }
    if (JSON.stringify(m) !== JSON.stringify(musDato)) { musDato = m; musCuando = Date.now(); }
    const sonando = m.estado === 'play', b = $('musNombre');
    b.querySelector('span').textContent = apodo(m.nombre);
    b.classList.toggle('varias', lista.length > 1);
    b.title = lista.length > 1 ? 'Toca para elegir otra música' : 'Música de fondo';
    c.classList.toggle('sonando', sonando);
    $('musPlay').setAttribute('aria-label', sonando ? 'Pausar la música' : 'Tocar la música');
    $('musPlay').classList.toggle('apretado', !sonando);
    relojMusica();
  }
  function relojMusica() {
    const m = musDato; if (!m) return;
    const pos = m.estado === 'play' ? Math.min(m.dur || Infinity, m.pos + (Date.now() - musCuando)) : m.pos;
    const f = m.dur ? Math.max(0, Math.min(1, pos / m.dur)) : 0;
    $('musPos').textContent = mmss(pos); $('musDur').textContent = m.dur ? mmss(m.dur) : '–:––';
    $('musRiel').style.setProperty('--f', (f * 100).toFixed(2) + '%');
    $('musRiel').setAttribute('aria-valuenow', String(Math.round(f * 100)));
  }
  setInterval(relojMusica, 250);
  $('musNombre').onclick = () => {
    const lista = E.obs.musicas || []; if (lista.length < 2) return;
    const i = lista.findIndex(m => m.nombre === musElegida);
    musElegida = lista[(i + 1) % lista.length].nombre; musDato = null; pintarMusica();
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-mus]'); if (!b) return;
    const m = musActual(); if (!m) return;
    const a = b.dataset.mus;
    const orden = a === 'play' ? (m.estado === 'play' ? 'pausa' : 'play') : (a === 'atras' || a === 'adelante') ? 'saltar' : a;
    const valor = a === 'atras' ? -10000 : a === 'adelante' ? 10000 : 0;
    accion({ tipo: 'medioControl', fuente: m.nombre, accion: orden, valor }).catch(() => {});
  });
  $('musRiel').addEventListener('pointerdown', e => {
    const m = musActual(); if (!m || !m.dur) return;
    const r = $('musRiel').getBoundingClientRect(), f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    musDato = { ...m, pos: f * m.dur }; musCuando = Date.now(); relojMusica();
    accion({ tipo: 'medioControl', fuente: m.nombre, accion: 'ir', valor: f * m.dur }).catch(() => {});
  });
  $('musRiel').addEventListener('keydown', e => {
    const p = { ArrowLeft: -5000, ArrowRight: 5000 }[e.key], m = musActual(); if (!p || !m) return;
    e.preventDefault(); accion({ tipo: 'medioControl', fuente: m.nombre, accion: 'saltar', valor: p }).catch(() => {});
  });

  // doble clic en el nombre de una escena: se cambia ahí mismo (Enter guarda, Esc cancela)
  $('escenas').addEventListener('dblclick', e => {
    const sp = e.target.closest('.escena .nom span'); if (!sp) return;
    const d = sp.closest('.escena'), viejo = d.dataset.nombre, inp = document.createElement('input');
    inp.className = 'apodo-input nom-input'; inp.value = viejo; inp.maxLength = 60; inp.setAttribute('aria-label', 'Nombre de la escena');
    sp.replaceWith(inp); inp.focus(); inp.select();
    let hecho = false;
    const terminar = guardar => {
      if (hecho) return; hecho = true;
      const v = inp.value.trim(); inp.replaceWith(sp);
      if (guardar && v && v !== viejo) accion({ tipo: 'renombrarEscena', escena: viejo, nuevo: v }).catch(() => {});
    };
    inp.onkeydown = ev => { if (ev.key === 'Enter') terminar(true); if (ev.key === 'Escape') terminar(false); ev.stopPropagation(); };
    inp.onblur = () => terminar(true);
    inp.onclick = ev => ev.stopPropagation();
  });

  // ---------- ventanas acoplables (todo menos lo de arriba: pantallas, audio y transiciones) ----------
  // Se arrastran por el título a otro lugar o a la otra columna, se pliegan con «–», se cambia su alto
  // tirando del borde de abajo y el ancho de la columna derecha con la raya del medio. Se recuerda en cada PC o tableta.
  const DISPOSICION = 'mmmlive.paneles';
  const leerDisp = () => { try { return JSON.parse(localStorage.getItem(DISPOSICION)) || {}; } catch { return {}; } };
  function guardarDisp() {
    const d = { docks: {}, alto: {}, plegado: [], ancho: parseInt($('vistaVivo').style.getPropertyValue('--ancho-der')) || null };
    document.querySelectorAll('[data-dock]').forEach(k => { d.docks[k.dataset.dock] = [...k.querySelectorAll(':scope > .panel')].map(p => p.dataset.panel); });
    document.querySelectorAll('.panel').forEach(p => {
      if (p.style.height) d.alto[p.dataset.panel] = parseInt(p.style.height);
      if (p.classList.contains('plegado')) d.plegado.push(p.dataset.panel);
    });
    try { localStorage.setItem(DISPOSICION, JSON.stringify(d)); } catch {}
    pedirAjuste();
  }
  function prepararPaneles() {
    const d = leerDisp();
    const porId = Object.fromEntries([...document.querySelectorAll('.panel')].map(p => [p.dataset.panel, p]));
    for (const [dock, lista] of Object.entries(d.docks || {})) {
      const k = document.querySelector(`[data-dock="${dock}"]`); if (!k) continue;
      lista.forEach(id => { if (porId[id]) k.appendChild(porId[id]); });
    }
    if (d.ancho) $('vistaVivo').style.setProperty('--ancho-der', d.ancho + 'px');
    Object.values(porId).forEach(p => {
      const cab = p.querySelector('.cab'), h2 = cab.querySelector('h2');
      const asa = document.createElement('button');
      asa.className = 'asa'; asa.type = 'button'; asa.title = 'Arrastra para mover esta ventana';
      asa.setAttribute('aria-label', 'Mover la ventana ' + h2.textContent);
      asa.innerHTML = '<svg viewBox="0 0 12 18" width="9" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></g></svg>';
      cab.insertBefore(asa, h2);
      const plegar = document.createElement('button');
      plegar.className = 'plegar'; plegar.type = 'button';
      cab.appendChild(plegar);
      const ponerPlegado = si => { p.classList.toggle('plegado', si); plegar.textContent = si ? '+' : '–'; plegar.title = si ? 'Abrir' : 'Achicar';
        plegar.setAttribute('aria-label', (si ? 'Abrir ' : 'Achicar ') + h2.textContent); plegar.setAttribute('aria-expanded', String(!si)); };
      ponerPlegado((d.plegado || []).includes(p.dataset.panel));
      plegar.onclick = () => { ponerPlegado(!p.classList.contains('plegado')); guardarDisp(); };
      if (d.alto && d.alto[p.dataset.panel]) p.style.height = d.alto[p.dataset.panel] + 'px';
      // cambiar el alto: tirar del borde de abajo; doble clic = alto automático
      const tir = document.createElement('div');
      tir.className = 'tirador'; tir.title = 'Arrastra para cambiar el alto · doble clic: automático';
      p.appendChild(tir);
      tir.onpointerdown = e => {
        e.preventDefault(); tir.setPointerCapture(e.pointerId);
        const y0 = e.clientY, h0 = p.offsetHeight, z = parseFloat($('vistaVivo').style.zoom) || 1;
        tir.onpointermove = ev => { p.style.height = Math.max(70, h0 + (ev.clientY - y0) / z) + 'px'; };
        tir.onpointerup = tir.onpointercancel = () => { tir.onpointermove = null; guardarDisp(); };
      };
      tir.ondblclick = () => { p.style.height = ''; guardarDisp(); };
      // mover: arrastrar por el asa ⠿
      asa.onpointerdown = e => {
        e.preventDefault(); asa.setPointerCapture(e.pointerId);
        const marca = document.createElement('div'); marca.className = 'hueco';
        marca.style.height = p.offsetHeight + 'px';
        const r = p.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        p.parentNode.insertBefore(marca, p);
        p.classList.add('volando'); p.style.width = r.width + 'px';
        const mover = ev => {
          p.style.left = (ev.clientX - dx) + 'px'; p.style.top = (ev.clientY - dy) + 'px';
          p.style.visibility = 'hidden'; const bajo = document.elementFromPoint(ev.clientX, ev.clientY); p.style.visibility = '';
          const dock = bajo && bajo.closest('[data-dock]'); if (!dock) return;
          const otros = [...dock.querySelectorAll(':scope > .panel:not(.volando)')];
          const antes = otros.find(o => { const b = o.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
          if (antes) { if (marca.nextSibling !== antes) dock.insertBefore(marca, antes); }
          else if (dock.lastElementChild !== marca) dock.appendChild(marca);
        };
        mover(e);
        asa.onpointermove = mover;
        asa.onpointerup = asa.onpointercancel = () => {
          asa.onpointermove = null;
          marca.replaceWith(p);
          p.classList.remove('volando'); p.style.left = p.style.top = p.style.width = '';
          guardarDisp();
        };
      };
    });
    // ancho de la columna derecha
    const div = $('divisor');
    div.onpointerdown = e => {
      e.preventDefault(); div.setPointerCapture(e.pointerId);
      const g = $('vistaVivo'), x0 = e.clientX, z = parseFloat(g.style.zoom) || 1;
      const w0 = document.querySelector('[data-dock="der"]').offsetWidth;
      div.onpointermove = ev => g.style.setProperty('--ancho-der', Math.max(240, Math.min(620, w0 - (ev.clientX - x0) / z)) + 'px');
      div.onpointerup = div.onpointercancel = () => { div.onpointermove = null; guardarDisp(); };
    };
    div.ondblclick = () => { $('vistaVivo').style.removeProperty('--ancho-der'); guardarDisp(); };
    div.onkeydown = e => {
      const paso = { ArrowLeft: 20, ArrowRight: -20 }[e.key]; if (!paso) return;
      const g = $('vistaVivo'), w = document.querySelector('[data-dock="der"]').offsetWidth;
      g.style.setProperty('--ancho-der', Math.max(240, Math.min(620, w + paso)) + 'px'); guardarDisp();
    };
  }

  // ---------- todo cabe en la ventana ----------
  // Si el contenido no entra, se achica un poco toda la zona de abajo (zoom) en vez de mostrar barras para subir y bajar.
  let ajusteEspera = null;
  function ajustarAlto() {
    const g = $('vistaVivo'); if (!g || g.hidden) return;
    if (window.innerWidth <= 1180) { g.style.zoom = ''; return; }   // en la tableta la página baja normal
    let z = 1; g.style.zoom = '1';
    // primero se achican un poco las ventanas Próxima y Al aire (hasta 85 % del ancho) para no achicar el texto
    const mon = g.querySelector('.monitores'), col = mon && mon.closest('.col');
    if (mon) {
      mon.style.maxWidth = '';
      const sobra = col.scrollHeight - col.clientHeight, alto = mon.offsetHeight, ancho = mon.offsetWidth;
      if (sobra > 0 && alto > 0) mon.style.maxWidth = Math.max(ancho * 0.85, ancho * (alto - sobra) / alto) + 'px';
    }
    for (let i = 0; i < 10; i++) {
      const r = Math.max(...[...g.querySelectorAll(':scope > .col')].map(c => c.scrollHeight / Math.max(1, c.clientHeight)));
      if (r <= 1.002 || z <= 0.6) break;
      z = Math.max(0.6, z / Math.min(r, 1.15) - 0.005); g.style.zoom = String(z.toFixed(3));
    }
    g.querySelectorAll(':scope > .col').forEach(c => { c.scrollTop = 0; });
  }
  const pedirAjuste = () => { clearTimeout(ajusteEspera); ajusteEspera = setTimeout(ajustarAlto, 120); };
  window.addEventListener('resize', pedirAjuste);
  new MutationObserver(pedirAjuste).observe($('vistaVivo'), { childList: true, subtree: true });
  document.fonts && document.fonts.ready.then(pedirAjuste);
  prepararPaneles();
  pedirAjuste();

  // ---------- clics ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.matches('[data-cerrar]')) return t.closest('dialog').close();
    if (t.dataset.escena) return accion({ tipo: 'previa', escena: t.dataset.escena }).catch(() => {});
    if (t.dataset.escenatoca) {
      const n = t.dataset.escenatoca;
      if (n === E.obs.previa && n !== E.obs.programa) return hacerTransicion();   // segundo toque: al aire
      return accion({ tipo: 'previa', escena: n }).catch(() => {});
    }
    if (t.dataset.arco !== undefined) {   // con mouse ya se abrió al pasar por encima: el toque no lo cierra
      const d = t.closest('.escena'), abrir = !d.classList.contains('abierto');
      if (!abrir && ultimoPuntero !== 'touch') d.dataset.cerradoMano = '1';   // la × lo cierra; no se vuelve a abrir hasta salir de la escena
      else delete d.dataset.cerradoMano;
      return arco(d, abrir);
    }
    if (t.dataset.arcosig !== undefined) { const d = t.closest('.escena'), n = d.querySelectorAll('.gb[data-egraf]').length; d.dataset.pag = (+(d.dataset.pag || 0) + 1) % Math.ceil(n / (ARCO_MAX - 1)); colocarArco(d); return arco(d, true); }
    if (t.dataset.apodo) return editarApodo(t);
    if (t.dataset.egraf) return accion({ tipo: 'escenaGrafico', escena: t.dataset.eesc, grafico: t.dataset.egraf }).catch(() => {});
    if (t.dataset.quitaresc) {
      const n = t.dataset.quitaresc;
      if (n === E.obs.programa) return aviso('Esa escena está al aire. Primero saca otra al aire y después quítala.');
      if (confirm(`¿Quitar «${n}»? `)) accion({ tipo: 'quitarEscena', escena: n }).catch(() => {});
      return;
    }
    if (t.dataset.opciones) return abrirEscena(t.dataset.opciones);
    if (t.dataset.efecto) { efecto = t.dataset.efecto; try { localStorage.setItem('mmmlive.efecto', efecto); } catch {} return pintarEfecto(); }
    if (t.dataset.trans) return accion({ tipo: 'transicion', transicion: t.dataset.trans }).catch(() => {});
    if (t.dataset.dur) { E.ajustes.duracion = +t.dataset.dur; pintar(); return accion({ tipo: 'duracion', duracion: +t.dataset.dur }).catch(() => {}); }
    if (t.dataset.quitar) {
      if (confirm(`¿Quitar la cámara «${t.dataset.quitar}»? `)) accion({ tipo: 'quitarCamara', escena: t.dataset.quitar }).catch(() => {});
      return;
    }
    if (t.dataset.mudo) { const a = (E.obs.audios || []).find(x => x.nombre === t.dataset.mudo); return accion({ tipo: 'audioMudo', nombre: t.dataset.mudo, mudo: !(a && a.mudo) }).catch(() => {}); }
    if (t.dataset.ocultaraudio) {
      const a = (E.obs.audios || []).find(x => x.nombre === t.dataset.ocultaraudio);
      if (a && a.propio) { if (confirm(`¿Borrar la entrada «${a.nombre}»?`)) accion({ tipo: 'quitarAudio', nombre: a.nombre }).catch(() => {}); }
      else accion({ tipo: 'audioVer', nombre: t.dataset.ocultaraudio, ver: false }).catch(() => {});
      return;
    }
    if (t.dataset.veraudio) { t.disabled = true; accion({ tipo: 'audioVer', nombre: t.dataset.veraudio, ver: true }).then(() => t.closest('.canal-oculto').remove()).catch(() => { t.disabled = false; }); return; }
    if (t.dataset.clase) return abrirNuevaCamara(t.dataset.clase);
    if (t.dataset.ajustar) return abrirMedio(t.dataset.ajustar);
    if (t.dataset.estilo) return accion({ tipo: 'bannerEstilo', estilo: t.dataset.estilo }).catch(() => {});
    if (t.dataset.banner) return accion({ tipo: 'bannerMostrar', id: t.dataset.banner }).catch(() => {});
    if (t.dataset.editar) return abrirBanner(t.dataset.editar);
    if (t.dataset.esq) return accion({ tipo: 'logo', esquina: t.dataset.esq }).catch(() => {});
  });

  // interruptor OFF / ON de la transmisión: se desliza la perilla o se toca
  function cambiarVivo() {
    if (E.obs.vivo && !confirm('¿Terminar la transmisión en vivo?')) return;
    const sw = $('btnVivo'); sw.classList.toggle('on', !E.obs.vivo);   // se mueve ya; el estado real llega después
    accion({ tipo: 'vivo', encender: !E.obs.vivo }).catch(() => sw.classList.toggle('on', !!E.obs.vivo));
  }
  {
    const sw = $('btnVivo'), per = sw.querySelector('.manija');
    let x0 = null, recorrido = 0, movido = false;
    per.addEventListener('pointerdown', e => {
      if (sw.disabled) return;
      x0 = e.clientX; movido = false; recorrido = sw.clientWidth - per.offsetWidth - 8;
      per.setPointerCapture(e.pointerId);
    });
    per.addEventListener('pointermove', e => {
      if (x0 == null) return;
      const dx = e.clientX - x0; if (Math.abs(dx) > 4) movido = true;
      if (!movido) return;
      sw.classList.add('arrastrando');
      // 0 = perilla a la derecha (OFF), 1 = a la izquierda (ON)
      const base = E.obs.vivo ? 1 : 0, f = Math.max(0, Math.min(1, base - dx / recorrido));
      sw.style.setProperty('--arrastre', f.toFixed(3));
    });
    const soltar = () => {
      if (x0 == null) return; x0 = null;
      if (!movido) return;
      const f = parseFloat(sw.style.getPropertyValue('--arrastre')) || 0;
      sw.classList.remove('arrastrando'); sw.style.removeProperty('--arrastre');
      sw.dataset.sinClic = '1'; setTimeout(() => delete sw.dataset.sinClic, 50);
      if ((f > 0.5) !== !!E.obs.vivo) cambiarVivo();
    };
    per.addEventListener('pointerup', soltar); per.addEventListener('pointercancel', soltar);
    sw.onclick = () => { if (!sw.dataset.sinClic) cambiarVivo(); };
  }
  $('btnGrabar').onclick = () => accion({ tipo: 'grabar', encender: !E.obs.grabando }).catch(() => {});

  // ---------- nueva cámara ----------
  let claseNueva = 'celular';
  function abrirNuevaCamara(clase) {
    claseNueva = clase;
    $('dlgCamTitulo').textContent = { celular: 'Nuevo celular (SRT)', usb: 'Nueva cámara', hdmi: 'Nueva cámara HDMI', ndi: 'Nueva cámara NDI', audio: 'Nuevo micrófono o consola' }[clase];
    $('camNombre').value = clase === 'audio' ? 'Consola' : '';
    $('dlgCamara').showModal(); $('camNombre').focus();
  }
  $('camNombre').onkeydown = e => { if (e.key === 'Enter') $('camCrear').click(); };
  $('camCrear').onclick = async () => {
    const b = $('camCrear'); b.disabled = true;
    try {
      const audio = claseNueva === 'audio';
      const r = await accion(audio ? { tipo: 'agregarAudio', nombre: $('camNombre').value } : { tipo: 'agregarCamara', clase: claseNueva, nombre: $('camNombre').value });
      $('dlgCamara').close();
      mostrarListo(Object.assign(r, { audio }));
    } catch {} finally { b.disabled = false; }
  };
  function mostrarListo(r) {
    const ips = E.red.ips && E.red.ips.length ? E.red.ips : ['IP-de-esta-PC'];
    let h = '';
    if (r.puerto) {
      h = `<p>En el celular, abre <b>Moblin</b> o <b>Larix</b> y crea una transmisión SRT con esta dirección:</p>
        ${ips.map(ip => botonCopiar('srt://' + ip + ':' + r.puerto)).join('')}
        <p class="nota">Modo «Caller», latencia 300 ms. Si hay varias direcciones, usa la del mismo WiFi que el celular.</p>`;
    } else if (r.lista) {
      const video = r.lista === 'video_device_id';
      const que = r.audio ? 'micrófono o consola' : r.lista === 'ndi_source_name' ? 'cámara NDI' : 'cámara o capturadora';
      h = r.opciones.length
        ? `<label for="aparato">¿Qué ${que} es?</label>
           <select id="aparato">${r.opciones.map(o => `<option value="${esc(o.valor)}"${o.valor === r.actual ? ' selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>`
        : r.audio ? '<p>Windows no muestra ninguna entrada de audio. Conecta la consola o el micrófono por USB y vuelve a intentarlo.</p>'
        : r.lista === 'ndi_source_name' ? '<p>No se encontraron cámaras NDI (hace falta tener instalado NDI y DistroAV).</p>'
        : '<p>No se encontró ninguna cámara ni capturadora. Conéctala por USB, espera unos segundos y toca «Buscar otra vez».</p>';
      if (video && r.opciones.length) h += `<label for="resolucion">Resolución</label>
           <select id="resolucion"><option value="">Automática</option>${['1920x1080', '1280x720', '3840x2160'].map(x => `<option value="${x}"${x === r.resolucion ? ' selected' : ''}>${x.replace('x', ' × ')}</option>`).join('')}</select>
           <p class="nota">¿Se ve negra? Elige <b>1920 × 1080</b> y toca «Reiniciar cámara». Una capturadora solo la puede usar un programa a la vez: cierra vMix, Elgato Studio, Camera Hub, Zoom u OBS (o quita ahí la cámara) y toca «Reiniciar cámara».</p>`;
      if (!r.audio && r.nombre) h += `<div class="botones" style="justify-content:flex-start;margin-top:8px"><button class="b pildora" id="aparatoBuscar">Buscar otra vez</button>${video && r.opciones.length ? '<button class="b pildora" id="aparatoReiniciar">Reiniciar cámara</button>' : ''}</div>`;
    }
    $('listoTitulo').textContent = r.audio ? `«${r.nombre}» lista` : r.existente ? `«${r.nombre}»` : `«${r.nombre}» agregada`;
    if (r.audio && r.opciones && r.opciones.length) h += '<p class="nota">Suena en todas las cámaras. Sube o baja su volumen en «Audio».</p>';
    $('listoCuerpo').innerHTML = h;
    const sel = $('aparato'), res = $('resolucion');
    if (sel) {
      const elegir = () => accion(Object.assign({ tipo: 'elegirAparato', fuente: r.fuente, propiedad: r.lista, valor: sel.value }, res ? { resolucion: res.value } : {})).catch(() => {});
      sel.onchange = elegir; if (res) res.onchange = elegir;
      if (!r.existente || !r.actual) elegir();
    }
    if ($('aparatoBuscar')) $('aparatoBuscar').onclick = async () => {
      $('aparatoBuscar').disabled = true;
      try { const n = await accion({ tipo: 'aparatos', escena: r.nombre }); mostrarListo(Object.assign(n, { existente: true })); } catch { $('aparatoBuscar').disabled = false; }
    };
    if ($('aparatoReiniciar')) $('aparatoReiniciar').onclick = () => accion({ tipo: 'reiniciarAparato', fuente: r.fuente }).then(() => aviso('Cámara reiniciada'), () => {});
    if ($('dlgListo').open) return;
    $('dlgListo').showModal();
  }

  // ---------- fotos y videos ----------
  $('archivoMedio').onchange = async () => {
    const archivos = [...$('archivoMedio').files]; $('archivoMedio').value = '';
    for (const f of archivos) {
      aviso(`Subiendo «${f.name}»…`);
      try {
        const r = await fetch('/api/medio', { method: 'POST', headers: { 'X-Nombre': encodeURIComponent(f.name) }, body: f });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'No se pudo subir.');
        aviso(`«${j.medio.nombre}» listo`);
      } catch (e) { aviso(e.message, true); }
    }
  };
  let medioAbierto = null;
  function abrirMedio(id) {
    const m = (E.medios || []).find(x => x.id === id); if (!m) return;
    medioAbierto = m.id;
    $('medTitulo').textContent = m.nombre;
    $('dlgMedio').classList.toggle('video', m.tipo === 'video');
    const v = $('medVista'); v.textContent = '';
    const el = document.createElement(m.tipo === 'video' ? 'video' : 'img');
    el.src = '/medios/' + encodeURIComponent(m.archivo);
    if (m.tipo === 'video') { el.muted = true; el.controls = true; } else el.alt = m.nombre;
    v.appendChild(el);
    $('medBucle').setAttribute('aria-pressed', String(!!m.bucle));
    $('medVolver').setAttribute('aria-pressed', String(!!m.volver));
    $('medCort').setAttribute('aria-pressed', String(!!m.cortinilla));
    $('dlgMedio').showModal();
  }
  const interruptorMedio = (id, campo) => { $(id).onclick = () => {
    const v = $(id).getAttribute('aria-pressed') !== 'true'; $(id).setAttribute('aria-pressed', String(v));
    if (campo === 'cortinilla' && v) aviso('Listo: usa el botón «Cortinilla» para cambiar de cámara');
    accion({ tipo: 'medioAjustar', id: medioAbierto, [campo]: v }).catch(() => {});
  }; };
  interruptorMedio('medBucle', 'bucle'); interruptorMedio('medVolver', 'volver'); interruptorMedio('medCort', 'cortinilla');
  mantener($('medBorrar'), () => accion({ tipo: 'medioBorrar', id: medioAbierto }), () => $('dlgMedio').close());
  $('dlgMedio').addEventListener('close', () => { const v = $('medVista').querySelector('video'); if (v) v.pause(); });
  $('btnCortinilla').onclick = () => accion({ tipo: 'cortinilla' }).catch(() => {});

  // ---------- banners ----------
  let bannerEditando = null;
  function abrirBanner(id) {
    const b = E.graficos.banners.find(x => x.id === id);
    bannerEditando = b ? b.id : null;
    $('banTitulo').textContent = b ? 'Editar banner' : 'Nuevo banner';
    $('banNombre').value = b ? b.nombre : ''; $('banCargo').value = b ? b.cargo : '';
    $('banBorrar').hidden = !b;
    $('dlgBanner').showModal(); $('banNombre').focus();
  }
  $('btnNuevoBanner').onclick = () => abrirBanner(null);
  $('banGuardar').onclick = () => accion({ tipo: 'bannerGuardar', id: bannerEditando, nombre: $('banNombre').value, cargo: $('banCargo').value }).then(() => $('dlgBanner').close(), () => {});
  mantener($('banBorrar'), () => accion({ tipo: 'bannerBorrar', id: bannerEditando }), () => $('dlgBanner').close());

  $('bannerAuto').onchange = () => accion({ tipo: 'bannerEstilo', auto: +$('bannerAuto').value }).catch(() => {});

  // ---------- logo ----------
  $('logoOn').onclick = () => {
    if (!E.graficos.logo.archivo) return aviso('Primero sube una imagen o un video del logo.', true);
    accion({ tipo: 'logo', visible: !E.graficos.logo.visible }).catch(() => {});
  };
  $('btnSubirLogo').onclick = () => $('archivoLogo').click();
  $('archivoLogo').onchange = async () => {
    const f = $('archivoLogo').files[0]; if (!f) return;
    aviso('Subiendo el logo…');
    try {
      const r = await fetch('/api/logo', { method: 'POST', headers: { 'X-Nombre': encodeURIComponent(f.name).replace(/%/g, '') || 'logo.png' }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'No se pudo subir.');
      aviso('Logo listo');
    } catch (e) { aviso(e.message, true); }
    $('archivoLogo').value = '';
  };
  let tDesl = null;
  const deslizar = (campo, input, out, suf) => { input.oninput = () => { out.textContent = input.value + suf; clearTimeout(tDesl); tDesl = setTimeout(() => accion({ tipo: 'logo', [campo]: +input.value }).catch(() => {}), 150); }; };
  deslizar('opacidad', $('logoOpac'), $('logoOpacV'), '%');
  deslizar('tamano', $('logoTam'), $('logoTamV'), '%');

  // ---------- ajustes y ayuda ----------
  if (/Electron/.test(navigator.userAgent)) document.body.classList.add('programa');
  $('estadoObs').onclick = () => { if (!E.obs.conectado) $('dlgObs').showModal(); };
  // ---------- plataformas (se puede transmitir a varias a la vez) ----------
  const COLOR_PLAT = { youtube: '#ff0033', facebook: '#1877f2', instagram: 'linear-gradient(45deg,#feda75,#fa7e1e 30%,#d62976 60%,#962fbf 80%,#4f5bd5)', tiktok: 'linear-gradient(135deg,#25f4ee,#000 45%,#000 55%,#fe2c55)', twitch: '#9146ff', kick: '#53fc18', otro: '#8a8fa1' };
  const LETRA_PLAT = { youtube: '▶', facebook: 'f', instagram: '◎', tiktok: '♪', twitch: 'T', kick: 'K', otro: '•' };
  const insigniaPlat = p => `<i class="plat-ico" style="background:${COLOR_PLAT[p] || COLOR_PLAT.otro}">${LETRA_PLAT[p] || '•'}</i>`;
  let borrador = [];
  function filaDestino(d, i) {
    const P = E.plataformas || {}, nec = !(P[d.plataforma] || {}).servidor;
    return `<div class="plat-fila${d.activo ? ' on' : ''}" data-i="${i}">
      <div class="plat-linea">${insigniaPlat(d.plataforma)}
        <select data-campo="plataforma" aria-label="Plataforma">${Object.entries(P).map(([k, v]) => `<option value="${k}"${k === d.plataforma ? ' selected' : ''}>${v.nombre}</option>`).join('')}</select>
        <button type="button" class="interruptor" data-campo="activo" aria-pressed="${!!d.activo}" aria-label="Transmitir a ${esc((P[d.plataforma] || {}).nombre || '')}" title="${d.activo ? 'Se transmite aquí' : 'Apagada'}"></button>
        <button type="button" class="plat-quitar" data-campo="quitar" aria-label="Quitar esta plataforma" title="Quitar">×</button>
      </div>
      <input type="text" data-campo="nombre" maxlength="40" placeholder="Nombre (opcional), p. ej. «Facebook de la iglesia»" value="${esc(d.nombre || '')}">
      ${nec ? `<input type="text" data-campo="servidor" placeholder="Dirección del servidor (rtmp://… o rtmps://…)" value="${esc(d.servidor || '')}">` : ''}
      <input type="password" data-campo="clave" autocomplete="off" placeholder="${d.hayClave ? 'Clave guardada (escribe otra para cambiarla)' : 'Clave de transmisión'}" value="${esc(d.clave || '')}">
    </div>`;
  }
  function pintarDestinos() {
    $('ajDestinos').innerHTML = borrador.length ? borrador.map(filaDestino).join('') : '<p class="nota" style="margin:4px 0">Todavía no hay plataformas. Toca «+ Otra plataforma».</p>';
    $('ajOtraPlat').hidden = borrador.length >= 6;
  }
  $('ajDestinos').addEventListener('input', e => {
    const f = e.target.closest('.plat-fila'), c = e.target.dataset.campo; if (!f || !c) return;
    const d = borrador[+f.dataset.i];
    if (c === 'plataforma') { d.plataforma = e.target.value; pintarDestinos(); } else d[c] = e.target.value;
  });
  $('ajDestinos').addEventListener('click', e => {
    const b = e.target.closest('button'), f = e.target.closest('.plat-fila'); if (!b || !f) return;
    const i = +f.dataset.i;
    if (b.dataset.campo === 'activo') borrador[i].activo = !borrador[i].activo;
    if (b.dataset.campo === 'quitar') borrador.splice(i, 1);
    pintarDestinos();
  });
  $('ajOtraPlat').onclick = () => {
    const usadas = new Set(borrador.map(d => d.plataforma));
    const sig = ['youtube', 'facebook', 'instagram', 'tiktok', 'twitch', 'kick'].find(p => !usadas.has(p)) || 'otro';
    borrador.push({ id: '', plataforma: sig, servidor: '', clave: '', activo: true }); pintarDestinos();
  };
  // en la ventana Transmisión: a qué plataformas sale y cómo va cada una
  const nombreDestino = d => d.nombre || ((E.plataformas || {})[d.plataforma] || {}).nombre || 'Otro';
  function pintarDestinosVivo() {
    const lista = ((E.ajustes || {}).destinos || []).filter(d => d.hayClave), r = E.reemision || {}, vivo = E.obs.vivo;
    const nAct = lista.filter(d => d.activo).length;
    const cont = $('destinosVivo');
    if (cont.querySelector('.nom-input')) return;   // no repintar mientras se escribe un nombre
    cont.innerHTML = lista.length ? lista.map(d => {
      const st = !d.activo ? 'apagado' : !vivo ? 'lista' : nAct < 2 ? 'ok' : (r.destinos || {})[d.id] || 'conectando';
      const txt = { apagado: 'Apagada', lista: 'Lista para transmitir', ok: 'Enviando', conectando: 'Conectando…', error: 'No conecta' }[st];
      return `<div class="dest-fila ${st}" data-dest="${esc(d.id)}">${insigniaPlat(d.plataforma)}
        <div class="dest-txt"><b title="Doble clic para cambiar el nombre">${esc(nombreDestino(d))}</b><small>${txt}</small></div>
        <button type="button" class="sw-plat" role="switch" aria-checked="${!!d.activo}" aria-label="Transmitir a ${esc(nombreDestino(d))}" data-destsw="${esc(d.id)}"${vivo ? ' disabled title="Apaga la transmisión para cambiar"' : ''}><i></i></button>
      </div>`;
    }).join('') + (r.descarga != null ? `<p class="nota" style="margin:2px 0 0">Preparando para varias plataformas: ${r.descarga} %</p>` : '')
      : '<p class="nota" style="margin:0">Pon la clave de cada plataforma en Ajustes y aparecerán aquí.</p>';
  }
  $('destinosVivo').addEventListener('click', e => {
    const b = e.target.closest('[data-destsw]'); if (!b || b.disabled) return;
    const d = ((E.ajustes || {}).destinos || []).find(x => x.id === b.dataset.destsw); if (!d) return;
    b.setAttribute('aria-checked', String(!d.activo)); b.closest('.dest-fila').classList.toggle('apagado', d.activo);
    accion({ tipo: 'destinoCambio', id: d.id, activo: !d.activo }).catch(() => pintarDestinosVivo());
  });
  $('destinosVivo').addEventListener('dblclick', e => {
    const bt = e.target.closest('.dest-txt b'); if (!bt) return;
    const id = bt.closest('.dest-fila').dataset.dest, d = ((E.ajustes || {}).destinos || []).find(x => x.id === id); if (!d) return;
    const inp = document.createElement('input'); inp.className = 'apodo-input nom-input'; inp.maxLength = 40; inp.value = nombreDestino(d);
    inp.setAttribute('aria-label', 'Nombre de la plataforma'); bt.replaceWith(inp); inp.focus(); inp.select();
    let hecho = false;
    const fin = guardar => { if (hecho) return; hecho = true; const v = inp.value.trim(); inp.remove();
      if (guardar && v !== nombreDestino(d)) accion({ tipo: 'destinoCambio', id, nombre: v }).catch(() => {}); pintarDestinosVivo(); };
    inp.onkeydown = ev => { if (ev.key === 'Enter') fin(true); if (ev.key === 'Escape') fin(false); };
    inp.onblur = () => fin(true);
  });
  $('navAjustes').onclick = () => {
    borrador = ((E.ajustes || {}).destinos || []).map(d => ({ ...d, clave: '' }));
    if (!borrador.length) borrador.push({ id: '', plataforma: 'youtube', servidor: '', clave: '', activo: true });
    pintarDestinos();
    $('ajMotor').value = E.ajustes.obsAuto === false ? 'mano' : (E.ajustes.motor || 'mmmlive');
    $('ajUrl').value = E.ajustes.obsUrl || ''; $('ajClave').value = '';
    $('ajVersion').textContent = E.version || '';
    $('dlgAjustes').showModal();
  };
  $('ajActualizar').onclick = () => window.open('/__actualizar');
  $('ajGuardar').onclick = async () => {
    try {
      await accion({ tipo: 'destinos', destinos: borrador });
      const motor = $('ajMotor').value, antes = E.ajustes.obsAuto === false ? 'mano' : (E.ajustes.motor || 'mmmlive');
      if (motor !== antes) { await accion({ tipo: 'motor', motor }); aviso('El cambio de motor se aplica al volver a abrir MMMlive'); }
      if (motor === 'mano' && ($('ajUrl').value !== (E.ajustes.obsUrl || '') || $('ajClave').value)) {
        const d = { tipo: 'conexion', url: $('ajUrl').value }; if ($('ajClave').value) d.clave = $('ajClave').value;
        await accion(d);
      }
      $('dlgAjustes').close(); if (motor === antes) aviso('Ajustes guardados');
    } catch {}
  };
  $('navAyuda').onclick = () => {
    const ips = E.red.ips || [];
    $('ayudaTableta').textContent = ips.length ? `Desde la tableta (mismo WiFi): http://${ips[0]}:${E.red.puerto}` : '';
    $('dlgAyuda').showModal();
  };

  // ---------- teclado ----------
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, textarea, select') || document.querySelector('dialog[open]')) return;
    if (/^[1-9]$/.test(e.key)) { const c = escenas()[+e.key - 1]; if (c) accion({ tipo: 'previa', escena: c.nombre }).catch(() => {}); }
    else if (e.key === 'Enter') { e.preventDefault(); accion({ tipo: 'transicion', transicion: 'corte' }).catch(() => {}); }
    else if (e.key === ' ') { e.preventDefault(); hacerTransicion(); }
  });

  conectar();
  bucleMonitores();
  bucleMiniaturas();
}
