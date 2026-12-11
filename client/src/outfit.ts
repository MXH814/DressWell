export type ShoeStatus = 'wearable' | 'unavailable' | 'returned';

export interface Shoe {
  id: string;
  name: string;
  status: ShoeStatus;
}

export interface Outfit {
  topId: string;
  trousersId: string;
  shoeId: string;
}

export const initialShoes: Shoe[] = [
  { id: 'loafers', name: '黑色乐福鞋', status: 'wearable' },
  { id: 'sneakers', name: '雾灰运动鞋', status: 'wearable' },
];

export const initialOutfit: Outfit = {
  topId: 'shirt',
  trousersId: 'jeans',
  shoeId: 'loafers',
};

// Start after the current pair so repeated swaps cycle through the available shoes.
export function swapShoes(outfit: Outfit, shoes: readonly Shoe[]): Outfit {
  const start = shoes.findIndex(shoe => shoe.id === outfit.shoeId);
  for (let offset = 1; offset <= shoes.length; offset++) {
    const shoe = shoes[(start + offset) % shoes.length];
    if (shoe.id !== outfit.shoeId && shoe.status === 'wearable') {
      return { ...outfit, shoeId: shoe.id };
    }
  }
  return outfit;
}
