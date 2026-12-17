import { useState, useCallback, useRef } from 'react';

const MAX_HISTORY = 60;

export function useHistory(initialState) {
  const [present, setPresent] = useState(initialState);
  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const [, bump] = useState(0);

  const reset = useCallback((nextState) => {
    pastRef.current = [];
    futureRef.current = [];
    setPresent(nextState);
    bump(n => n + 1);
  }, []);

  // Push a new state onto history (for discrete edits)
  const commit = useCallback((updater) => {
    setPresent(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return prev;
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
      futureRef.current = [];
      bump(n => n + 1);
      return next;
    });
  }, []);

  // Mutate present without pushing history (for live canvas drag frames);
  // call captureSnapshot() on drag start so Undo reverts the entire drag.
  const captureSnapshot = useCallback(() => {
    setPresent(prev => {
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
      futureRef.current = [];
      bump(n => n + 1);
      return prev;
    });
  }, []);

  const replace = useCallback((updater) => {
    setPresent(prev => (typeof updater === 'function' ? updater(prev) : updater));
  }, []);

  const undo = useCallback(() => {
    if (pastRef.current.length === 0) return false;
    setPresent(prev => {
      const previous = pastRef.current[pastRef.current.length - 1];
      pastRef.current = pastRef.current.slice(0, -1);
      futureRef.current = [prev, ...futureRef.current.slice(0, MAX_HISTORY - 1)];
      bump(n => n + 1);
      return previous;
    });
    return true;
  }, []);

  const redo = useCallback(() => {
    if (futureRef.current.length === 0) return false;
    setPresent(prev => {
      const next = futureRef.current[0];
      futureRef.current = futureRef.current.slice(1);
      pastRef.current = [...pastRef.current.slice(-(MAX_HISTORY - 1)), prev];
      bump(n => n + 1);
      return next;
    });
    return true;
  }, []);

  return {
    state: present,
    commit,
    replace,
    captureSnapshot,
    reset,
    undo,
    redo,
    canUndo: pastRef.current.length > 0,
    canRedo: futureRef.current.length > 0,
  };
}
