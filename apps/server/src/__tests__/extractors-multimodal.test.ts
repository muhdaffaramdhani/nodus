import { aiMapOutputSchema } from '@nodus/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import {
  ExtractionError,
  countPdfPages,
  extractDocumentWithStatus,
  extractImageMap,
  extractPptxDocument,
  prepareImageDataUrl,
  validatePdfForMultimodal,
} from '../extractors/index.js';
import { detectDocumentTypeFromContent } from '../lib/file-validation.js';
import { createLlmService } from '../llm/index.js';
import { createDocument, createSession, getDocumentById } from '../repositories/index.js';

function buildStoreZip(entries: Array<{ name: string; content: string }>): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (data: Uint8Array): number => {
    let c = 0xffffffff;
    for (const byte of data) {
      c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    const crc = crc32(dataBytes);

    const local = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(dataBytes, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

function buildMinimalPptx(slides: Array<{ bodyText: string; notesText?: string }>): Uint8Array {
  const entries: Array<{ name: string; content: string }> = [
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
        slides
          .map(
            (_, idx) =>
              `<Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>` +
              (slides[idx]?.notesText
                ? `<Override PartName="/ppt/notesSlides/notesSlide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
                : ''),
          )
          .join('') +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'ppt/presentation.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<p:sldIdLst>' +
        slides.map((_, idx) => `<p:sldId id="${256 + idx}" r:id="rId${idx + 1}"/>`).join('') +
        '</p:sldIdLst>' +
        '</p:presentation>',
    },
    {
      name: 'ppt/_rels/presentation.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        slides
          .map(
            (_, idx) =>
              `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx + 1}.xml"/>`,
          )
          .join('') +
        '</Relationships>',
    },
  ];

  slides.forEach((slide, idx) => {
    const n = idx + 1;
    entries.push({
      name: `ppt/slides/slide${n}.xml`,
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
        '<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r>' +
        `<a:t>${slide.bodyText}</a:t>` +
        '</a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    });

    if (slide.notesText) {
      entries.push({
        name: `ppt/slides/_rels/slide${n}.xml.rels`,
        content:
          '<?xml version="1.0" encoding="UTF-8"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>` +
          '</Relationships>',
      });
      entries.push({
        name: `ppt/notesSlides/notesSlide${n}.xml`,
        content:
          '<?xml version="1.0" encoding="UTF-8"?>' +
          '<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
          '<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r>' +
          `<a:t>${slide.notesText}</a:t>` +
          '</a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>',
      });
    }
  });

  return buildStoreZip(entries);
}

function makePngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(8, 13, false);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

describe('PPTX extractor & multimodal PDF/image preparation', () => {
  const testEnv = parseEnv({
    APP_MODE: 'local',
    LLM_MODE: 'mock',
    MAX_UPLOAD_PAGES: '3',
  });
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    dbCtx = await createDatabase(testEnv, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('extracts PPTX with exact slide numbers, speaker notes marked, and skips empty slides', async () => {
    const pptx = buildMinimalPptx([
      { bodyText: 'Pengantar Jaringan Komputer', notesText: 'Jelaskan model OSI.' },
      { bodyText: '   ' }, // slide 2 kosong -> dilewati
      { bodyText: 'Protokol TCP dan UDP' },
    ]);

    const res = await extractPptxDocument(pptx, {
      maxPages: 10,
      slidesPerChunk: 2,
    });

    expect(res.isEstimatedPages).toBe(false);
    expect(res.pageCount).toBe(3); // jumlah slide asli = 3
    expect(res.chunks).toHaveLength(1);
    expect(res.chunks[0]?.page).toBe(1);
    expect(res.chunks[0]?.text).toContain('[Slide 1]');
    expect(res.chunks[0]?.text).toContain('Pengantar Jaringan Komputer');
    expect(res.chunks[0]?.text).toContain('[Catatan Pembicara]: Jelaskan model OSI.');
    expect(res.chunks[0]?.text).not.toContain('[Slide 2]');
    expect(res.chunks[0]?.text).toContain('[Slide 3]');
  });

  it('rejects .ppt/.pptm and marks empty PPTX deck as failed via transitionDocumentStatus', async () => {
    expect(
      detectDocumentTypeFromContent(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'a.ppt'),
    ).toBeNull();
    expect(
      detectDocumentTypeFromContent(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'a.pptm'),
    ).toBeNull();

    await createSession('local', dbCtx.db, { id: 'sess-pptx', title: 'Sesi PPTX' });
    await createDocument('local', dbCtx.db, {
      id: 'doc-empty-pptx',
      session_id: 'sess-pptx',
      file_name: 'kosong.pptx',
      file_type: 'pptx',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: 'sessions/sess-pptx/doc-empty-pptx',
    });

    const emptyPptx = buildMinimalPptx([{ bodyText: '  ' }]);
    await expect(
      extractDocumentWithStatus('local', dbCtx.db, 'doc-empty-pptx', 'pptx', emptyPptx, testEnv),
    ).rejects.toThrow(ExtractionError);

    const failedDoc = await getDocumentById('local', dbCtx.db, 'doc-empty-pptx');
    expect(failedDoc?.status).toBe('failed');
    expect(failedDoc?.error_message).toContain('tidak mengandung teks');
  });

  it('validates image dimensions & magic bytes and extracts map via mock multimodal LLM', async () => {
    const validPng = makePngBytes(800, 600);
    const prepared = prepareImageDataUrl(validPng, 1024 * 1024, 4096);
    expect(prepared.mimeType).toBe('image/png');
    expect(prepared.dataUrl.startsWith('data:image/png;base64,')).toBe(true);

    const tooLargePng = makePngBytes(5000, 5000);
    expect(() => prepareImageDataUrl(tooLargePng, 1024 * 1024, 4096)).toThrow(ExtractionError);

    const llm = createLlmService(testEnv);
    const res = await extractImageMap(llm, validPng, { maxBytes: 1024 * 1024 });
    expect(aiMapOutputSchema.safeParse(res.data).success).toBe(true);
  });

  it('counts PDF pages and enforces MAX_UPLOAD_PAGES without PDF renderer', () => {
    const pdf3Pages = new TextEncoder().encode(
      '%PDF-1.4\n1 0 obj << /Type /Pages /Count 3 >> endobj\n' +
        '2 0 obj << /Type /Page >> endobj\n' +
        '3 0 obj << /Type /Page >> endobj\n' +
        '4 0 obj << /Type /Page >> endobj\n',
    );
    expect(countPdfPages(pdf3Pages)).toBe(3);

    const validated = validatePdfForMultimodal('doc-pdf-1', pdf3Pages, 3);
    expect(validated.pageCount).toBe(3);
    expect(validated.mimeType).toBe('application/pdf');

    expect(() => validatePdfForMultimodal('doc-pdf-1', pdf3Pages, 2)).toThrow(
      /melebihi batas maksimal 2 halaman/,
    );
  });
});
