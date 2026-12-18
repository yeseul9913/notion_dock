import { expect, mock, test } from 'claude-code/testing'
import type { TabConfig } from '../hooks/core/tabs.ts'
import { BAND, DB, FILTERED, NOW, PAGE, PLAIN, fakeNotion, type Call } from './fixture.ts'

const TAB: TabConfig = {
  id: 't1', name: '할 일', color: 'blue', page: { url: PAGE, title: '업무일지' }, db: { url: DB, title: '할 일 DB' }, view: PLAIN,
  filters: [{ prop: '완료', op: 'unchecked', values: [] }], sort: { prop: '마감', dir: 'asc' },
  columns: ['이름', '마감', '상태'], check: '완료', shape: 'table', date: '마감', weekdays: [1, 2, 3, 4, 5],
}

const writes = (calls: Call[]) => calls.filter(call => !['notion-search', 'notion-fetch', 'notion-query-data-sources'].includes(call.tool)).map(call => ({ tool: call.tool, args: call.args }))

for (const surface of ['desktop', 'terminal'] as const) {
  test(`처음에는 탭 추가만 있고, 페이지 → DB → 필터를 고르면 탭이 생긴다 (${surface})`, async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on)
    const calls: Call[] = []
    fakeNotion(on, calls)
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await clock.settle()
    const ui = await $.ui.mount({ ...BAND, surface })
    const has = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined

    expect(await has(/노션독/)).toBe(true)
    await ui.press({ key: 'first-tab' })
    await clock.settle()
    expect(await has(/업무일지/)).toBe(true)
    // 내가 만든 것부터 보여 준다.
    expect(calls.find(call => call.tool === 'notion-search')?.args).toEqual({ query: '', filters: { created_by_user_ids: ['me'] }, page_size: 20, max_highlight_length: 0 })

    await ui.press({ key: `page-${PAGE}` })
    await clock.settle()
    // DB가 하나면 바로 골라 필터 없는 보기로 읽고, 미리보기를 보여 준다.
    expect(calls.filter(call => call.tool === 'notion-query-data-sources').map(call => (call.args.data as { view_url: string }).view_url)).toEqual([PLAIN])
    expect(await has(/지금 조건으로 3개/)).toBe(true)

    // 필터 칩을 눌러 조건을 바꾸면 미리보기가 바로 바뀐다.
    await ui.press({ key: 'filter-0' })
    await ui.press({ key: 'op-checked' })
    expect(await has(/지금 조건으로 1개/)).toBe(true)
    await ui.press({ key: 'filter-remove-0' })
    expect(await has(/지금 조건으로 4개/)).toBe(true)
    await ui.press({ key: 'filter-add' })
    await ui.press({ key: 'filter-prop-마감' })
    expect(await has(/지금 조건으로 2개/)).toBe(true)

    await ui.press({ key: 'part-how' })
    await ui.press({ key: 'column-메모' })
    await ui.input({ key: 'tab-name', text: '오늘 할 일', kind: 'change' })
    await ui.press({ key: 'editor-save' })
    await clock.settle()

    expect(await has(/오늘 할 일 1/)).toBe(true)
    expect(await has(/활동지 인쇄/)).toBe(true)
    expect(await has(/^양면$/)).toBe(true)
    expect(await has(/지난 일/)).toBe(false)
    // 쓰기는 하나도 없었다.
    expect(writes(calls)).toEqual([])
    await ui.unmount()
    // 설정은 저장되어 다음 세션에도 남는다.
    await $.session.start({ cwd: '/', surface, isInteractive: true })
    await clock.settle()
    const again = await $.ui.mount({ ...BAND, surface })
    expect(await again.find({ type: 'Text', text: /^오늘 할 일 1$/ })).toBeDefined()
    await again.unmount()
  })
}

test('저장한 탭은 다음 세션에 접힌 채로 읽힌다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^할 일 3$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /활동지 인쇄/ })).toBeUndefined()
  await ui.press({ key: 'tab-t1' })
  expect(await ui.find({ type: 'Text', text: /활동지 인쇄/ })).toBeDefined()
  expect(calls.every(call => call.tool !== 'notion-query-data-sources' || (call.args.data as { mode: string }).mode === 'view')).toBe(true)
  await ui.unmount()
})

