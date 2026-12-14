import { DnCNN } from "./dncnn-model.js";

let modelPromise;

async function loadModel() {
  const response = await fetch(new URL("./model/dncnn.safetensors", import.meta.url));
  if (!response.ok) {
    throw new Error(`모델 가중치를 불러오지 못했습니다. (HTTP ${response.status})`);
  }
  return new DnCNN(await response.arrayBuffer());
}

self.addEventListener("message", async ({ data }) => {
  try {
    modelPromise ??= loadModel();
    const model = await modelPromise;
    const result = model.restoreWithMetrics(data, (done, total) => {
      self.postMessage({ type: "progress", done, total });
    });
    self.postMessage({ type: "complete", ...result }, [result.pixels.buffer]);
  } catch (error) {
    modelPromise = undefined;
    self.postMessage({ type: "error", message: error.message });
  }
});
