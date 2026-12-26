// Cuts the cassette out of the album's picture and animates its hubs and tape packs.
// Horizontal values and radii are fractions of image width; vertical ones of image height.
const DEFAULT_LAYOUT = {
  shell: { left: 0.1285, right: 0.8725, top: 0.1503, bottom: 0.8565, corner: 0.024 },
  hubs: { left: 0.3476, right: 0.6504, y: 0.4712, radius: 0.0386 },
  window: { left: 0.4205, right: 0.5787, top: 0.4087, bottom: 0.4886 },
  // A strip of window with no tape in front of it, used to rebuild what is behind the tape.
  clear: { left: 0.5075, right: 0.561, top: 0.4165, bottom: 0.4855 },
  // Openings in the shell, which show the dark inside of the player.
  holes: { left: 0.323, right: 0.677, y: 0.8125, radius: 0.0175, slotLeft: 0.395, slotRight: 0.605, slotY: 0.801, slotSize: 0.0275 },
  pack: { full: 0.1535, empty: 0.08 },
};
const TAPE_SPEED = 0.355; // 4.76 cm/s, in image widths per second

class Cassette {
  constructor(still, moving) {
    this.still = still;
    this.moving = moving;
    this.angle = { left: 0.2, right: 0.7 };
    this.blur = { left: 0, right: 0 };
    this.key = '';
  }

  setImage(image, overrides = {}) {
    this.image = image;
    this.layout = {};
    for (const part of Object.keys(DEFAULT_LAYOUT)) {
      this.layout[part] = { ...DEFAULT_LAYOUT[part], ...overrides[part] };
    }
    this.key = '';
    this.buildPatches();
  }

  // Pre-render what shows between the two tape packs.
  buildPatches() {
    const { image } = this;
    const W = image.naturalWidth;
    const H = image.naturalHeight;
    const { window: win, clear } = this.layout;

    const ww = (win.right - win.left) * W;
    const wh = (win.bottom - win.top) * H;
    this.behindTape = Object.assign(document.createElement('canvas'), { width: Math.ceil(ww), height: Math.ceil(wh) });
    const c = this.behindTape.getContext('2d');
    const cw = (clear.right - clear.left) * W;
    for (let i = 0; i * cw < ww; i++) { // mirrored tiles, so there is no seam
      c.save();
      c.translate(i % 2 ? (i + 1) * cw : i * cw, 0);
      c.scale(i % 2 ? -1 : 1, 1);
      c.drawImage(image, clear.left * W, clear.top * H, cw, (clear.bottom - clear.top) * H, 0, 0, cw + 0.5, wh);
      c.restore();
    }
    c.fillStyle = 'rgb(0 0 0 / .45)'; // dimmer than the photo, now that it is inside the player
    c.fillRect(0, 0, ww + 1, wh + 1);
  }

  // Pack radii for a tape position from 0 (start) to 1 (end). Wound area is conserved.
  radii(progress) {
    const { full, empty } = this.layout.pack;
    const area = full ** 2 - empty ** 2;
    return { left: Math.sqrt(full ** 2 - area * progress), right: Math.sqrt(empty ** 2 + area * progress) };
  }

  // speed: 1 is normal playback, negative is rewind.
  advance(dt, speed, progress) {
    const r = this.radii(progress);
    for (const side of ['left', 'right']) {
      const natural = (TAPE_SPEED * speed) / r[side];
      const omega = Math.sign(natural) * Math.min(Math.abs(natural), 30);
      // Side A runs left to right along the bottom edge, so both hubs turn anticlockwise.
      this.angle[side] = (this.angle[side] - omega * dt) % (Math.PI * 2);
      this.blur[side] = Math.abs(omega) / 60;
    }
  }

  draw(progress) {
    if (!this.image) return;
    const dpr = window.devicePixelRatio || 1;
    const width = this.still.clientWidth;
    const height = this.still.clientHeight;
    if (!width || !height) return;
    const { shell } = this.layout;
    const scale = width / ((shell.right - shell.left) * this.image.naturalWidth);
    const view = { scale, x: -shell.left * this.image.naturalWidth * scale, y: -shell.top * this.image.naturalHeight * scale };
    const key = [width, height, dpr].join();
    if (key !== this.key) {
      this.key = key;
      for (const canvas of [this.still, this.moving]) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      this.drawStill(view, dpr);
    }
    this.drawMoving(view, dpr, progress);
  }

