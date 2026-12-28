// Las mismas coordenadas sirven para la vista previa y el JPG que descarga Instagram.
export const frames = {
  '4:5': [1080, 1350],
  '1:1': [1080, 1080],
  '1,91:1': [1080, 566],
  '9:16': [1080, 1920],
};

export const defaultCrop = { fit: true, zoom: 1, x: 50, y: 50, background: '#141414' };

export function rect(width, height, frame, crop = defaultCrop) {
  const [w, h] = frames[frame];
  const scale = crop.fit ? Math.min(w / width, h / height) : Math.max(w / width, h / height) * crop.zoom;
  const dw = width * scale, dh = height * scale;
  return [(w - dw) * crop.x / 100, (h - dh) * crop.y / 100, dw, dh];
}

export function paint(canvas, img, frame, crop = defaultCrop, scale = 1) {
  const [w, h] = frames[frame];
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = crop.background;
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, ...rect(img.naturalWidth, img.naturalHeight, frame, crop));
}

export async function renderPhoto(item, frame) {
  const canvas = document.createElement('canvas');
  const img = new Image();
  img.src = item.preview;
  await img.decode();
  paint(canvas, img, frame, item.crop);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
  if (!blob || blob.size > 8 * 1024 * 1024) throw new Error('No se pudo generar un JPG de hasta 8 MB.');
  return new File([blob], 'instagram.jpg', { type: 'image/jpeg' });
}
