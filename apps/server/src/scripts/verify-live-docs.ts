import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { aiMapOutputSchema, countWords, getAiMapJsonSchema } from '@nodus/shared';
import { parseEnv } from '../config/env.js';
import { extractTextDocument } from '../extractors/index.js';
import { PdfjsPageRenderer } from '../extractors/pdf-renderer.js';
import { detectDocumentTypeFromContent } from '../lib/file-validation.js';
import {
  LlmService,
  OpenAICompatLlmProvider,
  buildExtractMapPrompt,
  buildMultimodalMapPrompt,
} from '../llm/index.js';

const MIN_INTERVAL_MS = 2_100; // <= 30 req/menit

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const env = parseEnv();
  const dir = existsSync('./test-docs') ? './test-docs' : '../../test-docs';
  if (!existsSync(dir)) {
    console.error(`Folder test-docs tidak ditemukan di ${path.resolve(dir)}`);
    process.exit(1);
  }

  const files = (await readdir(dir)).sort();
  if (files.length === 0) {
    console.error('Folder test-docs kosong.');
    process.exit(1);
  }

  if (env.LLM_MODE !== 'live' || !env.LLM_API_KEY) {
    console.error('Set LLM_MODE=live dan LLM_API_KEY di .env lokal sebelum menjalankan uji live.');
    process.exit(1);
  }

  const provider = new OpenAICompatLlmProvider({
    baseUrl: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    timeoutMs: env.LLM_TIMEOUT_MS,
  });
  const llm = new LlmService(provider, env);
  const renderer = new PdfjsPageRenderer();
  const model = env.MODEL_EXTRACT;
  const fallbackModel = env.MODEL_EXTRACT_FALLBACK ?? '-';

  console.log(
    `Menjalankan uji live berurutan untuk ${files.length} dokumen (model: ${model}, cadangan: ${fallbackModel})`,
  );

  const results: Array<Record<string, unknown>> = [];
  let lastRequestAt = 0;

  for (const fileName of files) {
    const filePath = path.join(dir, fileName);
    const bytes = new Uint8Array(await readFile(filePath));
    const fileType = detectDocumentTypeFromContent(bytes, fileName);
    if (!fileType) {
      results.push({ file: fileName, status: 'skipped', reason: 'Tipe berkas tidak didukung' });
      continue;
    }

    const elapsedSinceLast = Date.now() - lastRequestAt;
    if (lastRequestAt > 0 && elapsedSinceLast < MIN_INTERVAL_MS) {
      await sleep(MIN_INTERVAL_MS - elapsedSinceLast);
    }

    const startedAt = Date.now();
    try {
      let messages;
      if (fileType === 'pdf') {
        const rendered = await renderer.renderPages(bytes, {
          maxPages: Math.min(8, env.MAX_UPLOAD_PAGES),
          scale: env.PDF_RENDER_SCALE,
          maxPixelsPerPage: env.PDF_MAX_RENDER_PIXELS,
          maxDimension: env.MAX_IMAGE_DIMENSION,
        });
        messages = buildMultimodalMapPrompt(rendered.pages);
      } else if (fileType === 'image') {
        const mime = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
        const dataUrl = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
        messages = buildMultimodalMapPrompt([{ page: 1, dataUrl }]);
      } else {
        const extracted = await extractTextDocument(fileType, bytes, {
          maxPages: env.MAX_UPLOAD_PAGES,
        });
        messages = buildExtractMapPrompt(extracted.chunks[0]?.text ?? '');
      }

      lastRequestAt = Date.now();
      const response = await llm.generateStructured({
        task: 'extract',
        messages,
        schema: aiMapOutputSchema,
        schemaName: 'ai_map',
        jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
        temperature: 0.2,
      });

      const maxLabelWords = Math.max(0, ...response.data.nodes.map((n) => countWords(n.label)));
      results.push({
        file: fileName,
        fileType,
        status: 'ok',
        modelUsed: model,
        durationMs: Date.now() - startedAt,
        nodesCount: response.data.nodes.length,
        linksCount: response.data.links.length,
        maxLabelWords,
        tokensIn: response.tokens_in,
        tokensOut: response.tokens_out,
      });
      console.log(`✓ ${fileName}: ${response.data.nodes.length} simpul (${model})`);
    } catch (err) {
      results.push({
        file: fileName,
        fileType,
        status: 'error',
        durationMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : 'Gagal',
      });
      console.error(`✗ ${fileName}: gagal diproses`);
    }
  }

  const outDir = path.resolve('./data/eval-results');
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `live-verify-${Date.now()}.json`);
  await writeFile(outPath, JSON.stringify({ model, fallbackModel, results }, null, 2), 'utf8');
  console.log(`Ringkasan tersimpan di ${outPath}`);
}

void main();
