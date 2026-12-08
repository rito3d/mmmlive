// OBS falso (obs-websocket 5) para probar MMMlive sin OBS. Uso: node prueba/obs-falso.js
const { WebSocketServer } = require('ws');
const wss = new WebSocketServer({ port: +process.env.PUERTO_OBS || 4455 });
const st = {
  escenas: ['Escena'], programa: 'Escena', previa: 'Escena', estudio: false,
  inputs: [], items: { Escena: [] },
  transiciones: [{ transitionName: 'Corte', transitionKind: 'cut_transition' }, { transitionName: 'Desvanecer', transitionKind: 'fade_transition' }, { transitionName: 'Barrer', transitionKind: 'swipe_transition' }],
  transicion: 'Desvanecer', vivo: false, grabando: false, log: []
};
const PNG = 'data:image/jpg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
function manejar(tipo, d) {
  st.log.push(tipo);
  switch (tipo) {
    case 'SetStudioModeEnabled': st.estudio = d.studioModeEnabled; return {};
    case 'GetVideoSettings': return { baseWidth: 1920, baseHeight: 1080 };
    case 'GetInputList': return { inputs: st.inputs.map(i => ({ inputName: i.inputName, inputKind: i.inputKind })) };
    case 'GetSceneList': return { scenes: st.escenas.slice().reverse().map((n, i) => ({ sceneName: n, sceneIndex: i })), currentProgramSceneName: st.programa, currentPreviewSceneName: st.estudio ? st.previa : null };
    case 'CreateScene': if (st.escenas.includes(d.sceneName)) throw [601, 'existe']; st.escenas.push(d.sceneName); st.items[d.sceneName] = []; return {};
    case 'RemoveScene': st.escenas = st.escenas.filter(n => n !== d.sceneName); return {};
    case 'CreateInput': st.inputs.push(d); st.items[d.sceneName].push(d.inputName); return { inputUuid: 'x', sceneItemId: st.items[d.sceneName].length };
    case 'RemoveInput': st.inputs = st.inputs.filter(i => i.inputName !== d.inputName); return {};
    case 'SetInputSettings': { const i = st.inputs.find(x => x.inputName === d.inputName); if (!i) throw [600, 'no input']; Object.assign(i.inputSettings, d.inputSettings); return {}; }
    case 'CreateSceneItem': st.items[d.sceneName].push(d.sourceName); return { sceneItemId: st.items[d.sceneName].length };
    case 'SetSceneItemTransform': return {};
    case 'GetSceneItemList': return { sceneItems: (st.items[d.sceneName] || []).map((n, i) => ({ sourceName: n, sceneItemId: i + 1 })) };
    case 'GetSceneTransitionList': return { transitions: st.transiciones, currentSceneTransitionName: st.transicion };
    case 'GetStreamStatus': return { outputActive: st.vivo, outputTimecode: st.vivo ? '00:01:23.456' : '00:00:00.000' };
    case 'GetRecordStatus': return { outputActive: st.grabando };
    case 'SetCurrentPreviewScene': if (!st.escenas.includes(d.sceneName)) throw [600, 'no escena']; st.previa = d.sceneName; evento('CurrentPreviewSceneChanged', { sceneName: d.sceneName }); return {};
    case 'SetCurrentSceneTransition': st.transicion = d.transitionName; return {};
    case 'SetCurrentSceneTransitionDuration': return {};
    case 'TriggerStudioModeTransition': { const p = st.programa; st.programa = st.previa; st.previa = p; evento('CurrentProgramSceneChanged', { sceneName: st.programa }); return {}; }
    case 'GetInputPropertiesListPropertyItems': return { propertyItems: [{ itemName: 'USB Video (Cam Link)', itemValue: 'cam:link', itemEnabled: true }] };
    case 'StartStream': st.vivo = true; evento('StreamStateChanged', { outputActive: true }); return {};
    case 'StopStream': st.vivo = false; evento('StreamStateChanged', { outputActive: false }); return {};
    case 'StartRecord': st.grabando = true; evento('RecordStateChanged', { outputActive: true }); return {};
    case 'StopRecord': st.grabando = false; evento('RecordStateChanged', { outputActive: false }); return {};
    case 'GetSourceScreenshot': return { imageData: PNG };
    case 'GetEstadoPrueba': return JSON.parse(JSON.stringify(st));
    default: throw [204, 'desconocido ' + tipo];
  }
}
let socks = new Set();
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
