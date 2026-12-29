import type { BossKey } from "@/lib/boss";
import { type Painter, type Scene, SCENE_H, SCENE_W } from "./stage";

// One scene per boss: how its illustration comes apart. The illustration itself always comes from
// Riot's servers; everything drawn on top of it, or cut out of it, is done here in the browser.

type Ctx = CanvasRenderingContext2D;
type At = [number, number];
const TURN = Math.PI * 2;

function layer(width: number, height: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return [canvas, canvas.getContext("2d")!];
}

// Always the same "random" numbers, so that a scene looks the same at every visit.
function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// --- Nagakabouros: fifteen tentacles, cut one by one ----------------------------------

// For each tentacle: its box in the illustration (x, y, width, height), the place of its
// silhouette in the stencil (x, y), and the two ends of the cut.
const TENTACLES = [
  [566, 0, 179, 157, 0, 0, 680, 150, 735, 150],
  [849, 24, 183, 133, 183, 0, 855, 150, 893, 150],
  [425, 190, 88, 206, 370, 0, 430, 325, 468, 360],
  [175, 298, 166, 118, 462, 0, 270, 395, 335, 400],
  [499, 367, 129, 149, 632, 0, 595, 480, 600, 510],
  [1091, 144, 101, 245, 765, 0, 1138, 382, 1186, 360],
  [951, 305, 116, 200, 870, 0, 955, 498, 1012, 498],
  [574, 146, 147, 125, 990, 0, 714, 172, 702, 240],
  [901, 153, 105, 133, 1141, 0, 905, 155, 907, 212],
  [1324, 404, 106, 167, 1250, 0, 1360, 500, 1338, 570],
  [1415, 484, 185, 183, 0, 249, 1420, 655, 1480, 655],
  [1278, 251, 166, 218, 189, 249, 1286, 440, 1330, 445],
  [123, 392, 360, 160, 359, 249, 420, 436, 405, 530],
  [1148, 153, 360, 251, 723, 249, 1165, 372, 1235, 398],
  [112, 157, 374, 309, 1087, 249, 388, 440, 482, 436],
].map(([x, y, w, h, sx, sy, x1, y1, x2, y2]) => ({ x, y, w, h, sx, sy, x1, y1, x2, y2, px: (x1 + x2) / 2, py: (y1 + y2) / 2 }));
type Tentacle = (typeof TENTACLES)[number];

// The stencil holds three masks: the silhouettes on top, then, at half size, where the sky must
// be repainted and what must not be used as a source of sky (the monster itself).
const STENCIL_W = 1604;
const SILHOUETTES_H = 562;
const HALF_W = SCENE_W / 2;
const HALF_H = SCENE_H / 2;

