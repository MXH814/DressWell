export const labels: Record<string, string> = {
  top: '上装', bottom: '下装', outerwear: '外套', dress: '连衣裙', accessory: '配饰', shoes: '鞋履',
};

export const layerBoxes: Record<string, [number, number, number, number]> = {
  shoes: [53, 310, 105, 34], bottom: [64, 156, 83, 165], top: [41, 37, 128, 137],
  dress: [46, 40, 118, 219], outerwear: [38, 38, 134, 148], accessory: [135, 155, 50, 60],
};
