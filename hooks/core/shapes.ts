// 색과 선 아이콘. 탭마다 노션의 색 하나를 고르고, 표 · 체크 · 칩은 열려 있는 탭의 색을 따른다.
// 바탕이 투명한 곳에 놓이는 색은 밝은 화면과 어두운 화면 모두에서 읽히는 중간 밝기로 정한다.
import type { ColorKey } from './tabs.ts'

/** fill · ink: 고른 탭과 칩의 바탕과 글씨. line: 고르지 않은 탭의 글씨, 체크. tint: 표 제목 줄의 바탕. */
export type Palette = { fill: string; ink: string; line: string; tint: string }

function palette(fill: string, ink: string, line: string): Palette {
  const [r, g, b] = [1, 3, 5].map(at => parseInt(line.slice(at, at + 2), 16))
  return { fill, ink, line, tint: `rgba(${r}, ${g}, ${b}, 0.15)` }
}

export const PALETTES: Record<ColorKey, Palette> = {
  blue: palette('#D3E5EF', '#183347', '#3F86B5'),
  red: palette('#FFE2DD', '#5D1715', '#D0604F'),
  green: palette('#DBEDDB', '#1C3829', '#4C9A68'),
  purple: palette('#E8DEEE', '#412454', '#9468B5'),
  orange: palette('#FADEC9', '#49290E', '#D9730D'),
  yellow: palette('#FDECC8', '#402C1B', '#C29343'),
  pink: palette('#F5E0E9', '#4C2337', '#C14C8A'),
  gray: palette('#E3E2E0', '#32302C', '#8A8884'),
}

/** 고르지 않은 탭의 바탕. */
export const CLEAR = 'rgba(0, 0, 0, 0)'
/** 한 줄 걸러 까는 옅은 바탕. */
export const STRIPE = 'rgba(128, 128, 128, 0.09)'
/** 설정 화면의 색. */
export const NEUTRAL = PALETTES.gray

const ICONS = {
  left: 'M15 6 L9 12 L15 18',
  right: 'M9 6 L15 12 L9 18',
  up: 'M6 15 L12 9 L18 15',
  down: 'M6 9 L12 15 L18 9',
  plus: 'M12 5 V19 M5 12 H19',
  close: 'M6 6 L18 18 M18 6 L6 18',
  refresh: 'M20 11 A8.1 8.1 0 0 0 4.5 9 M4 5 V9 H8 M4 13 A8.1 8.1 0 0 0 19.5 15 M20 19 V15 H16',
  settings: 'M4 7 H20 M4 17 H20 M9 4.5 V9.5 M15 14.5 V19.5',
} as const
export type IconName = keyof typeof ICONS

/** 바탕 없는 얇은 선 아이콘. */
export function iconSvg(name: IconName, isFaint = false): { source: string; width: number; height: number } {
  return {
    source: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="-6.67 -6.67 37.33 37.33">'
      + `<path d="${ICONS[name]}" fill="none" stroke="#7D7D7D" stroke-opacity="${isFaint ? 0.4 : 1}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    width: 28,
    height: 28,
  }
}