// The illustration without its tentacles. The holes are filled with the colours around them:
// the picture is shrunk step by step, which spreads the sky into the holes, then built back up.
function repaintSky(art: HTMLImageElement, stencil: HTMLImageElement) {
  const [known, k] = layer(HALF_W, HALF_H);
  k.drawImage(art, 0, 0, HALF_W, HALF_H);
  k.globalCompositeOperation = "destination-out";
  k.drawImage(stencil, 804, SILHOUETTES_H, HALF_W, HALF_H, 0, 0, HALF_W, HALF_H);

  const levels = [known];
  while (Math.min(levels[levels.length - 1].width, levels[levels.length - 1].height) > 3) {
    const from = levels[levels.length - 1];
    const [to, t] = layer(from.width / 2, from.height / 2);
    t.drawImage(from, 0, 0, to.width, to.height);
    levels.push(to);
  }
  const [sky, s] = layer(HALF_W, HALF_H);
  s.imageSmoothingQuality = "high";
  // Drawn several times: the shrunk levels are partly transparent.
  for (const level of levels.reverse()) for (let i = 0; i < 3; i++) s.drawImage(level, 0, 0, HALF_W, HALF_H);
  // Softened, by going through a small copy.
  const [soft, b] = layer(HALF_W / 8, HALF_H / 8);
  b.drawImage(sky, 0, 0, soft.width, soft.height);
  s.drawImage(soft, 0, 0, HALF_W, HALF_H);
  // Clouds: three sizes of noise, laid over so that the colours stay.
  const roll = dice(4);
  s.globalCompositeOperation = "overlay";
  for (const [size, strength] of [[75, 0.3], [35, 0.22], [17, 0.14]]) {
    const [noise, n] = layer(HALF_W / size + 2, HALF_H / size + 2);
    for (let x = 0; x < noise.width; x++) {
      for (let y = 0; y < noise.height; y++) {
        const grey = Math.round(roll() * 255);
        n.fillStyle = `rgb(${grey} ${grey} ${grey})`;
        n.fillRect(x, y, 1, 1);
      }
    }
    s.globalAlpha = strength;
    s.drawImage(noise, 0, 0, HALF_W, HALF_H);
  }
  s.globalAlpha = 1;
  s.globalCompositeOperation = "source-over";
  // The tentacle on the far right stands in the water: a patch of waves next to it covers it.
  const [waves, w] = layer(92, 130);
  w.drawImage(art, (1508 / SCENE_W) * art.naturalWidth, (545 / SCENE_H) * art.naturalHeight, (92 / SCENE_W) * art.naturalWidth, (130 / SCENE_H) * art.naturalHeight, 0, 0, 92, 130);
  const fade = w.createLinearGradient(0, 0, 0, 40);
  fade.addColorStop(0, "transparent");
  fade.addColorStop(1, "black");
  w.globalCompositeOperation = "destination-in";
  w.fillStyle = fade;
  w.fillRect(0, 0, 92, 130);
  s.drawImage(waves, 1414 / 2, 545 / 2, 46, 65);
  // Only the holes are taken from this sky.
  s.globalCompositeOperation = "destination-in";
  s.drawImage(stencil, 0, SILHOUETTES_H, HALF_W, HALF_H, 0, 0, HALF_W, HALF_H);

  const [result, r] = layer(SCENE_W, SCENE_H);
  r.drawImage(art, 0, 0, SCENE_W, SCENE_H);
  r.drawImage(sky, 0, 0, SCENE_W, SCENE_H);
  return result;
}

// Every tentacle cut out of the illustration, laid out as in the stencil.
function cutTentacles(art: HTMLImageElement, stencil: HTMLImageElement) {
  const [pieces, p] = layer(STENCIL_W, SILHOUETTES_H);
  const zx = art.naturalWidth / SCENE_W;
  const zy = art.naturalHeight / SCENE_H;
  for (const t of TENTACLES) p.drawImage(art, t.x * zx, t.y * zy, t.w * zx, t.h * zy, t.sx, t.sy, t.w, t.h);
  p.globalCompositeOperation = "destination-in";
  p.drawImage(stencil, 0, 0, STENCIL_W, SILHOUETTES_H, 0, 0, STENCIL_W, SILHOUETTES_H);
  return pieces;
}

const SEA = 655; // height of the water line

