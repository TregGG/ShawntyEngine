import { useState, useEffect, useCallback } from 'react';
import {
  X,
  Bot,
  KeyRound,
  Copy,
  Check,
  Trash2,
  AlertCircle,
  Plus,
  Terminal,
  Plug,
} from 'lucide-react';
import { API_URL } from '../api';
import { editorApi } from './editorApi';
import './editor.css';

function getMcpEndpointUrl() {
  if (API_URL && /^https?:\/\//i.test(API_URL)) {
    return `${API_URL.replace(/\/+$/, '')}/mcp`;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/mcp`;
  }
  return 'https://shawntyengine.centralindia.cloudapp.azure.com/mcp';
}

function formatKeyDate(raw) {
  if (!raw) return 'Never used';
  const d = new Date(raw.includes('T') ? raw : `${raw}Z`);
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function McpPanel({ active = true }) {
  const [keys, setKeys] = useState([]);
  const [loading, setLoading] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState(null); // { id, name, key, keyPrefix }
  const [confirmRevokeId, setConfirmRevokeId] = useState(null);
  const [revokingId, setRevokingId] = useState(null);
  const [clientTab, setClientTab] = useState('http'); // 'http' | 'claude' | 'stdio'
  const [copiedWhat, setCopiedWhat] = useState('');
  const [error, setError] = useState('');

  const mcpUrl = getMcpEndpointUrl();
  const displayToken = newKey?.key || 'shw_YOUR_API_KEY_HERE';

  const loadKeys = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await editorApi.listApiKeys();
      setKeys(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Could not load API keys.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) {
      setConfirmRevokeId(null);
      loadKeys();
    }
  }, [active, loadKeys]);

  const copyText = async (tag, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhat(tag);
      setTimeout(() => setCopiedWhat((cur) => (cur === tag ? '' : cur)), 2000);
    } catch {
      setError('Clipboard access was blocked. Copy the text manually.');
    }
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError('');
    try {
      const created = await editorApi.createApiKey(keyName.trim() || 'AI Agent Key');
      setNewKey(created);
      setKeyName('');
      await loadKeys();
    } catch (err) {
      setError(err.message || 'Could not create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id) => {
    setRevokingId(id);
    setError('');
    try {
      await editorApi.revokeApiKey(id);
      if (newKey?.id === id) setNewKey(null);
      setConfirmRevokeId(null);
      setKeys((prev) => prev.filter((k) => k.id !== id));
    } catch (err) {
      setError(err.message || 'Could not revoke API key.');
    } finally {
      setRevokingId(null);
    }
  };

  const httpSnippet = JSON.stringify({
    mcpServers: {
      shawnty: {
        url: mcpUrl,
        headers: {
          Authorization: `Bearer ${displayToken}`,
        },
      },
    },
  }, null, 2);

  const claudeCliSnippet = `claude mcp add --transport http shawnty "${mcpUrl}" --header "Authorization: Bearer ${displayToken}"`;

  const stdioSnippet = JSON.stringify({
    mcpServers: {
      shawnty: {
        command: 'node',
        args: ['/path/to/ShawntyEngine/cloud/mcp/stdio-bridge.js'],
        env: {
          SHAWNTY_MCP_URL: mcpUrl,
          SHAWNTY_API_KEY: displayToken,
        },
      },
    },
  }, null, 2);

  const activeSnippet = clientTab === 'claude' ? claudeCliSnippet : clientTab === 'stdio' ? stdioSnippet : httpSnippet;

  return (
    <div className="ed-mcp-panel">
      {/* Endpoint Summary */}
      <div className="ed-mcp-endpoint-row">
        <div className="ed-mcp-endpoint-meta">
          <span className="ed-mcp-label">MCP Server Endpoint</span>
          <code className="ed-mcp-url">{mcpUrl}</code>
        </div>
      </div>

      {error && (
        <div className="ed-banner is-error" role="alert">
          <AlertCircle size={14} />
          <span>{error}</span>
        </div>
      )}

      {/* Copy-Once Newly Minted Key Reveal */}
      {newKey && (
        <div className="ed-mcp-reveal" role="status">
          <div className="ed-mcp-reveal-head">
            <KeyRound size={14} />
            <strong>Copy your new key &ldquo;{newKey.name}&rdquo; now</strong>
            <span>Shown once and never stored in plaintext.</span>
          </div>
          <div className="ed-mcp-reveal-row">
            <code className="ed-mcp-secret">{newKey.key}</code>
            <button
              type="button"
              className="ed-btn ed-btn-primary ed-btn-xs"
              onClick={() => copyText('secret', newKey.key)}
            >
              {copiedWhat === 'secret' ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedWhat === 'secret' ? 'Copied' : 'Copy Key'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Create Key + Active Keys List */}
      <div className="ed-mcp-section">
        <div className="ed-mcp-section-head">
          <span>Personal API Keys</span>
          <span className="ed-mcp-count">{keys.length} / 10</span>
        </div>

        <form className="ed-mcp-create-row" onSubmit={handleCreateKey}>
          <input
            type="text"
            className="ed-input ed-input-sm"
            placeholder="Key label (e.g. Cursor Laptop, Claude Code)"
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            maxLength={60}
            aria-label="New API key label"
          />
          <button type="submit" className="ed-btn ed-btn-primary ed-btn-xs" disabled={creating}>
            <Plus size={12} />
            <span>{creating ? 'Creating...' : 'Create Key'}</span>
          </button>
        </form>

        {loading && keys.length === 0 ? (
          <div className="ed-mcp-empty">Loading API keys...</div>
        ) : keys.length === 0 ? (
          <div className="ed-mcp-empty">
            No API keys yet. Create a key above to connect Claude Code, Cursor, VS Code, or Antigravity to your projects.
          </div>
        ) : (
          <ul className="ed-mcp-key-list">
            {keys.map((k) => {
              const confirming = confirmRevokeId === k.id;
              return (
                <li key={k.id} className="ed-mcp-key-row">
                  <div className="ed-mcp-key-info">
                    <span className="ed-mcp-key-name">{k.name}</span>
                    <span className="ed-mcp-key-sub">
                      <code>{k.keyPrefix}••••••••</code> · Created {formatKeyDate(k.createdAt)} · {k.lastUsedAt ? `Used ${formatKeyDate(k.lastUsedAt)}` : 'Never used'}
                    </span>
                  </div>
                  {confirming ? (
                    <div className="ed-mcp-revoke-confirm">
                      <button
                        type="button"
                        className="ed-btn ed-btn-secondary ed-btn-xs"
                        onClick={() => setConfirmRevokeId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="ed-btn ed-btn-danger ed-btn-xs"
                        disabled={revokingId === k.id}
                        onClick={() => handleRevoke(k.id)}
                        title="Agents using this key will lose access immediately"
                      >
                        {revokingId === k.id ? 'Revoking...' : 'Confirm Revoke'}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="ed-btn ed-btn-ghost ed-btn-xs"
                      onClick={() => setConfirmRevokeId(k.id)}
                      title="Revoke key — agents using it will lose access immediately"
                    >
                      <Trash2 size={12} />
                      <span>Revoke</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Ready-to-Paste Client Setup */}
      <div className="ed-mcp-section">
        <div className="ed-mcp-section-head">
          <span>Agent Setup</span>
          <div className="ed-btn-segmented" role="tablist" aria-label="MCP client setup format">
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'http'}
              className={`ed-btn ed-btn-xs ${clientTab === 'http' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setClientTab('http')}
            >
              <Plug size={11} />
              <span>HTTP MCP</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'claude'}
              className={`ed-btn ed-btn-xs ${clientTab === 'claude' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setClientTab('claude')}
            >
              <Terminal size={11} />
              <span>Claude Code</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={clientTab === 'stdio'}
              className={`ed-btn ed-btn-xs ${clientTab === 'stdio' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setClientTab('stdio')}
            >
              <span>Stdio Bridge</span>
            </button>
          </div>
        </div>

        <div className="ed-mcp-code-wrap">
          <pre className="ed-mcp-code"><code>{activeSnippet}</code></pre>
          <button
            type="button"
            className="ed-btn ed-btn-secondary ed-btn-xs ed-mcp-copy-code"
            onClick={() => copyText('snippet', activeSnippet)}
          >
            {copiedWhat === 'snippet' ? <Check size={12} /> : <Copy size={12} />}
            <span>{copiedWhat === 'snippet' ? 'Copied' : 'Copy Setup'}</span>
          </button>
        </div>

        <p className="ed-mcp-hint">
          Connected agents get 18 game-building tools and live server logs. They also read the <code>shawnty://guide</code> reference automatically.
        </p>
      </div>
    </div>
  );
}

export default function McpModal({ open, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div
        className="ed-modal ed-mcp-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Connect AI Agent (MCP)"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <Bot size={16} className="ed-accent-icon" />
            <h2>Connect AI Agent (MCP)</h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>
        <div className="ed-modal-body ed-mcp-modal-body">
          <McpPanel active={open} />
        </div>
      </div>
    </div>
  );
}
