"use client";

import { useId } from "react";

/**
 * Creatable category field: autocompletes from existing categories via a
 * native <datalist>, but also accepts a brand-new value (which is saved for
 * reuse when the transaction is committed). Decision #3.
 */
export function CategoryInput({
  value,
  options,
  onChange,
  onCommit,
  placeholder = "Category",
  className = "",
}: {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  /** Fired when the field loses focus (editing finished). */
  onCommit?: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const listId = useId();
  return (
    <>
      <input
        list={listId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit?.(e.target.value.trim())}
        placeholder={placeholder}
        className={`rounded-lg border border-black/10 bg-white px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-blue-400 dark:border-white/15 dark:bg-neutral-800 ${className}`}
      />
      <datalist id={listId}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  );
}
