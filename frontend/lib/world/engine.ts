import type { Pipeline, PipelineStage } from "../api";

/**
 * Drives everything that moves: Iris, the build sprites, the camera and the
 * particles. It runs outside React and writes straight to the elements marked
 * with `data-w`, so 60 updates a second never cause a render. React only hears
 * about slow changes (her face, a speech bubble) through `subscribe`.
 *
 * World units: the view is always 900 units tall and as wide as the window
 * needs. Each screen is a place in the same world and the camera flies between.
 */
export type Place = "home" | "review" | "repos" | "health";
export type Face = "open" | "happy" | "worried" | "sleep" | "dizzy";
export type Gear = "" | "glasses" | "hat";
type DemoKind = "pass" | "retry" | "infra" | "stuck";

export interface EngineState {
  face: Face;
  gear: Gear;
  bubble: string;
  sprite: "bad" | "fixed";
  /** The three sandbox gems: 0 hidden, 1 passed, 2 failed. */
  gems: [number, number, number];
  /** What the current demo is showing, or null when following the real pipeline. */
  demo: Pipeline | null;
  demoLog: string[] | null;
  /** The first beat of a run, while the broken sprite is still on the slide. */
  arriving: boolean;
}

interface Point { x: number; y: number }
interface Arm { bx: number; angle: number; side: number; phase: number; reach: number; tx: number; ty: number; pts: Point[] }
interface Job {
  id: string;
  phase: "slide" | "hop" | "goto" | "read" | "carry" | "test" | "rethink" | "deliver" | "leave" | "sendBack";
  t: number;
  attempt: number;
  demo?: DemoKind;
}
interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; span: number; size: number; color: string; rot: number;
  kind: "confetti" | "petal" | "dot" | "z";
}
interface Walker { x: number; y: number; t: number; dist: number; rot: number; squash: number; jump: number; vj: number; out: boolean }

