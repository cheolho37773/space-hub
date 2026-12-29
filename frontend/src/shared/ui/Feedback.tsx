import type { ReactNode } from 'react';

export type Tone = 'neutral' | 'success' | 'warning' | 'error';

export function StatusBadge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`badge badge--${tone}`}><span aria-hidden="true" />{children}</span>;
}

export function Feedback({
  title,
  description,
  tone = 'neutral',
  children,
}: {
  title: string;
  description: string;
  tone?: Tone;
  children?: ReactNode;
}) {
  return (
    <div className={`feedback feedback--${tone}`}>
      <strong>{title}</strong>
      <p>{description}</p>
      {children}
    </div>
  );
}