  // Only the shell is drawn: whatever surrounds the cassette in the picture is left out.
  drawStill({ scale, x, y }, dpr) {
    const c = this.still.getContext('2d');
    const W = this.image.naturalWidth;
    const H = this.image.naturalHeight;
    const { shell, holes } = this.layout;
    c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y);
    c.imageSmoothingQuality = 'high';
    c.beginPath();
    c.roundRect(shell.left * W, shell.top * H, (shell.right - shell.left) * W, (shell.bottom - shell.top) * H, shell.corner * W);
    c.clip();
    c.drawImage(this.image, 0, 0);
    c.fillStyle = 'rgb(4 5 6 / .82)';
    for (const side of [holes.left, holes.right]) {
      c.beginPath();
      c.arc(side * W, holes.y * H, holes.radius * W, 0, Math.PI * 2);
      c.fill();
    }
    const size = holes.slotSize * W;
    for (const side of [holes.slotLeft, holes.slotRight]) c.fillRect(side * W - size / 2, holes.slotY * H - size / 2, size, size);
  }

  drawMoving({ scale, x, y }, dpr, progress) {
    const c = this.moving.getContext('2d');
    const W = this.image.naturalWidth;
    const H = this.image.naturalHeight;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.moving.width, this.moving.height);
    c.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y); // now in image pixels
    this.drawWindow(c, W, H, progress);
    this.drawHub(c, W, H, 'left');
    this.drawHub(c, W, H, 'right');
  }

  drawWindow(c, W, H, progress) {
    const { window: win, hubs } = this.layout;
    const left = win.left * W;
    const top = win.top * H;
    const w = (win.right - win.left) * W;
    const h = (win.bottom - win.top) * H;
    const r = this.radii(progress);

    c.save();
    c.beginPath();
    c.roundRect(left, top, w, h, W * 0.0016);
    c.clip();
    c.drawImage(this.behindTape, left, top, w, h);

    for (const side of ['left', 'right']) {
      const cx = hubs[side] * W;
      const cy = hubs.y * H;
      const radius = r[side] * W;
      c.save();
      c.shadowColor = 'rgb(0 0 0 / .7)';
      c.shadowBlur = W * 0.006 * this.moving.width / this.still.clientWidth;
      c.fillStyle = '#040405';
      c.beginPath();
      c.arc(cx, cy, radius, 0, Math.PI * 2);
      c.fill();
      c.restore();
      // Faint uneven winding, which makes the tape visibly turn in the window.
      const sheen = c.createConicGradient(this.angle[side], cx, cy);
      const strength = 0.13 / (1 + this.blur[side] * 5);
      for (let i = 0; i <= 12; i++) {
        const a = i % 2 ? strength * (i % 3 === 0 ? 1 : 0.55) : 0;
        sheen.addColorStop(i / 12, `rgb(170 165 160 / ${a})`);
      }
      c.fillStyle = sheen;
      c.beginPath();
      c.arc(cx, cy, radius, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgb(190 185 180 / .16)';
      c.lineWidth = W * 0.0007;
      c.stroke();
    }

    const shade = c.createLinearGradient(0, top, 0, top + h);
    shade.addColorStop(0, 'rgb(0 0 0 / .75)');
    shade.addColorStop(0.09, 'rgb(0 0 0 / .12)');
    shade.addColorStop(0.3, 'rgb(0 0 0 / 0)');
    c.fillStyle = shade;
    c.fillRect(left, top, w, h);
    c.restore();
  }

  drawHub(c, W, H, side) {
    const { hubs } = this.layout;
    const r = hubs.radius * W;
    const cx = hubs[side] * W;
    const cy = hubs.y * H;

    c.save();
    c.translate(cx, cy);
    // The player's drive spindle turns with the hub.
    c.fillStyle = '#08090a';
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    const metal = c.createLinearGradient(0, -r * 0.5, 0, r * 0.5);
    metal.addColorStop(0, '#5d6164');
    metal.addColorStop(1, '#24272a');
    c.fillStyle = metal;
    c.beginPath();
    c.arc(0, 0, r * 0.36, 0, Math.PI * 2);
    c.fill();
    c.save();
    c.rotate(this.angle[side] + Math.PI / 6);
    for (let i = 0; i < 3; i++) {
      c.rotate((Math.PI * 2) / 3);
      c.fillRect(r * 0.3, -r * 0.07, r * 0.29, r * 0.14);
    }
    c.restore();
    c.fillStyle = '#0b0c0d';
    c.beginPath();
    c.arc(0, 0, r * 0.13, 0, Math.PI * 2);
    c.fill();

    // Light stays fixed (from below, as in the photo) while the plastic turns through it.
    const light = c.createLinearGradient(0, -r, 0, r);
    light.addColorStop(0, '#a19e9b');
    light.addColorStop(0.5, '#cfcdca');
    light.addColorStop(1, '#f7f6f4');
    c.fillStyle = light;
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.arc(0, 0, r * 0.915, 0, Math.PI * 2, true);
    c.fill();

    // At winding speed the teeth smear into a translucent ring, with only a hint of each one left.
    const smear = Math.min(1, Math.max(0, (this.blur[side] - 0.1) / 0.25));
    if (smear) {
      c.globalAlpha = smear * 0.42;
      c.beginPath();
      c.arc(0, 0, r * 0.925, 0, Math.PI * 2);
      c.arc(0, 0, r * 0.69, 0, Math.PI * 2, true);
      c.fill();
    }
    c.globalAlpha = 1 - smear * 0.86;
    this.teeth(c, r, this.angle[side]);
    c.fill();
    c.restore();
  }

  teeth(c, r, angle) {
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = angle + (i * Math.PI) / 3;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const at = (px, py) => [(px * cos - py * sin) * r, (px * sin + py * cos) * r];
      c.moveTo(...at(0.94, -0.165));
      c.lineTo(...at(0.75, -0.12));
      c.quadraticCurveTo(...at(0.69, -0.105), ...at(0.685, -0.05));
      c.lineTo(...at(0.685, 0.05));
      c.quadraticCurveTo(...at(0.69, 0.105), ...at(0.75, 0.12));
      c.lineTo(...at(0.94, 0.165));
      c.closePath();
    }
  }
}
