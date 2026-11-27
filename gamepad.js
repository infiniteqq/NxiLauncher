// Reads controllers for the launcher and the overlay: which buttons were just pressed.
// Buttons are named by position in the "standard" layout, so labels differ by brand.
const PAD_BUTTONS = { 0: 'a', 1: 'b', 2: 'x', 3: 'y', 4: 'lb', 5: 'rb', 8: 'view', 9: 'start', 12: 'up', 13: 'down', 14: 'left', 15: 'right', 16: 'home' };
const REPEATING = new Set(['up', 'down', 'left', 'right', 'x']);
// Where those buttons are on common PC gamepads that the browser does not recognise (ShanWan and
// other PlayStation-style pads): standard position -> the pad's own position.
const DIRECT_ORDER = { 0: 2, 1: 1, 2: 3, 3: 0, 4: 4, 5: 5, 8: 8, 9: 9, 16: 12 };
// Their direction pad is a single "hat" axis with eight positions from -1 to 1.
const HAT = ['up', 'up', 'right', 'right', 'down', 'down', 'left', 'left'];

function padState(device) {
  const standard = device.mapping !== '';
  const down = index => { const button = device.buttons[index]; return !!button && (button.pressed || button.value > .5); };
  const names = [];
  for (const [index, name] of Object.entries(PAD_BUTTONS)) {
    const own = standard ? Number(index) : DIRECT_ORDER[index];
    if (own !== undefined && down(own)) names.push(name);
  }
  if (!standard && device.axes.length >= 10) {
    const position = (device.axes[9] + 1) * 3.5, nearest = Math.round(position);
    if (nearest >= 0 && nearest <= 7 && Math.abs(position - nearest) < .1) names.push(HAT[nearest]);
  }
  const [x = 0, y = 0] = device.axes;
  if (Math.max(Math.abs(x), Math.abs(y)) > .55) names.push(Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up'));
  const scroll = device.axes[standard ? 3 : 5] || 0;
  return { names, scroll: Math.abs(scroll) > .25 ? scroll : 0 };
}

// onPress(name, controllerId) is called once for each press, and repeatedly while a direction is held.
// isListening says whether input counts at the moment.
function createPadReader(isListening, onPress) {
  const held = new Map();
  return function read(now = performance.now()) {
    const pressed = new Map();
    let scroll = 0;
    for (const device of navigator.getGamepads()) {
      if (!device?.connected) continue;
      const current = padState(device);
      for (const name of current.names) pressed.set(name, device.id);
      scroll ||= current.scroll;
    }
    const listening = isListening();
    for (const [name, id] of pressed) {
      let next = held.get(name);
      const first = next === undefined;
      if (first) next = now + 420;
      const fire = listening && (first || (REPEATING.has(name) && now >= next));
      if (fire && !first) next = now + 120;
      // A button held while we were not listening must be released before it counts.
      held.set(name, listening ? next : Infinity);
      if (fire) onPress(name, id);
    }
    for (const name of held.keys()) if (!pressed.has(name)) held.delete(name);
    return { scroll: listening ? scroll : 0, idle: pressed.size === 0 };
  };
}
