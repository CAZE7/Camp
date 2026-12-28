'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ClipboardCopyOptions<TTarget extends string> {
  target: TTarget;
  text: string;
  fallbackText?: string;
  statusMessage?: string;
  errorMessage: string;
  onError?: (error: unknown) => void;
}

const DEFAULT_RESET_DELAY_MS = 2500;
const nextLiveMessage = (msg: string, prev: string) => (prev === msg ? `${msg}\u00A0` : msg);

interface ClipboardState<TTarget extends string> {
  copiedTarget: TTarget | null;
  statusMessage: string;
  error: string | null;
  fallbackText: string;
}

const INITIAL_STATE: ClipboardState<never> = {
  copiedTarget: null,
  statusMessage: '',
  error: null,
  fallbackText: '',
};

export function useClipboardCopy<TTarget extends string = string>(resetDelayMs = DEFAULT_RESET_DELAY_MS) {
  const [state, setState] = useState<ClipboardState<TTarget>>(INITIAL_STATE);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const clearCopied = useCallback(
    (target?: TTarget) => {
      setState((prev) => {
        if (target !== undefined && prev.copiedTarget !== target) return prev;
        clearTimer();
        return { ...prev, copiedTarget: null };
      });
    },
    [clearTimer]
  );

  const reset = useCallback(() => {
    clearTimer();
    setState(INITIAL_STATE);
  }, [clearTimer]);

  const copy = useCallback(
    async ({
      target,
      text,
      fallbackText: customFallbackText,
      statusMessage: nextStatusMessage,
      errorMessage,
      onError,
    }: ClipboardCopyOptions<TTarget>): Promise<boolean> => {
      clearTimer();
      try {
        await navigator.clipboard.writeText(text);
        setState((prev) => ({
          copiedTarget: target,
          error: null,
          fallbackText: '',
          statusMessage:
            nextStatusMessage !== undefined
              ? nextLiveMessage(nextStatusMessage, prev.statusMessage)
              : prev.statusMessage,
        }));
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setState((prev) => (prev.copiedTarget === target ? { ...prev, copiedTarget: null } : prev));
        }, resetDelayMs);
        return true;
      } catch (err) {
        setState({
          copiedTarget: null,
          statusMessage: '',
          fallbackText: customFallbackText ?? text,
          error: errorMessage,
        });
        onError?.(err);
        return false;
      }
    },
    [clearTimer, resetDelayMs]
  );

  return { ...state, copy, clearCopied, reset };
}
