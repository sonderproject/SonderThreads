"use client";

import { useState } from "react";
import { formatTypedDate, isoToTyped, typedToIso } from "@/lib/date-typing";

/**
 * A date you type (MM/DD/YYYY, number keypad, slashes added for you) instead of picking from a calendar.
 * Gives the parent an ISO date ("" when empty, null while incomplete or not a real date).
 * With `name`, also renders a hidden input holding the ISO date, so plain <form> posts keep working.
 */
export function TypedDateInput({
  value,
  onChange,
  name,
  required,
  className = "input tabular-nums",
  autoFocus,
  disabled,
  onBlur,
  onEnter,
  onEscape,
  ariaLabel,
}: {
  value?: string | null;
  onChange?: (iso: string | null) => void;
  name?: string;
  required?: boolean;
  className?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
  onEnter?: () => void;
  onEscape?: () => void;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(isoToTyped(value));
  const iso = typedToIso(text);
  const showError = text.length >= 10 && iso === null;
  return (
    <>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="MM/DD/YYYY"
        maxLength={10}
        value={text}
        autoFocus={autoFocus}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel}
        aria-invalid={showError || undefined}
        // Blocks form submit with a real message instead of sending a half-typed date.
        pattern="\d{2}/\d{2}/\d{4}"
        title="Type the date as month, day, year, like 04/12/1990"
        onChange={(e) => {
          const next = formatTypedDate(e.target.value);
          setText(next);
          onChange?.(typedToIso(next));
        }}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
          if (e.key === "Escape") onEscape?.();
        }}
        className={className}
      />
      {name && <input type="hidden" name={name} value={iso ?? ""} />}
      {showError && <span className="mt-1 block text-xs text-red-400">That isn&apos;t a real date. Use month, day, year.</span>}
    </>
  );
}
