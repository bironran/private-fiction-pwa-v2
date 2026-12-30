import type { ReactNode } from 'react';
import { environment } from './environment';

export type ArticleSlug = 'ai-roleplay' | 'story-memory' | 'character-agency' | 'story-builder' | 'cost' | 'models' | 'privacy';

export function AboutLink({ article, children }: {
  article?: ArticleSlug; children: ReactNode;
}) {
  return <a href={`${environment.base}about/${article ? `${article}/` : ''}`}
    target="_blank" rel="noopener noreferrer">
    {children} <span className="demo-link-arrow" aria-hidden="true">→</span><span className="demo-link-disclosure"> (opens in a new tab)</span>
  </a>;
}
