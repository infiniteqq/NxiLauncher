// Controller logos and button drawings, shared by the launcher and the sign-in window.
// The logo outlines come from Simple Icons 8.15.0 (CC0). Xbox, PlayStation and Nintendo Switch
// are trademarks of their owners and are shown only to say which controller is connected.
const BRAND_PATHS = {
  xbox: 'M4.102 21.033C6.211 22.881 8.977 24 12 24c3.026 0 5.789-1.119 7.902-2.967 1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912C23.002 17.48 24 14.861 24 12.004c0-3.34-1.365-6.362-3.57-8.536 0 0-.027-.022-.082-.042-.063-.022-.152-.045-.281-.045-.592 0-1.985.434-4.805 3.246zM3.654 3.426c-.057.02-.082.041-.086.042C1.365 5.642 0 8.664 0 12.004c0 2.854.998 5.473 2.661 7.533-1.401-2.605 3.579-9.951 6.08-12.91-2.82-2.813-4.216-3.245-4.806-3.245-.131 0-.223.021-.281.046v-.002zM12 3.551S9.055 1.828 6.755 1.746c-.903-.033-1.454.295-1.521.339C7.379.646 9.659 0 11.984 0H12c2.334 0 4.605.646 6.766 2.085-.068-.046-.615-.372-1.52-.339C14.946 1.828 12 3.545 12 3.545v.006z',
  playstation: 'M8.984 2.596v17.547l3.915 1.261V6.688c0-.69.304-1.151.794-.991.636.18.76.814.76 1.505v5.875c2.441 1.193 4.362-.002 4.362-3.152 0-3.237-1.126-4.675-4.438-5.827-1.307-.448-3.728-1.186-5.39-1.502zm4.656 16.241l6.296-2.275c.715-.258.826-.625.246-.818-.586-.192-1.637-.139-2.357.123l-4.205 1.5V14.98l.24-.085s1.201-.42 2.913-.615c1.696-.18 3.785.03 5.437.661 1.848.601 2.04 1.472 1.576 2.072-.465.6-1.622 1.036-1.622 1.036l-8.544 3.107V18.86zM1.807 18.6c-1.9-.545-2.214-1.668-1.352-2.32.801-.586 2.16-1.052 2.16-1.052l5.615-2.013v2.313L4.205 17c-.705.271-.825.632-.239.826.586.195 1.637.15 2.343-.12L8.247 17v2.074c-.12.03-.256.044-.39.073-1.939.331-3.996.196-6.038-.479z',
  nintendo: 'M14.176 24h3.674c3.376 0 6.15-2.774 6.15-6.15V6.15C24 2.775 21.226 0 17.85 0H14.1c-.074 0-.15.074-.15.15v23.7c-.001.076.075.15.226.15zm4.574-13.199c1.351 0 2.399 1.125 2.399 2.398 0 1.352-1.125 2.4-2.399 2.4-1.35 0-2.4-1.049-2.4-2.4-.075-1.349 1.05-2.398 2.4-2.398zM11.4 0H6.15C2.775 0 0 2.775 0 6.15v11.7C0 21.226 2.775 24 6.15 24h5.25c.074 0 .15-.074.15-.149V.15c.001-.076-.075-.15-.15-.15zM9.676 22.051H6.15c-2.326 0-4.201-1.875-4.201-4.201V6.15c0-2.326 1.875-4.201 4.201-4.201H9.6l.076 20.102zM3.75 7.199c0 1.275.975 2.25 2.25 2.25s2.25-.975 2.25-2.25c0-1.273-.975-2.25-2.25-2.25s-2.25.977-2.25 2.25z'
};
const PAD_NAMES = { xbox: 'Xbox controller', playstation: 'PlayStation controller', nintendo: 'Nintendo controller', generic: 'Controller' };

function padKind(id) {
  if (/054c|dualsense|dualshock|playstation/i.test(id)) return 'playstation';
  if (/057e|nintendo|joy-?con|pro controller/i.test(id)) return 'nintendo';
  if (/045e|xbox|xinput/i.test(id)) return 'xbox';
  return 'generic';
}
// The kind of the first controller that is connected, or null. Chromium only reports a controller
// after one of its buttons has been pressed.
function pluggedPad() {
  const device = [...navigator.getGamepads()].find(item => item?.connected);
  return device ? padKind(device.id) : null;
}

function drawing(box, className, shapes) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', className);
  for (const [tag, attributes] of shapes) {
    const shape = document.createElementNS(ns, tag);
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}
// A plain gamepad, for controllers of other makes.
const GAMEPAD = 'M7.5 6h9a5.5 5.5 0 0 1 5.4 4.6l1 5.700a2.600 2.600 0 0 1-4.5 2.2L16 16H8l-2.4 2.5a2.600 2.600 0 0 1-4.5-2.2l1-5.7A5.5 5.5 0 0 1 7.5 6ZM7 9v4m-2-2h4m6.5-1h.01M18 12h.01';
function padLogo(kind) {
  const path = BRAND_PATHS[kind];
  return path
    ? drawing('0 0 24 24', 'pad-logo ' + kind, [['path', { d: path }]])
    : drawing('0 0 24 24', 'pad-logo generic', [['path', { d: GAMEPAD }]]);
}

// What is written on each button, by kind of controller.
const GLYPHS = {
  keyboard: { a: 'Enter', b: 'Esc', x: 'X', y: 'F', start: 'M', lb: 'Q', rb: 'E', home: 'Home' },
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', start: '☰', lb: 'LB', rb: 'RB', home: 'Xbox' },
  playstation: { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle', start: 'Options', lb: 'L1', rb: 'R1', home: 'PS' },
  nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', start: '+', lb: 'L', rb: 'R', home: 'Home' },
  generic: { a: 'A', b: 'B', x: 'X', y: 'Y', start: 'Menu', lb: 'LB', rb: 'RB', home: 'Home' }
};
// A button as it looks on the controller. The name is kept for screen readers.
function buttonGlyph(kind, button) {
  const name = GLYPHS[kind][button], art = buttonArt(kind, button);
  return h('kbd', { class: 'glyph ' + kind + ' ' + button, 'aria-label': art ? name : null, title: art ? name : null }, art || name);
}

// The symbols printed on buttons, for those that are not letters.
const BUTTON_ART = {
  playstation: {
    a: [['path', { d: 'M7 7l10 10M17 7L7 17' }]],
    b: [['circle', { cx: 12, cy: 12, r: 6.2 }]],
    x: [['rect', { x: 6.4, y: 6.4, width: 11.2, height: 11.2, rx: 0.6 }]],
    y: [['path', { d: 'M12 5.300L18.600 16.700H5.400Z' }]],
    start: [['path', { d: 'M6 7h12M6 12h12M6 17h12' }]]
  },
  xbox: { start: [['path', { d: 'M6 7.5h12M6 12h12M6 16.5h12' }]] }
};
BUTTON_ART.generic = BUTTON_ART.xbox;
function buttonArt(kind, button) {
  const shapes = BUTTON_ART[kind]?.[button];
  return shapes ? drawing('0 0 24 24', 'button-art', shapes) : null;
}
