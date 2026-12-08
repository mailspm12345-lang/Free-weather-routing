export function decodeJpeg2000Grid(data: Uint8Array): {
  width: number;
  height: number;
  values: Float64Array;
};

export class JpxImage {
  failOnCorruptedImage: boolean;
  width: number;
  height: number;
  componentsCount: number;
  tiles: Array<{
    left: number;
    top: number;
    width: number;
    height: number;
    items: Int32Array;
    rawItems?: Float64Array;
  }>;
  parse(data: Uint8Array): void;
}