function nagakabouros(art: HTMLImageElement, stencil?: HTMLImageElement): Painter {
  const sky = repaintSky(art, stencil!);
  const pieces = cutTentacles(art, stencil!);
  const wounds = new Map<number, number>(); // glow left on a fresh cut
  let falling: { t: Tentacle; x: number; y: number; turn: number; vx: number; vy: number; spin: number; wet: boolean }[] = [];
  let splash: ((at: At, drop: { vx: number; vy: number; size: number; colour: string }) => void) | undefined;
  let quake: ((strength: number) => void) | undefined;

  const piece = (o: Ctx, t: Tentacle, turn: number, dx = 0, dy = 0) => {
    o.save();
    o.translate(t.px + dx, t.py + dy);
    o.rotate(turn);
    o.drawImage(pieces, t.sx, t.sy, t.w, t.h, t.x - t.px, t.y - t.py, t.w, t.h);
    o.restore();
  };

  return {
    paint(o, time, dt, gone, still) {
      o.drawImage(sky, 0, 0);
      TENTACLES.forEach((t, i) => {
        if (i >= gone) return piece(o, t, still ? 0 : Math.sin(time * (0.8 + i * 0.05) + i * 1.7) * 0.026);
        const glow = wounds.get(i) ?? 0;
        if (glow <= 0) return;
        o.save();
        o.globalCompositeOperation = "lighter";
        o.globalAlpha = glow;
        o.lineWidth = 9;
        o.lineCap = "round";
        o.strokeStyle = "#d8ffe4";
        o.shadowColor = "#5cf0a0";
        o.shadowBlur = 26;
        o.beginPath();
        o.moveTo(t.x1, t.y1);
        o.lineTo(t.x2, t.y2);
        o.stroke();
        o.restore();
        wounds.set(i, glow - dt * 0.7);
      });
      // Cut tentacles fall into the sea, and disappear under the water line.
      o.save();
      o.beginPath();
      o.rect(0, 0, SCENE_W, SEA + 13);
      o.clip();
      falling = falling.filter((q) => {
        q.vy += 760 * dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.turn += q.spin * dt;
        piece(o, q.t, q.turn, q.x, q.y);
        if (!q.wet && q.t.y + q.t.h * 0.75 + q.y > SEA) {
          q.wet = true;
          quake?.(10);
          for (let i = 0; i < 46; i++) {
            splash?.([q.t.x + Math.random() * q.t.w + q.x, SEA], {
              vx: (Math.random() - 0.5) * 160,
              vy: -120 - Math.random() * 340,
              size: 1 + Math.random() * 4,
              colour: Math.random() < 0.5 ? "#b9f5da" : "#6fd9b4",
            });
          }
        }
        return q.t.y + q.y < 720;
      });
      o.restore();
    },
    // Between the cut and the middle of the tentacle.
    centre: (i) => {
      const t = TENTACLES[i];
      return [t.px * 0.65 + (t.x + t.w / 2) * 0.35, t.py * 0.65 + (t.y + t.h / 2) * 0.35];
    },
    lose(i, fx) {
      const t = TENTACLES[i];
      const side = t.x + t.w / 2 < SCENE_W / 2 ? -1 : 1;
      splash = fx.drop;
      quake = fx.shake;
      wounds.set(i, 1);
      falling.push({ t, x: 0, y: 0, turn: 0, vx: side * 50, vy: -90, spin: side * (0.5 + Math.random() * 0.5), wet: false });
      fx.shake(16);
      fx.flash(0.3);
      fx.slash([t.px, t.py], Math.atan2(t.y2 - t.y1, t.x2 - t.x1), true);
      fx.burst([t.px, t.py], 70);
    },
  };
}

// --- Yéti ancien: a wall of ice over a hoard of gold ------------------------------------

const ICE_COLUMNS = 8;
const ICE_ROWS = 6;

// Uneven tiles that cover the whole picture. The ones around the yeti go last.
function iceTiles() {
  const rough = (i: number) => {
    const v = Math.sin(i * 127.1 + 3.7) * 43758.5;
    return v - Math.floor(v);
  };
  const corner = (x: number, y: number): At => {
    const id = y * (ICE_COLUMNS + 1) + x;
    const dx = x > 0 && x < ICE_COLUMNS ? (rough(id) - 0.5) * 0.7 : 0;
    const dy = y > 0 && y < ICE_ROWS ? (rough(id + 99) - 0.5) * 0.7 : 0;
    return [((x + dx) / ICE_COLUMNS) * SCENE_W, ((y + dy) / ICE_ROWS) * SCENE_H];
  };
  const tiles = [];
  for (let y = 0; y < ICE_ROWS; y++) {
    for (let x = 0; x < ICE_COLUMNS; x++) {
      const shape = [corner(x, y), corner(x + 1, y), corner(x + 1, y + 1), corner(x, y + 1)];
      const centre: At = [shape.reduce((s, p) => s + p[0], 0) / 4, shape.reduce((s, p) => s + p[1], 0) / 4];
      const far = Math.hypot((centre[0] / SCENE_W - 0.62) * 1.5, centre[1] / SCENE_H - 0.36);
      // The bottom row hides behind the text: it goes first.
      const order = far + rough(y * (ICE_COLUMNS + 1) + x + 300) * 0.1 + (centre[1] > 540 ? 0.6 : 0);
      tiles.push({ shape, centre, order });
    }
  }
  return tiles.sort((a, b) => b.order - a.order);
}

