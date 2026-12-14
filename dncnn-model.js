import { meanChannelEntropy, RESIDUAL_BIN_COUNT, RESIDUAL_LIMIT } from "./residual-entropy.js";
import { predictMistScore } from "./mist-detector.js";

export const IMAGE_SIZE = 512;
const WIDTH = 32;
const CONVOLUTIONS = [0, 2, 5, 8, 11, 14, 17, 20];

export function validateImage(image) {
  if (image.width !== IMAGE_SIZE || image.height !== IMAGE_SIZE ||
      image.data.length !== IMAGE_SIZE * IMAGE_SIZE * 4) {
    throw new RangeError(`가로·세로가 각각 ${IMAGE_SIZE}px인 이미지가 필요합니다.`);
  }
}

class Checkpoint {
  #buffer;
  #header;
  #dataStart;

  constructor(buffer) {
    const view = new DataView(buffer);
    const headerSize = Number(view.getBigUint64(0, true));
    this.#dataStart = 8 + headerSize;
    if (!Number.isSafeInteger(headerSize) || this.#dataStart > buffer.byteLength) {
      throw new Error("가중치 파일 헤더가 올바르지 않습니다.");
    }
    this.#buffer = buffer;
    this.#header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, headerSize)));
  }

  tensor(name, shape) {
    const tensor = this.#header[name];
    const length = shape.reduce((total, size) => total * size, 1);
    if (!tensor || tensor.dtype !== "F32" || tensor.shape.length !== shape.length ||
        shape.some((size, index) => tensor.shape[index] !== size)) {
      throw new Error(`가중치의 텐서 모양이 맞지 않습니다. (${name})`);
    }
    const [start, end] = tensor.data_offsets;
    if (!Number.isInteger(start) || start < 0 || end - start !== length * 4 ||
        this.#dataStart + end > this.#buffer.byteLength) {
      throw new Error(`가중치의 데이터 범위가 올바르지 않습니다. (${name})`);
    }
    return new Float32Array(this.#buffer, this.#dataStart + start, length);
  }
}

class Convolution {
  #kernel;
  #bias;
  #inputChannels;
  #outputChannels;
  #relu;

  constructor(checkpoint, index, inputChannels, outputChannels, normalize, relu) {
    const weight = checkpoint.tensor(`network.${index}.weight`, [outputChannels, inputChannels, 3, 3]);
    this.#kernel = new Float32Array(weight.length);
    this.#inputChannels = inputChannels;
    this.#outputChannels = outputChannels;
    this.#relu = relu;

    if (normalize) {
      const base = `network.${index + 1}`;
      const gamma = checkpoint.tensor(`${base}.weight`, [outputChannels]);
      const beta = checkpoint.tensor(`${base}.bias`, [outputChannels]);
      const mean = checkpoint.tensor(`${base}.running_mean`, [outputChannels]);
      const variance = checkpoint.tensor(`${base}.running_var`, [outputChannels]);
      this.#bias = new Float32Array(outputChannels);
      for (let channel = 0; channel < outputChannels; channel++) {
        // In evaluation mode batch normalization is an affine transform.
        const scale = gamma[channel] / Math.sqrt(variance[channel] + 1e-5);
        this.#bias[channel] = beta[channel] - mean[channel] * scale;
        this.#packKernel(weight, channel, inputChannels, scale);
      }
    } else {
      this.#bias = checkpoint.tensor(`network.${index}.bias`, [outputChannels]);
      for (let channel = 0; channel < outputChannels; channel++) {
        this.#packKernel(weight, channel, inputChannels, 1);
      }
    }
  }

  #packKernel(weights, outputChannel, inputChannels, scale) {
    // PyTorch stores [output, input, y, x]. Repack for adjacent input channels.
    const base = outputChannel * inputChannels * 9;
    for (let input = 0; input < inputChannels; input++) {
      for (let position = 0; position < 9; position++) {
        this.#kernel[base + position * inputChannels + input] =
          weights[base + input * 9 + position] * scale;
      }
    }
  }

