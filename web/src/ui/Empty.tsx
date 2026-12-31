// Nothing to show: one title, at most one short line, and the way forward.
import type { ReactNode } from "react";

export function Empty({ title, text, page, children }: {
  title: string;
  text?: string;
  /** The title is the screen's own heading. */
  page?: boolean;
  children?: ReactNode;
}) {
  const Title = page ? "h1" : "h2";
  return (
    <div className="empty">
      <Title className="name">{title}</Title>
      {text && <p className="secondary">{text}</p>}
      {children}
    </div>
  );
}
