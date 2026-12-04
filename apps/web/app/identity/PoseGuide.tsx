import type { CSSProperties } from 'react';

/** Yüz hatlarının kayacağı yön (SVG birimi). Kamera aynalı olduğundan "sağ" ekranda da sağdır. */
const SHIFT = { center: [0, 0], up: [0, -22], down: [0, 22], right: [22, 0], left: [-22, 0] } as const;
const ARROW = {
  center: '',
  up: 'M86 20 100 7l14 13M86 34 100 21l14 13',
  down: 'M86 178l14 13 14-13M86 164l14 13 14-13',
  right: 'M172 78l13 14-13 14M158 78l13 14-13 14',
  left: 'M28 78 15 92l13 14M42 78 29 92l13 14',
};

/** Kamera görüntüsünün üstünde, başın nasıl çevrileceğini gösteren saydam gri örnek yüz. */
export default function PoseGuide({ pose }: { pose: keyof typeof SHIFT }) {
  const [x, y] = SHIFT[pose];
  return (
    <svg key={pose} className="guide" viewBox="0 0 200 200" aria-hidden="true" style={{ '--dx': `${x}px`, '--dy': `${y}px` } as CSSProperties}>
      <path className="body" d="M34 200c4-26 30-36 48-39h36c18 3 44 13 48 39Z" />
      <g className="head">
        <ellipse className="body" cx="100" cy="94" rx="50" ry="66" />
        <g className="face">
          <path d="M72 70q9-6 18 0M110 70q9-6 18 0M100 84v24l-7 5M86 128q14 9 28 0" />
          <circle cx="81" cy="83" r="4" />
          <circle cx="119" cy="83" r="4" />
        </g>
      </g>
      {ARROW[pose] && <path className="arrow" d={ARROW[pose]} />}
    </svg>
  );
}
