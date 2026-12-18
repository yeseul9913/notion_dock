import { expect, test } from 'claude-code/testing'
import { readCell, writeCell } from '../hooks/core/cells.ts'
import { filterName, matches, opsOf, shown, weekRange, type Filter } from '../hooks/core/filter.ts'
import { changes, newForm, parseDay } from '../hooks/core/form.ts'
import { parseDb, parsePageDbs, parseSearch, plainView, serverFrom, dbTitle } from '../hooks/core/notion.ts'
import { fitTab, newTab, readTabs, startValues } from '../hooks/core/tabs.ts'
import { DB, FILTERED, PAGE, PLAIN, ROWS, dbText } from './fixture.ts'

const db = parseDb(DB, dbText([{ url: FILTERED, filtered: true }, { url: PLAIN, filtered: false }]))
const prop = (name: string) => db.props.find(other => other.name === name)!
const TODAY = '2026-12-18'

test('DB를 읽은 답에서 칸 · 보기 · 템플릿을 꺼낸다', () => {
  expect(db.title).toBe('할 일 DB')
  expect(db.source).toBe('collection://5555')
  expect(db.props[0]!.name).toBe('이름')
  expect(prop('상태').options).toEqual(['할 일', '하는 중', '끝'])
  expect(prop('상태').done).toEqual(['끝'])
  expect(prop('태그').options).toEqual(['수업', '행정'])
  expect(db.template).toBe('9'.repeat(32))
  expect(plainView(db)?.url).toBe(PLAIN)
  expect(dbTitle(dbText([]))).toBe('할 일 DB')
})

test('페이지 · 검색 답을 읽는다', () => {
  const text = JSON.stringify({ text: `<database url="${DB}?pvs=1" inline="true"></database>\n<database url="${PAGE}" icon="x">회의록 &amp; 기록</database>\n<database url="${DB}"></database>` })
  expect(parsePageDbs(text)).toEqual([{ url: DB, title: '' }, { url: PAGE, title: '회의록 & 기록' }])
  const found = parseSearch(JSON.stringify({ results: [{ url: `${PAGE}?pvs=204`, title: '', type: 'page', path: '' }, { url: 'x', title: 'y', type: 'user' }] }))
  expect(found).toEqual([{ url: PAGE, title: '(제목 없음)', path: '', kind: 'page' }])
})

test('도구 이름에서 노션 연결 이름을 찾는다', () => {
  expect(serverFrom(['Read', 'mcp__slack__send', 'mcp__claude_ai_Notion__notion-search'])).toBe('claude_ai_Notion')
  expect(serverFrom(['Read'])).toBe(undefined)
})

test('칸 종류마다 노션과 같은 필터 조건을 계산한다', () => {
  const check = (filter: Filter) => ROWS.filter(row => matches(row, filter, db.props, TODAY)).map(row => row.url)
  expect(check({ prop: '마감', op: 'today', values: [] })).toEqual(['r1', 'r3'])
  expect(check({ prop: '마감', op: 'past', values: [] })).toEqual(['r2'])
  expect(check({ prop: '마감', op: 'empty', values: [] })).toEqual(['r4'])
  expect(check({ prop: '마감', op: 'this_week', values: [] })).toEqual(['r1', 'r3'])
  expect(check({ prop: '완료', op: 'unchecked', values: [] })).toEqual(['r1', 'r2', 'r4'])
  expect(check({ prop: '상태', op: 'not_done', values: [] })).toEqual(['r1', 'r2', 'r4'])
  expect(check({ prop: '상태', op: 'any', values: ['하는 중', '끝'] })).toEqual(['r2', 'r3'])
  expect(check({ prop: '태그', op: 'none', values: ['수업'] })).toEqual(['r2', 'r3', 'r4'])
  expect(check({ prop: '이름', op: 'contains', values: ['일'] })).toEqual(['r2', 'r3', 'r4'])
  expect(check({ prop: '메모', op: 'not_empty', values: [] })).toEqual(['r1'])
  // 지워진 칸의 필터는 없는 것으로 친다.
  expect(check({ prop: '없는 칸', op: 'empty', values: [] }).length).toBe(4)
  expect(opsOf(prop('관련'))).toEqual(['empty', 'not_empty'])
  expect(filterName({ prop: '마감', op: 'past', values: [] })).toBe('마감: 지난')
  expect(filterName({ prop: '상태', op: 'any', values: ['할 일', '끝'] })).toBe('상태: 할 일, 끝')
  expect(weekRange(TODAY)).toEqual(['2026-12-14', '2026-12-20'])
})

