/**
 * Pure TypeScript CCSDS 121.0-B-3 / libaec lossless decompression
 * for WMO GRIB2 Data Representation Template 5.42.
 *
 * Uses IEEE-754 float64 arithmetic (53-bit exact integer range) instead of
 * 32-bit bitwise shifts so 16-bit, 24-bit, and 32-bit samples decode safely.
 */

export const AEC_DATA_SIGNED = 1 << 0;
export const AEC_DATA_3BYTE = 1 << 1;
export const AEC_DATA_MSB = 1 << 2;
export const AEC_DATA_PREPROCESS = 1 << 3;
export const AEC_RESTRICTED = 1 << 4;
export const AEC_PAD_RSI = 1 << 5;
export const AEC_NOT_ENFORCE = 1 << 6;

export interface AecDecodeParams {
  payload: Uint8Array;
  numSamples: number;
  bitsPerSample: number;
  blockSize: number;
  rsi: number;
  flags: number;
}

class AecBitReader {
  private bitPos = 0;
  private readonly totalBits: number;

  constructor(private readonly data: Uint8Array) {
    this.totalBits = data.length * 8;
  }

  get hasMoreBits(): boolean {
    return this.bitPos < this.totalBits;
  }

  readBit(): number {
    if (this.bitPos >= this.totalBits) {
      this.bitPos++;
      return 0;
    }
    const byteIdx = this.bitPos >>> 3;
    const bitIdx = 7 - (this.bitPos & 7);
    this.bitPos++;
    return (this.data[byteIdx] >>> bitIdx) & 1;
  }

  readBits(n: number): number {
    if (n <= 0) return 0;
    let val = 0;
    for (let i = 0; i < n; i++) {
      val = val * 2 + this.readBit();
    }
    return val;
  }

  /**
   * Reads a Fundamental Sequence (FS) codeword: m zero bits followed by a '1' bit.
   * Returns m >= 0.
   */
  readFundamentalSequence(): number {
    let zeros = 0;
    while (this.bitPos < this.totalBits) {
      if (this.readBit() === 1) {
        return zeros;
      }
      zeros++;
      if (zeros > 1_048_576) {
        throw new Error('Malformed CCSDS Fundamental Sequence (unterminated zero run).');
      }
    }
    return zeros;
  }

  alignToByte(): void {
    const rem = this.bitPos & 7;
    if (rem !== 0) {
      this.bitPos += 8 - rem;
    }
  }
}

function signExtend(raw: number, bitsPerSample: number): number {
  const half = Math.pow(2, bitsPerSample - 1);
  if (raw >= half) {
    return raw - Math.pow(2, bitsPerSample);
  }
  return raw;
}

function inversePreprocessStep(
  delta: number,
  prev: number,
  xMin: number,
  xMax: number
): number {
  const dMin = prev - xMin;
  const dMax = xMax - prev;
  const theta = dMin < dMax ? dMin : dMax;

  let diff: number;
  if (delta <= 2 * theta) {
    diff = delta % 2 === 0 ? delta / 2 : -((delta + 1) / 2);
  } else if (theta === dMin) {
    diff = delta - theta;
  } else {
    diff = theta - delta;
  }
  return prev + diff;
}

function decodeSecondExtensionPair(gamma: number): [number, number] {
  // Forward mapping: gamma = m_s*(m_s + 1)/2 + delta1, m_s = delta0 + delta1
  const ms = Math.floor((-1 + Math.sqrt(1 + 8 * gamma)) / 2);
  const delta1 = gamma - (ms * (ms + 1)) / 2;
  const delta0 = ms - delta1;
  return [delta0, delta1];
}

