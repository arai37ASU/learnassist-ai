import { useEffect, useState } from "react";
import { getPrefs } from "../prefs";
import { play } from "../sound";
import { cx } from "./ui";

const C = {
  outline: "#071225", brass: "#f2b84b", brassLight: "#ffe08a", brassDark: "#a8681f", bolt: "#fff2c4",
  sky: "#8fd3f5", skyLow: "#bfe6f8", sea: "#1d6fb0", seaDeep: "#134a80", foam: "#e8f8ff",
  pip: "#3d7bff", pipLight: "#9cc2ff", eye: "#ffffff", pupil: "#071225", cheek: "#ff7fa0",
  snorkel: "#ff8a2e", snorkelDark: "#c95a12", bubble: "#e8f8ff",
};

const SIZE = 24;
const CENTER = 11.5;
const WATER_Y = 14;

// Pip's head peeking above the waterline, as [x, y, color] pixels.
function pipPixels(blink: boolean): [number, number, string][] {
  const px: [number, number, string][] = [];
  const head = [
    "...oooo...",
    ".oobbbboo.",
    "obllbbbbbo",
    "obwkbbwkbo",
    "obwwbbwwbo",
    "obcbbbbcbo",
    "obbbbbbbbo",
    "obbbbbbbbo",
  ];
  const colors: Record<string, string> = { o: C.outline, b: C.pip, l: C.pipLight, w: C.eye, k: C.pupil, c: C.cheek };
  head.forEach((row, dy) => [...row].forEach((k, dx) => {
    if (k === ".") return;
    let color = colors[k];
    if (blink && (k === "w" || k === "k")) color = dy === 3 ? C.pupil : C.pip;
    px.push([6 + dx, 6 + dy, color]);
  }));
  // Tuft on top of the head.
  px.push([11, 5, "#ffd25e"], [12, 4, "#ff9a2e"], [12, 5, "#ffd25e"]);
  // Snorkel: a tube up the right side with a mouthpiece into the head.
  for (let y = 5; y <= 11; y++) px.push([16, y, C.snorkel]);
  px.push([17, 5, C.snorkelDark], [16, 5, C.snorkelDark], [15, 11, C.snorkel]);
  return px;
}

function insideCircle(x: number, y: number, r: number) {
  return Math.hypot(x - CENTER, y - CENTER) <= r;
}

// A brass porthole with sky and sea inside and Pip snorkelling at the waterline.
export function PortholeEmblem({ size = 40, phase = 0, blink = false, bubbles = false, className }: {
  size?: number; phase?: number; blink?: boolean; bubbles?: boolean; className?: string;
}) {
  const rects: [number, number, string][] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - CENTER, y - CENTER);
      if (d > 12.2) continue;
      if (d > 11.4) { rects.push([x, y, C.outline]); continue; }
      if (d > 9.2) {
        const light = x + y < 18;
        const dark = x + y > 28;
        rects.push([x, y, light ? C.brassLight : dark ? C.brassDark : C.brass]);
        continue;
      }
      if (d > 8.6) { rects.push([x, y, C.outline]); continue; }
      if (y < WATER_Y) rects.push([x, y, y < 8 ? C.sky : C.skyLow]);
      else rects.push([x, y, y > 18 ? C.seaDeep : C.sea]);
    }
  }
  // Bolts around the ring.
  for (const [x, y] of [[11, 1], [12, 22], [1, 11], [22, 12], [4, 4], [19, 19], [19, 4], [4, 19]]) rects.push([x, y, C.bolt]);
  // Pip, then the moving waterline over the lower part of the head.
  rects.push(...pipPixels(blink).filter(([x, y]) => insideCircle(x, y, 8.5)));
  for (let x = 0; x < SIZE; x++) {
    if (!insideCircle(x, WATER_Y, 8.5)) continue;
    const crest = (x + phase) % 4 < 2;
    rects.push([x, WATER_Y, crest ? C.foam : C.sea]);
    if (crest && insideCircle(x, WATER_Y - 1, 8.5) && (x + phase) % 8 === 0) rects.push([x, WATER_Y - 1, C.foam]);
  }
  // Pip's body under the water, tinted by the sea.
  for (let x = 7; x <= 14; x++) rects.push([x, WATER_Y + 1, C.seaDeep]);

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={size} height={size} shapeRendering="crispEdges" className={className} aria-hidden>
      {rects.map(([x, y, fill], i) => <rect key={i} x={x} y={y} width="1" height="1" fill={fill} />)}
      {bubbles && (
        <g>
          {[[18, 7, 0], [17, 9, 0.3], [18, 11, 0.6]].map(([x, y, delay]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={C.bubble} className="logo-bubble" style={{ animationDelay: `${delay}s` }} />
          ))}
        </g>
      )}
    </svg>
  );
}

