import { IMAGE_SIZE, psnr, validateImage } from "./dncnn-model.js";
import { EntropyCutoff } from "./residual-entropy.js";

class ImageInput {
  #file = document.querySelector("#input-image");
  #reference = document.querySelector("#reference-image");

  async read() {
    const file = this.#file.files[0];
    const reference = this.#reference.files[0];
    return {
      input: await readImage(file),
      reference: reference ? await readImage(reference) : null,
      label: file.name,
    };
  }

  setDisabled(disabled) {
    this.#file.disabled = disabled;
    this.#reference.disabled = disabled;
  }
}

class RestorationOutput {
  #empty = document.querySelector("#restoration-empty");
  #results = document.querySelector("#restoration-results");
  #inputCanvas = document.querySelector("#input-canvas");
  #resultCanvas = document.querySelector("#restored-canvas");
  #inputCaption = document.querySelector("#input-caption");
  #resultCaption = document.querySelector("#restored-caption");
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

  show({ input, reference }, { pixels, entropyBits }) {
    const restored = new ImageData(pixels, input.width, input.height);
    this.#inputCanvas.getContext("2d").putImageData(input, 0, 0);
    this.#resultCanvas.getContext("2d").putImageData(restored, 0, 0);
    this.#inputCaption.textContent = reference ? `복원 전 · ${formatPSNR(psnr(reference, input))}` : "복원 전";
    this.#resultCaption.textContent = reference ? `복원 후 · ${formatPSNR(psnr(reference, restored))}` : "복원 후";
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
  #form = document.querySelector("#restoration-form");
  #example = document.querySelector("#example");
  #submit = document.querySelector("#restore");
  #status = document.querySelector("#restoration-status");

  constructor(input, output) {
    this.#input = input;
    this.#output = output;
  }

  mount() {
    this.#form.addEventListener("submit", event => {
      event.preventDefault();
      this.#run(() => this.#input.read());
    });
    this.#example.addEventListener("click", () => this.#run(makeExample));
  }

  async #run(loadImages) {
    if (this.#submit.disabled) return;
    this.#setBusy(true);
    this.#status.textContent = "입력 이미지와 모델을 준비하고 있습니다.";
    try {
      this.#pending = await loadImages();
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
        this.#status.textContent = `DnCNN 복원 중 (${data.done}/${data.total}층)`;
      } else if (data.type === "complete") {
        this.#output.show(this.#pending, data);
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
    this.#status.textContent = message;
    this.#pending = undefined;
    this.#setBusy(false);
  }

  #setBusy(busy) {
    this.#input.setDisabled(busy);
    this.#submit.disabled = busy;
    this.#example.disabled = busy;
  }
}

function contextForImage() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = IMAGE_SIZE;
  return canvas.getContext("2d");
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
    if (bitmap.width !== IMAGE_SIZE || bitmap.height !== IMAGE_SIZE) {
      throw new RangeError(`512 × 512 이미지가 필요합니다. (${file.name}, ${bitmap.width} × ${bitmap.height})`);
    }
    const context = contextForImage();
    context.fillStyle = "#fff";
    context.fillRect(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    context.drawImage(bitmap, 0, 0);
    const image = context.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
    validateImage(image);
    return image;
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
  return { input, reference, label: "합성 예제" };
}

new RestorationController(new ImageInput(), new RestorationOutput()).mount();