export function decodeCcsdsAecGrid(params: AecDecodeParams): Float64Array {
  const { payload, numSamples, bitsPerSample, flags } = params;
  const out = new Float64Array(numSamples);

  if (numSamples === 0 || bitsPerSample === 0 || payload.length === 0) {
    return out;
  }
  if (bitsPerSample < 1 || bitsPerSample > 32) {
    throw new Error(`Unsupported CCSDS bitsPerSample=${bitsPerSample} (expected 1..32).`);
  }

  const blockSize = Math.max(2, params.blockSize || 32);
  const rsi = Math.max(1, params.rsi || 128);
  const isSigned = (flags & AEC_DATA_SIGNED) !== 0;
  const preprocess = (flags & AEC_DATA_PREPROCESS) !== 0;
  const restricted = (flags & AEC_RESTRICTED) !== 0;
  const padRsi = (flags & AEC_PAD_RSI) !== 0;

  let idLen: number;
  if (bitsPerSample <= 4 && restricted) {
    idLen = 2;
  } else if (bitsPerSample <= 8) {
    idLen = 3;
  } else if (bitsPerSample <= 16) {
    idLen = 4;
  } else {
    idLen = 5;
  }
  const uncompId = Math.pow(2, idLen) - 1;

  const pow2N = Math.pow(2, bitsPerSample);
  const xMin = isSigned ? -Math.pow(2, bitsPerSample - 1) : 0;
  const xMax = isSigned ? Math.pow(2, bitsPerSample - 1) - 1 : pow2N - 1;

  const reader = new AecBitReader(payload);
  const totalBlocks = Math.ceil(numSamples / blockSize);
  const blockDeltas = new Float64Array(blockSize);

  let outIdx = 0;
  let blockIdx = 0;
  let prevSample = 0;

  while (blockIdx < totalBlocks && outIdx < numSamples && reader.hasMoreBits) {
    const isRefBlock = preprocess && blockIdx % rsi === 0;
    const id = reader.readBits(idLen);

    if (id === 0) {
      // Extended low-entropy option: 0 = Zero-Block, 1 = Second-Extension
      const extBit = reader.readBit();
      if (extBit === 0) {
        // Zero-Block Option
        let refVal = 0;
        if (isRefBlock) {
          const rawRef = reader.readBits(bitsPerSample);
          refVal = isSigned ? signExtend(rawRef, bitsPerSample) : rawRef;
          prevSample = refVal;
        }

        const fsM = reader.readFundamentalSequence();
        const blockInRsi = preprocess ? blockIdx % rsi : blockIdx;
        const segRem = 64 - (blockInRsi % 64);
        const rsiRem = preprocess ? rsi - blockInRsi : segRem;
        const rosCount = Math.min(segRem, rsiRem);

        let zeroBlocks: number;
        if (fsM < 4) {
          zeroBlocks = fsM + 1;
        } else if (fsM === 4) {
          zeroBlocks = rosCount;
        } else {
          zeroBlocks = fsM;
        }
        zeroBlocks = Math.max(1, Math.min(zeroBlocks, totalBlocks - blockIdx));

        const samplesToFill = Math.min(zeroBlocks * blockSize, numSamples - outIdx);
        const fillValue = preprocess ? prevSample : 0;
        for (let s = 0; s < samplesToFill; s++) {
          out[outIdx++] = fillValue;
        }

        const lastBlockIdx = blockIdx + zeroBlocks - 1;
        blockIdx += zeroBlocks;
        if (padRsi && (lastBlockIdx + 1) % rsi === 0) {
          reader.alignToByte();
        }
        continue;
      }

      // Second-Extension Option (pairs of mapped samples encoded via FS)
      if (isRefBlock) {
        const rawRef = reader.readBits(bitsPerSample);
        prevSample = isSigned ? signExtend(rawRef, bitsPerSample) : rawRef;
      }

      const pairCount = Math.floor(blockSize / 2);
      for (let p = 0; p < pairCount; p++) {
        const gamma = reader.readFundamentalSequence();
        const [d0, d1] = decodeSecondExtensionPair(gamma);
        blockDeltas[p * 2] = d0;
        blockDeltas[p * 2 + 1] = d1;
      }

      if (preprocess) {
        for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
          if (isRefBlock && i === 0) {
            out[outIdx++] = prevSample;
          } else {
            prevSample = inversePreprocessStep(blockDeltas[i], prevSample, xMin, xMax);
            out[outIdx++] = prevSample;
          }
        }
      } else {
        for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
          const v = blockDeltas[i];
          out[outIdx++] = isSigned ? signExtend(v, bitsPerSample) : v;
        }
      }
    } else if (id === uncompId) {
      // Uncompressed / No-Compression Option
      if (isRefBlock) {
        const rawRef = reader.readBits(bitsPerSample);
        prevSample = isSigned ? signExtend(rawRef, bitsPerSample) : rawRef;
        for (let i = 1; i < blockSize; i++) {
          blockDeltas[i] = reader.readBits(bitsPerSample);
        }
        out[outIdx++] = prevSample;
        for (let i = 1; i < blockSize && outIdx < numSamples; i++) {
          prevSample = inversePreprocessStep(blockDeltas[i], prevSample, xMin, xMax);
          out[outIdx++] = prevSample;
        }
      } else {
        for (let i = 0; i < blockSize; i++) {
          blockDeltas[i] = reader.readBits(bitsPerSample);
        }
        if (preprocess) {
          for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
            prevSample = inversePreprocessStep(blockDeltas[i], prevSample, xMin, xMax);
            out[outIdx++] = prevSample;
          }
        } else {
          for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
            const raw = blockDeltas[i];
            out[outIdx++] = isSigned ? signExtend(raw, bitsPerSample) : raw;
          }
        }
      }
    } else {
      // Split-Sample Option: k = id - 1 (k = 0 is pure Fundamental Sequence)
      const k = id - 1;
      const kPow = Math.pow(2, k);
      const startSlot = isRefBlock ? 1 : 0;

      if (isRefBlock) {
        const rawRef = reader.readBits(bitsPerSample);
        prevSample = isSigned ? signExtend(rawRef, bitsPerSample) : rawRef;
      }

      // 1. All FS codewords (MSBs) for the block
      for (let i = startSlot; i < blockSize; i++) {
        blockDeltas[i] = reader.readFundamentalSequence();
      }
      // 2. All k-bit LSBs for the block
      if (k > 0) {
        for (let i = startSlot; i < blockSize; i++) {
          blockDeltas[i] = blockDeltas[i] * kPow + reader.readBits(k);
        }
      }

      if (preprocess) {
        for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
          if (isRefBlock && i === 0) {
            out[outIdx++] = prevSample;
          } else {
            prevSample = inversePreprocessStep(blockDeltas[i], prevSample, xMin, xMax);
            out[outIdx++] = prevSample;
          }
        }
      } else {
        for (let i = 0; i < blockSize && outIdx < numSamples; i++) {
          const raw = blockDeltas[i];
          out[outIdx++] = isSigned ? signExtend(raw, bitsPerSample) : raw;
        }
      }
    }

    blockIdx++;
    if (padRsi && blockIdx % rsi === 0) {
      reader.alignToByte();
    }
  }

  return out;
}
