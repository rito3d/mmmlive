# MMMlive

Programa de la iglesia para transmitir en vivo. Es una pantalla sencilla (PC y tableta) que **le da órdenes a OBS**: OBS hace el trabajo pesado (cámaras, transmisión a YouTube y Facebook) y MMMlive muestra solo lo necesario.

## Qué hace (versión 0.1)
- **Cámaras**: «+ Celular» crea una cámara por SRT con su propio puerto (9000, 9001…), «+ HDMI» una capturadora y «+ NDI» una cámara NDI (necesita el complemento DistroAV en OBS). Cada cámara es una escena de OBS.
- **Próxima y Al aire**: toca una cámara para prepararla y pásala al aire con **Cortar, Fundido, Barrido o Página**.
- **Banners de nombre y cargo** y **logo mosca** (imagen o video), animados como en MMM LED. Salen en una página que OBS pone encima de las cámaras (`MMMlive · Gráficos`).
- **Fotos y videos**: intro, ofrendas, anuncios. Se suben con «+ Subir», cada uno es una escena de OBS; opciones de bucle, volver a la cámara anterior al terminar y **cortinilla** (tapa la pantalla y cambia de cámara a la mitad, sin configurar nada en OBS).
- **Empezar transmisión** y **Grabar** (la clave de YouTube/Facebook se pone en OBS → Ajustes → Emisión).
- Desde la **tableta**, por WiFi: `http://IP-de-la-PC:3300`.

## Primera vez
1. Instala **OBS** (28 o más nuevo). No hace falta abrirlo.
2. Abre MMMlive: abre OBS solo, escondido junto al reloj, con su servidor WebSocket ya configurado (contraseña propia en `ajustes.json`), y lo cierra al salir. Si OBS ya estaba abierto, lo usa tal cual (Ajustes → Conexión con OBS a mano). Se puede apagar en Ajustes → «Abrir OBS automáticamente».
3. Para **Barrido** y **Página**: en OBS, en «Transiciones de escena», agrega con **+** las transiciones «Barrido luma» y «Barrer». Si faltan, MMMlive usa Fundido y avisa.

## Celulares por SRT
En el celular (Moblin o Larix): transmisión SRT a `srt://IP-de-la-PC:PUERTO`, modo Caller, latencia 300 ms. MMMlive muestra la dirección exacta al agregar el celular.

## Para programar
- `npm install` y `npm run programa` (abre el programa) o `npm run servidor` (solo el servidor, en http://localhost:3300).
- Sin OBS: `node prueba/obs-falso.js` levanta un OBS de mentira en el puerto 4455.
- Datos (cámaras, banners, logos): `Documentos\MMMlive\datos`.

## Cómo se publica una actualización
1. Cambiar `version` en `package.json`.
2. Subir a `main`. GitHub arma el instalador (pestaña **Actions**) y lo deja en **Releases**.
3. Las PC con MMMlive lo descargan solas y se instala al cerrar el programa.

## Próximas etapas
- OBS escondido dentro del instalador (sin instalar OBS aparte).
- Letra de las alabanzas, versículo y saludos de Facebook desde MMM LED.
- Fotos y videos, audio, pantallas rápidas.

Letras incluidas: Outfit y Work Sans (licencia SIL OFL, ver `public/fuentes`).
