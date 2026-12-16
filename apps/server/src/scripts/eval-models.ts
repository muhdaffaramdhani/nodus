import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { countWords } from '@nodus/shared';
import { parseEnv } from '../config/env.js';
import { extractTextDocument } from '../extractors/index.js';
import { PdfjsPageRenderer } from '../extractors/pdf-renderer.js';
import { detectDocumentTypeFromContent } from '../lib/file-validation.js';
import {
  OpenAICompatLlmProvider,
  LlmService,
  buildExtractMapPrompt,
  buildMultimodalMapPrompt,
} from '../llm/index.js';
import { aiMapOutputSchema, getAiMapJsonSchema } from '@nodus/shared';

const CANDIDATE_MODELS = ['nemotron-3.5-super-vl', 'glm-5.3', 'mimo-v2.6-pro'] as const;
const MIN_INTERVAL_MS = 2_100; // <= 30 req/menit

interface CliArgs {
  dir: string;
  maxDocs: number;
  maxPages: number;
}

function parseCliArgs(argv: string[]): CliArgs {
  let dir = existsSync('./test-docs') ? './test-docs' : '../../test-docs';
  let maxDocs = 2;
  let maxPages = 5;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      dir = argv[++i]!;
    } else if (arg === '--max-docs' && argv[i + 1]) {
      maxDocs = Math.max(1, Number.parseInt(argv[++i]!, 10) || 2);
    } else if (arg === '--max-pages' && argv[i + 1]) {
      maxPages = Math.max(1, Number.parseInt(argv[++i]!, 10) || 5);
    }
  }
  return { dir, maxDocs, maxPages };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const env = parseEnv();

  if (env.LLM_MODE !== 'live' || !env.LLM_API_KEY) {
    console.error('Set LLM_MODE=live dan LLM_API_KEY di .env lokal sebelum menjalankan evaluasi.');
    process.exit(1);
  }

  const absDir = path.resolve(args.dir);
  const allFiles = await readdir(absDir);
  const sampleFiles = allFiles.slice(0, args.maxDocs);

  if (sampleFiles.length === 0) {
    console.error('Tidak ada berkas sampel ditemukan di direktori uji.');
    process.exit(1);
  }

  const provider = new OpenAICompatLlmProvider({
    baseUrl: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    timeoutMs: env.LLM_TIMEOUT_MS,
  });

  const pdfRenderer = new PdfjsPageRenderer();
  const results: Array<{
    model: string;
    file: string;
    ok: boolean;
    attempts: number;
    durationMs: number;
    nodeCount: number;
    shortLabelRatio: number;
    tokensIn: number;
    tokensOut: number;
    error?: string;
  }> = [];

  for (const model of CANDIDATE_MODELS) {
    const modelEnv = { ...env, MODEL_EXTRACT: model, MODEL_EXTRACT_FALLBACK: undefined };
    const llm = new LlmService(provider, modelEnv);

    for (const fileName of sampleFiles) {
      const filePath = path.join(absDir, fileName);
      const bytes = new Uint8Array(await readFile(filePath));
      const fileType = detectDocumentTypeFromContent(bytes, fileName);
      if (!fileType) {
        continue;
      }

      const startedAt = Date.now();
      try {
        let messages;
        if (fileType === 'pdf') {
          const rendered = await pdfRenderer.renderPages(bytes, {
            maxPages: args.maxPages,
            scale: env.PDF_RENDER_SCALE,
            maxPixelsPerPage: env.PDF_MAX_RENDER_PIXELS,
            maxDimension: env.MAX_IMAGE_DIMENSION,
          });
          messages = buildMultimodalMapPrompt(rendered.pages);
        } else if (fileType === 'txt' || fileType === 'docx' || fileType === 'pptx') {
          const extracted = await extractTextDocument(fileType, bytes, {
            maxPages: args.maxPages,
          });
          messages = buildExtractMapPrompt(extracted.chunks[0]!.text);
        } else {
          continue;
        }

        const res = await llm.generateStructured({
          task: 'extract',
          messages,
          schema: aiMapOutputSchema,
          schemaName: 'ai_map',
          jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
          temperature: 0.2,
        });

        const validLabels = res.data.nodes.filter((n) => countWords(n.label) <= 6).length;
        results.push({
          model,
          file: fileName,
          ok: true,
          attempts: res.attempts,
          durationMs: Date.now() - startedAt,
          nodeCount: res.data.nodes.length,
          shortLabelRatio: res.data.nodes.length > 0 ? validLabels / res.data.nodes.length : 0,
          tokensIn: res.tokens_in,
          tokensOut: res.tokens_out,
        });
      } catch (err) {
        results.push({
          model,
          file: fileName,
          ok: false,
          attempts: 0,
          durationMs: Date.now() - startedAt,
          nodeCount: 0,
          shortLabelRatio: 0,
          tokensIn: 0,
          tokensOut: 0,
          error: err instanceof Error ? err.message : 'Gagal evaluasi',
        });
      }

      // Hormati batas 30 req/menit
      await sleep(MIN_INTERVAL_MS);
    }
  }

  const outDir = path.resolve(env.LOCAL_DATA_DIR, 'eval-results');
  await mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `eval-${Date.now()}.json`);
  await writeFile(
    outPath,
    JSON.stringify({ evaluatedAt: new Date().toISOString(), results }, null, 2),
  );

  console.log(`Evaluasi selesai (${results.length} run). Ringkasan tersimpan di: ${outPath}`);
}

main().catch((err: unknown) => {
  console.error('Evaluasi model gagal:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
