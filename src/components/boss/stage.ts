import { partsGone, STRONG_BLOW } from "@/lib/boss";

// The animated scene of the boss page, drawn on two canvases: the boss behind the text, the
// cards thrown at it in front. What is specific to a boss (what it is made of and how it breaks)
// is a `Painter`, in scenes.ts. This file knows the camera, the sparks and the volley of cards.

// Painters draw in the coordinates of the illustration, whatever the size of the screen.
export const SCENE_W = 1600;
export const SCENE_H = 800;

// What a painter may set off when a part breaks. Positions are in the illustration.
export type Effects = {
  shake(strength: number): void;
  flash(strength: number): void;
  slash(at: [number, number], angle: number, strong: boolean): void;
  burst(at: [number, number], count: number): void;
  drop(at: [number, number], drop: { vx: number; vy: number; size: number; colour: string }): void;
};

export type Painter = {
  // Draws the whole scene. The first `gone` parts are broken. `still`: reduced motion.
  paint(o: CanvasRenderingContext2D, t: number, dt: number, gone: number, still: boolean): void;
  // Where a part is: cards aim there.
  centre(part: number): [number, number];
  // A part has just broken.
  lose(part: number, fx: Effects): void;
};

export type Scene = {
  dust: string; // colour of the specks in the air
  spark: string; // colour of the sparks of a blow
  rate: number; // specks per second
  falling?: boolean; // snow: the specks fall instead of rising
  underwater?: boolean; // the picture ripples
  top: number; // which part of the height to show when it is cropped, 0 to 1
  stencil?: string; // an extra picture the painter needs
  create(art: HTMLImageElement, stencil?: HTMLImageElement): Painter;
};

export type Volley = {
  from: number; // health when the player last looked
  to: number; // health now
  friends: number; // damage dealt by the others in between: falls first, on its own
  cards: { image: string; backup?: string; damage: number }[];
};

type Particle = { x: number; y: number; vx: number; vy: number; gravity: number; size: number; life: number; fade: number; colour: string; drift: boolean };
type Point = { x: number; y: number };
type Flying = { index: number; damage: number; art: number; leaves: number; slot: number; bow: number; spin: number; jx: number; jy: number; start?: Point & { turn: number }; end?: Point };

const random = (a: number, b: number) => a + Math.random() * (b - a);
const easeOut = (q: number) => 1 - (1 - q) ** 3;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

const MAX_FANNED = 26; // cards visible in the hand; the others leave from behind the last one
const FRIENDS_TIME = 1.1; // seconds
const HAND_TIME = 1.05; // the hand opens before the first card leaves
const FLIGHT_TIME = 0.42;

function load(src: string, backup?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => (backup ? load(backup).then(resolve, reject) : reject(new Error("image not found")));
    img.src = src;
  });
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type Stage = ReturnType<typeof createStage>;

