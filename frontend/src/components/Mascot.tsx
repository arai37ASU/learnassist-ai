import { useEffect, useId, useRef, useState } from "react";
import { cx } from "./ui";

export type Mood = "idle" | "thinking" | "happy" | "unsure";

// Pip, the LearnAssist study buddy: an original character drawn in SVG.
// Its eyes follow the pointer, it blinks, and its face shows how an answer went.
export function Mascot({ mood = "idle", size = 120, follow = true, className }: { mood?: Mood; size?: number; follow?: boolean; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const id = useId().replace(/:/g, "");

  useEffect(() => {
    if (!follow || mood === "thinking" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = ref.current?.getBoundingClientRect();
        if (!box) return;
        const dx = e.clientX - (box.left + box.width / 2);
        const dy = e.clientY - (box.top + box.height / 2);
        const len = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, len / 300) * 3.6;
        setLook({ x: (dx / len) * reach, y: (dy / len) * reach });
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => { window.removeEventListener("pointermove", onMove); cancelAnimationFrame(frame); };
  }, [follow, mood]);

  const eye = mood === "thinking" ? { x: -2.5, y: -3.5 } : look;
  const motion = mood === "thinking" ? "la-bob" : mood === "happy" ? "la-hop" : "";

  return (
    <svg ref={ref} viewBox="0 0 120 120" width={size} height={size} className={cx(motion, className)} role="img" aria-label={`Pip the study buddy, ${mood}`}>
      <defs>
        <radialGradient id={`${id}-body`} cx="38%" cy="30%" r="80%">
          <stop offset="0%" stopColor="#8fb4ff" />
          <stop offset="55%" stopColor="#4d7ef9" />
          <stop offset="100%" stopColor="#2a55d6" />
        </radialGradient>
        <linearGradient id={`${id}-tuft`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd36b" />
          <stop offset="100%" stopColor="#ff9f2e" />
        </linearGradient>
      </defs>

      <ellipse cx="60" cy="112" rx="34" ry="5" fill="#1c2541" opacity="0.12" />

      {/* Bookmark tuft */}
      <path d="M60 26 C 58 14, 66 6, 76 8 C 70 12, 68 18, 66 26 Z" fill={`url(#${id}-tuft)`} />
      <path d="M57 26 C 52 18, 46 16, 41 18 C 46 21, 49 24, 52 28 Z" fill="#ffc451" />

      {/* Body */}
      <rect x="14" y="24" width="92" height="84" rx="40" fill={`url(#${id}-body)`} />
      <ellipse cx="40" cy="42" rx="18" ry="10" fill="#fff" opacity="0.28" transform="rotate(-20 40 42)" />
      <path d="M22 86 Q60 112 98 86" stroke="#1c3fa8" strokeOpacity="0.18" strokeWidth="3" fill="none" strokeLinecap="round" />

      {/* Cheeks */}
      <ellipse cx="33" cy="78" rx="7" ry="4.5" fill="#ff8fa3" opacity="0.55" />
      <ellipse cx="87" cy="78" rx="7" ry="4.5" fill="#ff8fa3" opacity="0.55" />

      {/* Eyes */}
      {mood === "happy" ? (
        <g stroke="#1c2541" strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M35 62 Q44 52 53 62" />
          <path d="M67 62 Q76 52 85 62" />
        </g>
      ) : (
        <g className="la-blink">
          <ellipse cx="44" cy="60" rx="11" ry="13" fill="#fff" />
          <ellipse cx="76" cy="60" rx="11" ry="13" fill="#fff" />
          <circle cx={44 + eye.x} cy={61 + eye.y} r="5.5" fill="#1c2541" />
          <circle cx={76 + eye.x} cy={61 + eye.y} r="5.5" fill="#1c2541" />
          <circle cx={46 + eye.x} cy={58.5 + eye.y} r="1.8" fill="#fff" />
          <circle cx={78 + eye.x} cy={58.5 + eye.y} r="1.8" fill="#fff" />
        </g>
      )}

      {/* Brows for the unsure face */}
      {mood === "unsure" && (
        <g stroke="#1c2541" strokeWidth="3" strokeLinecap="round">
          <path d="M35 42 L51 45" />
          <path d="M69 46 L85 41" />
        </g>
      )}

      {/* Mouth */}
      {mood === "idle" && <path d="M52 82 Q60 89 68 82" stroke="#1c2541" strokeWidth="3.5" strokeLinecap="round" fill="none" />}
      {mood === "thinking" && <ellipse cx="62" cy="84" rx="4" ry="3.5" fill="#1c2541" />}
      {mood === "unsure" && <path d="M51 85 Q56 81 60 85 T 69 84" stroke="#1c2541" strokeWidth="3.5" strokeLinecap="round" fill="none" />}
      {mood === "happy" && (
        <>
          <path d="M48 78 Q60 96 72 78 Z" fill="#1c2541" />
          <path d="M53 86 Q60 92 67 86 Q60 89 53 86 Z" fill="#ff8fa3" />
        </>
      )}
    </svg>
  );
}

const CONFETTI_COLORS = ["#3a6ff7", "#ffb938", "#ff8a3d", "#14b8a0", "#8a5cf6", "#ff8fa3"];

// A short burst of confetti from the middle of its parent. Purely decorative.
export function Confetti({ pieces = 36 }: { pieces?: number }) {
  const [bits] = useState(() =>
    Array.from({ length: pieces }, (_, i) => {
      const angle = (i / pieces) * Math.PI * 2 + Math.random() * 0.5;
      const dist = 90 + Math.random() * 120;
      return {
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        dx: `${Math.cos(angle) * dist}px`,
        dy: `${Math.sin(angle) * dist - 60}px`,
        rot: `${Math.random() * 720 - 360}deg`,
        delay: `${Math.random() * 0.12}s`,
        round: i % 3 === 0,
      };
    }),
  );
  return (
    <span className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
      {bits.map((b, i) => (
        <span
          key={i}
          className={cx("confetti-piece absolute top-1/2 left-1/2 h-2.5 w-1.5", b.round && "h-2 w-2 rounded-full")}
          style={{ background: b.color, animationDelay: b.delay, ["--dx" as string]: b.dx, ["--dy" as string]: b.dy, ["--rot" as string]: b.rot }}
        />
      ))}
    </span>
  );
}
