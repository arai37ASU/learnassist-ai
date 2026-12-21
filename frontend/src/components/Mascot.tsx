import { useEffect, useRef, useState } from "react";
import { cx } from "./ui";

export type Mood = "idle" | "thinking" | "happy" | "unsure";

// Pip, the LearnAssist study buddy, as a 16x16 pixel sprite (an original character).
// Letters are palette keys; "." is transparent. The face is drawn on top per mood.
const BODY = [
  ".........yY.....",
  "........yY......",
  "....oooooooo....",
  "...obbbbbbbbo...",
  "..obllbbbbbbbo..",
  ".obllbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  ".obbbbbbbbbbbbo.",
  "..obdbbbbbbbdo..",
  "...oddddddddo...",
  "....oooooooo....",
  "................",
];

const PALETTE: Record<string, string> = {
  o: "#071225", b: "#3d7bff", l: "#9cc2ff", d: "#2152c9", y: "#ffd25e", Y: "#ff9a2e",
  w: "#ffffff", k: "#071225", c: "#ff7fa0", m: "#071225",
};

type Pixel = [x: number, y: number, key: string];

function face(mood: Mood, look: { x: number; y: number }, blink: boolean): Pixel[] {
  const px: Pixel[] = [[2, 9, "c"], [13, 9, "c"]];
  const eyes = [4, 9];
  if (mood === "happy") {
    for (const ex of eyes) px.push([ex + 1, 6, "k"], [ex, 7, "k"], [ex + 2, 7, "k"]);
  } else if (blink) {
    for (const ex of eyes) px.push([ex, 7, "k"], [ex + 1, 7, "k"], [ex + 2, 7, "k"]);
  } else {
    const dx = mood === "thinking" ? -1 : look.x;
    const dy = mood === "thinking" ? -1 : look.y;
    for (const ex of eyes) {
      for (let y = 6; y <= 8; y++) for (let x = ex; x <= ex + 2; x++) px.push([x, y, "w"]);
      px.push([ex + 1 + dx, 7 + dy, "k"]);
    }
  }
  if (mood === "unsure") px.push([4, 4, "k"], [5, 5, "k"], [11, 4, "k"], [10, 5, "k"]);
  if (mood === "idle") px.push([6, 10, "m"], [7, 11, "m"], [8, 11, "m"], [9, 10, "m"]);
  if (mood === "happy") px.push([6, 10, "m"], [7, 10, "m"], [8, 10, "m"], [9, 10, "m"], [7, 11, "c"], [8, 11, "c"]);
  if (mood === "thinking") px.push([8, 10, "m"], [8, 11, "m"]);
  if (mood === "unsure") px.push([6, 11, "m"], [7, 10, "m"], [8, 11, "m"], [9, 10, "m"]);
  return px;
}

export function Mascot({ mood = "idle", size = 96, follow = true, className }: { mood?: Mood; size?: number; follow?: boolean; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    if (!follow) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        const dx = e.clientX - (box.left + box.width / 2);
        const dy = e.clientY - (box.top + box.height / 2);
        const near = Math.hypot(dx, dy) < box.width * 0.4;
        setLook({ x: near ? 0 : Math.sign(dx) * (Math.abs(dx) > box.width / 3 ? 1 : 0), y: near ? 0 : Math.sign(dy) * (Math.abs(dy) > box.height / 3 ? 1 : 0) });
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [follow]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setBlink(true);
      window.setTimeout(() => setBlink(false), 140);
    }, 3800 + Math.random() * 1500);
    return () => window.clearInterval(id);
  }, []);

  const pixels: Pixel[] = [];
  BODY.forEach((row, y) => [...row].forEach((key, x) => key !== "." && pixels.push([x, y, key])));
  pixels.push(...face(mood, look, blink));
  const motion = mood === "thinking" ? "la-bob" : mood === "happy" ? "la-hop" : "";

  return (
    <svg ref={ref} viewBox="0 0 16 16" width={size} height={size} shapeRendering="crispEdges" className={cx(motion, className)}
      role="img" aria-label={`Pip the study buddy, ${mood}`} style={{ imageRendering: "pixelated" }}>
      {pixels.map(([x, y, key], i) => <rect key={i} x={x} y={y} width="1" height="1" fill={PALETTE[key]} />)}
    </svg>
  );
}

const CONFETTI_COLORS = ["#45dcf7", "#ff5c8f", "#ffcb4d", "#42e0c2", "#b892ff", "#ffffff"];

// A short burst of pixel confetti from the middle of its parent. Purely decorative.
export function Confetti({ pieces = 32 }: { pieces?: number }) {
  const [bits] = useState(() =>
    Array.from({ length: pieces }, (_, i) => {
      const angle = (i / pieces) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 80 + Math.random() * 120;
      return {
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        dx: `${Math.round((Math.cos(angle) * dist) / 4) * 4}px`,
        dy: `${Math.round((Math.sin(angle) * dist - 50) / 4) * 4}px`,
        delay: `${Math.random() * 0.12}s`,
      };
    }),
  );
  return (
    <span className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
      {bits.map((b, i) => (
        <span key={i} className="confetti-piece absolute top-1/2 left-1/2 h-2 w-2"
          style={{ background: b.color, animationDelay: b.delay, ["--dx" as string]: b.dx, ["--dy" as string]: b.dy }} />
      ))}
    </span>
  );
}
