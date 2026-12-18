// 테스트용 가짜 노션. 실제 노션 MCP가 돌려주는 모양을 따른다.
import type { On } from 'claude-code'

export const PAGE = 'https://app.notion.com/p/' + '1'.repeat(32)
export const DB = 'https://app.notion.com/p/' + '2'.repeat(32)
export const PLAIN = 'view://3333'
export const FILTERED = 'view://4444'

const SCHEMA = {
  '이름': { name: '이름', type: 'title' },
  '완료': { name: '완료', type: 'checkbox' },
  '마감': { name: '마감', type: 'date' },
  '상태': { name: '상태', type: 'status', groups: { complete: [{ name: '끝' }], in_progress: [{ name: '하는 중' }], to_do: [{ name: '할 일' }] } },
  '태그': { name: '태그', type: 'multi_select', options: [{ name: '수업' }, { name: '행정' }] },
  '메모': { name: '메모', type: 'text' },
  '관련': { name: '관련', type: 'relation' },
}

export function dbText(views: { url: string; filtered: boolean }[]): string {
  const state = JSON.stringify({ default_page_template: 'https://app.notion.com/p/' + '9'.repeat(32), name: '할 일 DB', schema: SCHEMA })
  const viewTags = views.map(view => `<view url="${view.url}">\n${JSON.stringify({
    name: '', type: 'table', ...(view.filtered ? { simpleFilters: [{ filter: { property: '완료' } }] } : {}),
  })}\n</view>`).join('\n')
  const text = `<database url="${DB}">\nThe title of this Database is: 할 일 DB\n<data-sources>\n<data-source url="collection://5555">\n`
    + `<data-source-state>\n${state}\n</data-source-state>\n</data-source>\n</data-sources>\n<views>\n${viewTags}\n</views>\n</database>`
  return JSON.stringify({ metadata: { type: 'database' }, title: '할 일 DB', text })
}

export const ROWS = [
  { url: 'r1', '이름': '활동지 인쇄', '완료': '__NO__', 'date:마감:start': '2026-12-18', '상태': '할 일', '태그': '["수업"]', '메모': '양면' },
  { url: 'r2', '이름': '지난 일', '완료': '__NO__', 'date:마감:start': '2026-12-10', '상태': '하는 중', '태그': '["행정"]' },
  { url: 'r3', '이름': '끝난 일', '완료': '__YES__', 'date:마감:start': '2026-12-18', '상태': '끝' },
  { url: 'r4', '이름': '날짜 없는 일', '완료': '__NO__', '상태': '할 일' },
]

export type Call = { server: string; tool: string; args: Record<string, unknown> }
const reply = (text: string, isError = false) => ({ value: { content: [{ type: 'text', text }], isError } })

/** 노션을 흉내 낸다. 모든 부름은 calls에, 쓰기 실패는 fails로. */
export function fakeNotion(on: On, calls: Call[], options: { fails?: boolean; views?: { url: string; filtered: boolean }[]; rows?: unknown[] } = {}) {
  let views = options.views ?? [{ url: FILTERED, filtered: true }, { url: PLAIN, filtered: false }]
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.focus', { plugin: '*' }, () => ({}))
  on('mcp.call', (_, e) => {
    if (e.server !== 'Notion') throw new Error('not connected')
    calls.push({ server: e.server, tool: e.tool, args: e.args })
    switch (e.tool) {
      case 'notion-search':
        return reply(JSON.stringify({ results: [
          { url: `${PAGE}?pvs=204`, title: '업무일지', type: 'page', path: '팀' },
          { url: `${DB}?pvs=204`, title: '할 일 DB', type: 'database', path: '팀 / 업무일지' },
        ] }))
      case 'notion-fetch':
        if (e.args.id === PAGE) return reply(JSON.stringify({ title: '업무일지', text: `<page>\n<database url="${DB}" inline="true"></database>\n</page>` }))
        return reply(dbText(views))
      case 'notion-query-data-sources': {
        const data = e.args.data as { mode: string; view_url: string }
        if (data.mode !== 'view') return reply('한도', true)
        return reply(JSON.stringify({ results: JSON.parse(JSON.stringify(options.rows ?? ROWS)), has_more: false }))
      }
      case 'notion-create-view':
        views = [...views, { url: 'view://6666ef1e-8830-8246-a884-88f829b17d65', filtered: false }]
        return reply('Created view view://6666ef1e-8830-8246-a884-88f829b17d65')
      default:
        if (options.fails) return reply('권한 없음', true)
        return reply(JSON.stringify({ pages: [{ url: 'https://app.notion.com/p/new?pvs=204' }] }))
    }
  })
}

export const BAND = {
  plugin: 'notion-dock',
  component: 'AbovePrompt',
  requestId: 'band',
  props: {
    hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 30 }, view: {},
  },
} as const

/** 2026-12-18 (금) 낮, 세계 표준시. */
export const NOW = Date.UTC(2026, 11, 18, 3, 0)