function motionAllowed() {
  return !getPrefs().calm && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// The animated emblem: the sea sloshes slowly, faster while hovered, and Pip blinks.
function useEmblemMotion(active: boolean) {
  const [phase, setPhase] = useState(0);
  const [blink, setBlink] = useState(false);
  useEffect(() => {
    if (!motionAllowed()) return;
    const wave = window.setInterval(() => setPhase((p) => (p + 1) % 8), active ? 140 : 420);
    return () => window.clearInterval(wave);
  }, [active]);
  useEffect(() => {
    if (!motionAllowed()) return;
    const id = window.setInterval(() => { setBlink(true); window.setTimeout(() => setBlink(false), 150); }, 3600);
    return () => window.clearInterval(id);
  }, []);
  return { phase, blink };
}

function Letters({ text, className, start = 0 }: { text: string; className?: string; start?: number }) {
  return (
    <>
      {[...text].map((ch, i) => (
        <span key={i} className={cx("logo-letter inline-block", className)} style={{ ["--i" as string]: start + i }}>{ch}</span>
      ))}
    </>
  );
}

// Compact logo for the top bar: porthole emblem plus a two-tone wordmark that ripples on hover.
export function Logo({ showWordmark = true }: { showWordmark?: boolean }) {
  const [hover, setHover] = useState(false);
  const { phase, blink } = useEmblemMotion(hover);
  return (
    <a
      href="#/"
      onClick={() => play("dive")}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      aria-label="LearnAssist, back to the surface"
      className={cx("logo group flex items-center gap-2.5", hover && "is-active")}
    >
      <PortholeEmblem size={42} phase={phase} blink={blink && !hover} bubbles={hover} className="logo-emblem shrink-0" />
      {showWordmark && (
        <span className="font-pixel hidden leading-none whitespace-nowrap sm:block">
          <span className="block text-[16px] tracking-[0.08em] text-white">
            <Letters text="Learn" /><Letters text="Assist" className="text-cyan" start={5} />
          </span>
          <span className="mt-1 block text-[8.5px] tracking-[0.32em] text-pink uppercase">dive into your course</span>
        </span>
      )}
    </a>
  );
}

// The large home-screen title. Letters drop in one at a time, then splash when clicked.
export function HeroTitle() {
  const [splash, setSplash] = useState(0);
  return (
    <h1 className="chroma chroma-live relative z-10 text-[clamp(26px,8vw,92px)] leading-none uppercase">
      <button
        type="button"
        onClick={() => { setSplash((s) => s + 1); play("success"); }}
        className="hero-title cursor-pointer whitespace-nowrap select-none [text-shadow:inherit]"
        aria-label="LearnAssist"
        title="Click me"
      >
        <span key={splash} className={cx("inline-block", splash > 0 ? "hero-splash" : "hero-drop")} aria-hidden>
          <Letters text="Learn" /><Letters text="Assist" className="text-[#c9f3ff]" start={5} />
        </span>
      </button>
    </h1>
  );
}
