// The sound of each start-up animation. Two have recordings; the others are made here.
const INTRO_FILES = { orbit: 'assets/sounds/system-initialization.mp3', warp: 'assets/sounds/system-ready.mp3' };
let introAudio = null, introAudioTimer = null, introTrack = null;

function stopIntroSound() {
  const track = introTrack;
  if (track) {
    introTrack = null;
    // Fades out over a quarter of a second so that skipping is not abrupt.
    const fade = setInterval(() => {
      track.volume = Math.max(0, track.volume - .1);
      if (!track.volume) { clearInterval(fade); track.pause(); }
    }, 25);
  }
  const audio = introAudio;
  if (!audio) return;
  introAudio = null;
  clearTimeout(introAudioTimer);
  // Fades out quickly so that skipping does not click.
  audio.output.gain.setTargetAtTime(0, audio.context.currentTime, .06);
  setTimeout(() => audio.context.close(), 350);
}

function introSound(style) {
  stopIntroSound();
  if (INTRO_FILES[style]) {
    introTrack = new Audio(INTRO_FILES[style]);
    introTrack.play().catch(error => console.warn('Could not play the start-up sound:', error.message));
    return;
  }
  const context = new AudioContext(), output = context.createGain(), start = context.currentTime + .05;
  output.connect(context.destination);
  introAudio = { context, output };
  introAudioTimer = setTimeout(stopIntroSound, 4200);

  // Plays a source from one moment to another, rising to its loudest and then dying away.
  const play = (source, from, attack, peak, end, filter) => {
    const volume = context.createGain();
    volume.gain.setValueAtTime(.0001, start + from);
    volume.gain.exponentialRampToValueAtTime(peak, start + from + attack);
    volume.gain.exponentialRampToValueAtTime(.0001, start + end);
    [source, filter, volume, output].filter(Boolean).reduce((a, b) => a.connect(b));
    source.start(start + from); source.stop(start + end + .05);
  };
  const slide = (parameter, from, to, begin, end) => {
    parameter.setValueAtTime(from, start + begin);
    parameter.exponentialRampToValueAtTime(to, start + end);
  };
  const tone = (pitch, from, attack, peak, end, { type = 'sine', to, by, filter } = {}) => {
    const source = context.createOscillator();
    source.type = type;
    if (to) slide(source.frequency, pitch, to, from, by); else source.frequency.value = pitch;
    play(source, from, attack, peak, end, filter);
  };
  const pass = (type, pitch, to, begin, end) => {
    const filter = context.createBiquadFilter();
    filter.type = type; filter.Q.value = 1.4;
    if (to) slide(filter.frequency, pitch, to, begin, end); else filter.frequency.value = pitch;
    return filter;
  };
  const noise = (from, attack, peak, end, filter) => {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * (end - from + .1)), context.sampleRate);
    buffer.getChannelData(0).forEach((_, index, data) => { data[index] = Math.random() * 2 - 1; });
    const source = context.createBufferSource();
    source.buffer = buffer;
    play(source, from, attack, peak, end, filter);
  };
  const chord = (pitches, from, loudness, end) => pitches.forEach((pitch, index) =>
    tone(pitch, from + index * .06, .12, Math.max(.012, loudness - index * .01), end, { type: index ? 'sine' : 'triangle' }));

  const sounds = {
    grid() {
      [220, 261.63, 329.63, 440, 329.63, 440, 523.25, 659.25, 880].forEach((pitch, index) =>
        tone(pitch, .2 + index * .17, .015, .06, .2 + index * .17 + .32, { type: 'sawtooth', filter: pass('lowpass', 2400, 0) }));
      tone(55, 0, .5, .14, 3.4, { type: 'triangle' });
      chord([220, 277.18, 329.63, 440], 1.85, .065, 3.7);
    },
    glitch() {
      for (let index = 0; index < 16; index++) {
        const at = index * .1 + Math.random() * .05;
        tone(120 + Math.random() * 1600, at, .004, .035, at + .02 + Math.random() * .06, { type: 'square' });
        if (index % 3 === 0) noise(at, .004, .07, at + .05, pass('highpass', 2500, 0));
      }
      tone(880, 1.85, .01, .09, 2.1, { type: 'square', filter: pass('lowpass', 3000, 0) });
      tone(1318.51, 2.03, .01, .09, 2.6, { type: 'square', filter: pass('lowpass', 3000, 0) });
    },
    assemble() {
      for (let index = 0; index < 36; index++) {
        const at = .1 + Math.sqrt(index / 36) * 1.8;
        tone(1100 + Math.random() * 2200 + index * 20, at, .008, .022, at + .22);
      }
      noise(.1, 1.7, .035, 2.1, pass('bandpass', 400, 3500, .1, 1.9));
      tone(90, 1.95, .02, .2, 2.6, { to: 45, by: 2.5 });
      chord([261.63, 392, 523.25, 783.99, 1046.5], 1.95, .07, 3.7);
    },
    minimal() {
      tone(523.25, .15, .02, .08, .9);
      tone(783.99, .35, .02, .07, 1.5);
    }
  };
  sounds[style]?.();
}
