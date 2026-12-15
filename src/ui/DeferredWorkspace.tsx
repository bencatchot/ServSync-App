import { Component, Suspense, type ReactNode } from 'react';

// Keep a first-load or stale asset failure inside the optional workspace.
class WorkspaceLoadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <p role="alert" className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
      This workspace couldn’t load. Check your connection and refresh to try again.
    </p>;
  }
}

export function DeferredWorkspace({ children }: { children: ReactNode }) {
  return (
    <WorkspaceLoadBoundary>
      <Suspense fallback={<p role="status" className="p-4 text-sm text-slate-600">Loading workspace…</p>}>
        {children}
      </Suspense>
    </WorkspaceLoadBoundary>
  );
}
