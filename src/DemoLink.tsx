import type { ReactNode } from 'react';
import { environment } from './environment';

export function DemoLink({ demo, children, className }: {
  demo: 'writing' | 'story-builder-premise' | 'story-builder'; children: ReactNode; className?: string;
}) {
  return <a className={className} href={environment.base + 'demo/#' + demo} target="_blank" rel="noopener noreferrer">
    {children} <span className="demo-link-arrow" aria-hidden="true">→</span><span className="demo-link-disclosure"> (opens in a new tab)</span>
  </a>;
}
