import React, { type ReactNode, type ButtonHTMLAttributes } from "react";

/* Reusable accessible design-system primitives (WCAG 2.1 AA). */

export function Card({
  title,
  id,
  className = "",
  rightSlot,
  children
}: {
  title: string;
  id?: string;
  className?: string;
  rightSlot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-label={title}
      className={`rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/85 dark:shadow-lg dark:shadow-black/30 ${className}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          {title}
        </h2>
        {rightSlot}
      </div>
      {children}
    </section>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "indigo";
  ariaLabel?: string;
};

export function Button({
  variant = "primary",
  ariaLabel,
  children,
  className = "",
  ...rest
}: ButtonProps) {
  const cls =
    variant === "primary"
      ? "bg-sky-600 hover:bg-sky-500 text-white"
      : variant === "indigo"
        ? "bg-indigo-600 hover:bg-indigo-500 text-white"
        : variant === "danger"
          ? "bg-red-600 hover:bg-red-500 text-white dark:bg-red-700 dark:hover:bg-red-600"
          : "bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 border border-transparent dark:border-slate-700/70";
  return (
    <button
      aria-label={ariaLabel}
      {...rest}
      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50 ${cls} ${className}`}
    >
      {children}
    </button>
  );
}

export function Badge({
  tone = "info",
  children
}: {
  tone?: "info" | "ok" | "warn" | "bad" | "violet";
  children: ReactNode;
}) {
  const tones: Record<string, string> = {
    info: "bg-sky-100 text-sky-800 dark:bg-sky-950/90 dark:text-sky-300 dark:border dark:border-sky-800/70",
    ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-300 dark:border dark:border-emerald-800/70",
    warn: "bg-amber-100 text-amber-800 dark:bg-amber-950/90 dark:text-amber-300 dark:border dark:border-amber-800/70",
    bad: "bg-red-100 text-red-800 dark:bg-red-950/90 dark:text-red-300 dark:border dark:border-red-800/70",
    violet: "bg-violet-100 text-violet-800 dark:bg-violet-950/90 dark:text-violet-300 dark:border dark:border-violet-800/70"
  };
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-100 ${props.className ?? ""}`}
    />
  );
}

export function SelectEl(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 dark:border-slate-700 dark:bg-slate-950/90 dark:text-slate-100"
    />
  );
}

export function Tooltip({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <span className="group relative inline-block" tabIndex={0} aria-label={label}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-2 py-1 text-xs text-slate-50 group-focus:block group-hover:block dark:bg-slate-700"
      >
        {label}
      </span>
    </span>
  );
}

export function Progress({ value, label }: { value: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  const barTone =
    clamped >= 80 ? "bg-red-500" : clamped >= 60 ? "bg-amber-400" : "bg-sky-500";
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
    >
      <div className={`h-full transition-all ${barTone}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange
}: {
  tabs: string[];
  active: string;
  onChange: (t: string) => void;
}) {
  return (
    <div role="tablist" aria-label="Panels" className="flex gap-1">
      {tabs.map((t) => (
        <button
          key={t}
          role="tab"
          aria-selected={t === active}
          onClick={() => onChange(t)}
          className={`rounded-lg px-3 py-1 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ${
            t === active
              ? "bg-sky-600 text-white dark:bg-sky-500/20 dark:text-sky-300 dark:border dark:border-sky-500/40"
              : "bg-slate-200 text-slate-700 dark:bg-transparent dark:text-slate-400 dark:hover:text-slate-200"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400" role="status">
      {message}
    </p>
  );
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-100 p-2 dark:border-slate-800/80 dark:bg-slate-950/75">
      <dt className="text-[11px] text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">{value}</dd>
    </div>
  );
}