function yeti(art: HTMLImageElement): Painter {
  const tiles = iceTiles();
  type Tile = (typeof tiles)[number];
  let shards: { tile: Tile; x: number; y: number; turn: number; vx: number; vy: number; spin: number }[] = [];

  // The same picture turned to gold: its light and shade, with the colour of gold.
  const [gold, g] = layer(SCENE_W, SCENE_H);
  g.drawImage(art, 0, 0, SCENE_W, SCENE_H);
  g.globalCompositeOperation = "color";
  g.fillStyle = "#d98f1e";
  g.fillRect(0, 0, SCENE_W, SCENE_H);
  g.globalCompositeOperation = "soft-light";
  g.fillStyle = "#ffcf6a";
  g.fillRect(0, 0, SCENE_W, SCENE_H);

  const trace = (o: Ctx, shape: At[]) => {
    o.beginPath();
    for (const [x, y] of shape) o.lineTo(x, y);
    o.closePath();
  };
  const ice = (o: Ctx, tile: Tile) => {
    trace(o, tile.shape);
    o.save();
    o.clip();
    o.drawImage(art, 0, 0, SCENE_W, SCENE_H);
    o.restore();
  };

  return {
    paint(o, time, dt, gone) {
      o.drawImage(gold, 0, 0);
      // A gleam runs over the gold.
      const x = (((time * 0.16) % 1.5) - 0.25) * SCENE_W;
      const gleam = o.createLinearGradient(x - 170, 0, x + 170, 110);
      gleam.addColorStop(0, "rgba(255, 236, 170, 0)");
      gleam.addColorStop(0.5, "rgba(255, 236, 170, 0.34)");
      gleam.addColorStop(1, "rgba(255, 236, 170, 0)");
      o.globalCompositeOperation = "lighter";
      o.fillStyle = gleam;
      o.fillRect(0, 0, SCENE_W, SCENE_H);
      o.globalCompositeOperation = "source-over";
      // First the shadow of every tile, then the tiles: no shadow falls on the ice next to it.
      const left = tiles.slice(gone);
      o.save();
      o.shadowColor = "rgba(0, 0, 0, 0.8)";
      o.shadowBlur = 16;
      o.shadowOffsetY = 7;
      o.fillStyle = "#0a1b20";
      for (const tile of left) {
        trace(o, tile.shape);
        o.fill();
      }
      o.restore();
      left.forEach((tile, i) => {
        ice(o, tile);
        trace(o, tile.shape);
        o.lineWidth = 1.6;
        o.strokeStyle = `rgba(205, 242, 255, ${0.36 + Math.sin(time * 1.4 + gone + i) * 0.16})`;
        o.stroke();
      });
      shards = shards.filter((s) => {
        const [cx, cy] = s.tile.centre;
        s.vy += 950 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.turn += s.spin * dt;
        if (cy + s.y > SCENE_H + 200) return false;
        o.save();
        o.translate(cx + s.x, cy + s.y);
        o.rotate(s.turn);
        o.translate(-cx, -cy);
        ice(o, s.tile);
        trace(o, s.tile.shape);
        o.lineWidth = 2.5;
        o.strokeStyle = "#e8faff";
        o.stroke();
        o.restore();
        return true;
      });
    },
    centre: (i) => tiles[i].centre,
    lose(i, fx) {
      const tile = tiles[i];
      shards.push({ tile, x: 0, y: 0, turn: 0, vx: (Math.random() - 0.5) * 300, vy: -180, spin: (Math.random() - 0.5) * 3 });
      for (let j = 0; j < 24; j++) {
        fx.drop(tile.centre, { vx: (Math.random() - 0.5) * 460, vy: -Math.random() * 320, size: 1 + Math.random() * 3, colour: "#d5f4ff" });
      }
      fx.shake(13);
      fx.flash(0.14);
    },
  };
}

