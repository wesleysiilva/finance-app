"use client";

import { useRef, useState } from "react";
import { parseMoney } from "@/lib/money";

interface Props {
  value: number;
  onCommit: (value: number) => void;
  disabled?: boolean;
  className?: string;
  align?: "right" | "left";
}

/**
 * An inline-editable currency cell. Shows a grouped number; on focus lets you
 * type freely; commits on blur / Enter only when the value actually changed.
 */
export function MoneyCell({
  value,
  onCommit,
  disabled,
  className = "",
  align = "right",
}: Props) {
  const [text, setText] = useState(display(value));
  const [editing, setEditing] = useState(false);
  const [prevValue, setPrevValue] = useState(value);
  const ref = useRef<HTMLInputElement>(null);

  // Sync to a new server value during render (not in an effect) while idle.
  if (!editing && value !== prevValue) {
    setPrevValue(value);
    setText(display(value));
  }

  function commit() {
    setEditing(false);
    const next = parseMoney(text);
    setText(display(next));
    if (next !== value) onCommit(next);
  }

  return (
    <input
      ref={ref}
      inputMode="decimal"
      disabled={disabled}
      value={text}
      onFocus={(e) => {
        setEditing(true);
        setText(value === 0 ? "" : String(value));
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") ref.current?.blur();
        if (e.key === "Escape") {
          setEditing(false);
          setText(display(value));
          ref.current?.blur();
        }
      }}
      className={`w-full bg-transparent px-2 py-1 text-sm tabular-nums outline-none focus:rounded focus:bg-blue-50 focus:ring-1 focus:ring-blue-400 disabled:cursor-not-allowed disabled:text-neutral-400 dark:focus:bg-blue-950 ${
        align === "right" ? "text-right" : "text-left"
      } ${className}`}
    />
  );
}

function display(v: number): string {
  if (!v) return "";
  return v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