  run(input, output, size) {
    const kernel = this.#kernel;
    const bias = this.#bias;
    const inputs = this.#inputChannels;
    const outputs = this.#outputChannels;
    const relu = this.#relu;
    const stride = (size + 2) * inputs;
    const outputStride = (size + 2) * outputs;
    const kernelSize = 9 * inputs;

    for (let y = 0; y < size; y++) {
      let destination = (y + 1) * outputStride + outputs;
      for (let x = 0; x < size; x++) {
        const top = y * stride + x * inputs;
        const middle = top + stride;
        const bottom = middle + stride;
        for (let channel = 0; channel < outputs; channel++) {
          const base = channel * kernelSize;
          let sum = bias[channel];
          for (let i = 0; i < inputs; i++) {
            const k = base + i;
            sum += input[top + i] * kernel[k] +
              input[top + inputs + i] * kernel[k + inputs] +
              input[top + 2 * inputs + i] * kernel[k + 2 * inputs] +
              input[middle + i] * kernel[k + 3 * inputs] +
              input[middle + inputs + i] * kernel[k + 4 * inputs] +
              input[middle + 2 * inputs + i] * kernel[k + 5 * inputs] +
              input[bottom + i] * kernel[k + 6 * inputs] +
              input[bottom + inputs + i] * kernel[k + 7 * inputs] +
              input[bottom + 2 * inputs + i] * kernel[k + 8 * inputs];
          }
          output[destination++] = relu ? Math.max(0, sum) : sum;
        }
      }
    }
  }
}

export class DnCNN {
  #layers;

  constructor(weights) {
    const checkpoint = new Checkpoint(weights);
    this.#layers = CONVOLUTIONS.map((index, layer) => {
      const first = layer === 0;
      const last = layer === CONVOLUTIONS.length - 1;
      return new Convolution(checkpoint, index, first ? 3 : WIDTH, last ? 3 : WIDTH, !first && !last, !last);
    });
  }

  restore(image, onProgress = () => {}) {
    return this.restoreWithMetrics(image, onProgress).pixels;
  }

  restoreWithMetrics(image, onProgress = () => {}) {
    validateImage(image);
    const { width, data } = image;
    const padded = width + 2;
    const rgbStride = padded * 3;
    const input = new Float32Array(padded * rgbStride);
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const source = (y * width + x) * 4;
        const target = (y + 1) * rgbStride + (x + 1) * 3;
        for (let channel = 0; channel < 3; channel++) {
          input[target + channel] = data[source + channel] / 255 * 2 - 1;
        }
      }
    }

    const buffers = [
      new Float32Array(padded * padded * WIDTH),
      new Float32Array(padded * padded * WIDTH),
    ];
    const residual = new Float32Array(input.length);
    let current = input;
    for (const [step, layer] of this.#layers.entries()) {
      const output = step === this.#layers.length - 1 ? residual : buffers[step % buffers.length];
      layer.run(current, output, width);
      current = output;
      onProgress(step + 1, this.#layers.length);
    }

    const restored = new Uint8ClampedArray(data.length);
    const histogram = new Uint32Array(3 * RESIDUAL_BIN_COUNT);
    for (let y = 0; y < width; y++) {
      for (let x = 0; x < width; x++) {
        const target = (y * width + x) * 4;
        const source = (y + 1) * rgbStride + (x + 1) * 3;
        for (let channel = 0; channel < 3; channel++) {
          const noise = residual[source + channel];
          restored[target + channel] = data[target + channel] - noise;
          const bin = Math.max(-RESIDUAL_LIMIT, Math.min(RESIDUAL_LIMIT, Math.round(noise))) + RESIDUAL_LIMIT;
          histogram[channel * RESIDUAL_BIN_COUNT + bin]++;
        }
        restored[target + 3] = data[target + 3];
      }
    }
    const entropyBits = meanChannelEntropy(histogram, width * width);
    const mistScore = predictMistScore(image, residual, entropyBits);
    return { pixels: restored, entropyBits, mistScore };
  }
}

export function psnr(reference, compared, area = { x: 0, y: 0, width: IMAGE_SIZE, height: IMAGE_SIZE }) {
  validateImage(reference);
  validateImage(compared);
  const { x, y, width, height } = area;
  if (![x, y, width, height].every(Number.isInteger) || x < 0 || y < 0 ||
      width < 1 || height < 1 || x + width > reference.width || y + height > reference.height) {
    throw new RangeError("PSNR 비교 영역이 이미지 범위를 벗어났습니다.");
  }
  let squaredError = 0;
  for (let row = y; row < y + height; row++) {
    const start = (row * reference.width + x) * 4;
    const end = start + width * 4;
    for (let i = start; i < end; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        const difference = reference.data[i + channel] - compared.data[i + channel];
        squaredError += difference * difference;
      }
    }
  }
  const mse = squaredError / (width * height * 3);
  return mse === 0 ? Infinity : 10 * Math.log10(255 * 255 / mse);
}
