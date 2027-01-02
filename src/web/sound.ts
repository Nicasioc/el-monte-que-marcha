/**
 * One short sound for each thing that happens, and quieter ones for what the player touches. Browsers stay silent until
 * the first tap.
 */
import type { Weather } from '../rules/index.ts';

export type Sound = 'plant' | 'water' | 'pest' | 'fire' | 'transplant' | 'turn' | 'win' | 'lose'
  | 'pick' | 'unpick' | 'mark' | 'tap' | Weather;

const files = import.meta.glob<string>('./sounds/*.mp3', { query: '?url', import: 'default', eager: true });

export function createSound(on: boolean) {
  let context: AudioContext | null = null;
  const buffers = new Map<string, AudioBuffer>();
  const playing = new Set<GainNode>();
  let loaded = false;

  /** Gets the files ready before the first tap, so that it is heard too. A muted phone does not download them. */
  function load() {
    if (!on || loaded) return;
    loaded = true;
    const decoder = new OfflineAudioContext(1, 1, 44100);
    for (const [path, url] of Object.entries(files)) {
      const name = path.slice(path.lastIndexOf('/') + 1, -'.mp3'.length);
      fetch(url).then((r) => r.arrayBuffer()).then((data) => decoder.decodeAudioData(data))
        // Without a sound the game goes on the same.
        .then((buffer) => buffers.set(name, buffer), () => {});
    }
  }

  function wake() {
    if (!on) return;
    context ??= new AudioContext();
    // A phone that was locked or took a call leaves it stopped.
    if (context.state !== 'running') context.resume().catch(() => {});
  }
  for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, wake, { capture: true });
  load();

  function start(name: Sound, delay: number) {
    const buffer = buffers.get(name);
    if (!on || !context || !buffer || document.hidden) return;
    const source = new AudioBufferSourceNode(context, { buffer });
    const gain = new GainNode(context);
    source.connect(gain).connect(context.destination);
    playing.add(gain);
    source.onended = () => playing.delete(gain);
    source.start(context.currentTime + delay / 1000);
  }
  function stop() {
    for (const gain of playing) gain.gain.setTargetAtTime(0, context!.currentTime, 0.03);
  }

  return {
    /** Something that happens in the game, in so many milliseconds. Without sound yet, it is lost instead of late. */
    play(name: Sound, delay = 0) { if (context?.state === 'running') start(name, delay); },
    /** Answers a tap. The first one has just asked the browser for sound, and is heard as soon as it gets it. */
    touch(name: 'pick' | 'unpick' | 'mark' | 'tap') { start(name, 0); },
    /** Cuts what is heard, when the player skips what is shown. */
    stop,
    get on() { return on; },
    set on(value: boolean) {
      on = value;
      if (on) { load(); wake(); } else stop();
    },
  };
}
