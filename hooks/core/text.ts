// 노션의 글자 칸은 서식 기호(마크다운)로 주고받는다. 화면에는 보통 글자로 보여 주고,
// 저장할 때는 적은 글자가 서식으로 바뀌지 않게 한다.

/** isRich: 굵게 · 링크 이름처럼 보통 글자로 옮기면 사라지는 꾸밈이 있다. */
export type Plain = { text: string; isRich: boolean }

const TOKEN = /\\([^a-zA-Z0-9\s])|<br\s*\/?>|\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)|<\/?[a-zA-Z][^>]*>|[*`]|~~/g

function unescape(text: string): string { return text.replace(/\\([^a-zA-Z0-9\s])/g, '$1') }

export function fromNotion(value: unknown): Plain {
  if (typeof value !== 'string') return { text: '', isRich: false }
  let isRich = false
  const text = value.replace(TOKEN, (token, escaped?: string, name?: string, url?: string) => {
    if (escaped !== undefined) return escaped
    if (token.startsWith('<br')) return '\n'
    if (name !== undefined) {
      const shown = unescape(name)
      if (shown !== unescape(url ?? '')) isRich = true
      return shown
    }
    isRich = true
    return token.startsWith('<') ? '' : token
  })
  return { text: text.trim(), isRich }
}

export function toNotion(text: string): string {
  // 주소는 링크로 남도록 그대로 둔다.
  return text.trim().split(/(https?:\/\/\S+)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/[\\*_~`$[\]<>{}|^]/g, '\\$&')))
    .join('')
}

/** 줄바꿈과 겹친 빈칸을 한 칸으로. */
export function oneLine(text: string): string { return text.replace(/\s+/g, ' ').trim() }
