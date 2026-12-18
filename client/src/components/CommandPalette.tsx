import { useEffect, useMemo, useRef, useState } from "react";
import { useGraphStore } from "../store/graphStore";

export default function CommandPalette() {
  const dialogRef = useRef<HTMLDivElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const open = useGraphStore((s) => s.commandPaletteOpen);
  const setOpen = useGraphStore((s) => s.setCommandPaletteOpen);
  const nodes = useGraphStore((s) => s.nodes);
  const requestFocusNode = useGraphStore((s) => s.requestFocusNode);
  const toggleBlastFault = useGraphStore((s) => s.toggleBlastFault);
  const clearBlastFaults = useGraphStore((s) => s.clearBlastFaults);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) {
      prevFocusRef.current = document.activeElement as HTMLElement | null;
    } else if (prevFocusRef.current) {
      prevFocusRef.current.focus();
      prevFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" && useGraphStore.getState().commandPaletteOpen && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>("input, button, [tabindex]:not([tabindex='-1'])")
        );
        if (focusables.length > 0) {
          const first = focusables[0]!;
          const last = focusables[focusables.length - 1]!;
          if (!dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          } else if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useGraphStore.getState().commandPaletteOpen);
      } else if (e.key === "Escape" && useGraphStore.getState().commandPaletteOpen) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const all = Object.values(nodes);
    if (!q) return all.slice(0, 8);
    return all
      .filter((n) => n.id.toLowerCase().includes(q) || n.kind.toLowerCase().includes(q))
      .slice(0, 10);
  }, [nodes, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onClick={() => setOpen(false)}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Jump to node (e.g. core-2, sw-014, host-088)..."
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
        <div className="mt-2 flex gap-2 border-b border-slate-800 pb-2 text-[11px]">
          <button
            type="button"
            onClick={() => {
              toggleBlastFault("core-2");
              setOpen(false);
            }}
            className="rounded-lg bg-indigo-600/20 px-2.5 py-1 text-indigo-300 hover:bg-indigo-600/35"
          >
            Action: Cut core-2
          </button>
          <button
            type="button"
            onClick={() => {
              clearBlastFaults();
              setOpen(false);
            }}
            className="rounded-lg bg-slate-800 px-2.5 py-1 text-slate-300 hover:bg-slate-700"
          >
            Action: Clear faults
          </button>
        </div>
        <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
          {matches.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  requestFocusNode(n.id);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-800"
              >
                <span className="font-mono font-medium">{n.label}</span>
                <span className="text-slate-400">
                  {n.kind} · {n.status} · {Math.round(n.load * 100)}%
                </span>
              </button>
            </li>
          ))}
          {matches.length === 0 && (
            <li className="py-4 text-center text-xs text-slate-500">No matching nodes.</li>
          )}
        </ul>
      </div>
    </div>
  );
}