test('체크하면 노션에 바로 저장하고, 필터에서 빠지는 줄은 5초 뒤 사라진다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  await ui.press({ key: 'check-r1' })
  expect((await ui.find({ type: 'Text', text: /활동지 인쇄/ }))?.props.strikethrough).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^할 일 2$/ })).toBeDefined()
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /활동지 인쇄/ })).toBeDefined()
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /활동지 인쇄/ })).toBeUndefined()
  expect(writes(calls)).toEqual([{ tool: 'notion-update-page', args: { page_id: 'r1', command: 'update_properties', properties: { '완료': '__YES__' } } }])
  await ui.unmount()
})

test('상태 칸으로 체크하면 완료 그룹으로, 풀면 원래 상태로 돌아간다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [{ ...TAB, check: '상태', filters: [] }], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  await ui.press({ key: 'check-r2' })
  await ui.press({ key: 'check-r2' })
  expect(writes(calls).map(call => (call.args.properties as Record<string, unknown>)['상태'])).toEqual(['끝', '하는 중'])
  await ui.unmount()
})

test('저장하지 못하면 체크를 되돌리고 까닭을 보여 준다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  fakeNotion(on, [], { fails: true })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  await ui.press({ key: 'check-r1' })
  await clock.advance(10_000)
  expect((await ui.find({ type: 'Text', text: /활동지 인쇄/ }))?.props.strikethrough).toBe(false)
  expect(await ui.find({ type: 'Text', text: /권한 없음/ })).toBeDefined()
  await ui.unmount()
})

test('제목을 누르면 자세히가 목록 자리에 뜨고, 고친 칸만 저장한다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  await ui.press({ key: 'open-r1' })
  expect(await ui.find({ type: 'Text', text: /지난 일/ })).toBeUndefined()
  await ui.press({ key: '상태-하는 중' })
  await ui.input({ key: 'field-마감', text: '12/24', kind: 'change' })
  // 적던 내용이 있으면 ‹로 나가지 않는다.
  await ui.press({ key: 'form-back' })
  expect(await ui.find({ type: 'Text', text: /적던 내용이 있어요/ })).toBeDefined()
  await ui.press({ key: 'form-save' })
  await clock.settle()
  expect(writes(calls)).toEqual([{
    tool: 'notion-update-page',
    args: { page_id: 'r1', command: 'update_properties', properties: { '상태': '하는 중', 'date:마감:start': '2026-12-24', 'date:마감:is_datetime': 0 } },
  }])
  expect(await ui.find({ type: 'Text', text: /^12\/24$/ })).toBeDefined()
  await ui.unmount()
})

test('+로 추가하면 필터에 맞는 값을 미리 넣어 만든다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [{ ...TAB, filters: [{ prop: '마감', op: 'today', values: [] }] }], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  await ui.press({ key: 'add-row' })
  await ui.press({ key: 'form-save' })
  expect(await ui.find({ type: 'Text', text: /제목을 적어 주세요/ })).toBeDefined()
  await ui.input({ key: 'field-title', text: '새 일' })
  await clock.settle()
  expect(writes(calls)).toEqual([{
    tool: 'notion-create-pages',
    args: {
      allow_async: false,
      parent: { type: 'data_source_id', data_source_id: '5555' },
      pages: [{ template_id: '9'.repeat(32), properties: { 'date:마감:start': '2026-12-18', 'date:마감:is_datetime': 0, '이름': '새 일' } }],
    },
  }])
  expect(await ui.find({ type: 'Text', text: /새 일/ })).toBeDefined()
  await ui.unmount()
})

test('모든 보기에 필터가 있으면, 누를 때만 노션독 보기를 만든다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on)
  const calls: Call[] = []
  fakeNotion(on, calls, { views: [{ url: FILTERED, filtered: true }] })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'first-tab' })
  await clock.settle()
  await ui.press({ key: `page-${DB}` })
  await clock.settle()
  expect(await ui.find({ type: 'Text', text: /필터 없는|필터가 있어/ })).toBeDefined()
  expect(writes(calls)).toEqual([])
  await ui.press({ key: 'make-view' })
  await clock.settle()
  expect(writes(calls).map(call => call.tool)).toEqual(['notion-create-view'])
  expect(await ui.find({ type: 'Text', text: /지금 조건으로 3개/ })).toBeDefined()
  await ui.unmount()
})

