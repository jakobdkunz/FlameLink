'use client';

import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../primitives/Button';
import { FlameLinkErrorScreen } from './FlameLinkErrorScreen';

type ErrorWithDigest = Error & { digest?: string };
type RuntimeBoundaryState = { error: Error | null };

export function formatErrorDetails(error: ErrorWithDigest) {
  const parts: string[] = [];
  if (error.message) parts.push(error.message);
  if (error.digest) parts.push(`Error reference: ${error.digest}`);
  if (error.stack) {
    const stackLines = error.stack.startsWith(`${error.name}: ${error.message}`)
      ? error.stack.split('\n').slice(1).join('\n').trim()
      : error.stack;
    if (stackLines) parts.push(stackLines);
  }
  return parts.join('\n\n') || 'No additional technical details were provided.';
}

function RuntimeFailure({ error, product }: { error: Error; product: string }) {
  return (
    <FlameLinkErrorScreen
      product={product}
      title="Oops!"
      message="An error occurred and this page could not be displayed. Try reloading the page or using the Back button."
      details={formatErrorDetails(error)}
      actions={<Button onClick={() => window.location.reload()}>Reload FlameLink</Button>}
    />
  );
}

class RootRuntimeBoundary extends Component<
  { children: ReactNode; product: string },
  RuntimeBoundaryState
> {
  state: RuntimeBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): RuntimeBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled FlameLink render error', error, info);
  }

  render() {
    return this.state.error
      ? <RuntimeFailure error={this.state.error} product={this.props.product} />
      : this.props.children;
  }
}

export function RuntimeErrorGuard({ children, product }: { children: ReactNode; product: string }) {
  const [runtimeError, setRuntimeError] = useState<Error | null>(null);

  useEffect(() => {
    const handleError = (event: ErrorEvent) => {
      if (!(event.error instanceof Error)) return;
      event.preventDefault();
      console.error('Unhandled FlameLink window error', event.error);
      setRuntimeError(event.error);
    };
    const handleRejection = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      const error = event.reason instanceof Error ? event.reason : new Error(String(event.reason));
      console.error('Unhandled FlameLink promise rejection', error);
      setRuntimeError(error);
    };

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);

  if (runtimeError) return <RuntimeFailure error={runtimeError} product={product} />;
  return <RootRuntimeBoundary product={product}>{children}</RootRuntimeBoundary>;
}
