import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import {
  ExtractionError,
  assertSafeZipUncompressedSize,
  chunkSections,
  extractDocumentWithStatus,
  extractTextDocument,
  extractTxtSections,
  splitIndonesianSentences,
} from '../extractors/index.js';
import { createDocument, createSession, getDocumentById } from '../repositories/index.js';

/** Membangun arsip ZIP store (tanpa kompresi) minimal untuk membuat DOCX uji yang valid. */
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

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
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

function buildMinimalDocx(documentXmlBody: string): Uint8Array {
  return buildStoreZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'word/document.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body>${documentXmlBody}</w:body>` +
        '</w:document>',
    },
  ]);
}

describe('extractors (TXT & DOCX) and Indonesian chunker', () => {
  const testEnv = parseEnv({
    APP_MODE: 'local',
    MAX_UPLOAD_PAGES: '5',
    CHUNK_TARGET_CHARS: '600',
    CHARS_PER_PAGE: '2000',
  });
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    dbCtx = await createDatabase(testEnv, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('handles UTF-8 BOM in TXT and rejects invalid UTF-8 bytes', () => {
    const textBytes = new TextEncoder().encode('Paragraf pertama.\n\nParagraf kedua.');
    const withBom = new Uint8Array(3 + textBytes.length);
    withBom.set([0xef, 0xbb, 0xbf], 0);
    withBom.set(textBytes, 3);

    const sections = extractTxtSections(withBom);
    expect(sections[0]?.paragraphs).toEqual(['Paragraf pertama.', 'Paragraf kedua.']);

    const invalidUtf8 = new Uint8Array([0xff, 0xfe, 0x80, 0x81]);
    expect(() => extractTxtSections(invalidUtf8)).toThrow(ExtractionError);
  });

  it('splits Indonesian sentences safely across abbreviations, decimal numbers, and long period-less paragraphs', () => {
    const text =
      'Prof. Dr. Budi membahas Gambar 2.1 tentang indeks, tabel, dll. pada versi 3.5. Mahasiswa yg. hadir mencatat dst. lalu berdiskusi!';
    const sentences = splitIndonesianSentences(text);
    expect(sentences).toEqual([
      'Prof. Dr. Budi membahas Gambar 2.1 tentang indeks, tabel, dll. pada versi 3.5.',
      'Mahasiswa yg. hadir mencatat dst. lalu berdiskusi!',
    ]);

    // Paragraf sangat panjang tanpa tanda titik harus terpotong di batas kata tanpa melebihi targetChars
    const longNoDots = Array.from({ length: 120 }, () => 'katapanjang').join(' ');
    const { chunks } = chunkSections([{ paragraphs: [longNoDots] }], {
      targetChars: 300,
      charsPerPage: 2000,
    });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(300);
    }
  });

  it('extracts DOCX headings and paragraphs, and enforces page limit', async () => {
    const docxBytes = buildMinimalDocx(
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Bab 1 Pengantar</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>Basis data relasional menyimpan data dalam tabel.</w:t></w:r></w:p>',
    );

    const result = await extractTextDocument('docx', docxBytes, {
      maxPages: 10,
      chunkTargetChars: 12_000,
      charsPerPage: 2_000,
    });

    expect(result.isEstimatedPages).toBe(true);
    expect(result.pageCount).toBe(1);
    expect(result.chunks[0]?.text).toContain('Bab 1 Pengantar');
    expect(result.chunks[0]?.text).toContain('Basis data relasional');
  });

  it('rejects zip-bomb DOCX headers before decompression', () => {
    const docxBytes = buildMinimalDocx('<w:p><w:r><w:t>Normal</w:t></w:r></w:p>');
    // Ubah uncompressedSize pada Central Directory header (PK\x01\x02 + 24) menjadi 100 MB
    const mutated = new Uint8Array(docxBytes);
    for (let i = 0; i <= mutated.length - 46; i++) {
      if (
        mutated[i] === 0x50 &&
        mutated[i + 1] === 0x4b &&
        mutated[i + 2] === 0x01 &&
        mutated[i + 3] === 0x02
      ) {
        new DataView(mutated.buffer).setUint32(i + 24, 100 * 1024 * 1024, true);
        break;
      }
    }

    expect(() => assertSafeZipUncompressedSize(mutated, 10 * 1024 * 1024)).toThrow(ExtractionError);
  });

  it('transitions document status to failed when DOCX contains no readable text or exceeds MAX_UPLOAD_PAGES', async () => {
    await createSession('local', dbCtx.db, { id: 'sess-ext', title: 'Sesi Ekstraksi' });

    const emptyTextDocx = buildMinimalDocx('<w:p><w:r><w:t>   </w:t></w:r></w:p>');
    await createDocument('local', dbCtx.db, {
      id: 'doc-empty-docx',
      session_id: 'sess-ext',
      file_name: 'gambar-saja.docx',
      file_type: 'docx',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: 'sessions/sess-ext/doc-empty-docx',
    });

    await expect(
      extractDocumentWithStatus(
        'local',
        dbCtx.db,
        'doc-empty-docx',
        'docx',
        emptyTextDocx,
        testEnv,
      ),
    ).rejects.toThrow(ExtractionError);

    const failedDoc = await getDocumentById('local', dbCtx.db, 'doc-empty-docx');
    expect(failedDoc?.status).toBe('failed');
    expect(failedDoc?.error_message).toContain('tidak mengandung teks');

    // Dokumen TXT melebihi MAX_UPLOAD_PAGES (= 5 di testEnv, > 10.000 char)
    const hugeTxt = new TextEncoder().encode(
      'Kalimat panjang untuk menguji batas halaman. '.repeat(300),
    );
    await expect(
      extractTextDocument('txt', hugeTxt, {
        maxPages: testEnv.MAX_UPLOAD_PAGES,
        charsPerPage: testEnv.CHARS_PER_PAGE,
      }),
    ).rejects.toThrow(/melebihi batas maksimal 5 halaman/);
  });
});
