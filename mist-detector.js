export const MIST_SCORE_THRESHOLD = 0.535;

export function predictMistScore(image, residual, entropyBits) {
  const { width, height, data } = image;
  const stride = (width + 2) * 3;
  let residualMagnitude = 0;
  let residualEnergy = 0;
  let horizontalChange = 0;
  let verticalChange = 0;
  let channelChange = 0;
  let diagonalChange = 0;
  let twoPixelChange = 0;
  let imageDetail = 0;
  let smoothCount = 0;
  let smoothResidual = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = (y + 1) * stride + (x + 1) * 3;
      const rgba = (y * width + x) * 4;
      channelChange += Math.abs(residual[rgb] - residual[rgb + 1]) +
        Math.abs(residual[rgb + 1] - residual[rgb + 2]);

      for (let channel = 0; channel < 3; channel++) {
        const index = rgb + channel;
        const pixel = rgba + channel;
        const value = residual[index];
        const magnitude = Math.abs(value);
        residualMagnitude += magnitude;
        residualEnergy += value * value;

        if (x > 0) horizontalChange += Math.abs(value - residual[index - 3]);
        if (y > 0) verticalChange += Math.abs(value - residual[index - stride]);
        if (x > 0 && y > 0) {
          diagonalChange += Math.abs(value - residual[index - stride - 3]);
          const detail = Math.abs(data[pixel] - data[pixel - 4]) +
            Math.abs(data[pixel] - data[pixel - width * 4]);
          imageDetail += detail;
          if (detail <= 4) {
            smoothCount++;
            smoothResidual += magnitude;
          }
        }
        if (x > 1 && y > 1) {
          twoPixelChange += Math.abs(value - residual[index - 2 * stride - 6]);
        }
      }
    }
  }

  const pixels = width * height;
  const interiorSamples = (width - 1) * (height - 1) * 3;
  const meanMagnitude = residualMagnitude / (pixels * 3);
  const magnitudeScale = Math.max(meanMagnitude, 1e-6);
  const detail = imageDetail / interiorSamples;
  const horizontalMean = horizontalChange / (height * (width - 1) * 3);
  const verticalMean = verticalChange / ((height - 1) * width * 3);
  const channelMean = channelChange / (pixels * 2);
  const diagonalMean = diagonalChange / interiorSamples;
  const twoPixelMean = twoPixelChange / ((width - 2) * (height - 2) * 3);

  // The fitted logistic regression includes the feature standardization in its coefficients.
  const logit = -131.010401473152 +
    20.03627844369832 * entropyBits +
    1.772375261973798 * meanMagnitude +
    4.368005313074462 * Math.sqrt(residualEnergy / (pixels * 3)) +
    6.792096050617736 * (horizontalMean / magnitudeScale) +
    4.2538863962827405 * (verticalMean / magnitudeScale) +
    11.65069022315764 * (channelMean / magnitudeScale) +
    25.63813496695246 * (diagonalMean / magnitudeScale) -
    13.743514665571205 * (twoPixelMean / magnitudeScale) +
    0.1826150980370215 * detail +
    18.87239835099829 * (meanMagnitude / (1 + detail)) +
    4.205960890642775 * (smoothResidual / Math.max(smoothCount, 1)) +
    3.7842224204102917 * (smoothCount / interiorSamples);
  return 1 / (1 + Math.exp(-logit));
}
