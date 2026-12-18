// 표 모양: 체크 · 고른 칸들. 한 번에 PER_PAGE줄, 넘으면 위아래로 넘긴다.
import type { EngineInterface } from 'claude-code'
import { isDone, readCell } from '../core/cells.ts'
import type { Prop, Row } from '../core/notion.ts'
import { STRIPE, type Palette } from '../core/shapes.ts'
import type { TabConfig } from '../core/tabs.ts'
import { oneLine } from '../core/text.ts'
import { partsOf, type BandArgument, type Cell } from './parts.tsx'

/** 앱이 정한 높이를 넘으면 메모 전체가 스크롤되므로 늘리지 않는다. */
export const PER_PAGE = 7

type Tools = {
  tab: TabConfig
  colors: Palette
  props: Prop[]
  rows: Row[]
  start: number
  setStart: (start: number) => void
  toggle: (row: Row) => void
  open: (row: Row) => void
  /** 이 탭에 항목 추가. */
  add: () => void
}

/** 칸의 폭(%). 제목 칸은 다른 칸의 두 배. 좁은 창에서는 앞의 두 칸만. */
export function widths(columns: Prop[], isNarrow: boolean): { prop: Prop; width: string }[] {
  const kept = isNarrow ? columns.slice(0, 2) : columns
  const weights = kept.map(prop => (prop.type === 'title' ? 2 : 1))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return kept.map((prop, index) => ({ prop, width: `${Math.floor((weights[index]! / total) * 100)}%` }))
}

type Parts = ReturnType<typeof partsOf>
/** ‹ 1~7 / 9 › : 처음이나 끝에서는 화살표를 흐리게 두어 자리가 바뀌지 않는다. */
export function pager(icon: Parts['icon'], words: Parts['words'], start: number, end: number, total: number, size: number, key: string, setStart: (start: number) => void) {
  const hasBefore = start > 0
  const hasAfter = end < total
  return [
    icon(`${key}-prev`, 'left', '앞으로', () => { if (hasBefore) setStart(Math.max(0, start - size)) }, !hasBefore),
    words(`${start + 1}~${end} / ${total}`, { isDim: true }),
    icon(`${key}-next`, 'right', '뒤로', () => { if (hasAfter) setStart(end) }, !hasAfter),
  ]
}

export function urlOf(row: Row): string { return typeof row.url === 'string' ? row.url : '' }

export function titleOf(row: Row, props: Prop[]): string {
  const title = props.find(prop => prop.type === 'title')
  return (title && oneLine(readCell(row, title).text)) || '(제목 없음)'
}

export function tableView($: EngineInterface, e: BandArgument, tools: Tools) {
  const { tab, colors, props, rows, setStart, toggle, open, add } = tools
  const { Box } = $.ui.resolve(e)
  const { words, textButton, icon, line } = partsOf($, e)
  const check = props.find(prop => prop.name === tab.check)
  const columns = widths(tab.columns.map(name => props.find(prop => prop.name === name)).filter((prop): prop is Prop => !!prop), e.props.bodyColumns < 60)

  const addButton = textButton('add-row', '+ 새로 만들기', add, { isDim: true }, `${tab.name}에 새로 만들기`)
  if (rows.length === 0) {
    return (
      <Box flexDirection="column" width="100%">
        {words('보여 줄 항목이 없어요.', { isDim: true })}
        <Box flexDirection="row">{addButton}</Box>
      </Box>
    )
  }
  const start = Math.min(tools.start, Math.floor((rows.length - 1) / PER_PAGE) * PER_PAGE)
  const end = Math.min(start + PER_PAGE, rows.length)

  const cellsOf = (row: Row, isFinished: boolean): Cell[] => columns.map(({ prop, width }) => {
    const text = oneLine(readCell(row, prop).text)
    if (prop.type === 'title') {
      const title = text || '(제목 없음)'
      return { width, isPadded: false, content: textButton(`open-${urlOf(row)}`, title, () => open(row), { isDone: isFinished, isDim: isFinished }, `자세히: ${title}`) }
    }
    return { width, content: words(text, { isDim: true, isDone: isFinished && text !== '' }) }
  })
  const row = (item: Row, index: number) => {
    const isFinished = check ? isDone(check, readCell(item, check)) : false
    const title = titleOf(item, props)
    const box = check
      ? textButton(`check-${urlOf(item)}`, isFinished ? '☑' : '☐', () => toggle(item), { color: colors.line }, `${isFinished ? '체크 취소' : '체크'}: ${title}`)
      : null
    return line(box, cellsOf(item, isFinished), index % 2 === 1 ? STRIPE : undefined)
  }
  return (
    <Box flexDirection="column" width="100%">
      {line(null, columns.map(({ prop, width }) => ({ width, content: words(prop.name, { isDim: true }) })), colors.tint)}
      {rows.slice(start, end).map(row)}
      <Box flexDirection="row" alignItems="center" width="100%">
        {addButton}
        <Box flexGrow={1} />
        {rows.length > PER_PAGE ? pager(icon, words, start, end, rows.length, PER_PAGE, 'page', setStart) : null}
      </Box>
    </Box>
  )
}
