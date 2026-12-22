// Sonidos de la ruleta con Web Audio: un <audio> no alcanza a disparar los
// clics seguidos a tiempo con el puntero.

export interface SonidosRuleta {
  tic: string;
  premio: string;
  mayor: string;
}

const CLAVE = "taper-ruleta-silencio";
const MIN_ENTRE_TICS = 0.045; // s; al inicio las líneas pasan más rápido que esto

let ctx: AudioContext | null = null;
let ultimoTic = 0;
const buffers = new Map<string, Promise<AudioBuffer>>();
const oyentes = new Set<() => void>();
// Respaldo si localStorage está bloqueado.
let silencioMemoria = false;

export function silenciado(): boolean {
  try {
    return localStorage.getItem(CLAVE) === "1";
  } catch {
    return silencioMemoria;
  }
}

export function setSilenciado(valor: boolean) {
  silencioMemoria = valor;
  try {
    localStorage.setItem(CLAVE, valor ? "1" : "0");
  } catch {}
  oyentes.forEach((f) => f());
}

export function suscribirSilencio(f: () => void) {
  oyentes.add(f);
  return () => {
    oyentes.delete(f);
  };
}

function cargar(c: AudioContext, url: string): Promise<AudioBuffer> {
  let b = buffers.get(url);
  if (!b) {
    b = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((datos) => c.decodeAudioData(datos));
    // Si falla, el próximo giro lo vuelve a intentar.
    b.catch(() => buffers.delete(url));
    buffers.set(url, b);
  }
  return b;
}

/** Llamar dentro del toque del usuario: el navegador solo deja sonar así. */
export function prepararSonidos(s: SonidosRuleta) {
  if (silenciado()) return;
  try {
    ctx ??= new AudioContext();
    void ctx.resume().catch(() => {});
    for (const url of [s.tic, s.premio, s.mayor]) cargar(ctx, url).catch(() => {});
  } catch {
    // Sin audio la ruleta funciona igual.
  }
}

async function sonar(url: string, volumen: number, tono = 1) {
  if (!ctx || silenciado()) return;
  try {
    const buffer = await cargar(ctx, url);
    const fuente = ctx.createBufferSource();
    const ganancia = ctx.createGain();
    fuente.buffer = buffer;
    fuente.playbackRate.value = tono;
    ganancia.gain.value = volumen;
    fuente.connect(ganancia).connect(ctx.destination);
    fuente.start();
  } catch {}
}

export function sonarTic(s: SonidosRuleta) {
  if (!ctx || ctx.currentTime - ultimoTic < MIN_ENTRE_TICS) return;
  ultimoTic = ctx.currentTime;
  // Variación leve para que no suene a metralleta.
  void sonar(s.tic, 0.5, 0.96 + Math.random() * 0.08);
}

export function sonarPremio(s: SonidosRuleta, mayor: boolean) {
  void sonar(mayor ? s.mayor : s.premio, 0.7);
}
