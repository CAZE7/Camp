'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { formatLiveRegionMessage } from '../utils/editCommands';

export interface ClipboardCopyOptions<TTarget extends string> {
  target: TTarget;
  text: string;
  fallbackText?: string;
  statusMessage?: string;
  errorMessage: string;
  onError?: (error: unknown) => void;
}

const DEFAULT_RESET_DELAY_MS = 2500;

export function useClipboardCopy<TTarget extends string = string>(resetDelayMs = DEFAULT_RESET_DELAY_MS) {
  const [copiedTarget, setCopiedTarget] = useState<TTarget | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fallbackText, setFallbackText] = useState('');
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const clearCopied = useCallback(
    (target?: TTarget) => {
      if (target === undefined) {
        clearTimer();
        setCopiedTarget(null);
        return;
      }
      setCopiedTarget((curr) => {
        if (curr !== target) return curr;
        clearTimer();
        return null;
      });
    },
    [clearTimer]
  );

  const reset = useCallback(() => {
    clearTimer();
    setCopiedTarget(null);
    setStatusMessage('');
    setError(null);
    setFallbackText('');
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
        if (typeof navigator === 'undefined' || !navigator.clipboard) {
          throw new Error('Clipboard API steht in diesem Browser/Kontext nicht zur Verfügung.');
        }
        await navigator.clipboard.writeText(text);
        setCopiedTarget(target);
        setError(null);
        setFallbackText('');
        if (nextStatusMessage !== undefined) {
          setStatusMessage((prev) => formatLiveRegionMessage(nextStatusMessage, prev));
        }
        if (typeof window !== 'undefined') {
          timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            setCopiedTarget((curr) => (curr === target ? null : curr));
          }, resetDelayMs);
        }
        return true;
      } catch (err) {
        setCopiedTarget(null);
        setStatusMessage('');
        setFallbackText(customFallbackText ?? text);
        setError(errorMessage);
        onError?.(err);
        return false;
      }
    },
    [clearTimer, resetDelayMs]
  );

  return { copiedTarget, statusMessage, error, fallbackText, copy, clearCopied, reset };
}
