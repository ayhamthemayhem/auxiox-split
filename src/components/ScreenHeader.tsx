import type { ReactNode } from 'react';
import { EnginePill } from './EnginePill';

export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line px-8 max-[900px]:px-5">
      <h1 className="title min-w-0 truncate">{title}</h1>
      {children}
      <div className="ml-auto">
        <EnginePill />
      </div>
    </header>
  );
}