const CAMERA: Record<Place, number> = { repos: -720, home: 720, review: 2160, health: 3600 };
const BOOK = { x: 440, y: 575 };
const BOWL = { x: 872, y: 540 };
const PARTY = ["#D85A30", "#FFD25E", "#B765DC", "#ffffff", "#3E63D8", "#7FF0C8"];
const DEMOS: DemoKind[] = ["pass", "retry", "infra", "stuck"];
const DEMO_ATTEMPTS = 4;
const STEP = 1 / 60;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const cubic = (t: number, a: number, b: number, c: number, d: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

export class WorldEngine {
  private state: EngineState = {
    face: "open", gear: "", bubble: "", sprite: "bad", gems: [0, 0, 0], demo: null, demoLog: null, arriving: false,
  };
  private listeners = new Set<() => void>();

  private root: HTMLElement | null = null;
  private els = new Map<string, Element>();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private time = 0;
  private dirty = false;
  private seen = true;
  private calm = false;
  private cleanup: (() => void)[] = [];

  private place: Place = "home";
  private cam = CAMERA.home;
  private width = 1440;
  private px = 1440;
  private scale = 1;
  private dpr = 1;
  private narrow = false;
  private size = 1.15;

  private iris = { x: 1040, y: 370, vx: 0, vy: 0, q: 0, qv: 0, spin: 0, loose: 0 };
  private flow = { x: 0, y: 0 };
  private arms: Arm[] = [[-41, 132], [-22, 110], [0, 90], [22, 70], [41, 48]].map(([bx, deg], i) => ({
    bx, angle: (deg * Math.PI) / 180, side: Math.sign(i - 2), phase: i * 1.35, reach: 0, tx: 0, ty: 0, pts: [],
  }));
  private walkers: Walker[] = [0, 1, 2].map((i) => ({
    x: -9000, y: 0, t: -1 - i * 3.2, dist: 0, rot: 0, squash: 0, jump: 0, vj: 0, out: false,
  }));
  private broken = { x: -9000, y: 0, rot: 0 };
  private holding = false;
  private gemY = [150, 150, 150];
  private paper = 190;
  private puck = { p: 0, to: 0 };
  private tufts: { el: Element; x: number; bend: number; moved: boolean }[] = [];
  private particles: Particle[] = [];
  private star: { x: number; y: number; vy: number; rot: number } | null = null;
  private fly = 0;

  private pointer = { x: 0, y: 0, on: false, still: 0 };
  private grab: { dx: number; dy: number; sx: number; sy: number; moved: boolean } | null = null;
  private pokes = 0;
  private lastPoke = -9;
  private wave = 0;
  private idle = 5;
  private blink = 3;
  private lean = 0;

  private job: Job | null = null;
  private pipeline: Pipeline = { stage: "idle" };
  private seenBuild: string | null = null;
  private demoCount = -1;
  private bubbleTimer = 0;
  private faceTimer = 0;
  private demoTimer = 0;

  // ── store ────────────────────────────────────────────────────────────────
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getState = () => this.state;
  private set(next: Partial<EngineState>) {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((fn) => fn());
  }

  // ── lifecycle ────────────────────────────────────────────────────────────
  mount(root: HTMLElement) {
    this.root = root;
    root.querySelectorAll("[data-w]").forEach((el) => this.els.set(el.getAttribute("data-w")!, el));
    this.tufts = [...root.querySelectorAll("[data-tuft]")].map((el) => ({
      el, x: Number(el.getAttribute("data-tuft")), bend: 0, moved: false,
    }));

    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn);
      this.cleanup.push(() => window.removeEventListener(type, fn));
    };
    on("pointermove", this.onMove);
    on("pointerup", this.onUp);
    on("pointercancel", this.onUp);

    const resize = new ResizeObserver(() => { this.measure(); if (this.calm) this.settle(); });
    resize.observe(root);
    const visible = new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; });
    visible.observe(root);
    this.cleanup.push(() => resize.disconnect(), () => visible.disconnect());

    this.measure();
    this.settle();
    if (!this.calm) this.start();
    return () => {
      cancelAnimationFrame(this.raf);
      [this.bubbleTimer, this.faceTimer, this.demoTimer].forEach((t) => window.clearTimeout(t));
      this.cleanup.forEach((fn) => fn());
      this.cleanup = [];
      this.els.clear();
      this.root = null;
    };
  }

  private start() {
    cancelAnimationFrame(this.raf);
    this.last = 0;
    this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    // Skip work nobody can see, and drop to ~30fps when the pointer is resting.
    if (!this.seen || (this.last && this.pointer.still > 5 && now - this.last < 30)) return;
    this.acc += this.last ? Math.min(0.066, (now - this.last) / 1000) : STEP;
    this.last = now;
    while (this.acc >= STEP) { this.step(STEP); this.acc -= STEP; }
    this.draw();
  };

  private measure() {
    if (!this.root?.clientHeight) return;
    const h = this.root.clientHeight;
    this.px = this.root.clientWidth;
    this.scale = h / 900;
    this.width = this.px / this.scale;
    this.narrow = this.px <= 820;
    this.size = this.narrow ? 0.8 : 1.15;
    this.els.get("svg")?.setAttribute("viewBox", `0 0 ${this.width} 900`);
    const canvas = this.els.get("fx") as HTMLCanvasElement | undefined;
    if (canvas) {
      this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = this.px * this.dpr;
      canvas.height = h * this.dpr;
    }
  }

  /** Puts everything where it ends up, with no motion. */
  private settle() {
    for (let i = 0; i < 90; i++) this.step(STEP, true);
    this.cam = this.cameraTarget();
    Object.assign(this.iris, this.rest(), { vx: 0, vy: 0 });
    this.stepArms(STEP);
    this.puck.p = this.puck.to;
    this.draw();
  }

  // ── what the app tells the world ─────────────────────────────────────────
  setCalm(calm: boolean) {
    if (calm === this.calm) return;
    this.calm = calm;
    if (!this.root) return;
    if (calm) {
      cancelAnimationFrame(this.raf);
      this.endJob();
      this.particles = [];
      this.star = null;
      this.settle();
    } else this.start();
  }

  goTo(place: Place) {
    if (place === this.place) return;
    this.place = place;
    this.star = null;
    this.lean = 0;
    this.iris.loose = 0;
    this.idle = 3;
    if (place !== "home" && this.state.gear) this.set({ gear: "" });
    if (this.calm) this.settle();
  }

  /** The real pipeline, as last reported by the API. A new running build interrupts a demo. */
  setPipeline(next: Pipeline) {
    const running = next.stage === "diagnosing" || next.stage === "testing";
    this.pipeline = next;
    if (!running || !next.buildId || next.buildId === this.seenBuild) return;
    this.seenBuild = next.buildId;
    if (this.calm) return;
    this.endJob();
    this.beginJob({ id: next.buildId, attempt: next.attempt ?? 1 });
  }

  /** Plays one pretend failure. Each press shows a different ending. */
  playDemo() {
    if (this.job) { this.say("One at a time per branch!"); return; }
    this.demoCount = (this.demoCount + 1) % DEMOS.length;
    const demo = DEMOS[this.demoCount];
    const n = 3 + Math.floor(Math.random() * 90);
    if (this.calm) {
      const stage: PipelineStage = demo === "infra" ? "infra" : demo === "stuck" ? "inconclusive" : "waiting";
      this.showDemo(stage, DEMO_ATTEMPTS);
      window.clearTimeout(this.demoTimer);
      this.demoTimer = window.setTimeout(() => this.set({ demo: null }), 6000);
      return;
    }
    this.set({
      demoLog: demo === "infra"
        ? ["$ npm install", "No space left", "on device", "exit code 1", ""]
        : ["$ npm test", "AssertionError", "actual: 2", `expected: ${n}`, "TOKEN=[hidden]"],
    });
    this.beginJob({ id: `demo-${this.demoCount}-${n}`, attempt: 1, demo });
    this.showDemo("diagnosing", 1);
  }

  setAccuracy(percent: number) {
    this.puck = { p: this.calm ? percent : 0, to: percent };
    if (this.calm) this.draw();
  }

  /** The approved fix flies from the card to the castle gate as a draft PR. */
  sendToGate() {
    if (this.calm || this.place !== "review") return;
    this.fly = 0.001;
  }

  leanToward(x: number) {
    this.lean = clamp(x, -400, 400);
    const face: Face = x > 60 ? "happy" : x < -60 ? "worried" : "open";
    if (face !== this.state.face) this.feel(face);
  }

  celebrate() {
    this.feel("happy", 1800);
    this.iris.vy = -520;
    this.iris.spin = 360;
    this.burst(this.iris.x, this.iris.y - 40, 46, PARTY, 420);
  }

  burstAt(x: number, y: number) {
    this.burst(x, y, 40, PARTY);
  }

  say(text: string, ms = 2400) {
    window.clearTimeout(this.bubbleTimer);
    this.set({ bubble: text });
    this.bubbleTimer = window.setTimeout(() => this.set({ bubble: "" }), ms);
  }

  feel(face: Face, ms?: number) {
    window.clearTimeout(this.faceTimer);
    if (this.state.face !== face) this.set({ face });
    if (ms) this.faceTimer = window.setTimeout(() => this.set({ face: "open" }), ms);
  }

  // ── pointer ──────────────────────────────────────────────────────────────
  private toWorld(e: { clientX: number; clientY: number }): Point {
    const b = this.root!.getBoundingClientRect();
    return { x: this.cam - this.width / 2 + (e.clientX - b.left) / this.scale, y: (e.clientY - b.top) / this.scale };
  }

  private onMove = (e: PointerEvent) => {
    if (!this.root) return;
    const p = this.toWorld(e);
    if (Math.hypot(p.x - this.pointer.x, p.y - this.pointer.y) > 1) this.pointer.still = 0;
    Object.assign(this.pointer, p, { on: true });
    const g = this.grab;
    if (g && !g.moved && Math.hypot(p.x - g.sx, p.y - g.sy) > 8) {
      g.moved = true;
      this.say("Wheee!", 1500);
      this.feel("happy");
    }
  };

  grabIris(e: { clientX: number; clientY: number }) {
    const p = this.toWorld(e);
    this.grab = { dx: this.iris.x - p.x, dy: this.iris.y - p.y, sx: p.x, sy: p.y, moved: false };
    Object.assign(this.pointer, p, { on: true, still: 0 });
  }

  private onUp = () => {
    const g = this.grab;
    if (!g) return;
    this.grab = null;
    if (!g.moved) return this.tickle();
    const I = this.iris;
    const speed = Math.hypot(I.vx, I.vy);
    if (speed < 500 || this.calm) return this.feel("open");
    I.loose = 1.5;
    I.vx *= 1.25;
    I.vy *= 1.25;
    if (speed > 1700) { this.feel("dizzy", 2200); this.say("Everything is spinning.", 2200); }
    else this.feel("happy", 1200);
  };

  tickle() {
    if (this.time - this.lastPoke > 2.5) this.pokes = 0;
    this.lastPoke = this.time;
    this.pokes++;
    this.pointer.still = 0;
    this.iris.qv += 8;
    if (this.pokes >= 6) {
      this.pokes = 0;
      this.iris.spin = 720;
      this.feel("dizzy", 2400);
      this.say("Okay, okay! Dizzy now.");
      return;
    }
    this.iris.vy -= 160;
    this.feel("happy", 1100);
    this.say(["Hehe!", "That tickles!", "Again!", "Stop it, haha", "I have builds to fix!"][this.pokes - 1], 1300);
    this.burst(this.iris.x, this.iris.y - 50, 7, ["#F9C2AE", "#fff", "#FFD25E"], 200);
  }

  /** A click on the scenery: bounce a sprite, or drop a star for Iris to catch. */
  pressSky(e: { clientX: number; clientY: number }) {
    if (this.calm) return;
    const p = this.toWorld(e);
    const hit = this.walkers.find((w) => Math.hypot(w.x - p.x, w.y - p.y) < 46 && !w.jump);
    if (hit) {
      hit.vj = -640;
      hit.jump = -1;
      this.burst(hit.x, hit.y, 6, ["#fff", "#FFD25E"], 160);
    } else if (p.y < 690) this.star = { ...p, vy: -60, rot: 0 };
    else this.burst(p.x, p.y, 8, ["#FFD25E", "#F9C2AE", "#fff"], 180);
  }

  // ── the repair story ─────────────────────────────────────────────────────
  private beginJob(j: Pick<Job, "id" | "attempt" | "demo">) {
    this.job = { ...j, phase: "slide", t: 0 };
    this.set({ sprite: "bad", gems: [0, 0, 0], gear: "", arriving: true, demoLog: j.demo ? this.state.demoLog : null });
    this.say("A build just failed.");
    this.feel("worried", 1800);
  }

  private endJob() {
    if (!this.job) return;
    this.job = null;
    this.broken.x = -9000;
    this.set({ gems: [0, 0, 0], gear: "", arriving: false });
    if (this.state.demo) {
      window.clearTimeout(this.demoTimer);
      this.demoTimer = window.setTimeout(() => { if (!this.job) this.set({ demo: null }); }, 5000);
    }
  }

  private showDemo(stage: PipelineStage, attempt: number) {
    this.set({
      demo: {
        stage, attempt, maxAttempts: DEMO_ATTEMPTS, repo: "Demo build",
        rootCause: stage === "infra" ? "Runner disk is full" : null,
      },
    });
  }

  /** The stage the story should be heading for: scripted in a demo, otherwise the API's. */
  private targetStage(j: Job): PipelineStage {
    if (!j.demo) return this.pipeline.buildId === j.id ? this.pipeline.stage : "decided";
    const fails = j.demo === "stuck" || (j.demo === "retry" && j.attempt === 1);
    if (j.phase === "test") {
      if (j.t < this.gemStep(j) * 3) return "testing";
      return !fails ? "waiting" : j.attempt >= DEMO_ATTEMPTS ? "inconclusive" : "diagnosing";
    }
    if (j.phase === "rethink") return j.t > (j.attempt > 2 ? 0.7 : 1.5) ? "testing" : "diagnosing";
    return j.t > 3.1 ? (j.demo === "infra" ? "infra" : "testing") : "diagnosing";
  }

  private gemStep = (j: Job) => (j.attempt > 1 ? 0.62 : 0.95);

  private story(dt: number) {
    const j = this.job;
    if (!j || this.place !== "home") return;
    const b = this.broken;
    j.t += dt;
    const enter = (phase: Job["phase"]) => { j.phase = phase; j.t = 0; };
    const rest = this.rest();
    const near = !this.grab && Math.hypot(this.iris.x - rest.x, this.iris.y - rest.y) < 46;
    const stage = this.targetStage(j);

    const startTest = () => {
      enter("test");
      this.set({ gear: "hat", gems: [0, 0, 0] });
      if (j.demo) this.showDemo("testing", j.attempt);
    };

    switch (j.phase) {
      case "slide": {
        const t = Math.min(1, j.t / 1.3);
        Object.assign(b, { x: cubic(t, 100, 190, 200, 344), y: cubic(t, 500, 522, 726, 736), rot: t * 360 });
        if (t === 1) enter("hop");
        break;
      }
      case "hop":
        b.x = 344 + Math.min(1, j.t / 0.9) * 96;
        b.y = 738 - Math.abs(Math.sin((j.t / 0.45) * Math.PI)) * 34;
        b.rot = 0;
        if (j.t > 0.9) { b.y = 738; enter("goto"); }
        break;
      case "goto":
        b.rot = Math.sin(this.time * 9) * 5;
        if (near) { enter("read"); this.set({ gear: "glasses", arriving: false }); this.say("Let me read what happened."); }
        break;
      case "read":
        b.rot = Math.sin(this.time * 9) * 3;
        if (j.t < 3 || stage === "diagnosing") break;
        this.set({ gear: "" });
        if (stage === "infra" || stage === "no_fix" || stage === "error") {
          enter("sendBack");
          if (j.demo) this.showDemo(stage, 1);
          this.say(stage === "infra" ? "Not a code bug. I won’t guess." : stage === "error" ? "Something went wrong on my side." : "I can’t suggest a safe fix.", 3200);
        } else {
          enter("carry");
          this.say("Found it. Now to prove it.", 1900);
        }
        break;
      case "sendBack":
        b.x -= 210 * dt;
        b.y = 738 - Math.abs(Math.sin(j.t * 6)) * 24;
        if (j.t > 3.4) this.endJob();
        break;
      case "carry":
        this.carry();
        if (near && j.t > 1.1) {
          this.burst(872, 720, 22, ["#FFD98A", "#FFCB66"], 220);
          this.say("Trying the fix for real.");
          startTest();
        }
        break;
      case "test":
        this.shakeInBowl();
        this.stepTest(j, stage, enter);
        break;
      case "rethink":
        b.rot = Math.sin(this.time * 9) * 4;
        if (stage === "testing" || (j.t > 1 && stage !== "diagnosing")) startTest();
        break;
      case "leave":
        b.x += 190 * dt;
        b.y = 776 - Math.abs(Math.sin(j.t * 5)) * 22;
        b.rot = 0;
        if (b.x > 1640) this.endJob();
        break;
      case "deliver":
        this.carry();
        if (near && j.t > 0.8) {
          this.burst(1180, 720, 10, ["#7FF0C8", "#fff"], 150);
          this.say(j.demo ? "That’s when I’d ask you." : "Tested. Your call now.", 3000);
          this.feel("happy", 1500);
          this.endJob();
        }
        break;
    }
  }

  private stepTest(j: Job, stage: PipelineStage, enter: (p: Job["phase"]) => void) {
    const step = this.gemStep(j);
    // A quick retry can finish between two polls: a higher attempt means the last one failed.
    const retried = !j.demo && this.pipeline.buildId === j.id && (this.pipeline.attempt ?? 1) > j.attempt;
    const passed = !retried && (stage === "waiting" || stage === "decided");
    const known = retried || stage !== "testing";
    const gems: EngineState["gems"] = [
      j.t > step ? 1 : 0,
      j.t > step * 2 ? 1 : 0,
      known && j.t > step * 3 ? (passed ? 1 : 2) : 0,
    ];
    if (gems.some((g, i) => g !== this.state.gems[i])) this.set({ gems });
    if (!known || j.t < step * 3 + 0.8) return;

    if (passed) {
      enter("deliver");
      this.set({ sprite: "fixed", gear: "" });
      if (j.demo) this.showDemo("waiting", j.attempt);
      this.burst(872, 690, 34, PARTY);
      this.feel("happy", 1800);
      this.say("It passes!", 1700);
    } else if (!retried && stage !== "diagnosing") {
      enter("leave");
      this.set({ gear: "", gems: [0, 0, 0] });
      if (j.demo) this.showDemo("inconclusive", j.attempt);
      this.feel("worried", 2600);
      this.say("I couldn’t prove a fix. This one needs you.", 3400);
    } else {
      j.attempt = j.demo ? j.attempt + 1 : Math.max(j.attempt + 1, this.pipeline.attempt ?? 1);
      enter("rethink");
      this.set({ gear: "glasses" });
      if (j.demo) this.showDemo("diagnosing", j.attempt);
      this.feel("worried", 1200);
      if (j.attempt === 2) this.say("Didn’t hold. Thinking again.", 1500);
    }
  }

  private carry() {
    const b = this.broken;
    b.x += (this.iris.x - b.x) * 0.19;
    b.y += (this.iris.y + 148 - b.y) * 0.19;
    b.rot = clamp(-this.iris.vx * 0.06, -28, 28);
    this.holding = true;
  }

  private shakeInBowl() {
    const b = this.broken;
    b.x += (872 - b.x) * 0.2;
    b.y += (728 + Math.sin(this.time * 22) * 3 - b.y) * 0.25;
    b.rot = Math.sin(this.time * 17) * 7;
    if (Math.random() < 0.22) this.burst(840 + Math.random() * 70, 735, 1, ["#FFD98A"], 130);
  }

  // ── motion ───────────────────────────────────────────────────────────────
  private busy() {
    return !!this.job && this.place === "home" && this.job.phase !== "slide" && this.job.phase !== "hop";
  }

  /** Where Iris wants to be, before drifting and leaning toward the pointer. */
  private rest(): Point {
    if (this.place !== "home") {
      if (this.narrow) return { x: CAMERA[this.place], y: 205 / this.scale };
      return { review: { x: 2590, y: 430 }, repos: { x: -170, y: 330 }, health: { x: 4130, y: 430 } }[this.place];
    }
    switch (this.job?.phase) {
      case "goto": case "read": case "sendBack": return BOOK;
      case "carry": return BOWL;
      case "test": case "rethink": case "leave": return this.narrow ? { x: 1000, y: 510 } : { x: 1125, y: 490 };
      case "deliver": return { x: 1180, y: 540 };
      default: return this.narrow ? { x: 1100, y: 560 } : { x: 1060, y: 380 };
    }
  }

  private cameraTarget() {
    if (this.place !== "home" || !this.narrow) return CAMERA[this.place];
    const phase = this.job?.phase;
    const x = phase === "test" || phase === "rethink" ? 905 : phase === "goto" || phase === "read" ? 525 : this.rest().x;
    return clamp(x, this.width / 2 - 10, 1450 - this.width / 2);
  }

  private step(dt: number, quiet = false) {
    this.time += dt;
    this.holding = false;
    this.pointer.still += dt;
    if (!quiet) this.story(dt);
    this.cam += (this.cameraTarget() - this.cam) * (1 - Math.exp(-dt * 4.2));
    this.walkers.forEach((w, i) => this.stepWalker(w, i, dt, quiet));
    this.stepIris(dt);
    if (!quiet) { this.stepIdle(dt); this.stepAir(); }
    this.stepStar(dt);
    if (this.fly) {
      this.fly += dt / 1.7;
      if (this.fly >= 1) {
        this.fly = 0;
        this.burst(this.cam - this.width / 2 + 1036, 250, 40, ["#FFE079", "#7FF0C8", "#fff", "#FF9CC8"]);
        this.feel("happy", 1500);
      }
    }
    this.stepArms(dt);

    const reading = this.place === "home" && this.job?.phase === "read";
    this.paper += ((reading ? clamp(190 - this.job!.t * 130, 0, 190) : 190) - this.paper) * 0.16;
    this.gemY = this.gemY.map((y, i) => y + ((this.state.gems[i] ? 0 : 150) - y) * 0.17);
    this.puck.p += (this.puck.to - this.puck.p) * (1 - Math.exp(-dt * 5));
    for (const g of this.tufts) {
      const d = this.pointer.on ? g.x - this.pointer.x : 999;
      const push = Math.abs(d) < 120 && this.pointer.y > 690 ? Math.sign(d) * (120 - Math.abs(d)) * 0.45 : 0;
      g.bend += (push - g.bend) * 0.16;
    }
    for (const p of this.particles) {
      p.life -= dt / p.span;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "confetti") { p.vy += 620 * dt; p.rot += dt * 6; }
    }
    this.particles = this.particles.filter((p) => p.life > 0).slice(-220);
    this.blink -= dt;
    if (this.blink < -0.14) this.blink = 1.6 + Math.random() * 3.4;
  }

  /** A passing build: down the slide, then hopping along the path and out through the portal. */
  private stepWalker(w: Walker, i: number, dt: number, quiet: boolean) {
    if (quiet) { w.x = 250 + i * 400; w.y = 776; return; }
    w.t += dt;
    if (w.t < 0) return;
    if (!w.out) { w.out = true; w.dist = 0; }
    if (w.t < 1.2) {
      const t = w.t / 1.2;
      w.x = cubic(t, 100, 190, 200, 344);
      w.y = cubic(t, 503, 526, 729, 740);
      w.rot = t * 360;
    } else {
      w.dist += dt * 128;
      w.x = 344 + w.dist;
      const h = (w.dist / 74) % 1;
      w.y = 776 - Math.sin(h * Math.PI) * 26 - (1 - Math.min(1, w.dist / 90)) * 30 + w.jump;
      w.squash = h < 0.12 || h > 0.9 ? 0.1 : -0.04;
      w.rot = Math.sin(h * Math.PI * 2) * 5;
      if (w.x > 1640) Object.assign(w, { t: -1.5 - Math.random() * 3, out: false, x: -9000 });
    }
    if (w.vj || w.jump) {
      w.vj += 1500 * dt;
      w.jump += w.vj * dt;
      if (w.jump >= 0) { w.jump = 0; w.vj = 0; }
    }
  }

  private stepIris(dt: number) {
    const I = this.iris;
    const p = this.pointer;
    const rest = this.rest();
    const busy = this.busy();
    let k = 26;
    let c = 7.2;
    let tx = rest.x + Math.sin(this.time * 0.9) * 14 + this.lean * 0.1;
    let ty = rest.y + Math.sin(this.time * 1.9) * 11;
    if (this.star && !busy) { tx = this.star.x; ty = this.star.y; k = 70; c = 11; }
    else if (!busy && p.on && p.still < 4) {
      tx += clamp((p.x - rest.x) * 0.16, -90, 90);
      ty += clamp((p.y - rest.y) * 0.14, -50, 60);
    }
    if (this.grab) { tx = p.x + this.grab.dx; ty = p.y + this.grab.dy; k = 210; c = 19; }
    if (I.loose > 0) { I.loose -= dt; k = 7; c = 1.8; }
    const vy = I.vy;
    I.vx += ((tx - I.x) * k - I.vx * c) * dt;
    I.vy += ((ty - I.y) * k - I.vy * c) * dt;
    I.x += I.vx * dt;
    I.y += I.vy * dt;
    if (I.loose > 0) this.bounceOffEdges();
    I.qv = clamp(I.qv + (-I.q * 170 - I.qv * 9 - (I.vy - vy) * 0.02) * dt, -9, 9);
    I.q += I.qv * dt;
    I.spin *= Math.exp(-dt * 3.4);
  }

  private bounceOffEdges() {
    const I = this.iris;
    const left = this.cam - this.width / 2 + 60;
    const right = this.cam + this.width / 2 - 60;
    if ((I.x < left && I.vx < 0) || (I.x > right && I.vx > 0)) { I.vx *= -0.8; I.qv += 6; }
    if (I.y < 70 && I.vy < 0) { I.vy *= -0.8; I.qv -= 6; }
    if (I.y > 720 && I.vy > 0) { I.vy *= -0.8; I.qv += 6; this.burst(I.x, 790, 8, ["#E2CBFF"], 140); }
  }

  private stepIdle(dt: number) {
    const I = this.iris;
    const free = !this.busy() && !this.grab && !this.star;
    this.wave -= dt;
    this.idle -= dt;
    if (this.idle < 0 && free) {
      this.idle = 5 + Math.random() * 4;
      const roll = Math.random();
      if (this.pointer.still > 20 && this.place !== "review") this.feel("sleep");
      else if (roll < 0.36) I.spin = 360;
      else if (roll < 0.72) {
        this.wave = 1.8;
        if (Math.random() < 0.5) this.say({
          home: "Nothing merges without you.",
          review: "You make the call.",
          repos: "A lit door means draft PRs are allowed.",
          health: "I check my own answers, too.",
        }[this.place]);
      } else { I.vy = -420; this.feel("happy", 900); }
    }
    if (this.state.face !== "sleep") return;
    if (this.pointer.still < 1 || !free) this.feel("open");
    else if (Math.random() < 0.02) {
      this.particles.push({ x: I.x + 60, y: I.y - 60, vx: 24, vy: -46, life: 1, span: 2.4, size: 26, color: "#fff", rot: 0, kind: "z" });
    }
  }

  /** Drifting petals and fireflies. */
  private stepAir() {
    if (Math.random() < 0.05) this.particles.push({
      x: this.cam + (Math.random() * 0.75 - 0.05) * this.width, y: -10, vx: -34 - Math.random() * 30, vy: 34 + Math.random() * 24,
      life: 1, span: 9, size: 8, color: pick(["#FFA9D0", "#FFD9EA"]), rot: Math.random() * 6, kind: "petal",
    });
    if (Math.random() < 0.08) this.particles.push({
      x: this.cam + (Math.random() - 0.5) * this.width, y: 560 + Math.random() * 220, vx: (Math.random() - 0.5) * 50, vy: -12,
      life: 1, span: 3, size: 6, color: pick(["#FFE88A", "#9BF5E0", "#FFB3DC"]), rot: 0, kind: "dot",
    });
  }

  private stepStar(dt: number) {
    const s = this.star;
    if (!s) return;
    s.vy = Math.min(s.vy + 260 * dt, 190);
    s.y += s.vy * dt;
    s.rot += dt * 3;
    if (Math.hypot(this.iris.x - s.x, this.iris.y - s.y) < 70) {
      this.star = null;
      this.iris.qv += 7;
      this.burst(s.x, s.y, 12, ["#FFE079", "#fff"], 180);
      this.feel("happy", 1200);
      this.say(pick(["Nom.", "Starry!", "More?"]), 1300);
    } else if (s.y > 800) this.star = null;
  }

  private burst(x: number, y: number, n: number, colors: string[], power = 260) {
    if (this.calm) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = power * (0.4 + Math.random());
      this.particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 160, life: 1, span: 0.7 + Math.random() * 0.7,
        size: 5 + Math.random() * 7, color: colors[i % colors.length], rot: a, kind: "confetti",
      });
    }
  }

  /** Short arms: a wave runs from the body to a tip that keeps curling and uncurling. */
  private stepArms(dt: number) {
    const N = 10;
    const I = this.iris;
    const t = this.time;
    const { face } = this.state;
    const happy = face === "happy";
    const asleep = face === "sleep";
    const body = ((I.vx * 0.035 + I.spin) * Math.PI) / 180;
    const cos = Math.cos(body);
    const sin = Math.sin(body);
    const f = 1 - Math.exp(-dt * 7);
    this.flow.x += (I.vx - this.flow.x) * f;
    this.flow.y += (I.vy - this.flow.y) * f;
    const drag = Math.min(1, Math.hypot(this.flow.x, this.flow.y) / 700);
    const behind = Math.atan2(-this.flow.y, -this.flow.x);
    const rate = happy ? 7 : asleep ? 1 : 2.3;
    const amp = happy ? 0.2 : asleep ? 0.05 : 0.13;
    const seg = 10.8 * this.size;

    this.arms.forEach((arm, i) => {
      const bx = arm.bx * this.size;
      const by = 38 * this.size;
      const base = { x: I.x + bx * cos - by * sin, y: I.y + bx * sin + by * cos };
      const tight = asleep ? 0.75 : 0.5 + Math.sin(t * 0.8 + arm.phase) * 0.28 + (happy ? 0.25 : 0);
      const curl = (arm.side || Math.sin(t * 0.7) * 0.8) * -tight * (1 - drag * 0.7);
      const away = Math.atan2(Math.sin(behind - arm.angle - body), Math.cos(behind - arm.angle - body));
      let a = arm.angle + body + Math.sin(t * rate * 0.5 + arm.phase) * 0.12;
      const pts: Point[] = [base];
      for (let n = 1; n <= N; n++) {
        const u = n / N;
        a += Math.sin(t * rate - u * 5 + arm.phase) * amp * (0.3 + u) + curl * u * u * 1.15 + away * drag * 0.13;
        pts.push({ x: pts[n - 1].x + Math.cos(a) * seg, y: pts[n - 1].y + Math.sin(a) * seg });
      }

      const goal = this.holding && i > 0 && i < 4
        ? { x: this.broken.x + (i - 2) * 25, y: this.broken.y - 20 }
        : this.wave > 0 && i === 4
          ? { x: I.x + (112 + Math.sin(t * 12) * 26) * this.size, y: I.y - 62 * this.size }
          : null;
      arm.reach += ((goal ? 1 : 0) - arm.reach) * (1 - Math.exp(-dt * 8));
      if (goal) { arm.tx = goal.x; arm.ty = goal.y; }
      arm.pts = arm.reach > 0.01 ? reachFor(pts, base, arm, seg) : pts;
    });
  }

  // ── drawing ──────────────────────────────────────────────────────────────
  private move(name: string, transform: string) {
    this.els.get(name)?.setAttribute("transform", transform);
  }

  private draw() {
    if (!this.root) return;
    const I = this.iris;
    const s = this.size;
    const left = this.cam - this.width / 2;
    const at = (x: number, y: number) => `translate(${x.toFixed(1)} ${y.toFixed(1)})`;

    this.move("world", at(-left, 0));
    this.move("isles", at(-left * 0.6, 0));
    this.move("far", at(-left * 0.3, 0));
    this.move("halo", at(I.x, I.y));
    const q = clamp(I.q, -0.3, 0.3);
    const tilt = clamp(I.vx * 0.035, -34, 34) + I.spin;
    this.move("body", `${at(I.x, I.y)} rotate(${tilt.toFixed(1)}) scale(${(s * (1 + q)).toFixed(3)} ${(s * (1 - q)).toFixed(3)})`);

    const look = this.lookAt();
    let lx = 0;
    let ly = 0;
    if (look) {
      const d = Math.hypot(look.x - I.x, look.y - I.y) || 1;
      const m = Math.min(1, d / 160);
      lx = ((look.x - I.x) / d) * 12 * m;
      ly = ((look.y - I.y) / d) * 9 * m;
    }
    this.move("look", at(lx, ly));
    this.move("eyes", this.blink < 0 ? "translate(0 -7) scale(1 .12)" : "translate(0 0)");
    this.arms.forEach((arm, i) => this.drawArm(arm, i));

    const b = this.broken;
    this.move("broken", `${at(b.x, b.y)} rotate(${b.rot.toFixed(1)})`);
    this.walkers.forEach((w, i) =>
      this.move(`walker${i}`, `${at(w.x, w.y)} rotate(${w.rot.toFixed(1)}) scale(${1 + w.squash} ${1 - w.squash})`));
    this.move("paper", at(0, this.paper));
    this.gemY.forEach((y, i) => this.move(`gem${i}`, at(0, y)));
    this.els.get("puck")?.setAttribute("y", (708 - this.puck.p * 4.08).toFixed(1));
    for (const g of this.tufts) {
      const bent = Math.abs(g.bend) > 0.05;
      if (bent || g.moved) g.el.setAttribute("transform", `rotate(${g.bend.toFixed(1)})`);
      g.moved = bent;
    }
    if (this.fly) {
      const u = this.fly;
      const x = left + 380 + 656 * u;
      const y = 560 - 325 * u - Math.sin(u * Math.PI) * 190;
      this.move("fly", `${at(x, y)} rotate(${(u * 360).toFixed(0)}) scale(${(1.5 - u * 0.7).toFixed(2)})`);
    } else this.move("fly", "translate(-9000 0)");

    this.drawOverlays(left);
    this.drawParticles(left);
  }

  private lookAt(): Point | null {
    if (this.star) return this.star;
    if (this.job && this.place === "home" && this.job.phase !== "slide") {
      return this.job.phase === "read" ? { x: 610, y: 560 } : this.broken;
    }
    return this.pointer.on ? this.pointer : null;
  }

  /** A tapered outline around the arm's centre line, plus a dotted line of suckers. */
  private drawArm(arm: Arm, i: number) {
    const p = arm.pts;
    if (!p.length) return;
    const s = this.size;
    const l: Point[] = [];
    const r: Point[] = [];
    const mid: Point[] = [];
    p.forEach((pt, j) => {
      const a = p[Math.max(0, j - 1)];
      const b = p[Math.min(p.length - 1, j + 1)];
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / d;
      const ny = (b.x - a.x) / d;
      const w = (10 * Math.pow(1 - j / (p.length - 1), 0.75) + 5.8) * s;
      const v = -(arm.side || 1) * w * 0.38;
      l.push({ x: pt.x + nx * w, y: pt.y + ny * w });
      r.push({ x: pt.x - nx * w, y: pt.y - ny * w });
      mid.push({ x: pt.x + nx * v, y: pt.y + ny * v });
    });
    r.reverse();
    const tip = (5.9 * s).toFixed(1);
    this.els.get(`arm${i}`)?.setAttribute("d", `M${xy(l[0])}${curve(l)}A${tip} ${tip} 0 0 0 ${xy(r[0])}${curve(r)}Z`);
    const dots = mid.slice(3, 10);
    this.els.get(`dots${i}`)?.setAttribute("d", `M${xy(dots[0])}${curve(dots)}`);
  }

  private drawOverlays(left: number) {
    const I = this.iris;
    const x = (I.x - left) * this.scale;
    const y = I.y * this.scale;
    const grip = this.els.get("grip") as HTMLElement | undefined;
    if (grip) grip.style.transform = `translate(${(x - 75).toFixed(1)}px, ${(y - 75).toFixed(1)}px)`;

    const bubble = this.els.get("bubble") as HTMLElement | undefined;
    if (!bubble || !this.state.bubble) return;
    const w = bubble.offsetWidth;
    const h = bubble.offsetHeight;
    const r = 84 * this.size * this.scale;
    let bx = x - w / 2;
    let by = y - r - h;
    // Low down there are signs above her, so the bubble goes beside her instead.
    if (I.y > 470 && !this.narrow) {
      const toLeft = I.x > this.cam + 200 || this.job?.phase === "goto" || this.job?.phase === "read";
      bx = toLeft ? x - r - w - 6 : x + r + 6;
      by = y - h / 2 - 34;
    }
    bubble.style.transform = `translate(${clamp(bx, 10, this.px - w - 10).toFixed(1)}px, ${Math.max(80, by).toFixed(1)}px)`;
  }

  private drawParticles(left: number) {
    const canvas = this.els.get("fx") as HTMLCanvasElement | undefined;
    const c = canvas?.getContext("2d");
    if (!canvas || !c) return;
    const any = this.particles.length > 0 || !!this.star;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (any || this.dirty) c.clearRect(0, 0, canvas.width, canvas.height);
    this.dirty = any;
    const z = this.scale * this.dpr;
    c.setTransform(z, 0, 0, z, -left * z, 0);

    for (const p of this.particles) {
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.globalAlpha = Math.min(1, p.life * 2);
      c.fillStyle = p.color;
      if (p.kind === "z") { c.font = `700 ${p.size}px sans-serif`; c.fillText("z", 0, 0); }
      else if (p.kind === "confetti") c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      else {
        if (p.kind === "petal") c.rotate(Math.sin(p.life * 14) * 0.9);
        c.beginPath();
        c.ellipse(0, 0, p.kind === "petal" ? 8 : p.size / 2, p.kind === "petal" ? 4.2 : p.size / 2, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }
    if (this.star) {
      c.save();
      c.translate(this.star.x, this.star.y);
      c.rotate(this.star.rot);
      c.fillStyle = "rgba(255,231,154,.3)";
      c.beginPath();
      c.arc(0, 0, 34, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = "#FFE079";
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const r = i % 2 ? 10 : 23;
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
      c.restore();
    }
  }
}

const xy = (p: Point) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;

function curve(p: Point[]) {
  let d = "";
  for (let j = 1; j < p.length - 1; j++) {
    d += `Q${xy(p[j])} ${xy({ x: (p[j].x + p[j + 1].x) / 2, y: (p[j].y + p[j + 1].y) / 2 })}`;
  }
  return `${d}L${xy(p[p.length - 1])}`;
}

/** Bends the arm toward its goal (FABRIK), leaving the last joints free to curl around it. */
function reachFor(pts: Point[], base: Point, arm: Arm, seg: number): Point[] {
  const N = pts.length - 1;
  const K = N - 2;
  const q = pts.map((p) => ({ ...p }));
  const goal = { x: q[K].x + (arm.tx - q[K].x) * arm.reach, y: q[K].y + (arm.ty - q[K].y) * arm.reach };
  const len = Math.max(seg, (Math.hypot(goal.x - base.x, goal.y - base.y) / K) * 1.05);
  const pull = (from: Point, to: Point): Point => {
    const d = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: from.x + ((to.x - from.x) / d) * len, y: from.y + ((to.y - from.y) / d) * len };
  };
  for (let round = 0; round < 6; round++) {
    q[K] = goal;
    for (let n = K - 1; n >= 0; n--) q[n] = pull(q[n + 1], q[n]);
    q[0] = base;
    for (let n = 1; n <= K; n++) q[n] = pull(q[n - 1], q[n]);
  }
  let a = Math.atan2(q[K].y - q[K - 1].y, q[K].x - q[K - 1].x);
  for (let n = K + 1; n <= N; n++) {
    a += (arm.side || 1) * -0.8;
    q[n] = { x: q[n - 1].x + Math.cos(a) * seg, y: q[n - 1].y + Math.sin(a) * seg };
  }
  return q;
}
