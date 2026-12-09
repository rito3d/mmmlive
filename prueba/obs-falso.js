// OBS falso (obs-websocket 5) para probar MMMlive sin OBS. Uso: node prueba/obs-falso.js
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: +process.env.PUERTO_OBS || 4455 });
const st = {
  escenas: ['Escena'], programa: 'Escena', previa: 'Escena', estudio: false,
  inputs: [{ inputName: 'Mic/Aux', inputKind: 'wasapi_input_capture', inputSettings: {} }, { inputName: 'Audio del escritorio', inputKind: 'wasapi_output_capture', inputSettings: {} }], volumen: {}, mudo: {}, items: { Escena: [] },
  transiciones: [{ transitionName: 'Corte', transitionKind: 'cut_transition' }, { transitionName: 'Desvanecer', transitionKind: 'fade_transition' }, { transitionName: 'Barrer', transitionKind: 'swipe_transition' }],
  transicion: 'Desvanecer', vivo: false, grabando: false, log: [], medios: {}
};
const CON_AUDIO = ['wasapi_input_capture', 'wasapi_output_capture', 'ffmpeg_source', 'dshow_input'];
const PNG = 'data:image/jpg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
function manejar(tipo, d) {
  st.log.push(tipo);
  switch (tipo) {
    case 'SetStudioModeEnabled': st.estudio = d.studioModeEnabled; return {};
    case 'GetMediaInputStatus': { const m = st.medios[d.inputName] || (st.medios[d.inputName] = { estado: 'OBS_MEDIA_STATE_PLAYING', pos: 0, dur: 95000, t: Date.now() });
      if (m.estado === 'OBS_MEDIA_STATE_PLAYING') { m.pos = Math.min(m.dur, m.pos + (Date.now() - m.t)); } m.t = Date.now();
      return { mediaState: m.estado, mediaCursor: m.pos, mediaDuration: m.dur }; }
    case 'TriggerMediaInputAction': { manejar('GetMediaInputStatus', d); const m = st.medios[d.inputName], a = d.mediaAction.split('_').pop();
      if (a === 'PLAY') m.estado = 'OBS_MEDIA_STATE_PLAYING'; if (a === 'PAUSE') m.estado = 'OBS_MEDIA_STATE_PAUSED';
      if (a === 'RESTART') { m.pos = 0; m.estado = 'OBS_MEDIA_STATE_PLAYING'; } if (a === 'STOP') { m.pos = 0; m.estado = 'OBS_MEDIA_STATE_STOPPED'; } return {}; }
    case 'OffsetMediaInputCursor': { manejar('GetMediaInputStatus', d); const m = st.medios[d.inputName]; m.pos = Math.max(0, Math.min(m.dur, m.pos + d.mediaCursorOffset)); return {}; }
    case 'SetMediaInputCursor': { manejar('GetMediaInputStatus', d); st.medios[d.inputName].pos = d.mediaCursor; return {}; }
    case 'GetVideoSettings': return { baseWidth: 1920, baseHeight: 1080 };
    case 'GetInputList': return { inputs: st.inputs.map(i => ({ inputName: i.inputName, inputKind: i.inputKind, unversionedInputKind: i.inputKind })) };
    case 'GetSceneList': return { scenes: st.escenas.slice().reverse().map((n, i) => ({ sceneName: n, sceneIndex: i })), currentProgramSceneName: st.programa, currentPreviewSceneName: st.estudio ? st.previa : null };
    case 'CreateScene': if (st.escenas.includes(d.sceneName)) throw [601, 'existe']; st.escenas.push(d.sceneName); st.items[d.sceneName] = []; return {};
    case 'SetSceneName': { const i = st.escenas.indexOf(d.sceneName); if (i < 0) throw [600, 'no escena']; st.escenas[i] = d.newSceneName;
      st.items[d.newSceneName] = st.items[d.sceneName]; delete st.items[d.sceneName];
      if (st.programa === d.sceneName) st.programa = d.newSceneName; if (st.previa === d.sceneName) st.previa = d.newSceneName; return {}; }
    case 'RemoveScene': st.escenas = st.escenas.filter(n => n !== d.sceneName); return {};
    case 'CreateInput': st.inputs.push(d); evento('InputCreated', { inputName: d.inputName }); st.items[d.sceneName].push(d.inputName); return { inputUuid: 'x', sceneItemId: st.items[d.sceneName].length };
    case 'RemoveInput': st.inputs = st.inputs.filter(i => i.inputName !== d.inputName); evento('InputRemoved', { inputName: d.inputName }); return {};
    case 'SetInputSettings': { const i = st.inputs.find(x => x.inputName === d.inputName); if (!i) throw [600, 'no input']; Object.assign(i.inputSettings, d.inputSettings); return {}; }
    case 'CreateSceneItem': st.items[d.sceneName].push(d.sourceName); return { sceneItemId: st.items[d.sceneName].length };
    case 'SetSceneItemTransform': return {};
    case 'GetSceneItemList': return { sceneItems: (st.items[d.sceneName] || []).map((n, i) => ({ sourceName: n, sceneItemId: i + 1 })) };
    case 'GetSceneTransitionList': return { transitions: st.transiciones, currentSceneTransitionName: st.transicion };
    case 'GetStreamStatus': return { outputActive: st.vivo, outputTimecode: st.vivo ? '00:01:23.456' : '00:00:00.000' };
    case 'GetRecordStatus': return { outputActive: st.grabando, outputTimecode: '00:00:07.000' };
    case 'SetCurrentPreviewScene': if (!st.escenas.includes(d.sceneName)) throw [600, 'no escena']; st.previa = d.sceneName; evento('CurrentPreviewSceneChanged', { sceneName: d.sceneName }); return {};
    case 'SetCurrentSceneTransition': st.transicion = d.transitionName; return {};
    case 'SetCurrentSceneTransitionDuration': return {};
    case 'TriggerStudioModeTransition': { const p = st.programa; st.programa = st.previa; st.previa = p; evento('CurrentProgramSceneChanged', { sceneName: st.programa }); return {}; }
    case 'GetInputPropertiesListPropertyItems': return { propertyItems: d.propertyName === 'device_id' ? [{ itemName: 'Predeterminado', itemValue: 'default', itemEnabled: true }, { itemName: 'Consola Behringer (USB Audio CODEC)', itemValue: 'usb:codec', itemEnabled: true }] : [{ itemName: 'USB Video (Cam Link)', itemValue: 'cam:link', itemEnabled: true }] };
    case 'StartStream': st.vivo = true; evento('StreamStateChanged', { outputActive: true }); return {};
    case 'StopStream': st.vivo = false; evento('StreamStateChanged', { outputActive: false }); return {};
    case 'StartRecord': st.grabando = true; evento('RecordStateChanged', { outputActive: true }); return {};
    case 'StopRecord': st.grabando = false; evento('RecordStateChanged', { outputActive: false }); return {};
    case 'GetInputVolume': { const i = st.inputs.find(x => x.inputName === d.inputName); if (!i || !CON_AUDIO.includes(i.inputKind)) throw [604, 'sin audio']; return { inputVolumeDb: st.volumen[d.inputName] ?? 0, inputVolumeMul: 1 }; }
    case 'GetInputMute': { const i = st.inputs.find(x => x.inputName === d.inputName); if (!i || !CON_AUDIO.includes(i.inputKind)) throw [604, 'sin audio']; return { inputMuted: !!st.mudo[d.inputName] }; }
    case 'SetInputVolume': st.volumen[d.inputName] = d.inputVolumeDb; evento('InputVolumeChanged', { inputName: d.inputName, inputVolumeDb: d.inputVolumeDb }); return {};
    case 'SetInputMute': st.mudo[d.inputName] = d.inputMuted; evento('InputMuteStateChanged', { inputName: d.inputName, inputMuted: d.inputMuted }); return {};
    case 'SetStreamServiceSettings': st.emision = d; return {};
    case 'GetSourceScreenshot': return { imageData: PNG };
    case 'GetEstadoPrueba': return JSON.parse(JSON.stringify(st));
    default: throw [204, 'desconocido ' + tipo];
  }
}
let socks = new Set();
// niveles de audio falsos
setInterval(() => evento('InputVolumeMeters', { inputs: st.inputs.filter(i => CON_AUDIO.includes(i.inputKind)).map(i => ({ inputName: i.inputName, inputLevelsMul: [[0.2, Math.random() * 0.8, 0.5]] })) }), 50);
function evento(t, d) { for (const s of socks) s.send(JSON.stringify({ op: 5, d: { eventType: t, eventIntent: 1, eventData: d } })); }
wss.on('connection', ws => {
  socks.add(ws); ws.on('close', () => socks.delete(ws));
  ws.send(JSON.stringify({ op: 0, d: { obsWebSocketVersion: '5.5.0', rpcVersion: 1 } }));
  ws.on('message', m => {
    const { op, d } = JSON.parse(m);
    if (op === 1) return ws.send(JSON.stringify({ op: 2, d: { negotiatedRpcVersion: 1 } }));
    if (op === 6) {
      let r, status = { result: true, code: 100 };
      try { r = manejar(d.requestType, d.requestData || {}); } catch (e) { status = { result: false, code: e[0] || 500, comment: e[1] || String(e) }; }
      ws.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: status, responseData: r } }));
    }
  });
});
console.log('OBS falso en ws://127.0.0.1:' + (+process.env.PUERTO_OBS || 4455));
module.exports = { st };
