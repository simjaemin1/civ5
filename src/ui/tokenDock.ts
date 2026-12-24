/**
 * 3D 화면의 토큰 자리: 일꾼·장군 토큰은 지도 칸이 아니라 화면에 정해진 자리(오른쪽 아래, "다음" 화살표 위)에 놓인다.
 * 다른 나라 영토를 보러 가도 그대로 따라오고, 새 타일이 붙어도 겹치지 않는다 (사용자 요청).
 * 장군 토큰 모음과 일꾼 토큰 모음이 같은 자리에 나란히 붙는다.
 */
export function tokenDock(): HTMLElement {
  let el = document.getElementById('token-dock')
  if (!el) {
    el = document.createElement('div')
    el.id = 'token-dock'
    document.body.appendChild(el)
  }
  return el
}
