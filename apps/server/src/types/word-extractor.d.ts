declare module 'word-extractor' {
  class WordExtractor {
    extract(source: string | Buffer): Promise<{
      getBody(): string;
      getFootnotes?(): string;
      getHeaders?(): string;
    }>;
  }
  export default WordExtractor;
}
