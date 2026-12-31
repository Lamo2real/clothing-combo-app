// One of a few: underline tabs switch what is below, the segmented control picks a value in a form.
import type { KeyboardEvent } from "react";

interface Choice<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange(value: T): void;
}

/** One tab stop that the arrow keys move through. */
function arrows<T extends string>({ options, value, onChange }: Choice<T>, role: "tab" | "radio") {
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return {
    index,
    onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
      const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (!by) return;
      e.preventDefault();
      const to = (index + by + options.length) % options.length;
      onChange(options[to]!.value);
      e.currentTarget.querySelectorAll<HTMLButtonElement>(`[role=${role}]`)[to]?.focus();
    },
  };
}

export function Segmented<T extends string>(props: Choice<T>) {
  const { index, onKeyDown } = arrows(props, "radio");
  return (
    <div className="segmented" role="radiogroup" aria-label={props.label} onKeyDown={onKeyDown}>
      {props.options.map((o, i) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === props.value} tabIndex={i === index ? 0 : -1}
          onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tabs<T extends string>(props: Choice<T>) {
  const { index, onKeyDown } = arrows(props, "tab");
  return (
    <div className="tabs" role="tablist" aria-label={props.label} onKeyDown={onKeyDown}>
      {props.options.map((o, i) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === props.value} tabIndex={i === index ? 0 : -1}
          onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
