import { describe, expect, it } from 'vitest';
import { aiMapOutputSchema, getAiMapJsonSchema } from '../../index.js';

const validMap = {
  nodes: [
    {
      temp_id: 'n1',
      parent_temp_id: null,
      label: 'Pengantar Basis Data',
      detail: 'Konsep dasar penyimpanan data terstruktur.',
      source: { page: 1 },
    },
    {
      temp_id: 'n2',
      parent_temp_id: 'n1',
      label: 'Model Relasional',
      detail: 'Data disimpan dalam tabel berelasi.',
      source: { page: 2 },
    },
    {
      temp_id: 'n3',
      parent_temp_id: 'n1',
      label: 'Bahasa Kueri SQL',
      detail: 'Bahasa standar untuk manipulasi tabel.',
      source: { page: 3 },
    },
  ],
  links: [{ from: 'n3', to: 'n2', label: 'mengakses' }],
};

describe('aiMapOutputSchema (5.1)', () => {
  it('accepts valid map with 1 root and cross-links', () => {
    const res = aiMapOutputSchema.safeParse(validMap);
    expect(res.success).toBe(true);
  });

  it('generates JSON schema via z.toJSONSchema', () => {
    const schema = getAiMapJsonSchema();
    expect(schema).toHaveProperty('type', 'object');
    expect(schema).toHaveProperty('properties.nodes');
  });

  it('rejects label with more than 6 words or >60 chars', () => {
    const tooManyWords = structuredClone(validMap);
    tooManyWords.nodes[0]!.label = 'Satu Dua Tiga Empat Lima Enam Tujuh';
    expect(aiMapOutputSchema.safeParse(tooManyWords).success).toBe(false);

    const tooLongChars = structuredClone(validMap);
    tooLongChars.nodes[0]!.label = 'A'.repeat(61);
    expect(aiMapOutputSchema.safeParse(tooLongChars).success).toBe(false);
  });

  it('rejects detail >400 chars or missing/invalid source page', () => {
    const longDetail = structuredClone(validMap);
    longDetail.nodes[0]!.detail = 'x'.repeat(401);
    expect(aiMapOutputSchema.safeParse(longDetail).success).toBe(false);

    const badPage = structuredClone(validMap);
    badPage.nodes[0]!.source.page = 0;
    expect(aiMapOutputSchema.safeParse(badPage).success).toBe(false);
  });

  it('rejects more than 60 nodes', () => {
    const nodes = Array.from({ length: 61 }, (_, i) => ({
      temp_id: `n${i + 1}`,
      parent_temp_id: i === 0 ? null : 'n1',
      label: `Konsep ${i + 1}`,
      detail: 'Ringkasan konsep.',
      source: { page: 1 },
    }));
    expect(aiMapOutputSchema.safeParse({ nodes, links: [] }).success).toBe(false);
  });

  it('rejects 0 roots or 2 roots', () => {
    const zeroRoots = structuredClone(validMap);
    zeroRoots.nodes[0]!.parent_temp_id = 'n2';
    expect(aiMapOutputSchema.safeParse(zeroRoots).success).toBe(false);

    const twoRoots = structuredClone(validMap);
    twoRoots.nodes[1]!.parent_temp_id = null;
    expect(aiMapOutputSchema.safeParse(twoRoots).success).toBe(false);
  });

  it('rejects cycle in parent_temp_id hierarchy', () => {
    const cyclic = {
      nodes: [
        {
          temp_id: 'n1',
          parent_temp_id: null,
          label: 'Root',
          detail: 'Root node.',
          source: { page: 1 },
        },
        {
          temp_id: 'n2',
          parent_temp_id: 'n3',
          label: 'Node Dua',
          detail: 'Detail.',
          source: { page: 1 },
        },
        {
          temp_id: 'n3',
          parent_temp_id: 'n2',
          label: 'Node Tiga',
          detail: 'Detail.',
          source: { page: 1 },
        },
      ],
      links: [],
    };
    expect(aiMapOutputSchema.safeParse(cyclic).success).toBe(false);
  });

  it('rejects self-loop or unknown IDs in links', () => {
    const selfLoop = structuredClone(validMap);
    selfLoop.links = [{ from: 'n2', to: 'n2', label: 'self' }];
    expect(aiMapOutputSchema.safeParse(selfLoop).success).toBe(false);

    const unknownId = structuredClone(validMap);
    unknownId.links = [{ from: 'n2', to: 'n99', label: 'invalid' }];
    expect(aiMapOutputSchema.safeParse(unknownId).success).toBe(false);
  });
});