export function createStage(options: {
  canvas: HTMLCanvasElement;
  front: HTMLCanvasElement;
  scene: Scene;
  art: string;
  hp: number;
  max: number;
  parts: number;
  onReady: () => void;
}) {
  const { canvas, front, scene, max, parts } = options;
  const c = canvas.getContext("2d")!;
  const f = front.getContext("2d")!;
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  // The painter works here, at the size of the illustration; the result is then placed on screen.
  const sheet = document.createElement("canvas");
  sheet.width = SCENE_W;
  sheet.height = SCENE_H;
  const o = sheet.getContext("2d")!;

  let painter: Painter | undefined;
  let stopped = false;
  let width = 1;
  let height = 1;
  let time = 0;
  let gone = partsGone(options.hp, max, parts);

  // --- Camera ---
  let camera = 0.5; // centre of the view, on narrow screens where the picture is wider
  let aim: number | null = null;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let view = { x: 0, y: 0, w: SCENE_W, h: SCENE_H };
  const place = (dt: number) => {
    const zoom = Math.max(width / SCENE_W, height / SCENE_H) * 1.07;
    const w = SCENE_W * zoom;
    const h = SCENE_H * zoom;
    const narrow = w > width * 1.6;
    // Drifts from side to side, and turns to the part under attack.
    const wanted = !narrow ? 0.5 : (aim ?? 0.5 + Math.sin(time * 0.18) * 0.24);
    camera += (wanted - camera) * Math.min(1, dt * 3.4);
    view = {
      w,
      h,
      x: narrow ? clamp(width / 2 - camera * w, width - w, 0) : (width - w) / 2 + pointer.sx * 14,
      y: (height - h) * scene.top + pointer.sy * 8,
    };
  };
  const onScreen = ([x, y]: [number, number]): Point => ({ x: view.x + (x * view.w) / SCENE_W, y: view.y + (y * view.h) / SCENE_H });

  // --- Effects ---
  let shaking = 0;
  let flashing = 0;
  let particles: Particle[] = [];
  let slashes: { at: Point; angle: number; life: number; strong: boolean }[] = [];
  let numbers: { x: number; y: number; text: string; life: number; strong: boolean; colour: string }[] = [];
  const burstAt = (at: Point, count: number) => {
    for (let i = 0; i < count && particles.length < 420; i++) {
      const angle = random(0, Math.PI * 2);
      const speed = random(60, 420);
      const colour = Math.random() < 0.5 ? "#ffd9a0" : scene.spark;
      particles.push({ ...at, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 80, gravity: 420, size: random(1, 3.4), life: 1, fade: random(0.9, 2), colour, drift: false });
    }
  };
  const effects: Effects = {
    shake: (strength) => void (shaking = Math.max(shaking, strength)),
    flash: (strength) => void (flashing = Math.max(flashing, strength)),
    slash: (at, angle, strong) => void slashes.push({ at: onScreen(at), angle, life: 1.3, strong }),
    burst: (at, count) => burstAt(onScreen(at), count),
    drop: (at, { vx, vy, size, colour }) =>
      void particles.push({ ...onScreen(at), vx, vy, gravity: 620, size, life: 1, fade: 1, colour, drift: false }),
  };
  const speck = () => {
    const up = !scene.falling;
    particles.push({ x: random(0, width), y: up ? height + 8 : -8, vx: random(-16, 16), vy: up ? random(-70, -22) : random(18, 60), gravity: 0, size: random(0.7, 2.6), life: 1, fade: random(0.1, 0.24), colour: scene.dust, drift: true });
  };

  // Breaks every part that should be gone at this health.
  const breakTo = (hp: number) => {
    const target = partsGone(hp, max, parts);
    while (gone < target) {
      const part = gone++;
      if (painter && !calm.matches) painter.lose(part, effects);
    }
  };

  // --- Drawing ---
  const drawEffects = (dt: number) => {
    particles = particles.filter((p) => {
      p.life -= p.fade * dt;
      p.vy += p.gravity * dt;
      p.x += (p.vx + (p.drift ? Math.sin(time + p.size * 9) * 14 : 0)) * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) return false;
      c.globalAlpha = Math.min(1, p.life * 1.6) * (p.drift ? 0.75 : 1);
      c.fillStyle = p.colour;
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
      return true;
    });
    slashes = slashes.filter((s) => {
      s.life -= dt * 2.6;
      if (s.life <= 0) return false;
      const reach = s.strong ? 240 : 130;
      c.save();
      c.translate(s.at.x, s.at.y);
      c.rotate(s.angle);
      c.globalCompositeOperation = "lighter";
      c.globalAlpha = Math.min(1, s.life);
      c.fillStyle = s.strong ? "#ffc48a" : "#bff4ff";
      c.beginPath();
      c.moveTo(-reach, 0);
      c.quadraticCurveTo(0, -11 * s.life, reach, 0);
      c.quadraticCurveTo(0, 11 * s.life, -reach, 0);
      c.fill();
      c.restore();
      return true;
    });
    const display = getComputedStyle(canvas).getPropertyValue("--font-display") || "serif";
    numbers = numbers.filter((n) => {
      n.life -= dt * 0.8;
      if (n.life <= 0) return false;
      n.y -= dt * 62;
      c.globalAlpha = Math.min(1, n.life * 2);
      c.font = `${n.strong ? 58 : 36}px ${display}`;
      c.textAlign = "center";
      c.lineJoin = "round";
      c.lineWidth = 6;
      c.strokeStyle = "#050f12";
      c.strokeText(n.text, n.x, n.y);
      c.fillStyle = n.colour;
      c.fillText(n.text, n.x, n.y);
      return true;
    });
    c.globalAlpha = 1;
    if (flashing > 0.01) {
      c.fillStyle = `rgba(255, 236, 205, ${Math.min(1, flashing)})`;
      c.fillRect(-30, -30, width + 60, height + 60);
      flashing *= Math.exp(-dt * 8);
    }
  };

  const draw = (dt: number) => {
    if (!painter) return;
    const still = calm.matches;
    time += dt;
    pointer.sx += (pointer.x - pointer.sx) * 0.06;
    pointer.sy += (pointer.y - pointer.sy) * 0.06;
    place(still ? 1 : dt);

    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalAlpha = 1;
    o.globalCompositeOperation = "source-over";
    painter.paint(o, time, dt, gone, still);

    c.clearRect(0, 0, width, height);
    c.save();
    if (shaking > 0.2) {
      c.translate(random(-shaking, shaking), random(-shaking, shaking) * 0.6);
      shaking *= Math.exp(-dt * 7);
    }
    if (scene.underwater && !still) {
      // Thin horizontal strips, each a little out of line with the next.
      const strip = 5;
      for (let y = 0; y < view.h; y += strip) {
        const q = y / view.h;
        const shift = (Math.sin(time * 1.2 + q * 9) * 3 + Math.sin(time * 0.7 + q * 21) * 1.4) * (q > 0.78 ? 1.8 : 1);
        c.drawImage(sheet, 0, q * SCENE_H, SCENE_W, (strip / view.h) * SCENE_H + 1, view.x + shift, view.y + y, view.w, strip + 1.5);
      }
    } else {
      const breath = still ? 0 : Math.sin(time * 0.9) * 0.004 + 0.004;
      c.drawImage(sheet, view.x - (view.w * breath) / 2, view.y - (view.h * breath) / 2, view.w * (1 + breath), view.h * (1 + breath));
    }
    if (!still && Math.random() < dt * scene.rate) speck();
    drawEffects(dt);
    c.restore();
    volley?.step(dt);
  };

  // --- The volley ---
  // Friends' damage first, then every card one after the other. The more cards, the faster they
  // leave: 16 boosters take one second more than a single one.
  let volley: { step(dt: number): void } | undefined;
  const throwCards = (queue: Volley, images: (HTMLImageElement | null)[], onHp: (hp: number) => void) =>
    new Promise<void>((done) => {
      const own = queue.cards.length;
      const small = width < 600;
      const cardW = small ? 50 : 74;
      const cardH = cardW * 1.4;
      const fanned = Math.min(own, MAX_FANNED);
      const span = 0.9 + 0.32 * Math.log2(own / 5 + 1);
      const wait = (queue.friends ? FRIENDS_TIME : 0) + HAND_TIME;
      const spread = Math.min(width - cardW - 40, 860, (fanned - 1) * (small ? 30 : 56));
      const afterFriends = queue.from - queue.friends;
      let clock = 0;
      let hp = queue.from;
      let told = queue.from;
      let pending = 0; // damage not shown as a number yet: they are grouped, to stay readable
      let lastNumber = -1;
      let friendsToTell = queue.friends > 0;
      let flying: Flying[] = queue.cards.map((card, index) => ({
        index,
        damage: card.damage,
        art: index % Math.max(1, fanned),
        leaves: wait + (span * index) / Math.max(1, own - 1),
        slot: Math.min(index, fanned - 1),
        bow: random(-130, 130),
        spin: random(-2.5, 2.5),
        jx: random(-0.5, 0.5),
        jy: random(-0.5, 0.5),
      }));

      const setHp = (next: number, now = true) => {
        hp = Math.max(queue.to, next);
        breakTo(hp);
        if (now && Math.round(hp) !== told) onHp((told = Math.round(hp)));
      };
      // Cards aim at the next part to break, kept inside the visible area above the text.
      const target = (): Point => {
        const at = onScreen(painter!.centre(Math.min(gone, parts - 1)));
        return { x: clamp(at.x, width * 0.07, width * 0.93), y: clamp(at.y, height * 0.08, height * 0.52) };
      };
      // The place of a card in the hand, sliding up from below as the hand opens.
      const inHand = (card: Flying) => {
        const m = fanned > 1 ? card.slot / (fanned - 1) - 0.5 : 0;
        const q = easeOut(clamp((clock - (wait - HAND_TIME) - (card.slot * 0.35) / fanned) / 0.55, 0, 1));
        return { x: width / 2 + m * spread * q, y: height * 0.55 + m * m * 70 + (1 - q) * height * 0.6, turn: m * 0.5 * q };
      };
      const paintCard = (card: Flying, x: number, y: number, turn: number, scale: number) => {
        const strong = card.damage >= STRONG_BLOW;
        const img = images[card.art];
        f.save();
        f.translate(x, y);
        f.rotate(turn);
        f.scale(scale, scale);
        f.shadowColor = strong ? "#f08a3c" : "rgba(0, 0, 0, 0.8)";
        f.shadowBlur = strong ? 18 : 10;
        f.fillStyle = "#0a1b20";
        f.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
        f.shadowBlur = 0;
        if (img) {
          // The middle of the picture, cropped to the shape of a card.
          const iw = Math.min(img.naturalWidth, (img.naturalHeight * cardW) / cardH);
          const ih = Math.min(img.naturalHeight, (img.naturalWidth * cardH) / cardW);
          f.drawImage(img, (img.naturalWidth - iw) / 2, (img.naturalHeight - ih) / 2, iw, ih, -cardW / 2, -cardH / 2, cardW, cardH);
        }
        f.lineWidth = 2.5;
        f.strokeStyle = strong ? "#f08a3c" : "#c9a55c";
        f.strokeRect(-cardW / 2, -cardH / 2, cardW, cardH);
        f.restore();
      };
      const land = (card: Flying, at: Point) => {
        const last = card.index === own - 1;
        pending += card.damage;
        const show = last || clock - lastNumber >= (own > 10 ? 0.36 : 0);
        setHp(last ? queue.to : hp - card.damage, show);
        if (show) {
          numbers.push({ x: at.x, y: at.y - 14, text: `−${pending}`, life: 1, strong: pending >= STRONG_BLOW, colour: pending >= STRONG_BLOW ? "#ffb06b" : "#ece5d3" });
          pending = 0;
          lastNumber = clock;
        }
        slashes.push({ at, angle: random(-1, 1), life: 0.9, strong: card.damage >= STRONG_BLOW });
        burstAt(at, own > 10 ? 10 : 34);
        shaking = Math.max(shaking, card.damage >= 60 ? 18 : card.damage >= STRONG_BLOW ? 9 : 5);
        if (card.damage >= 60) flashing = Math.max(flashing, 0.35); // legendary and up
      };

      const finish = () => {
        volley = undefined;
        aim = null;
        f.clearRect(0, 0, width, height);
        setHp(queue.to);
        done();
      };

      volley = {
        step(dt) {
          clock += dt;
          f.clearRect(0, 0, width, height);
          if (queue.friends && clock < FRIENDS_TIME + 0.2) {
            const q = clamp((clock - 0.2) / (FRIENDS_TIME - 0.3), 0, 1);
            if (friendsToTell && q > 0) {
              friendsToTell = false;
              numbers.push({ x: width / 2, y: height * 0.36, text: `−${queue.friends.toLocaleString("fr-FR")}`, life: 1.3, strong: true, colour: "#5ad7e6" });
              shaking = 10;
            }
            setHp(queue.from - queue.friends * q);
          } else if (queue.friends && hp > afterFriends) setHp(afterFriends);

          aim = painter!.centre(Math.min(gone, parts - 1))[0] / SCENE_W;
          for (let i = flying.length - 1; i >= 0; i--) {
            const card = flying[i];
            if (clock >= card.leaves || (card.index >= fanned && i > 0)) continue;
            const at = inHand(card);
            const lift = clamp(1 - (card.leaves - clock) / 0.2, 0, 1);
            paintCard(card, at.x, at.y - lift * 18, at.turn, 1 + lift * 0.12);
          }
          flying = flying.filter((card) => {
            if (clock < card.leaves) return true;
            card.start ??= inHand(card);
            const q = Math.min(1, (clock - card.leaves) / FLIGHT_TIME);
            const to = target();
            const end = { x: to.x + card.jx * (small ? 50 : 90), y: to.y + card.jy * 70 };
            const e = q * q;
            paintCard(
              card,
              card.start.x + (end.x - card.start.x) * e + Math.sin(q * Math.PI) * card.bow * 0.5,
              card.start.y + (end.y - card.start.y) * e,
              card.start.turn + card.spin * q,
              1.12 - e * 0.68,
            );
            if (q < 1) return true;
            land(card, end);
            return false;
          });
          if (!flying.length && clock > (own ? wait : FRIENDS_TIME) + 0.2) finish();
        },
      };
    });

  // --- Life of the stage ---
  const resize = () => {
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    width = canvas.offsetWidth || 1;
    height = canvas.offsetHeight || 1;
    for (const [element, context] of [[canvas, c], [front, f]] as const) {
      element.width = width * scale;
      element.height = height * scale;
      context.setTransform(scale, 0, 0, scale, 0, 0);
    }
    if (calm.matches) draw(0);
  };
  let frame = 0;
  let last = 0;
  let visible = true;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    if (visible) draw(dt);
  };
  const start = () => {
    cancelAnimationFrame(frame);
    if (stopped) return;
    if (calm.matches) draw(0);
    else frame = requestAnimationFrame(loop);
  };
  const follow = (event: PointerEvent) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = 1 - ((event.clientX - box.left) / box.width) * 2;
    pointer.y = 1 - ((event.clientY - box.top) / box.height) * 2;
  };
  const sizes = new ResizeObserver(resize);
  // Nothing is drawn while the scene is scrolled out of view.
  const sight = new IntersectionObserver((entries) => void (visible = entries[entries.length - 1].isIntersecting));
  sizes.observe(canvas);
  sight.observe(canvas);
  canvas.parentElement?.addEventListener("pointermove", follow);
  calm.addEventListener("change", start);
  resize();

  // Without the illustration the page still works: the text and the health bar say everything.
  const ready = Promise.all([load(options.art), scene.stencil ? load(scene.stencil) : undefined]).then(
    ([art, stencil]) => {
      if (stopped) return;
      painter = scene.create(art, stencil);
      start();
      options.onReady();
    },
    () => {},
  );

  return {
    // Shows the scene as it was at some health, before a volley.
    rewind(hp: number) {
      gone = partsGone(hp, max, parts);
      if (calm.matches) draw(0);
    },
    // Throws the cards. Resolves when the last one has struck; never if the stage was stopped.
    async play(queue: Volley, onHp: (hp: number) => void) {
      const pictures = Promise.all(queue.cards.slice(0, MAX_FANNED).map((card) => load(card.image, card.backup).catch(() => null)));
      await Promise.all([ready, pause(700)]);
      const images = await Promise.race([pictures, pause(1500).then(() => [])]);
      if (stopped) return new Promise<void>(() => {});
      if (!painter || calm.matches || !visible) {
        breakTo(queue.to);
        draw(0);
        onHp(queue.to);
        return;
      }
      await throwCards(queue, images, onHp);
      await pause(700);
    },
    // The blasts that announce a victory.
    async finale() {
      if (!painter || calm.matches) return;
      for (let i = 0; i < 4; i++) {
        const big = i === 3;
        shaking = 16 + i * 6;
        flashing = big ? 1 : 0.3;
        burstAt({ x: width / 2 + (big ? 0 : (i - 1) * 180), y: height * 0.4 }, big ? 260 : 50);
        await pause(220);
      }
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      canvas.parentElement?.removeEventListener("pointermove", follow);
      calm.removeEventListener("change", start);
    },
  };
}