test('설정에서 순서를 바꾸고, 두 번 눌러야 탭을 뺀다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB, { ...TAB, id: 't2', name: '둘째', color: 'green' }], active: 't1' })
  fakeNotion(on, [])
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'settings' })
  const names = async () => (await ui.findAll({ type: 'Text', text: /^(할 일|둘째)$/ })).map(found => found.text)
  expect(await names()).toEqual(['할 일', '둘째'])
  await ui.press({ key: 'settings-down-t1' })
  expect(await names()).toEqual(['둘째', '할 일'])
  await ui.press({ key: 'settings-remove-t2' })
  expect(await names()).toEqual(['둘째', '할 일'])
  await ui.press({ key: 'settings-remove-t2' })
  expect(await names()).toEqual(['할 일'])
  await ui.unmount()
  // 다음 세션에도 그대로다.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const again = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await again.find({ type: 'Text', text: /^둘째/ })).toBeUndefined()
  expect(await again.find({ type: 'Text', text: /^할 일 3$/ })).toBeDefined()
  await again.unmount()
})

test('주간 모양은 고른 요일에 날짜 칸의 항목을 놓는다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [{ ...TAB, shape: 'week', filters: [], weekdays: [1, 2, 3, 4, 5] }], active: 't1' })
  fakeNotion(on, [])
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  expect(await ui.find({ type: 'Text', text: /^금 18 오늘$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^토 19/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /활동지 인쇄/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /지난 일/ })).toBeUndefined()
  await ui.press({ key: 'week-before' })
  expect(await ui.find({ type: 'Text', text: /지난 일/ })).toBeDefined()
  await ui.unmount()
})

test('노션 커넥터가 연결 중이면 기다렸다가 읽는다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const calls: Call[] = []
  fakeNotion(on, calls)
  on('state.get', { plugin: 'engine', key: 'servers' }, () => ({ value: { value: [{ name: 'claude.ai Notion', scope: 'claudeai', state: 'pending' }], version: 1 } }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(calls.length).toBe(0)
  await clock.advance(30_000)
  expect(calls.some(call => call.tool === 'notion-query-data-sources')).toBe(true)
})

test('읽기에 실패하면 잠시 뒤 다시 읽고, 다른 세션에서 돌아오면 1분 기준으로 다시 맞춘다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const calls: Call[] = []
  let failsLeft = 1
  on('mcp.call', { tool: 'notion-fetch' }, async (_, e, next) => {
    if (failsLeft > 0) {
      failsLeft--
      return { value: { content: [{ type: 'text', text: '잠시 연결 안 됨' }], isError: true } }
    }
    return next(e)
  })
  fakeNotion(on, calls)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  await clock.advance(3000)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^할 일 3$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /잠시 연결 안 됨/ })).toBeUndefined()
  const before = calls.length
  await clock.advance(30_000)
  await ui.press({ key: 'tab-t1' })
  expect(calls.length).toBe(before)
  await clock.advance(60_000)
  await ui.press({ key: 'fold' })
  await clock.settle()
  expect(calls.length > before).toBe(true)
  await ui.unmount()
})

test('위의 +는 탭 추가, 긴 목록은 ‹ ›로 넘긴다', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, { tabs: [TAB], active: 't1' })
  const many = Array.from({ length: 9 }, (_, index) => ({ url: `m${index}`, '이름': `일 ${index + 1}`, '완료': '__NO__', 'date:마감:start': `2026-12-1${index}` }))
  fakeNotion(on, [], { rows: many })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'fold' })
  expect(await ui.find({ type: 'Text', text: /^1~7 \/ 9$/ })).toBeDefined()
  await ui.press({ key: 'page-prev' })
  expect(await ui.find({ type: 'Text', text: /^1~7 \/ 9$/ })).toBeDefined()
  await ui.press({ key: 'page-next' })
  expect(await ui.find({ type: 'Text', text: /^8~9 \/ 9$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^일 9$/ })).toBeDefined()
  await ui.press({ key: 'add-tab' })
  expect(await ui.find({ type: 'Text', text: /^탭 추가$/ })).toBeDefined()
  await ui.unmount()
})
