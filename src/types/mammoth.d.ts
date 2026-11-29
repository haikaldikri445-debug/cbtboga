declare module 'mammoth' {
  export interface MammothResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }

  export interface MammothInput {
    buffer?: Buffer;
    arrayBuffer?: ArrayBuffer;
    path?: string;
  }

  export function convertToHtml(
    input: MammothInput,
    options?: Record<string, unknown>
  ): Promise<MammothResult>;

  export function extractRawText(input: MammothInput): Promise<MammothResult>;

  export const images: {
    imgElement: (
      fn: (image: { contentType: string; read: () => Promise<Buffer> }) => Promise<{ src: string }>
    ) => unknown;
  };
}
