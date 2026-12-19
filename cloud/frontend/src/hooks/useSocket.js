import { API_URL } from '../api';
import { useEffect, useState, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';

export function useSocket(
  onSceneUpdate,
  {
    onAddress,
    onStatus,
    onClients,
    onLiveSnapshot,
    onGameLog,
    onError,
    onJoinedMeta,
    onCollabPeers,
    onCollabLocks,
    onCollabCursor,
    onCollabOp,
  } = {}
) {
  const [connected, setConnected] = useState(false);
  const [selfSocketId, setSelfSocketId] = useState(null);
  const socketRef = useRef(null);

  const onSceneUpdateRef = useRef(onSceneUpdate);
  const handlersRef = useRef({});
  useEffect(() => {
    onSceneUpdateRef.current = onSceneUpdate;
    handlersRef.current = {
      onAddress,
      onStatus,
      onClients,
      onLiveSnapshot,
      onGameLog,
      onError,
      onJoinedMeta,
      onCollabPeers,
      onCollabLocks,
      onCollabCursor,
      onCollabOp,
    };
  }, [
    onSceneUpdate,
    onAddress,
    onStatus,
    onClients,
    onLiveSnapshot,
    onGameLog,
    onError,
    onJoinedMeta,
    onCollabPeers,
    onCollabLocks,
    onCollabCursor,
    onCollabOp,
  ]);

  useEffect(() => {
    const socket = io(API_URL || undefined, { withCredentials: true });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      setSelfSocketId(socket.id);
    });
    socket.on('disconnect', () => {
      setConnected(false);
      setSelfSocketId(null);
    });
    socket.on('scene_update', (data) => {
      if (onSceneUpdateRef.current) onSceneUpdateRef.current(data);
    });

    socket.on('joined', (info) => {
      if (info.selfSocketId) setSelfSocketId(info.selfSocketId);
      handlersRef.current.onAddress?.(info.address ?? null);
      if (info.status) handlersRef.current.onStatus?.(info.status);
      if (Array.isArray(info.clients)) handlersRef.current.onClients?.(info.clients);
      if (Array.isArray(info.peers)) handlersRef.current.onCollabPeers?.(info.peers);
      if (info.locks && typeof info.locks === 'object') handlersRef.current.onCollabLocks?.(info.locks);
      handlersRef.current.onJoinedMeta?.(info);
    });
    socket.on('game_status', (status) => {
      handlersRef.current.onAddress?.(status.address ?? null);
      handlersRef.current.onStatus?.(status);
    });
    socket.on('game_clients', (clients) => {
      handlersRef.current.onClients?.(Array.isArray(clients) ? clients : []);
    });
    socket.on('collab_peers', (peers) => {
      handlersRef.current.onCollabPeers?.(Array.isArray(peers) ? peers : []);
    });
    socket.on('collab_locks', (locks) => {
      handlersRef.current.onCollabLocks?.(locks && typeof locks === 'object' ? locks : {});
    });
    socket.on('collab_cursor', (cursor) => {
      handlersRef.current.onCollabCursor?.(cursor);
    });
    socket.on('collab_op', (msg) => {
      handlersRef.current.onCollabOp?.(msg);
    });
    socket.on('live_snapshot', (snap) => handlersRef.current.onLiveSnapshot?.(snap));
    socket.on('game_log', (event) => handlersRef.current.onGameLog?.(event));
    socket.on('error', (err) => handlersRef.current.onError?.(err?.message));

    return () => socket.close();
  }, []);

  const joinProject = useCallback((projectId, token) => {
    socketRef.current?.emit('join_project', projectId, token);
  }, []);

  const setLiveWatch = useCallback((projectId, enabled) => {
    socketRef.current?.emit('set_live_watch', { projectId, enabled });
  }, []);

  const sendCursor = useCallback((projectId, sceneName, x, y) => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('collab_cursor', { projectId, sceneName, x, y });
  }, []);

  const sendPresence = useCallback((projectId, payload) => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('collab_presence', { projectId, ...payload });
  }, []);

  const lockEntity = useCallback(async (projectId, sceneName, editorId) => {
    if (!socketRef.current?.connected) return { ok: true };
    try {
      return await socketRef.current.timeout(2000).emitWithAck('lock_entity', { projectId, sceneName, editorId });
    } catch {
      return { ok: true };
    }
  }, []);

  const unlockEntity = useCallback((projectId, editorId = '') => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('unlock_entity', { projectId, editorId });
  }, []);

  const sendCollabOp = useCallback((projectId, sceneName, op) => {
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('collab_op', { projectId, sceneName, op });
  }, []);

  // Resolves to { ok, error } once the server has accepted or rejected the update
  const sendUpdate = useCallback(async (projectId, update) => {
    if (!socketRef.current?.connected) return { ok: false, error: 'Not connected' };
    try {
      return await socketRef.current.timeout(5000).emitWithAck('editor_update', { projectId, update });
    } catch {
      return { ok: false, error: 'No response from server' };
    }
  }, []);

  return {
    connected,
    selfSocketId,
    joinProject,
    setLiveWatch,
    sendCursor,
    sendPresence,
    lockEntity,
    unlockEntity,
    sendCollabOp,
    sendUpdate,
  };
}
