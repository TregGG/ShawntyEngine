#!/usr/bin/env node
/**
 * ShawntyEngine Stdio -> Streamable HTTP MCP Bridge
 *
 * For MCP hosts that only support local stdio servers (e.g. older desktop clients).
 * Forwards newline-delimited JSON-RPC 2.0 messages to ShawntyEngine's /mcp endpoint.
 *
 * Environment variables:
 *   SHAWNTY_MCP_URL  (default: https://shawntyengine.centralindia.cloudapp.azure.com/mcp)
 *   SHAWNTY_API_KEY  (required: personal shw_... key from Cloud Studio -> AI Agents)
 */
const readline = require('readline');

const MCP_URL = process.env.SHAWNTY_MCP_URL || 'https://shawntyengine.centralindia.cloudapp.azure.com/mcp';
const API_KEY = (process.env.SHAWNTY_API_KEY || '').trim();

if (!API_KEY) {
  process.stderr.write('[shawnty-mcp] Missing SHAWNTY_API_KEY environment variable.\n');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
    return;
  }

  try {
    const res = await fetch(MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(parsed),
    });
    if (res.status === 202 || res.status === 204) return;
    const text = await res.text();
    if (text.trim()) process.stdout.write(`${text.trim()}\n`);
  } catch (err) {
    if (parsed && parsed.id !== undefined) {
      process.stdout.write(`${JSON.stringify({
        jsonrpc: '2.0',
        id: parsed.id,
        error: { code: -32000, message: `Bridge connection failed: ${err.message}` },
      })}\n`);
    }
  }
});
