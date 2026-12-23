import { useEffect, useState } from 'react'

/** 육상 일꾼 3D 모형을 찍은 토큰 그림 (three.js는 필요할 때만 불러온다). 찍기 전에는 동그란 일꾼 아이콘 */
let tokenUrl: string | null = null
export function useWorkerToken(): string | null {
  const [url, setUrl] = useState(tokenUrl)
  useEffect(() => {
    if (url) return
    let live = true
    import('./world3d/workerToken')
      .then((m) => m.workerTokenImage())
      .then((u) => {
        tokenUrl = u
        if (live) setUrl(u)
      })
      .catch(() => {}) // WebGL이 없으면 아이콘 그대로
    return () => {
      live = false
    }
  }, [url])
  return url
}