// --- Vilemaw: webs that tear, and daylight that comes back --------------------------------

// Centre and radius of each web, in the order they tear.
const WEBS: [number, number, number][] = [
  [180, 95, 85], [1180, 430, 80], [640, 60, 75], [1340, 430, 95], [110, 400, 90], [880, 85, 85], [1020, 215, 75], [570, 400, 80],
  [1440, 240, 90], [300, 340, 90], [650, 520, 95], [905, 395, 110], [1255, 185, 140], [395, 185, 140], [1075, 330, 120],
];
type Thread = { x1: number; y1: number; x2: number; y2: number; thick: number; sag: number };

// A web is a list of threads, so that it can be drawn once and later fly apart thread by thread.
function spin(radius: number, roll: () => number): Thread[] {
  const count = 10 + Math.floor(roll() * 4);
  const first = roll() * TURN;
  const spokes = Array.from({ length: count }, (_, i) => ({
    angle: first + (i * TURN) / count + (roll() - 0.5) * 0.3,
    length: radius * (0.82 + roll() * 0.3),
    overshoot: roll() < 0.4 ? 1.35 + roll() * 0.6 : 1.06,
  }));
  const threads: Thread[] = [];
  const add = (a: (typeof spokes)[number], ra: number, b: (typeof spokes)[number], rb: number, thick: number, sag: number) =>
    threads.push({ x1: Math.cos(a.angle) * ra, y1: Math.sin(a.angle) * ra, x2: Math.cos(b.angle) * rb, y2: Math.sin(b.angle) * rb, thick, sag });
  for (const s of spokes) {
    const reach = s.length * s.overshoot;
    for (let j = 0; j < 4; j++) add(s, (reach * j) / 4, s, (reach * (j + 1)) / 4, 1.35, 1);
  }
  for (let ring = 1; ring < 10; ring++) {
    spokes.forEach((s, i) => {
      if (roll() < 0.1) return; // a missing thread here and there
      const next = spokes[(i + 1) % count];
      add(s, (s.length * ring) / 9.5, next, (next.length * ring) / 9.5, 0.8, 0.86);
    });
  }
  return threads;
}

