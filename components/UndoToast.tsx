"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck } from "lucide-react";

/**
 * "تم … · تراجع" for 5 seconds after a small change (BUILD.md: التأكيد).
 * Render it when the change is made; it calls onUndo or, when time runs out, onDone.
 * The timer pauses while the pointer or keyboard focus is on it.
 */
export function UndoToast({
  message,
  onUndo,
  onDone,
  duration = 5000,
}: {
  message: string;
  onUndo: () => void;
  onDone: () => void;
  duration?: number;
}) {
  const [paused, setPaused] = useState(false);
  const left = useRef(duration);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => done.current(), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [paused]);

  return (
    <div
      role="status"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-center gap-3 overflow-hidden rounded-[12px] bg-heading py-3 ps-4 pe-2 text-white shadow-float md:bottom-6"
    >
      <CircleCheck className="size-5 shrink-0 text-gold" strokeWidth={1.7} aria-hidden="true" />
      <span className="flex-1 text-base">{message}</span>
      <button
        type="button"
        onClick={onUndo}
        className="min-h-control-sm rounded-small px-3 font-semibold text-gold hover:bg-ink-3 focus-visible:outline-2 focus-visible:outline-gold"
      >
        تراجع
      </button>
      <span
        aria-hidden="true"
        className="absolute bottom-0 start-0 h-0.5 bg-gold/70 motion-safe:animate-[undo-bar_linear_forwards]"
        style={{ animationDuration: `${duration}ms`, animationPlayState: paused ? "paused" : "running", width: "100%" }}
      />
    </div>
  );
}
