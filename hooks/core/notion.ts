// 노션 MCP 도구에 보낼 내용과, 돌아온 답을 읽는 순수 함수들.
//
// 줄은 저장된 보기(view) 조회로만 읽는다. SQL · rows 조회는 워크스페이스 공용 한도가 있다.

export const SEARCH_TOOL = 'notion-search'
export const FETCH_TOOL = 'notion-fetch'
export const QUERY_TOOL = 'notion-query-data-sources'
export const UPDATE_TOOL = 'notion-update-page'
export const CREATE_TOOL = 'notion-create-pages'
export const VIEW_TOOL = 'notion-create-view'

/** 노션 연결을 찾지 못했을 때 시도하는 이름. */
export const SERVER_NAMES = ['claude.ai Notion', 'Notion', 'notion']

/** 세션의 도구 이름들에서 노션 검색 도구를 가진 연결의 이름을 찾는다. mcp__<연결>__notion-search */
export function serverFrom(tools: string[]): string | undefined {
  for (const name of tools) {
    const match = /^mcp__(.+)__notion-search$/.exec(name)
    if (match) return match[1]
  }
  return undefined
}

export type Row = Record<string, unknown>
export type Found = { url: string; title: string; path: string; kind: 'page' | 'database' }
/** 칸 하나. options: 선택지 이름. done: 상태 칸의 완료 그룹, start: 할 일 그룹. */
export type Prop = { name: string; type: string; options: string[]; done: string[]; start: string[] }
export type View = { url: string; name: string; type: string; isFiltered: boolean }
export type Db = { url: string; title: string; source: string; props: Prop[]; views: View[]; template?: string }

/** 노션 도구의 답에서 글자만 꺼낸다. 실패한 답이면 그 이유로 오류를 낸다. */
export function textOf(result: { content: readonly unknown[]; isError: boolean }): string {
  const text = result.content
    .map(block => (block as { type?: string; text?: string }))
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('')
  if (result.isError) throw new Error(text.slice(0, 200) || '노션이 오류를 돌려줬어요.')
  return text
}

/** 검색어가 없으면 내가 만든 페이지와 DB를 최근 것부터. */
export function searchArgs(query: string): Record<string, unknown> {
  const words = query.trim()
  return words
    ? { query: words, page_size: 20, max_highlight_length: 0 }
    : { query: '', filters: { created_by_user_ids: ['me'] }, page_size: 20, max_highlight_length: 0 }
}

/** 주소 끝의 ?pvs= 같은 꼬리를 뗀다. */
export function bare(url: string): string { return url.split('?')[0]! }

export function idOf(url: string): string {
  return /[0-9a-f]{32}/.exec(bare(url).replace(/-/g, ''))?.[0] ?? url
}

export function parseSearch(text: string): Found[] {
  const parsed = JSON.parse(text) as { results?: { url?: unknown; title?: unknown; path?: unknown; type?: unknown }[] }
  return (parsed.results ?? [])
    .filter(result => typeof result.url === 'string' && (result.type === 'page' || result.type === 'database'))
    .map(result => ({
      url: bare(result.url as string),
      title: typeof result.title === 'string' && result.title ? result.title : '(제목 없음)',
      path: typeof result.path === 'string' ? result.path : '',
      kind: result.type as 'page' | 'database',
    }))
}

function unescapeXml(text: string): string {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
}

/** 페이지 안의 DB들. 이름이 없는 것(연결된 보기)은 title이 빈 글자다. 같은 DB는 한 번만. */
export function parsePageDbs(text: string): { url: string; title: string }[] {
  const found: { url: string; title: string }[] = []
  let body = text
  try {
    const parsed = JSON.parse(text) as { text?: unknown }
    if (typeof parsed.text === 'string') body = parsed.text
  } catch { /* 글자 그대로 온 답 */ }
  for (const match of body.matchAll(/<database url="([^"]+)"[^>]*>([\s\S]*?)<\/database>/g)) {
    const url = bare(match[1]!)
    if (!found.some(db => db.url === url)) found.push({ url, title: unescapeXml(match[2]!.trim()) })
  }
  return found
}

type RawProp = { name?: unknown; type?: unknown; options?: { name?: unknown }[]; groups?: Record<string, { name?: unknown }[]> }
const names = (list: { name?: unknown }[] | undefined) => (list ?? []).map(entry => entry.name).filter((name): name is string => typeof name === 'string')

/** DB를 읽은 답에서 이름만. */
export function dbTitle(text: string): string {
  try {
    const parsed = JSON.parse(text) as { title?: unknown }
    if (typeof parsed.title === 'string' && parsed.title) return parsed.title
  } catch { /* 아래에서 찾는다. */ }
  return /The title of this Database is: (.*)/.exec(text)?.[1]?.replace(/\\n.*$/, '') ?? ''
}