function vilemaw(art: HTMLImageElement): Painter {
  const roll = dice(7);
  const webs = WEBS.map(([x, y, radius]) => {
    const threads = spin(radius, roll);
    const half = radius * 2.2;
    const [picture, p] = layer(half * 2, half * 2);
    p.translate(half, half);
    const veil = p.createRadialGradient(0, 0, 0, 0, 0, radius);
    veil.addColorStop(0, "rgba(214, 226, 240, 0.34)");
    veil.addColorStop(1, "rgba(214, 226, 240, 0)");
    p.fillStyle = veil;
    p.fillRect(-half, -half, half * 2, half * 2);
    p.shadowColor = "rgba(12, 18, 30, 0.9)";
    p.shadowBlur = 5;
    p.strokeStyle = "rgba(240, 246, 255, 0.85)";
    p.lineCap = "round";
    for (const t of threads) {
      p.lineWidth = t.thick;
      p.beginPath();
      p.moveTo(t.x1, t.y1);
      p.quadraticCurveTo(((t.x1 + t.x2) / 2) * t.sag, ((t.y1 + t.y2) / 2) * t.sag, t.x2, t.y2);
      p.stroke();
    }
    const dew = Array.from({ length: 5 }, () => ({ angle: roll() * TURN, far: roll() * radius * 0.85, phase: roll() * 6 }));
    return { x, y, half, threads, picture, dew };
  });
  let loose: { x: number; y: number; vx: number; vy: number; angle: number; spin: number; half: number; thick: number; life: number; fade: number }[] = [];
  let dusk: number | null = null;

  return {
    paint(o, time, dt, gone, still) {
      o.drawImage(art, 0, 0, SCENE_W, SCENE_H);
      const wanted = 0.08 + (0.46 * (webs.length - gone)) / webs.length;
      dusk = dusk === null || still ? wanted : dusk + (wanted - dusk) * Math.min(1, dt * 2.5);
      o.fillStyle = `rgba(10, 14, 30, ${dusk})`;
      o.fillRect(0, 0, SCENE_W, SCENE_H);
      webs.forEach((web, i) => {
        if (i < gone) return;
        const stretch = 1 + Math.sin(time * 1.3 + i) * 0.018;
        o.save();
        o.translate(web.x, web.y);
        o.rotate(Math.sin(time * 0.8 + i * 2) * 0.03);
        o.scale(stretch, 2 - stretch);
        o.drawImage(web.picture, -web.half, -web.half);
        o.fillStyle = "#fff";
        for (const d of web.dew) {
          const shine = Math.max(0, Math.sin(time * 1.6 + d.phase));
          o.globalAlpha = shine;
          o.beginPath();
          o.arc(Math.cos(d.angle) * d.far, Math.sin(d.angle) * d.far, 1 + shine * 1.6, 0, TURN);
          o.fill();
        }
        o.restore();
      });
      o.lineCap = "round";
      o.strokeStyle = "#eef4ff";
      loose = loose.filter((b) => {
        b.life -= dt * b.fade;
        if (b.life <= 0) return false;
        b.vy += 340 * dt;
        b.vx *= 1 - dt * 1.6;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.spin * dt;
        const dx = Math.cos(b.angle) * b.half;
        const dy = Math.sin(b.angle) * b.half;
        o.globalAlpha = Math.min(1, b.life * 1.5);
        o.lineWidth = b.thick;
        o.beginPath();
        o.moveTo(b.x - dx, b.y - dy);
        o.quadraticCurveTo(b.x + dy * 0.5, b.y - dx * 0.5, b.x + dx, b.y + dy);
        o.stroke();
        return true;
      });
      o.globalAlpha = 1;
    },
    centre: (i) => [webs[i].x, webs[i].y],
    lose(i, fx) {
      const web = webs[i];
      for (const t of web.threads) {
        const x = (t.x1 + t.x2) / 2;
        const y = (t.y1 + t.y2) / 2;
        const far = Math.hypot(x, y) || 1;
        loose.push({
          x: web.x + x,
          y: web.y + y,
          vx: (x / far) * (60 + Math.random() * 260),
          vy: (y / far) * (40 + Math.random() * 200) - 90,
          angle: Math.atan2(t.y2 - t.y1, t.x2 - t.x1),
          spin: (Math.random() - 0.5) * 9,
          half: Math.hypot(t.x2 - t.x1, t.y2 - t.y1) / 2,
          thick: t.thick + 0.4,
          life: 1,
          fade: 0.5 + Math.random() * 0.5,
        });
      }
      fx.shake(13);
      fx.flash(0.2);
      fx.slash([web.x, web.y], -0.7, false);
      fx.slash([web.x, web.y], 0.5, false);
      fx.burst([web.x, web.y], 30);
    },
  };
}

// --- Atakhan: fire bowls that go out, and a hall that sinks into the dark ------------------

// Position and size of each bowl, in the order they go out.
const FIRES: [number, number, number][] = [
  [235, 130, 0.8], [1375, 140, 0.8], [345, 300, 0.9], [1275, 300, 0.9], [455, 150, 0.75], [1145, 175, 0.75], [420, 440, 0.95],
  [1200, 445, 0.95], [575, 75, 0.75], [1015, 75, 0.75], [575, 440, 1.1], [1035, 445, 1.1], [535, 265, 1.1], [1070, 300, 1.1], [690, 490, 1.2],
];
const EYES: At[] = [[795, 104], [815, 104]];

