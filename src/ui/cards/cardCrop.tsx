/** 카드 종류별 동그란 그림(기호) 자리: 카드 폭·높이(px)와 원의 가운데·지름(카드 폭에 대한 비율) */
const CROP = {
  tech: { w: 309, h: 444, cx: 0.518, cy: 0.378, d: 0.36 },
  unit: { w: 340, h: 485, cx: 0.506, cy: 0.381, d: 0.37 },
  wonder: { w: 685, h: 480, cx: 0.174, cy: 0.75, d: 0.234 },
} as const

/** 카드 그림에서 동그란 그림(기호) 자리만 잘라 보여 준다 */
export function Crop({ src, kind, size, alt }: { src?: string; kind: keyof typeof CROP; size: number; alt: string }) {
  if (!src)
    return (
      <span className="chip-crop none" style={{ width: size, height: size }}>
        {alt.slice(0, 1)}
      </span>
    )
  const { w, h, cx, cy, d } = CROP[kind]
  const bw = size / d
  const bh = (bw * h) / w
  return (
    <span
      className="chip-crop"
      role="img"
      aria-label={alt}
      style={{ width: size, height: size, backgroundImage: `url(${src})`, backgroundSize: `${bw}px ${bh}px`, backgroundPosition: `${size / 2 - cx * bw}px ${size / 2 - cy * bh}px` }}
    />
  )
}
