import { describe, expect, it } from 'vitest';
import {
  buildExportJson,
  buildMapMarkdown,
  buildMapSvg,
  computePngExportScale,
  escapeMarkdownText,
  escapeXmlText,
  sanitizeExportFileName,
  wrapLabelLines,
} from '../map-export';

describe('map-export utilities', () => {
  it('buildExportJson mengekspor struktur bersih tanpa user_id, session_id, atau source_doc_id', () => {
    const payload = buildExportJson('Basis Data <2026>', {
      nodes: [
        {
          id: 'r1',
          parent_id: null,
          label: 'Basis Data',
          detail: 'Konsep inti.',
          level: 0,
          source_doc_id: null,
          source_page: null,
          edited_by_user: true,
          pos_x: 10,
          pos_y: 20,
        },
        {
          id: 'c1',
          parent_id: 'r1',
          label: 'Indeks B-Tree',
          detail: 'Struktur pohon.',
          level: 1,
          source_doc_id: 'doc-secret',
          source_page: 4,
          edited_by_user: false,
          pos_x: 300,
          pos_y: 50,
        },
      ],
      links: [{ id: 'l1', from_node: 'r1', to_node: 'c1', label: 'memiliki' }],
    });

    expect(payload.format).toBe('nodus-map');
    expect(payload.version).toBe(1);
    const jsonText = JSON.stringify(payload);
    expect(jsonText).not.toContain('doc-secret');
    expect(jsonText).not.toContain('user_id');
    expect(jsonText).not.toContain('session_id');
    expect(jsonText).not.toContain('storage_path');
  });

  it('buildMapSvg meng-escape markup/script, membedakan garis hierarki dan link, serta menyertakan latar belakang', () => {
    const { svg, width, height } = buildMapSvg('Peta <script>alert(1)</script>', {
      nodes: [
        {
          id: 'r1',
          parent_id: null,
          label: 'Root <script>xss</script>',
          detail: 'Detail & "kutipan"',
          level: 0,
        },
        {
          id: 'c1',
          parent_id: 'r1',
          label: 'Cabang & "Satu"',
          detail: '',
          level: 1,
        },
        {
          id: 'c2',
          parent_id: 'r1',
          label: 'Cabang Dua',
          detail: '',
          level: 1,
        },
      ],
      links: [{ id: 'l1', from_node: 'c1', to_node: 'c2', label: 'terkait <tag>' }],
    });

    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;xss&lt;/script&gt;');
    expect(svg).toContain('&lt;tag&gt;');
    expect(svg).toContain('stroke-dasharray="6 4"');
    expect(svg).toContain('fill="#f8fafc"');
  });

  it('escapeXmlText, wrapLabelLines, sanitizeExportFileName, dan computePngExportScale bekerja konsisten', () => {
    expect(escapeXmlText(`A & B <C> "D" 'E'`)).toBe(
      'A &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;',
    );
    expect(wrapLabelLines('Satu Dua Tiga Empat Lima Enam Tujuh', 12, 2)).toHaveLength(2);
    expect(sanitizeExportFileName('  Basis Data: Pertemuan #1! ')).toBe('basis-data-pertemuan-1');
    expect(computePngExportScale(800, 600)).toBe(2);
    expect(computePngExportScale(50000, 50000)).toBeNull();
  });

  it('buildMapMarkdown mengekspor daftar bersarang, meng-escape Markdown, menyertakan sumber/manual, dan bebas data internal', () => {
    const md = buildMapMarkdown({
      sessionTitle: 'Sesi #1 *Basis Data*',
      documents: [{ id: 'doc-1', file_name: 'kuliah.pdf', file_type: 'pdf' }],
      mapData: {
        nodes: [
          {
            id: 'r1',
            parent_id: null,
            label: 'Basis Data',
            detail: 'Inti materi.',
            level: 0,
            source_doc_id: 'doc-1',
            source_page: 2,
          },
          {
            id: 'c1',
            parent_id: 'r1',
            label: 'Indeks [B-Tree] *Cepat*',
            detail: 'Baris 1\n# Heading palsu',
            level: 1,
            source_doc_id: null,
            source_page: null,
          },
        ],
        links: [{ id: 'l1', from_node: 'r1', to_node: 'c1', label: 'memiliki' }],
      },
    });

    expect(md).toContain('# Sesi \\#1 \\*Basis Data\\*');
    expect(md).toContain('- **Basis Data** — Inti materi. *(Sumber: kuliah.pdf, hlm 2)*');
    expect(md).toContain(
      '  - **Indeks \\[B\\-Tree\\] \\*Cepat\\*** — Baris 1 \\# Heading palsu *(Sumber: dibuat manual)*',
    );
    expect(md).toContain('## Hubungan Lintas-Cabang');
    expect(md).not.toContain('user_id');
    expect(md).not.toContain('session_id');
    expect(md).not.toContain('doc-1');
    expect(escapeMarkdownText('`kode` & *teks*')).toBe('\\`kode\\` & \\*teks\\*');
  });
});
