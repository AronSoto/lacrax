import type { ReactNode } from 'react';
import { Logo } from './Logo';

export function EmptyState({
  title,
  logo,
  children,
}: {
  title: string;
  logo?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      {logo && <Logo px={72} />}
      <h2>{title}</h2>
      {children}
    </div>
  );
}
