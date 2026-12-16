export interface ExtractedSection {
  heading?: string;
  paragraphs: string[];
}

export interface ExtractedChunk {
  index: number;
  page: number;
  text: string;
}

export interface ExtractionResult {
  chunks: ExtractedChunk[];
  pageCount: number;
  isEstimatedPages: boolean;
}

export class ExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionError';
  }
}
