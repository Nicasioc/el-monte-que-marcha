/**
 * One short sound for each thing that happens, and quieter ones for what the player touches. Browsers stay silent until
 * the first tap. Behind it all, if the player wants it, a piano that is barely heard.
 */
import type { Weather } from '../rules/index.ts';

export type Sound = 'plant' | 'water' | 'pest' | 'fire' | 'transplant' | 'turn' | 'win' | 'lose' | 'join' | 'start'
  | 'pick' | 'unpick' | 'mark' | 'tap' | Weather;

const files = import.meta.glob<string>('./sounds/*.mp3', { query: '?url', import: 'default', eager: true });

/**
 * The music repeats without a seam. Its file has a little of the other end on each side, in seconds, so that what the
 * encoder adds to the ends stays out. A sound of a move is about six times as loud.
 */
const MUSIC = { from: 0.1, lasts: 64 * 60 / 58, volume: 0.16 };

export function createSound(on: boolean, withMusic: boolean) {
  let context: AudioContext | null = null;
  const buffers = new Map<string, AudioBuffer>();
  const playing = new Set<GainNode>();
  const asked = new Set<string>();
  let music: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  /** Gets the files ready before the first tap, so that it is heard too. What is turned off is not downloaded. */
  function load() {
    if (!on) return;
    const decoder = new OfflineAudioContext(1, 1, 44100);
    for (const [path, url] of Object.entries(files)) {
      const name = path.slice(path.lastIndexOf('/') + 1, -'.mp3'.length);
      if (asked.has(name) || (name === 'music' && !withMusic)) continue;
      asked.add(name);
      fetch(url).then((r) => r.arrayBuffer()).then((data) => decoder.decodeAudioData(data))
        // Without a sound the game goes on the same.
        .then((buffer) => {
          buffers.set(name, buffer);
          if (name === 'music') setMusic();
        }, () => {});
    }
  }

  function wake() {
    if (!on) return;
    context ??= new AudioContext();
    // A phone that was locked or took a call leaves it stopped.
    if (context.state !== 'running') context.resume().catch(() => {});
    setMusic();
  }
  for (const type of ['pointerup', 'click', 'keydown']) document.addEventListener(type, wake, { capture: true });
  load();
  // Nothing is heard from a pocket or behind another app.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) context?.suspend().catch(() => {});
    else if (on) context?.resume().catch(() => {});
  });

  /** Starts or ends the music, little by little, as the player has it in the menu. */
  function setMusic() {
    if (!context) return;
    const buffer = buffers.get('music');
    if (on && withMusic && buffer && !music) {
      const { from, lasts, volume } = MUSIC;
      const source = new AudioBufferSourceNode(context, { buffer, loop: true, loopStart: from, loopEnd: from + lasts });
      const gain = new GainNode(context, { gain: 0 });
      source.connect(gain).connect(context.destination);
      source.start(0, from);
      gain.gain.setTargetAtTime(volume, context.currentTime, 1);
      music = { source, gain };
    } else if (!(on && withMusic) && music) {
      music.gain.gain.setTargetAtTime(0, context.currentTime, 0.2);
      music.source.stop(context.currentTime + 1.5);
      music = null;
    }
  }

  function start(name: Sound, delay: number, pitch = 1) {
    const buffer = buffers.get(name);
    if (!on || !context || !buffer || document.hidden) return;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: pitch });
    const gain = new GainNode(context);
    source.connect(gain).connect(context.destination);
    playing.add(gain);
    source.onended = () => playing.delete(gain);
    const at = context.currentTime + delay / 1000;
    source.start(at);
    // The end has the piano for itself.
    if (music && (name === 'win' || name === 'lose')) {
      const { gain: volume } = music.gain;
      volume.cancelScheduledValues(0);
      volume.setTargetAtTime(0, context.currentTime, 0.1);
      volume.setTargetAtTime(MUSIC.volume, at + buffer.duration, 1);
    }
  }
  function stop() {
    if (playing.size === 0) return;
    const now = context!.currentTime;
    for (const gain of playing) gain.gain.setTargetAtTime(0, now, 0.03);
    music?.gain.gain.cancelScheduledValues(now);
    music?.gain.gain.setTargetAtTime(MUSIC.volume, now, 1);
  }

  return {
    /** Something that happens in the game, in so many milliseconds. Without sound yet, it is lost instead of late. */
    play(name: Sound, delay = 0, pitch = 1) { if (context?.state === 'running') start(name, delay, pitch); },
    /** Answers a tap. The first one has just asked the browser for sound, and is heard as soon as it gets it. */
    touch(name: 'pick' | 'unpick' | 'mark' | 'tap') { start(name, 0); },
    /** Cuts what is heard, when the player skips what is shown. */
    stop,
    get on() { return on; },
    set on(value: boolean) {
      on = value;
      if (on) { load(); wake(); } else { stop(); setMusic(); }
    },
    get music() { return withMusic; },
    set music(value: boolean) {
      withMusic = value;
      load();
      setMusic();
    },
  };
}
