import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAP_EXPORT_FORMAT,
  MAP_EXPORT_VERSION,
  MAX_IMPORT_JSON_BYTES,
  MAX_MANUAL_NODES_PER_MAP,
} from '@nodus/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { LlmService } from '../llm/client.js';
import { listLinksBySession, listNodesBySession } from '../repositories/index.js';

describe('POST /api/sessions/import-json (Task 4.4)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let storage: LocalStorageProvider;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-import-'));
    storage = new LocalStorageProvider(tempDir);
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeApp() {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-1';
        return { userId, role: 'user' };
      },
    };
    const llm = new LlmService(
      {
        async generate() {
          return { text: '{}', tokens_in: 1, tokens_out: 1, model: 'mock' };
        },
      },
      localEnv,
    );
    return createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm,
    });
  }

  it('mengimpor JSON valid menjadi sesi baru dengan ID dipetakan ulang, struktur identik, dan isolasi user', async () => {
    const app = makeApp();
    const payload = {
      format: MAP_EXPORT_FORMAT,
      version: MAP_EXPORT_VERSION,
      title: 'Peta Impor Algoritma',
      nodes: [
        {
          id: 'old-root',
          parent_id: null,
          label: 'Algoritma',
          detail: 'Konsep utama.',
          level: 0,
          pos_x: 50,
          pos_y: 100,
        },
        {
          id: 'old-c1',
          parent_id: 'old-root',
          label: 'Sorting',
          detail: 'Pengurutan.',
          level: 1,
          pos_x: 320,
          pos_y: 60,
        },
        {
          id: 'old-c2',
          parent_id: 'old-root',
          label: 'Searching',
          detail: 'Pencarian.',
          level: 1,
          pos_x: 320,
          pos_y: 180,
        },
      ],
      links: [{ from_node: 'old-c1', to_node: 'old-c2', label: 'melengkapi' }],
    };

    const res = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify(payload),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      session: { id: string; user_id: string; title: string };
      imported_nodes_count: number;
      imported_links_count: number;
    };
    expect(body.session.user_id).toBe('user-1');
    expect(body.session.title).toBe('Peta Impor Algoritma');
    expect(body.imported_nodes_count).toBe(3);
    expect(body.imported_links_count).toBe(1);

    // ID harus dibuat ulang oleh server, bukan memakai old-root
    const savedNodes = await listNodesBySession('user-1', dbCtx.db, body.session.id);
    expect(savedNodes).toHaveLength(3);
    expect(savedNodes.some((n) => n.id === 'old-root')).toBe(false);
    expect(savedNodes.every((n) => n.source_doc_id === null && n.source_page === null)).toBe(true);
    expect(savedNodes.every((n) => n.edited_by_user === true)).toBe(true);

    const savedRoot = savedNodes.find((n) => n.parent_id === null);
    expect(savedRoot?.label).toBe('Algoritma');
    expect(savedRoot?.pos_x).toBe(50);
    expect(savedRoot?.pos_y).toBe(100);

    const savedLinks = await listLinksBySession('user-1', dbCtx.db, body.session.id);
    expect(savedLinks).toHaveLength(1);
    expect(savedLinks[0]?.label).toBe('melengkapi');

    // User B tidak bisa mengakses peta hasil impor User A
    const otherMap = await app.request(`/api/sessions/${body.session.id}/map`, {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherMap.status).toBe(404);
  });

  it('menolak JSON rusak, versi tidak didukung, dua root, siklus, ID ganda, batas simpul, dan ukuran > 2 MB', async () => {
    const app = makeApp();

    const invalidJson = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: '{rusak',
    });
    expect(invalidJson.status).toBe(400);

    const badVersion = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ format: 'nodus-map', version: 99, title: 'X', nodes: [] }),
    });
    expect(badVersion.status).toBe(400);

    const twoRoots = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        format: MAP_EXPORT_FORMAT,
        version: MAP_EXPORT_VERSION,
        title: 'Dua Root',
        nodes: [
          { id: 'r1', parent_id: null, label: 'Root 1', detail: '', level: 0, pos_x: 0, pos_y: 0 },
          { id: 'r2', parent_id: null, label: 'Root 2', detail: '', level: 0, pos_x: 0, pos_y: 0 },
        ],
      }),
    });
    expect(twoRoots.status).toBe(400);

    const cycleRes = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        format: MAP_EXPORT_FORMAT,
        version: MAP_EXPORT_VERSION,
        title: 'Siklus',
        nodes: [
          { id: 'r1', parent_id: null, label: 'Root', detail: '', level: 0, pos_x: 0, pos_y: 0 },
          { id: 'a', parent_id: 'b', label: 'A', detail: '', level: 1, pos_x: 0, pos_y: 0 },
          { id: 'b', parent_id: 'a', label: 'B', detail: '', level: 2, pos_x: 0, pos_y: 0 },
        ],
      }),
    });
    expect(cycleRes.status).toBe(400);

    const dupIdRes = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        format: MAP_EXPORT_FORMAT,
        version: MAP_EXPORT_VERSION,
        title: 'ID Ganda',
        nodes: [
          { id: 'r1', parent_id: null, label: 'Root', detail: '', level: 0, pos_x: 0, pos_y: 0 },
          { id: 'r1', parent_id: 'r1', label: 'Ganda', detail: '', level: 1, pos_x: 0, pos_y: 0 },
        ],
      }),
    });
    expect(dupIdRes.status).toBe(400);

    const tooManyNodes = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        format: MAP_EXPORT_FORMAT,
        version: MAP_EXPORT_VERSION,
        title: 'Terlalu Banyak',
        nodes: [
          { id: 'r', parent_id: null, label: 'Root', detail: '', level: 0, pos_x: 0, pos_y: 0 },
          ...Array.from({ length: MAX_MANUAL_NODES_PER_MAP }, (_, i) => ({
            id: `n-${i}`,
            parent_id: 'r',
            label: `Simpul ${i}`,
            detail: '',
            level: 1,
            pos_x: 0,
            pos_y: 0,
          })),
        ],
      }),
    });
    expect(tooManyNodes.status).toBe(400);

    const oversized = ' '.repeat(MAX_IMPORT_JSON_BYTES + 10);
    const tooLargeRes = await app.request('/api/sessions/import-json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: oversized,
    });
    expect(tooLargeRes.status).toBe(413);
  });
});
