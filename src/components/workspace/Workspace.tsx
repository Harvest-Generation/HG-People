// <!-- AGENT: FRONTEND -->
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';

export function WorkspacePage({ children }: { children: ReactNode }) {
  return <div className="workspace-page">{children}</div>;
}

export function PageHeader({ back, eyebrow, title, description, actions }: {
  /** The page one level up. */
  back?: { href: string; label: string };
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="workspace-page-header">
      <div className="min-w-0">
        {back && <Link href={back.href} className="workspace-back"><ChevronLeft size={18} aria-hidden="true" />{back.label}</Link>}
        {eyebrow && <p className="workspace-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="workspace-description">{description}</p>}
      </div>
      {actions && <div className="workspace-actions">{actions}</div>}
    </header>
  );
}

export function PanelHeader({ title, description, action }: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="workspace-panel-header">
      <div className="min-w-0">
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </header>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return <div className="workspace-empty"><h3>{title}</h3><p>{description}</p></div>;
}

/** A labelled form control. Give the control the same `id`; read the error id from `fieldErrorId`. */
export function Field({ id, label, required, hint, error, children }: {
  id: string;
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="workspace-field">
      <label htmlFor={id}>{label}{required && <span className="text-destructive"> *</span>}</label>
      {children}
      {error && <p id={fieldErrorId(id)} role="alert" className="workspace-error">{error}</p>}
      {hint && <p className="workspace-hint">{hint}</p>}
    </div>
  );
}

export const fieldErrorId = (id: string) => `${id}-error`;