/** DB를 읽은 답에서 칸, 보기, 기본 템플릿을 꺼낸다. 데이터 소스가 여럿이면 첫 번째만 쓴다. */
export function parseDb(url: string, text: string): Db {
  const parsed = JSON.parse(text) as { title?: unknown; text?: unknown }
  const body = typeof parsed.text === 'string' ? parsed.text : text
  const source = /<data-source url="(collection:\/\/[^"]+)">/.exec(body)?.[1]
  const state = /<data-source-state>\s*([\s\S]*?)\s*<\/data-source-state>/.exec(body)?.[1]
  if (!source || !state) throw new Error('DB의 칸을 읽지 못했어요.')
  const config = JSON.parse(state) as { schema?: Record<string, RawProp>; default_page_template?: unknown }
  const props = Object.values(config.schema ?? {})
    .filter(prop => typeof prop.name === 'string' && typeof prop.type === 'string')
    .map(prop => ({
      name: prop.name as string, type: prop.type as string,
      options: names(prop.options ?? [...(prop.groups?.to_do ?? []), ...(prop.groups?.in_progress ?? []), ...(prop.groups?.complete ?? [])]),
      done: names(prop.groups?.complete), start: names(prop.groups?.to_do),
    }))
  // 제목 칸을 맨 앞에.
  props.sort((a, b) => Number(b.type === 'title') - Number(a.type === 'title'))
  const views: View[] = []
  for (const match of body.matchAll(/<view url="(view:\/\/[^"]+)">\s*(\{[\s\S]*?\})\s*<\/view>/g)) {
    const view = JSON.parse(match[2]!) as { name?: unknown; type?: unknown; advancedFilter?: { filters?: unknown[] }; simpleFilters?: unknown[] }
    views.push({
      url: match[1]!, name: typeof view.name === 'string' ? view.name : '', type: typeof view.type === 'string' ? view.type : '',
      isFiltered: (view.advancedFilter?.filters?.length ?? 0) > 0 || (view.simpleFilters?.length ?? 0) > 0,
    })
  }
  const template = typeof config.default_page_template === 'string' ? idOf(config.default_page_template) : undefined
  const title = typeof parsed.title === 'string' && parsed.title ? parsed.title : /The title of this Database is: (.*)/.exec(body)?.[1] ?? '(이름 없는 DB)'
  return { url: bare(url), title, source, props, views, ...(template ? { template } : {}) }
}

/** 줄을 모두 읽을 수 있는 보기: 필터가 없는 것. 표 보기를 먼저 고른다. */
export function plainView(db: Db): View | undefined {
  const plain = db.views.filter(view => !view.isFiltered)
  return plain.find(view => view.type === 'table') ?? plain[0]
}

export function queryArgs(view: string, cursor?: string): Record<string, unknown> {
  return { data: { mode: 'view', view_url: view, page_size: 100, ...(cursor === undefined ? {} : { start_cursor: cursor }) } }
}

export function pageOf(text: string): { rows: Row[]; next?: string } {
  const parsed = JSON.parse(text) as { results?: unknown; has_more?: unknown; next_cursor?: unknown }
  if (!Array.isArray(parsed.results)) throw new Error('노션 답의 형식이 예상과 달라요.')
  const next = parsed.has_more === true && typeof parsed.next_cursor === 'string' ? parsed.next_cursor : undefined
  return { rows: parsed.results as Row[], next }
}

export function updateArgs(url: string, properties: Record<string, unknown>): Record<string, unknown> {
  return { page_id: url, command: 'update_properties', properties }
}

export function createArgs(db: Db, properties: Record<string, unknown>): Record<string, unknown> {
  return {
    allow_async: false,
    parent: { type: 'data_source_id', data_source_id: db.source.replace('collection://', '') },
    pages: [{ ...(db.template ? { template_id: db.template } : {}), properties }],
  }
}

/** 모든 보기에 필터가 있을 때, 사용자가 누르면 만드는 필터 없는 표 보기. */
export function viewArgs(db: Db): Record<string, unknown> {
  return { database_id: db.url, data_source_id: db.source, name: '노션독', type: 'table' }
}

/** 만든 페이지의 주소. */
export function createdUrl(text: string): string {
  const parsed = JSON.parse(text) as { pages?: { url?: unknown }[] }
  const url = parsed.pages?.[0]?.url
  if (typeof url !== 'string') throw new Error('노션이 만든 페이지의 주소를 알려 주지 않았어요.')
  return bare(url)
}

/** 만든 보기의 주소. 답 안의 view:// 주소를 찾는다. */
export function createdView(text: string): string {
  const url = /view:\/\/[0-9a-f-]{32,36}/.exec(text)?.[0]
  if (!url) throw new Error('노션이 만든 보기의 주소를 알려 주지 않았어요.')
  return url
}
