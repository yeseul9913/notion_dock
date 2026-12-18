// 주간 모양: 고른 요일마다 한 칸, 날짜 칸이 그날에 걸친 항목의 제목. 높이를 고정하고 요일마다 따로 넘긴다.
import type { EngineInterface } from 'claude-code'
import { isDone, readCell, shortDate } from '../core/cells.ts'
import type { Prop, Row } from '../core/notion.ts'
import type { Palette } from '../core/shapes.ts'
import { WEEKDAYS, type TabConfig } from '../core/tabs.ts'
import { SIZE, partsOf, type BandArgument } from './parts.tsx'
import { pager, titleOf, urlOf } from './table-view.tsx'

/** 하루에 한 번에 보여 줄 개수. 넘으면 화살표로 넘긴다. */
export const PER_DAY = 4

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * 86_400_000).toISOString().slice(0, 10)
}

function weekdayOf(day: string): number { return new Date(`${day}T00:00:00Z`).getUTCDay() }

/** "화 15" */
export function dayName(day: string): string { return `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8, 10))}` }

/** 월요일에 시작하는 주에서 고른 요일의 날짜들. offset: 몇 주 뒤인지. */
export function daysOf(today: string, offset: number, weekdays: number[]): string[] {
  const monday = addDays(today, offset * 7 - ((weekdayOf(today) + 6) % 7))
  return [0, 1, 2, 3, 4, 5, 6].map(index => addDays(monday, index)).filter(day => weekdays.includes(weekdayOf(day)))
}

/** 그날에 걸친 항목. 시각이 있는 것이 시간순으로 먼저. */
export function rowsOn(rows: Row[], date: Prop, day: string): Row[] {
  return rows
    .map(row => ({ row, value: readCell(row, date) }))
    .filter(({ value }) => value.day !== '' && value.day <= day && day <= (value.end || value.day))
    .sort((a, b) => (a.value.time ?? '99').localeCompare(b.value.time ?? '99'))
    .map(({ row }) => row)
}

type Tools = {
  tab: TabConfig
  colors: Palette
  props: Prop[]
  rows: Row[]
  today: string
  offset: number
  setOffset: (offset: number) => void
  /** 요일마다 몇 번째 항목부터 보여 줄지. */
  starts: ReadonlyMap<string, number>
  setStart: (day: string, start: number) => void
  open: (row: Row) => void
  add: () => void
}

export function weekView($: EngineInterface, e: BandArgument, tools: Tools) {
  const { tab, colors, props, rows, today, offset, setOffset, starts, setStart, open, add } = tools
  const { Box, Button, Text } = $.ui.resolve(e)
  const { words, textButton, icon } = partsOf($, e)
  const date = props.find(prop => prop.name === tab.date)
  if (!date) return words('주간 모양에 쓸 날짜 칸을 탭 설정에서 골라 주세요.', { isDim: true })
  const check = props.find(prop => prop.name === tab.check)
  const days = daysOf(today, offset, tab.weekdays.length ? tab.weekdays : [1, 2, 3, 4, 5]).map(day => ({ day, items: rowsOn(rows, date, day) }))
  const isDesktop = e.surface === 'desktop'
  const width = `${Math.floor(100 / days.length)}%`
  // 두 줄짜리 제목이 들어갈 높이. 요일을 넘겨도 바뀌지 않는다.
  const height = Math.max(2, Math.min(PER_DAY, Math.max(...days.map(({ items }) => items.length)))) * 1.9
  const isLong = days.some(({ items }) => items.length > PER_DAY)

  const column = ({ day, items }: (typeof days)[number]) => {
    const isToday = day === today
    const start = Math.min(starts.get(day) ?? 0, Math.floor(Math.max(0, items.length - 1) / PER_DAY) * PER_DAY)
    const visible = items.slice(start, start + PER_DAY)
    return (
      <Box flexDirection="column" width={width} minWidth={0}>
        <Box width="100%" alignItems="center" paddingX={isDesktop ? 'xs' : 0} {...(isDesktop ? { height: 1.3, backgroundColor: colors.tint } : {})}>
          {words(`${dayName(day)}${isToday ? ' 오늘' : ''}`, { isBold: isToday, isDim: !isToday, ...(isToday ? { color: colors.line } : {}) })}
        </Box>
        <Box flexDirection="column" width="100%" {...(isDesktop ? { height, rowGap: 0.4, paddingTop: 0.4 } : {})}>
          {visible.map(item => {
            const title = titleOf(item, props)
            const time = readCell(item, date)
            const isFinished = check ? isDone(check, readCell(item, check)) : false
            return (
              <Button key={`week-${day}-${urlOf(item)}`} plain label={`자세히: ${title}`} onPress={() => open(item)}>
                <Box paddingX={isDesktop ? 'xs' : 0}>
                  <Text size={SIZE} maxLines={2} strikethrough={isFinished} dimColor={isFinished}>{`${time.time && time.day === day ? `${time.time} ` : ''}${title}`}</Text>
                </Box>
              </Button>
            )
          })}
        </Box>
        {isLong ? (
          <Box flexDirection="row" alignItems="center" height={isDesktop ? 1.4 : 1}>
            {items.length > PER_DAY ? pager(icon, words, start, start + visible.length, items.length, PER_DAY, `week-${day}`, to => setStart(day, to)) : null}
          </Box>
        ) : null}
      </Box>
    )
  }
  return (
    <Box flexDirection="column" rowGap="xs" width="100%">
      <Box flexDirection="row" alignItems="center" width="100%">
        {icon('week-before', 'left', '지난주', () => setOffset(offset - 1))}
        {words(`${shortDate(days[0]!.day)} ~ ${shortDate(days[days.length - 1]!.day)}`)}
        {icon('week-after', 'right', '다음 주', () => setOffset(offset + 1))}
        {offset === 0 ? null : textButton('week-now', '이번 주', () => setOffset(0), { color: colors.line })}
        <Box flexGrow={1} />
        {textButton('add-row', '+ 새로 만들기', add, { isDim: true }, `${tab.name}에 새로 만들기`)}
      </Box>
      <Box flexDirection="row" alignItems="flex-start" columnGap="xs" width="100%">{days.map(column)}</Box>
    </Box>
  )
}
