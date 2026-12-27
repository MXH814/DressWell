import type { ReactNode } from 'react';
import shirt from './assets/shirt.webp';
import jeans from './assets/jeans.webp';
import type { Outfit, Shoe } from './outfit';

function Footwear({ sneaker }: { sneaker: boolean }) {
  return (
    <g strokeLinejoin="round" strokeLinecap="round">
      <path d="M-9 0 Q-2 3 7 0 L11 10 Q18 17 15 22 Q12 26 -6 23 Q-13 22 -12 17Z"
        fill={sneaker ? '#918e81' : '#302e2a'} stroke={sneaker ? '#746f66' : '#262521'} />
      <path d="M-12 18 Q-4 23 16 20 L16 23 Q5 29 -12 22Z" fill={sneaker ? '#ece8dc' : '#191915'} />
      {sneaker ? (
        <g fill="none" stroke="#e5decf" strokeWidth="1.8">
          <path d="m-5 5 10 1 m-9 3 11 1 m-9 3 11 1" />
          <path d="M-10 11 Q-6 17 -5 19" />
        </g>
      ) : (
        <g fill="none"><path d="M-9 9 Q-1 12 9 9" stroke="#747064" strokeWidth="3" />
          <path d="M-9 16 Q-4 22 12 18" stroke="#555249" /></g>
      )}
    </g>
  );
}

export function DisplayForm({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg className="mannequin" viewBox="0 0 210 360" role="img" aria-label={label}>
      <defs>
        <linearGradient id="linen"><stop stopColor="#a8947e"/><stop offset=".45" stopColor="#d9c9b6"/><stop offset="1" stopColor="#bbaa94"/></linearGradient>
        <radialGradient id="shadow"><stop stopColor="#665b49" stopOpacity=".27"/><stop offset="1" stopColor="#665b49" stopOpacity="0"/></radialGradient>
      </defs>
      <ellipse cx="105" cy="340" rx="57" ry="6" fill="url(#shadow)" />
      <g fill="url(#linen)">
        <path d="M81 55 Q68 55 62 78 L47 161 L61 163 L78 96 L82 139 L74 165 L72 315 H89 L104 190 L121 315 H138 L136 165 L128 139 L132 96 L149 162 L164 158 L147 78 Q142 55 129 55Z"/>
        <path d="M94 26 Q105 23 116 26 L117 43 132 53 123 94 89 94 80 53 93 43Z"/>
        <ellipse cx="105" cy="26" rx="11" ry="3" fill="#aa9881"/>
        <path d="m44 158 9 1 2 18q-1 10-6 7l-7-13z M157 159l9-2 3 14-8 14q-5 1-5-8z"/>
        <path d="M72 299h16v27H72z M122 299h16v27h-16z"/>
      </g>
      {children}
    </svg>
  );
}

export function Mannequin({ outfit, shoe }: { outfit: Outfit; shoe: Shoe }) {
  return (
    <DisplayForm label={'无脸人台，白衬衫、原色牛仔裤和' + shoe.name}>
      <g data-slot="shoes" data-id={outfit.shoeId}>
        <g transform="translate(81 316) scale(-1 1)"><Footwear sneaker={shoe.id === 'sneakers'} /></g>
        <g transform="translate(130 316)"><Footwear sneaker={shoe.id === 'sneakers'} /></g>
      </g>
      <image data-slot="trousers" data-id={outfit.trousersId} href={jeans} x="64" y="156" width="83" height="165" preserveAspectRatio="none"/>
      <image data-slot="top" data-id={outfit.topId} href={shirt} x="41" y="37" width="128" height="137" preserveAspectRatio="none"/>
    </DisplayForm>
  );
}
