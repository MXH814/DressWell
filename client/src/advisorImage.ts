import type { ImageEmbedder } from '@mediapipe/tasks-vision';

export type Box = [number, number, number, number];
export const fullFrame: Box = [0, 0, 1, 1];
let model: Promise<ImageEmbedder> | undefined;

async function createModel() {
  const { ImageEmbedder, FilesetResolver } = await import('@mediapipe/tasks-vision');
  const root = new URL(import.meta.env.BASE_URL + 'advisor-model', location.origin).href;
  const files = await FilesetResolver.forVisionTasks(root);
  return ImageEmbedder.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + '/mobilenet_v3_small.tflite' },
    runningMode: 'IMAGE', l2Normalize: true,
  });
}

// Same normalized coordinates and minimum subject size as the old
// QueryImagePreprocessService. The original and crop remain on this device.
export async function embedSubject(image: HTMLImageElement, box: Box) {
  const [x, y, w, h] = box;
  if (!box.every(Number.isFinite) || x < 0 || y < 0 || w < 0.02 || h < 0.02 || x + w > 1 || y + h > 1) {
    throw Error('选框太小或超出图片，请重新框选。');
  }
  await image.decode();
  const canvas = document.createElement('canvas');
  const width = image.naturalWidth * w;
  const height = image.naturalHeight * h;
  const scale = Math.min(1, 1280 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw Error('浏览器无法处理此图片。');
  context.drawImage(image, image.naturalWidth * x, image.naturalHeight * y, width, height, 0, 0, canvas.width, canvas.height);
  try {
    model ??= createModel();
    const vector = (await model).embed(canvas).embeddings[0]?.floatEmbedding;
    if (!vector || vector.length !== 1024 || Math.abs(Math.hypot(...vector) - 1) > 0.001) throw Error();
    return { box, vector, model: 'mobilenet-v3-small-1' };
  } catch {
    model = undefined;
    throw Error('本机图片模型未能加载，请刷新后重试，或移除照片继续文字搜索。');
  }
}
