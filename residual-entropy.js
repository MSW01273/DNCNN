export const RESIDUAL_LIMIT = 255;
export const RESIDUAL_BIN_COUNT = 2 * RESIDUAL_LIMIT + 1;

export function meanChannelEntropy(histogram, pixelCount) {
  let entropy = 0;
  for (const count of histogram) {
    if (count === 0) continue;
    const probability = count / pixelCount;
    entropy -= probability * Math.log2(probability);
  }
  return entropy / 3;
}

export class EntropyCutoff {
  #threshold = null;

  get threshold() {
    return this.#threshold;
  }

  setThreshold(threshold) {
    if (threshold !== null && (!Number.isFinite(threshold) || threshold < 0 || threshold > 9)) {
      throw new RangeError("임계값은 0~9 bit 사이로 입력하세요.");
    }
    this.#threshold = threshold;
  }

  exceeds(entropy) {
    return this.#threshold === null ? null : entropy > this.#threshold;
  }
}
