import { useGraphStore } from "../store/graphStore";
import { Badge, Button } from "./DesignSystem";

export default function TimeTravelBar() {
  const timeline = useGraphStore((s) => s.timeline);
  const isPaused = useGraphStore((s) => s.isPaused);
  const replayIndex = useGraphStore((s) => s.replayIndex);
  const setPaused = useGraphStore((s) => s.setPaused);
  const setReplayIndex = useGraphStore((s) => s.setReplayIndex);

  const maxIdx = Math.max(0, timeline.length - 1);
  const currentIdx = replayIndex !== null ? Math.min(replayIndex, maxIdx) : maxIdx;
  const activeFrame = timeline[currentIdx];

  return (
    <div
      role="region"
      aria-label="DVR Time-Travel Scrubber"
      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-2 shadow-lg backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/90"
    >
      <Button
        variant="secondary"
        ariaLabel={isPaused ? "Resume live stream" : "Pause stream for replay"}
        onClick={() => setPaused(!isPaused)}
      >
        {isPaused ? "Resume" : "Pause"}
      </Button>
      <Badge tone={isPaused ? "warn" : "ok"}>{isPaused ? "REPLAY" : "LIVE"}</Badge>
      <div className="relative flex flex-1 items-center">
        <input
          type="range"
          min={0}
          max={maxIdx}
          value={currentIdx}
          aria-label="Timeline tick scrubber"
          onChange={(e) => {
            if (!isPaused) setPaused(true);
            setReplayIndex(Number(e.target.value));
          }}
          className="h-1.5 w-full cursor-pointer accent-sky-400"
        />
      </div>
      <span className="min-w-[115px] text-right font-mono text-[11px] text-slate-500 dark:text-slate-300">
        {activeFrame ? `seq #${activeFrame.seq} · ${timeline.length}f` : "0 frames"}
      </span>
    </div>
  );
}
