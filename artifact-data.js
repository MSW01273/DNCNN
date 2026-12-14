export const artifacts = [
  {
    title: "Flickr8k 복원 전후 비교",
    category: "실험 결과",
    description: "100개 이미지 세트에서 평균 PSNR이 35.07 dB에서 37.59 dB로 상승했습니다. 점 하나는 이미지 한 장에 해당합니다.",
    path: "./artifacts/flickr8k-psnr.png",
    action: "그래프 크게 보기",
    previewPath: "./artifacts/flickr8k-psnr.png",
    previewAlt: "가로축은 MIST 처리본 PSNR, 세로축은 복원본 PSNR. 점 100개가 같은 값을 나타내는 점선 위에 있습니다.",
  },
  {
    title: "Flickr8k 이미지별 PSNR",
    category: "실험 결과",
    description: "100개 샘플의 복원 전 PSNR, 복원 후 PSNR, 차이를 기록한 표입니다.",
    path: "./artifacts/flickr8k-psnr.csv",
    action: "PSNR CSV 열기",
  },
  {
    title: "DnCNN 학습 과정",
    category: "모델",
    description: "24개 에포크의 학습 오차와 검증 PSNR을 기록한 표입니다.",
    path: "./artifacts/dncnn-training-history.csv",
    action: "학습 기록 CSV 열기",
  },
  {
    title: "DnCNN 학습 가중치",
    category: "모델",
    description: "복원 데모가 실제로 읽어 사용하는 8층 RGB DnCNN 체크포인트입니다.",
    path: "./model/dncnn.safetensors",
    action: "가중치 열기",
  },
  {
    title: "DnCNN 검증·테스트 지표",
    category: "모델",
    description: "각각 50장의 검증·테스트 데이터로 측정한 PSNR과 SSIM, 학습 설정을 기록했습니다.",
    path: "./model/metrics.json",
    action: "모델 평가 JSON 열기",
  },
];