function tongue(o: Ctx, x: number, y: number, size: number, t: number, phase: number, [w, h, speed]: number[], bottom: string, top: string) {
  const lean = (Math.sin(t * 6.1 * speed + phase) * 5 + Math.sin(t * 9.7 + phase * 2) * 3) * size;
  const height = h * size * (1 + Math.sin(t * 7.3 * speed + phase * 3) * 0.1);
  const width = w * size;
  const colour = o.createLinearGradient(0, y, 0, y - height);
  colour.addColorStop(0, bottom);
  colour.addColorStop(1, top);
  o.fillStyle = colour;
  o.beginPath();
  o.moveTo(x, y + 8 * size);
  o.bezierCurveTo(x - width, y + 4 * size, x - width * 0.9, y - height * 0.42, x + lean * 0.5 - width * 0.16, y - height * 0.62);
  o.quadraticCurveTo(x + lean * 0.4, y - height * 0.8, x + lean, y - height);
  o.quadraticCurveTo(x + lean * 0.5 + width * 0.5, y - height * 0.72, x + width * 0.72, y - height * 0.36);
  o.bezierCurveTo(x + width, y - height * 0.1, x + width * 0.7, y + 6 * size, x, y + 8 * size);
  o.fill();
}

function flame(o: Ctx, x: number, y: number, size: number, t: number, phase: number) {
  const reach = 105 * size;
  const halo = o.createRadialGradient(x, y - 26 * size, 0, x, y - 26 * size, reach);
  halo.addColorStop(0, "rgba(255, 110, 40, 0.42)");
  halo.addColorStop(1, "rgba(255, 60, 20, 0)");
  o.save();
  o.globalCompositeOperation = "lighter";
  o.fillStyle = halo;
  o.fillRect(x - reach, y - 26 * size - reach, reach * 2, reach * 2);
  // From the dark red outside to the bright heart.
  tongue(o, x, y, size, t, phase, [29, 104, 1], "rgba(150, 14, 18, 0.9)", "rgba(150, 8, 20, 0)");
  tongue(o, x - 9 * size, y, size, t, phase, [15, 66, 1.45], "rgba(190, 30, 16, 0.8)", "rgba(170, 16, 16, 0)");
  tongue(o, x + 10 * size, y, size, t, phase, [13, 54, 1.2], "rgba(190, 30, 16, 0.8)", "rgba(170, 16, 16, 0)");
  tongue(o, x, y, size, t, phase, [17, 60, 1.3], "rgba(236, 84, 24, 0.9)", "rgba(220, 40, 16, 0)");
  tongue(o, x, y, size, t, phase, [8, 28, 1.7], "rgba(255, 190, 110, 0.95)", "rgba(255, 130, 50, 0)");
  o.restore();
}

function bowl(o: Ctx, x: number, y: number, size: number, lit: boolean) {
  o.save();
  o.translate(x, y);
  o.scale(size, size);
  const metal = o.createLinearGradient(-30, 0, 30, 0);
  metal.addColorStop(0, "#2a1d14");
  metal.addColorStop(0.5, lit ? "#a86a35" : "#51453a");
  metal.addColorStop(1, "#2a1d14");
  o.fillStyle = metal;
  o.beginPath();
  o.moveTo(-30, 0);
  o.quadraticCurveTo(-24, 25, 0, 27);
  o.quadraticCurveTo(24, 25, 30, 0);
  o.closePath();
  o.fill();
  o.beginPath();
  o.moveTo(-5, 25);
  o.lineTo(0, 44);
  o.lineTo(5, 25);
  o.fill();
  o.lineWidth = 3;
  o.strokeStyle = lit ? "#e39a52" : "#6b5c4d";
  o.beginPath();
  o.moveTo(-32, 0);
  o.lineTo(32, 0);
  o.stroke();
  o.restore();
}

