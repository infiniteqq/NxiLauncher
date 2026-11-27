// Short interface sounds for the controller, made here so no sound files are needed.
// Each page says when they are wanted by replacing sfxAllowed.
let sfxAllowed = () => true;
let sfxAudio = null, sfxMoved = 0, sfxCount = 0;

// Each sound is a few notes: [pitch, delay, length, loudness, wave, pitch to slide to]
const SOUNDS = {
  move: [[620, 0, .05, .07, 'triangle', 900]],
  edge: [[190, 0, .08, .08, 'sine', 130]],
  select: [[740, 0, .08, .09, 'triangle'], [1110, .05, .12, .08, 'triangle']],
  back: [[660, 0, .09, .08, 'triangle', 390]],
  tab: [[390, 0, .11, .08, 'sine', 880], [1320, .05, .08, .03, 'sine']],
  open: [[392, 0, .12, .07, 'sine'], [587, .05, .14, .07, 'sine'], [880, .1, .2, .06, 'sine']],
  close: [[880, 0, .1, .06, 'sine'], [523, .06, .14, .06, 'sine']],
  key: [[1250, 0, .035, .035, 'square']],
  toggle: [[880, 0, .05, .07, 'sine'], [1320, .045, .09, .06, 'sine']],
  launch: [[262, 0, .3, .07, 'sawtooth', 523], [523, .16, .38, .08, 'triangle', 1046], [1568, .34, .55, .05, 'sine']]
};

function sfx(name) {
  const notes = SOUNDS[name];
  if (!notes || !sfxAllowed()) return;
  // A held direction must not turn into a buzz.
  if (name === 'move') { if (performance.now() - sfxMoved < 45) return; sfxMoved = performance.now(); }
  sfxAudio ||= new AudioContext();
  if (sfxAudio.state === 'suspended') sfxAudio.resume();
  sfxCount++;
  const start = sfxAudio.currentTime + .005;
  for (const [pitch, delay, length, loudness, wave, slide] of notes) {
    const tone = sfxAudio.createOscillator(), volume = sfxAudio.createGain(), from = start + delay;
    tone.type = wave;
    tone.frequency.setValueAtTime(pitch, from);
    if (slide) tone.frequency.exponentialRampToValueAtTime(slide, from + length);
    volume.gain.setValueAtTime(.0001, from);
    volume.gain.exponentialRampToValueAtTime(loudness, from + .006);
    volume.gain.exponentialRampToValueAtTime(.0001, from + length);
    tone.connect(volume).connect(sfxAudio.destination);
    tone.start(from); tone.stop(from + length + .02);
  }
}
