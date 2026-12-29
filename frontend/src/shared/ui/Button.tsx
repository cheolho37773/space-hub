import type { ButtonHTMLAttributes } from 'react';
import { Link } from 'react-router';

export function Button({ className, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={className ? `button ${className}` : 'button'} {...props} />;
}

export function LinkButton({ to, children }: { to: string; children: string }) {
  return <Link className="button" to={to}>{children}<span aria-hidden="true">→</span></Link>;
}
