import { useState, useCallback, useRef } from 'react';

const MAX_HISTORY = 80;
const COALESCE_MS = 650;

/**
 * Pure React-18-StrictMode-safe undo/redo history hook.
 * Supports coalescing rapid edits to the same property (coalesceKey)
 * so typing in an Inspector field or scrubbing a slider produces 1 undo step.
 */
export function useHistory(initialState) {
  const [stack, setStack] = useState({ past: [], present: initialState, future: [] });
  const lastCoalesceRef = useRef({ key: null, time: 0 });

  const reset = useCallback((nextState) => {
    lastCoalesceRef.current = { key: null, time: 0 };
    setStack({ past: [], present: nextState, future: [] });
  }, []);

  const commit = useCallback((updater, coalesceKey = null) => {
    const now = Date.now();
    const canCoalesce = Boolean(
      coalesceKey &&
      lastCoalesceRef.current.key === coalesceKey &&
      now - lastCoalesceRef.current.time < COALESCE_MS
    );
    lastCoalesceRef.current = { key: coalesceKey, time: now };

    setStack((s) => {
      const next = typeof updater === 'function' ? updater(s.present) : updater;
      if (next === s.present) return s;
      if (canCoalesce && s.past.length > 0) {
        return { past: s.past, present: next, future: [] };
      }
      return {
        past: [...s.past.slice(-(MAX_HISTORY - 1)), s.present],
        present: next,
        future: [],
      };
    });
  }, []);

  // Capture a snapshot explicitly (e.g. on first mouse-move of a drag, NOT on plain click)
  const captureSnapshot = useCallback(() => {
    lastCoalesceRef.current = { key: null, time: 0 };
    setStack((s) => ({
      past: [...s.past.slice(-(MAX_HISTORY - 1)), s.present],
      present: s.present,
      future: [],
    }));
  }, []);

  const replace = useCallback((updater) => {
    setStack((s) => {
      const next = typeof updater === 'function' ? updater(s.present) : updater;
      if (next === s.present) return s;
      return { ...s, present: next };
    });
  }, []);

  const undo = useCallback(() => {
    lastCoalesceRef.current = { key: null, time: 0 };
    let didUndo = false;
    setStack((s) => {
      if (s.past.length === 0) return s;
      didUndo = true;
      const previous = s.past[s.past.length - 1];
      return {
        past: s.past.slice(0, -1),
        present: previous,
        future: [s.present, ...s.future.slice(0, MAX_HISTORY - 1)],
      };
    });
    return didUndo;
  }, []);

  const redo = useCallback(() => {
    lastCoalesceRef.current = { key: null, time: 0 };
    let didRedo = false;
    setStack((s) => {
      if (s.future.length === 0) return s;
      didRedo = true;
      const next = s.future[0];
      return {
        past: [...s.past.slice(-(MAX_HISTORY - 1)), s.present],
        present: next,
        future: s.future.slice(1),
      };
    });
    return didRedo;
  }, []);

  return {
    state: stack.present,
    commit,
    replace,
    captureSnapshot,
    reset,
    undo,
    redo,
    canUndo: stack.past.length > 0,
    canRedo: stack.future.length > 0,
  };
}