function atakhan(art: HTMLImageElement): Painter {
  // The light of the hall, at a quarter of the size: black where it is dark, multiplied over.
  const [light, l] = layer(SCENE_W / 4, SCENE_H / 4);
  const lamp = (x: number, y: number, reach: number, rgb: string, strength: number) => {
    const g = l.createRadialGradient(x / 4, y / 4, 0, x / 4, y / 4, reach / 4);
    g.addColorStop(0, `rgba(${rgb}, ${strength})`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    l.fillStyle = g;
    l.fillRect(0, 0, light.width, light.height);
  };
  const heat = FIRES.map(() => 1); // 1 burning, 0 out
  let smoke: { x: number; y: number; vx: number; vy: number; size: number; life: number }[] = [];
  let settled = false;

  return {
    paint(o, time, dt, gone, still) {
      heat.forEach((h, i) => {
        // Fires already out when the page opens do not go out again.
        heat[i] = i >= gone ? 1 : still || !settled ? 0 : Math.max(0, h - dt * 3);
      });
      settled = true;
      l.globalCompositeOperation = "source-over";
      l.fillStyle = "rgb(20, 17, 28)";
      l.fillRect(0, 0, light.width, light.height);
      l.globalCompositeOperation = "lighter";
      lamp(800, 640, 470, "255, 200, 170", 1);
      lamp(805, 90, 210, "190, 205, 240", 0.75);
      FIRES.forEach(([x, y, size], i) => {
        if (heat[i] > 0) lamp(x, y, 350 * size, "255, 205, 180", heat[i] * (0.62 + Math.sin(time * 8 + i * 2) * 0.05));
      });
      o.drawImage(art, 0, 0, SCENE_W, SCENE_H);
      o.globalCompositeOperation = "multiply";
      o.drawImage(light, 0, 0, SCENE_W, SCENE_H);
      // Its eyes burn brighter as the fires go out.
      o.globalCompositeOperation = "lighter";
      const rage = (0.55 + Math.sin(time * 2.2) * 0.25) * (0.35 + (0.65 * gone) / FIRES.length) + 0.15;
      for (const [x, y] of EYES) {
        const eye = o.createRadialGradient(x, y, 0, x, y, 17);
        eye.addColorStop(0, `rgba(255, 70, 30, ${rage})`);
        eye.addColorStop(1, "rgba(255, 20, 10, 0)");
        o.fillStyle = eye;
        o.fillRect(x - 17, y - 17, 34, 34);
      }
      o.globalCompositeOperation = "source-over";
      FIRES.forEach(([x, at, size], i) => {
        const y = at + (still ? 0 : Math.sin(time * 0.9 + i * 1.9) * 7);
        if (heat[i] > 0) flame(o, x, y, size * (0.35 + 0.65 * heat[i]), time, i * 1.7);
        bowl(o, x, y, size, heat[i] > 0);
      });
      smoke = smoke.filter((q) => {
        q.life -= dt * 0.55;
        if (q.life <= 0) return false;
        q.y += q.vy * dt;
        q.x += (q.vx + Math.sin(time * 2 + q.size) * 14) * dt;
        q.size += 34 * dt;
        const puff = o.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.size);
        puff.addColorStop(0, `rgba(150, 146, 160, ${q.life * 0.34})`);
        puff.addColorStop(1, "rgba(120, 116, 130, 0)");
        o.fillStyle = puff;
        o.fillRect(q.x - q.size, q.y - q.size, q.size * 2, q.size * 2);
        return true;
      });
    },
    centre: (i) => [FIRES[i][0], FIRES[i][1] - 26 * FIRES[i][2]],
    lose(i, fx) {
      const [x, y, size] = FIRES[i];
      for (let j = 0; j < 9; j++) {
        smoke.push({ x: x + (Math.random() - 0.5) * 26, y: y - 14 - j * 7, vx: (Math.random() - 0.5) * 30, vy: -40 - Math.random() * 60, size: 12 + Math.random() * 14, life: 1 });
      }
      fx.shake(12);
      fx.flash(0.16);
      fx.slash([x, y - 26 * size], i % 2 ? 0.5 : -0.5, true);
      fx.burst([x, y - 26 * size], 60);
    },
  };
}

export const SCENES: Record<BossKey, Scene> = {
  nagakabouros: { dust: "#8dffc4", spark: "#5cf0a0", rate: 20, top: 0.06, underwater: true, stencil: "/boss/nagakabouros-stencil.webp", create: nagakabouros },
  yeti: { dust: "#e4f7ff", spark: "#bfeeff", rate: 24, top: 0.1, falling: true, create: yeti },
  vilemaw: { dust: "#ffe2ae", spark: "#f4f8ff", rate: 16, top: 0.06, create: vilemaw },
  atakhan: { dust: "#ff8a4a", spark: "#ff7a3a", rate: 20, top: 0.1, create: atakhan },
};
