import type { ButtonHTMLAttributes, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

// Stroke icons drawn on a 24px grid. Kept here so the app has no icon dependency.
const ICONS = {
  chat: "M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 13.5z",
  tools: "M4 6h7M4 12h10M4 18h6M16 4l4 4-6 6h-4v-4z",
  library: "M5 4h3v16H5zM10 4h3v16h-3zM15.2 4.6l2.9-.8 4 15.4-2.9.8z",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  checkCircle: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16 10",
  alert: "M12 9v4M12 17h.01M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0z",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  x: "M6 6l12 12M18 6 6 18",
  send: "M12 19V5M5 12l7-7 7 7",
  quiz: "M9 6h11M9 12h11M9 18h11M4 5.5l1 1 1.8-2M4 11.5l1 1 1.8-2M4 17.5l1 1 1.8-2",
  cards: "M8 4h11a1 1 0 0 1 1 1v11M5 7h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z",
  summary: "M4 6h16M4 10h16M4 14h10M4 18h7",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z",
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a4 4 0 0 1 4-4h6M18 9v6a4 4 0 0 1-4 4H8",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  shield: "M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  chevron: "M6 9l6 6 6-6",
  refresh: "M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16M20 20v-4h-4",
  book: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01",
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, className = "h-4 w-4", strokeWidth = 1.8 }: { name: IconName; className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const buttonStyles: Record<ButtonVariant, string> = {
  primary: "press bg-brand text-white disabled:bg-line-strong",
  secondary: "press bg-surface text-ink ring-2 ring-line-strong [--press-base:var(--color-line-strong)] disabled:text-faint",
  ghost: "text-muted hover:bg-ink/5 hover:text-ink",
  danger: "text-danger hover:bg-danger-soft",
};

export function Button({ variant = "primary", className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      {...props}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] font-extrabold tracking-wide disabled:cursor-not-allowed",
        buttonStyles[variant],
        className,
      )}
    />
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-3xl bg-surface shadow-[var(--shadow-card)] ring-1 ring-line/70", className)}>{children}</div>;
}

type Tone = "neutral" | "brand" | "ok" | "warn" | "danger";

const toneStyles: Record<Tone, string> = {
  neutral: "bg-ink/[0.06] text-muted",
  brand: "bg-brand-soft text-brand-strong",
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

export function Pill({ tone = "neutral", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold", toneStyles[tone])}>
      {children}
    </span>
  );
}

export function Thinking({ label = "Working" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2.5 text-sm text-muted" role="status" aria-live="polite">
      <span className="flex gap-1" aria-hidden>
        <span className="la-dot h-2 w-2 rounded-full bg-brand" />
        <span className="la-dot h-2 w-2 rounded-full bg-amber" />
        <span className="la-dot h-2 w-2 rounded-full bg-coral" />
      </span>
      {label}
    </span>
  );
}

const noticeStyles = {
  warn: { box: "bg-warn-soft text-[#7a4a0c] ring-warn/20", icon: "alert" as IconName, iconColor: "text-warn" },
  danger: { box: "bg-danger-soft text-[#8e2626] ring-danger/20", icon: "alert" as IconName, iconColor: "text-danger" },
  info: { box: "bg-brand-tint text-ink ring-brand/15", icon: "info" as IconName, iconColor: "text-brand" },
};

export function Notice({ tone = "warn", title, children }: { tone?: keyof typeof noticeStyles; title?: string; children: ReactNode }) {
  const s = noticeStyles[tone];
  return (
    <div role={tone === "danger" ? "alert" : undefined} className={cx("flex gap-3 rounded-2xl px-4 py-3.5 text-sm ring-1", s.box)}>
      <Icon name={s.icon} className={cx("mt-0.5 h-4 w-4 shrink-0", s.iconColor)} />
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <div className="leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-[30px] leading-tight font-black text-ink">{title}</h1>
        {description && <p className="mt-1.5 text-[15px] text-muted">{description}</p>}
      </div>
      {actions}
    </header>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-xl bg-surface px-3.5 py-2.5 text-[15px] text-ink ring-2 ring-line placeholder:text-faint transition focus:ring-brand focus:outline-none";

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-2xl bg-ink/[0.06] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-sm font-bold transition",
            value === o.value ? "la-pop bg-surface text-brand-strong shadow-[0_2px_0_var(--color-line-strong)]" : "text-muted hover:text-ink",
          )}
        >
          {o.icon && <Icon name={o.icon} className="h-3.5 w-3.5" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon = "book", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="clay grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand"><Icon name={icon} className="h-6 w-6" /></span>
      <p className="mt-3 text-lg font-extrabold text-ink">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function pct(value: number | null | undefined, digits = 0) {
  return value === null || value === undefined ? "n/a" : `${(value * 100).toFixed(digits)}%`;
}
