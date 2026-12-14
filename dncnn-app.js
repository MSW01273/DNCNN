import { IMAGE_SIZE, psnr, validateImage } from "./dncnn-model.js";
import { MIST_SCORE_THRESHOLD } from "./mist-detector.js";
import { EntropyCutoff } from "./residual-entropy.js";

const FULL_IMAGE = { x: 0, y: 0, width: IMAGE_SIZE, height: IMAGE_SIZE };

class ImageInput {
  #file = document.querySelector("#input-image");
  #reference = document.querySelector("#reference-image");

  snapshot() {
    return { file: this.#file.files[0], reference: this.#reference.files[0] };
  }

  async read({ file, reference }) {
    const decoded = await readImage(file);
    const comparison = reference ? await readImage(reference) : null;
    const compatible = comparison &&
      decoded.area.width === comparison.area.width &&
      decoded.area.height === comparison.area.height;
    return {
      input: decoded.image,
      reference: compatible ? comparison.image : null,
      area: decoded.area,
      resizedFrom: decoded.resizedFrom,
      comparisonMismatch: comparison && !compatible,
      label: file.name,
    };
  }
}

class RestorationOutput {
  #empty = document.querySelector("#restoration-empty");
  #results = document.querySelector("#restoration-results");
  #inputCanvas = document.querySelector("#input-canvas");
  #resultCanvas = document.querySelector("#restored-canvas");
  #inputCaption = document.querySelector("#input-caption");
  #resultCaption = document.querySelector("#restored-caption");
  #imageInfo = document.querySelector("#image-info");
  #mistScore = document.querySelector("#mist-score");
  #mistVerdict = document.querySelector("#mist-verdict");
  #entropyValue = document.querySelector("#entropy-value");
  #entropyThreshold = document.querySelector("#entropy-threshold");
  #entropyComparison = document.querySelector("#entropy-comparison");
  #entropyError = document.querySelector("#entropy-error");
  #entropyBits;
  #cutoff = new EntropyCutoff();

  constructor() {
    document.querySelector("#save-result").addEventListener("click", () => this.#save());
    this.#entropyThreshold.addEventListener("input", () => this.#updateThreshold());
  }

  show({ input, reference, area, resizedFrom, comparisonMismatch }, { pixels, entropyBits, mistScore }) {
    const restored = new ImageData(pixels, input.width, input.height);
    showPixels(this.#inputCanvas, input, area);
    showPixels(this.#resultCanvas, restored, area);
    this.#inputCaption.textContent = reference ? `복원 전 · ${formatPSNR(psnr(reference, input, area))}` : "복원 전";
    this.#resultCaption.textContent = reference ? `복원 후 · ${formatPSNR(psnr(reference, restored, area))}` : "복원 후";
    this.#imageInfo.textContent = [
      resizedFrom ? `${resizedFrom} → ${area.width} × ${area.height} · 원본 비율 유지` : "",
      comparisonMismatch ? "PSNR을 비교하려면 입력과 같은 비율의 원본을 선택하세요." : "",
    ].filter(Boolean).join(" ");
    this.#imageInfo.hidden = !this.#imageInfo.textContent;
    if (resizedFrom) {
      this.#mistScore.textContent = "–";
      this.#mistVerdict.textContent = "판단 보류 · 크기를 바꾼 입력은 MIST 점수의 검증 조건과 다릅니다.";
    } else {
      this.#mistScore.textContent = mistScore.toFixed(4);
      const verdict = mistScore > MIST_SCORE_THRESHOLD ? "MIST 의심 신호" : "판단 보류";
      this.#mistVerdict.textContent = `${verdict} · 기준 ${MIST_SCORE_THRESHOLD}`;
    }
    this.#entropyBits = entropyBits;
    this.#entropyValue.textContent = `${entropyBits.toFixed(4)} bit`;
    this.#showComparison();
    this.#empty.hidden = true;
    this.#results.hidden = false;
  }

  #updateThreshold() {
    try {
      const field = this.#entropyThreshold;
      if (field.validity.badInput) throw new RangeError("임계값을 숫자로 입력하세요.");
      this.#cutoff.setThreshold(field.value === "" ? null : field.valueAsNumber);
      field.removeAttribute("aria-invalid");
      this.#entropyError.textContent = "";
      this.#showComparison();
    } catch (error) {
      this.#entropyThreshold.setAttribute("aria-invalid", "true");
      this.#entropyError.textContent = error.message;
    }
  }

  #showComparison() {
    if (this.#entropyBits === undefined) return;
    const exceeds = this.#cutoff.exceeds(this.#entropyBits);
    this.#entropyComparison.textContent = exceeds === null
      ? "임계값을 입력하면 초과 여부를 표시합니다."
      : `임계값 ${this.#cutoff.threshold} bit ${exceeds ? "초과" : "이하"}`;
  }

  #save() {
    this.#resultCanvas.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "dncnn-restored.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }
}

class RestorationController {
  #input;
  #output;
  #worker;
  #pending;
  #queue = [];
  #currentStatus = "";
  #lastResult = "";
  #form = document.querySelector("#restoration-form");
  #example = document.querySelector("#example");
  #status = document.querySelector("#restoration-status");

