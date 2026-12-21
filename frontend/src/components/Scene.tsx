import { useState } from "react";
import { Mascot } from "./Mascot";
import { cx } from "./ui";

// Draws a pixel sprite from rows of palette keys ("." is transparent).
export function Sprite({ rows, palette, scale = 4, className }: { rows: string[]; palette: Record<string, string>; scale?: number; className?: string }) {
  const w = rows[0].length, h = rows.length;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w * scale} height={h * scale} shapeRendering="crispEdges" className={className} aria-hidden>
      {rows.flatMap((row, y) => [...row].map((k, x) => (k === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={palette[k]} />)))}
    </svg>
  );
}

const CLOUD_A = [
  "......wwww..............",
  "....wwwwwwww....www.....",
  "..wwwwwwwwwwww.wwwwww...",
  ".wwwwwwwwwwwwwwwwwwwwww.",
  "wwwwwwwwwwwwwwwwwwwwwwww",
  "ssssssssssssssssssssssss",
];
const CLOUD_B = [
  ".....www.......",
  "...wwwwwww.....",
  ".wwwwwwwwwwww..",
  "wwwwwwwwwwwwwww",
  "sssssssssssssss",
];
const CLOUD_COLORS = { w: "#ffffff", s: "#cfe6f6" };

const SUN = [
  "....yyyy....",
  "..yyyyyyyy..",
  ".yyyYYYYyyy.",
  ".yyYYYYYYyy.",
  "yyYYYYYYYYyy",
  "yyYYYYYYYYyy",
  "yyYYYYYYYYyy",
  "yyYYYYYYYYyy",
  ".yyYYYYYYyy.",
  ".yyyYYYYyyy.",
  "..yyyyyyyy..",
  "....yyyy....",
];

const BOAT = [
  "..............PP......",
  "..............PPPP....",
  "..............PPPPP...",
  "..............M.......",
  "..............M.......",
  "..............M.......",
  "..............M.......",
  "HHHHHHHHHHHHHHHHHHHHHH",
  ".HhhhhhhhhhhhhhhhhhhH.",
  "..HHHHHHHHHHHHHHHHHH..",
];

const CLOUDS = [
  { rows: CLOUD_A, top: "14%", scale: 6, duration: 70, delay: -10 },
  { rows: CLOUD_B, top: "32%", scale: 5, duration: 55, delay: -35 },
  { rows: CLOUD_A, top: "52%", scale: 4, duration: 90, delay: -60 },
  { rows: CLOUD_B, top: "8%", scale: 3, duration: 80, delay: -5 },
  { rows: CLOUD_A, top: "40%", scale: 3, duration: 110, delay: -80 },
];

// The sea surface: sky, sun, drifting clouds, waves, and Pip's boat on the horizon.
export function SurfaceScene({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <div className={cx("scanlines relative overflow-hidden", className)}
      style={{ background: "linear-gradient(180deg, #4fa9e3 0 18%, #5fb3e8 18% 36%, #74bfec 36% 54%, #8ccbf0 54% 72%, #a9d9f3 72% 88%, #c4e6f6 88% 100%)" }}>
      <Sprite rows={SUN} palette={{ y: "#ffe58a", Y: "#ffd04d" }} scale={9} className="sun absolute top-[46%] right-[7%]" />
      {CLOUDS.map((c, i) => (
        <div key={i} className="cloud absolute left-0" style={{ top: c.top, animationDuration: `${c.duration}s`, animationDelay: `${c.delay}s` }}>
          <Sprite rows={c.rows} palette={CLOUD_COLORS} scale={c.scale} />
        </div>
      ))}
      <div className="relative z-10 h-full">{children}</div>
      <Horizon />
    </div>
  );
}

const WAVE = `url("data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='64' height='12' shape-rendering='crispEdges'>" +
  "<rect width='64' height='12' y='6' fill='#1b5f9c'/>" +
  "<rect x='0' y='4' width='16' height='2' fill='#2c86c8'/><rect x='16' y='2' width='12' height='4' fill='#2c86c8'/>" +
  "<rect x='18' y='1' width='6' height='1' fill='#e8f6ff'/><rect x='28' y='4' width='20' height='2' fill='#2c86c8'/>" +
  "<rect x='48' y='3' width='16' height='3' fill='#2c86c8'/><rect x='52' y='2' width='5' height='1' fill='#e8f6ff'/></svg>",
)}")`;

function Horizon() {
  return (
    <div className="absolute inset-x-0 bottom-0 z-20 h-16">
      <div className="absolute bottom-[22px] left-[10%] la-bob">
        <div className="relative">
          <Mascot size={44} mood="idle" className="absolute top-[-6px] left-[8px]" />
          <Sprite rows={BOAT} palette={{ P: "#ff5c8f", M: "#1a2238", H: "#1a2238", h: "#c44d63" }} scale={4} className="relative" />
        </div>
      </div>
      <div className="waves absolute inset-x-0 bottom-0" style={{ height: 36, backgroundImage: WAVE, backgroundSize: "192px 36px", backgroundRepeat: "repeat-x", imageRendering: "pixelated" }} />
    </div>
  );
}

// Slow pixel bubbles rising behind the deep-sea pages.
export function Bubbles({ count = 18 }: { count?: number }) {
  const [bubbles] = useState(() =>
    Array.from({ length: count }, () => ({
      left: `${Math.random() * 100}%`,
      size: [4, 6, 8, 10][Math.floor(Math.random() * 4)],
      duration: 14 + Math.random() * 18,
      delay: -Math.random() * 30,
    })),
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden>
      {bubbles.map((b, i) => (
        <span key={i} className="bubble absolute -bottom-4 border-2 border-cyan/40"
          style={{ left: b.left, width: b.size, height: b.size, animationDuration: `${b.duration}s`, animationDelay: `${b.delay}s` }} />
      ))}
    </div>
  );
}