test('정렬은 빈 값을 늘 뒤로 보낸다', () => {
  const urls = (dir: 'asc' | 'desc') => shown(ROWS, [], { prop: '마감', dir }, db.props, TODAY).map(row => row.url)
  expect(urls('asc')).toEqual(['r2', 'r1', 'r3', 'r4'])
  expect(urls('desc')).toEqual(['r1', 'r3', 'r2', 'r4'])
  const byStatus = shown(ROWS, [], { prop: '상태', dir: 'asc' }, db.props, TODAY).map(row => row.url)
  expect(byStatus).toEqual(['r1', 'r4', 'r2', 'r3'])
  const kept = shown(ROWS, [{ prop: '완료', op: 'unchecked', values: [] }], undefined, db.props, TODAY, row => row.url === 'r3')
  expect(kept.map(row => row.url)).toEqual(['r1', 'r2', 'r3', 'r4'])
})

test('날짜를 여러 방식으로 적을 수 있다', () => {
  expect(parseDay('12/20', TODAY)).toBe('2026-12-20')
  expect(parseDay('1월 5일', TODAY)).toBe('2027-01-05')
  expect(parseDay('2026-11-30', TODAY)).toBe('2026-11-30')
  expect(parseDay('내일', TODAY)).toBe('2026-12-19')
  expect(parseDay('', TODAY)).toBe('')
  expect(parseDay('2/30', TODAY)).toBe(undefined)
  expect(parseDay('다음주', TODAY)).toBe(undefined)
})

test('고친 칸만 노션 모양으로 보낸다', () => {
  const form = newForm(ROWS[0]!)
  form.edits['이름'] = { text: '활동지 인쇄' }
  form.edits['메모'] = { text: '단면 *2장*' }
  form.edits['마감'] = { text: '12/21' }
  form.edits['태그'] = { list: ['수업', '행정'] }
  form.edits['완료'] = { checked: false }
  expect(changes(form, db.props, TODAY)).toEqual({
    '메모': '단면 \\*2장\\*', 'date:마감:start': '2026-12-21', 'date:마감:is_datetime': 0, '태그': ['수업', '행정'],
  })
  form.edits['마감'] = { text: '언젠가' }
  expect(() => changes(form, db.props, TODAY)).toThrow()
  expect(writeCell(prop('완료'), { checked: true })).toEqual({ '완료': '__YES__' })
  expect(writeCell(prop('마감'), { day: '' })).toEqual({ 'date:마감:start': null })
  expect(readCell({ '태그': '["a","b"]' }, prop('태그')).text).toBe('a, b')
})

test('DB를 고르면 알맞은 기본 설정을 만든다', () => {
  const tab = newTab('t1', { url: PAGE, title: '업무일지' }, db, ['blue'])!
  expect(tab).toEqual({
    id: 't1', name: '할 일 DB', color: 'red', page: { url: PAGE, title: '업무일지' }, db: { url: DB, title: '할 일 DB' }, view: PLAIN,
    filters: [{ prop: '완료', op: 'unchecked', values: [] }], sort: { prop: '마감', dir: 'asc' }, date: '마감',
    columns: ['이름', '마감', '상태', '태그'], check: '완료', shape: 'table', weekdays: [1, 2, 3, 4, 5],
  })
  expect(readTabs([tab, { id: 'broken' }, null]).length).toBe(1)
  const renamed = fitTab({ ...tab, columns: ['이름', '옛 칸'], check: '옛 칸' }, db)
  expect(renamed.columns).toEqual(['이름'])
  expect(renamed.check).toBe(undefined)
  const today = { ...tab, filters: [{ prop: '마감', op: 'today' as const, values: [] }, { prop: '상태', op: 'any' as const, values: ['하는 중'] }] }
  expect(startValues(today, db.props, TODAY)).toEqual({ 'date:마감:start': TODAY, 'date:마감:is_datetime': 0, '상태': '하는 중' })
  expect(newTab('t2', { url: PAGE, title: '' }, { ...db, views: [] }, [])).toBe(undefined)
})
