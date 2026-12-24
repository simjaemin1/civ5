import techCrop from './techCrop.json'
import policyCrop from './policyCrop.json'
/** 카드 종류별 동그란 그림(기호) 자리: 카드 폭·높이(px)와 원의 가운데·지름(카드 폭에 대한 비율) */
const CROP = {
  tech: { w: 309, h: 444, cx: 0.518, cy: 0.378, d: 0.36 },
  unit: { w: 340, h: 485, cx: 0.506, cy: 0.381, d: 0.37 },
  wonder: { w: 685, h: 480, cx: 0.174, cy: 0.75, d: 0.234 },
  policy: { w: 341, h: 487, cx: 0.504, cy: 0.38, d: 0.302 },
} as const

/**
 * 기술 카드는 장마다 원의 자리·크기가 조금씩 달라 카드별로 잰 값을 쓴다 (tools 없이 그림에서 원 테두리를 찾아 잰 것: [가운데 x, 가운데 y, 지름] 카드 폭·높이 비율).
 * 그림 속 금테 안쪽 그림만 잘라 우리 금테(chip-crop) 안에 꼭 맞게 넣는다 (사용자 요청).
 */
const TECH_CROP = techCrop as unknown as Record<string, [number, number, number]>
const POLICY_CROP = policyCrop as unknown as Record<string, [number, number, number]>

/** 카드 그림에서 동그란 그림(기호) 자리만 잘라 보여 준다. id를 주면 그 카드에 맞춘 자리 */
export function Crop({ src, kind, size, alt, id }: { src?: string; kind: keyof typeof CROP; size: number; alt: string; id?: string }) {
  if (!src)
    return (
      <span className="chip-crop none" style={{ width: size, height: size }}>
        {alt.slice(0, 1)}
      </span>
    )
  const t = id ? (kind === 'tech' ? TECH_CROP[id] : kind === 'policy' ? POLICY_CROP[id] : undefined) : undefined
  const { w, h } = CROP[kind]
  const [cx, cy, d] = t ?? [CROP[kind].cx, CROP[kind].cy, CROP[kind].d]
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