  constructor(input, output) {
    this.#input = input;
    this.#output = output;
  }

  mount() {
    this.#form.addEventListener("submit", event => {
      event.preventDefault();
      const files = this.#input.snapshot();
      this.#enqueue(() => this.#input.read(files));
    });
    this.#example.addEventListener("click", () => this.#enqueue(makeExample));
  }

  #enqueue(loadImages) {
    this.#queue.push(loadImages);
    if (this.#queue.length === 1) {
      this.#runNext();
    } else {
      this.#showStatus(this.#currentStatus);
    }
  }

  async #runNext() {
    this.#showStatus("입력 이미지와 모델을 준비하고 있습니다.");
    try {
      this.#pending = await this.#queue[0]();
      this.#worker ??= this.#createWorker();
      this.#worker.postMessage(this.#pending.input);
    } catch (error) {
      this.#finish(error.message);
    }
  }

  #createWorker() {
    const worker = new Worker(new URL("./dncnn-worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", ({ data }) => {
      if (data.type === "progress") {
        this.#showStatus(`${this.#pending.label} DnCNN 복원 중 (${data.done}/${data.total}층)`);
      } else if (data.type === "complete") {
        try {
          this.#output.show(this.#pending, data);
        } catch (error) {
          this.#finish(error.message);
          return;
        }
        this.#finish(`${this.#pending.label} 복원 완료`);
      } else {
        this.#finish(data.message);
      }
    });
    worker.addEventListener("error", () => {
      worker.terminate();
      this.#worker = undefined;
      this.#finish("복원 기능을 시작하지 못했습니다. HTTP 주소로 페이지를 열었는지 확인해 주세요.");
    });
    return worker;
  }

  #finish(message) {
    this.#pending = undefined;
    this.#lastResult = message;
    this.#queue.shift();
    if (this.#queue.length > 0) {
      this.#runNext();
    } else {
      this.#showStatus("");
    }
  }

  #showStatus(message) {
    this.#currentStatus = message;
    const waiting = this.#queue.length - 1;
    const queueStatus = waiting > 0 ? `대기 ${waiting}건.` : "";
    this.#status.textContent = [message, queueStatus, this.#lastResult].filter(Boolean).join(" ");
  }
}

function contextForImage() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = IMAGE_SIZE;
  return canvas.getContext("2d");
}

function showPixels(canvas, image, { x, y, width, height }) {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").putImageData(image, -x, -y, x, y, width, height);
}

async function readImage(file) {
  if (!file) throw new Error("복원할 이미지를 선택해 주세요.");
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`이미지를 열 수 없습니다. (${file.name})`);
  }
  try {
    const { width, height } = bitmap;
    const scale = IMAGE_SIZE / Math.max(width, height);
    const fittedWidth = Math.max(1, Math.round(width * scale));
    const fittedHeight = Math.max(1, Math.round(height * scale));
    const area = {
      x: Math.floor((IMAGE_SIZE - fittedWidth) / 2),
      y: Math.floor((IMAGE_SIZE - fittedHeight) / 2),
      width: fittedWidth,
      height: fittedHeight,
    };
    const context = contextForImage();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, area.x, area.y, area.width, area.height);
    const image = context.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    validateImage(image);
    const resizedFrom = width === IMAGE_SIZE && height === IMAGE_SIZE ? null : `${width} × ${height}`;
    return { image, area, resizedFrom };
  } finally {
    bitmap.close();
  }
}

function formatPSNR(value) {
  return value === Infinity ? "∞ dB" : `${value.toFixed(2)} dB`;
}

function makeExample() {
  const context = contextForImage();
  const gradient = context.createLinearGradient(0, 0, IMAGE_SIZE, IMAGE_SIZE);
  gradient.addColorStop(0, "#cbd5f5");
  gradient.addColorStop(1, "#5a7969");
  context.fillStyle = gradient;
  context.fillRect(0, 0, IMAGE_SIZE, IMAGE_SIZE);
  context.fillStyle = "#f2dab1";
  context.beginPath();
  context.arc(256, 238, 143, 0, 2 * Math.PI);
  context.fill();
  context.fillStyle = "#40365e";
  context.fillRect(136, 255, 240, 68);
  context.fillStyle = "#faf2dc";
  context.font = "600 39px system-ui";
  context.textAlign = "center";
  context.fillText("DnCNN", 256, 304);

  const reference = context.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
  const input = new ImageData(new Uint8ClampedArray(reference.data), IMAGE_SIZE, IMAGE_SIZE);
  for (let y = 0; y < IMAGE_SIZE; y++) {
    for (let x = 0; x < IMAGE_SIZE; x++) {
      const i = (y * IMAGE_SIZE + x) * 4;
      input.data[i] += 5 * Math.sin(x * 2.13 + y * 1.37);
      input.data[i + 1] += 4 * Math.sin(x * 1.81 - y * 2.47);
      input.data[i + 2] += 5 * Math.sin(x * 1.17 + y * 2.19);
    }
  }
  return { input, reference, area: FULL_IMAGE, label: "합성 예제" };
}

new RestorationController(new ImageInput(), new RestorationOutput()).mount();
