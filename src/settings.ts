import type { EditorAction } from './editor'

export type Theme = 'system' | 'light' | 'dark'
export const features = [
  'bold', 'italic', 'underline', 'strike', 'inline-code', 'heading', 'bullet-list', 'ordered-list',
  'blockquote', 'code-block', 'link', 'image', 'table',
] as const
export type EditorFeature = typeof features[number]
export type EditorSettings = { theme: Theme; spellcheck: boolean; disabledFeatures: EditorFeature[]; locale: string; enableUnderline: boolean; allowImgTag: boolean; showWordCount: boolean }
export type SettingsChangeDetail = EditorSettings

const actionFeatures: Record<EditorAction | 'link' | 'image', EditorFeature> = {
  bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike', 'inline-code': 'inline-code',
  h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading',
  'bullet-list': 'bullet-list', 'ordered-list': 'ordered-list', quote: 'blockquote', 'code-block': 'code-block',
  table: 'table', 'add-row': 'table', 'add-row-before': 'table', 'delete-row': 'table',
  'add-column': 'table', 'add-column-before': 'table', 'delete-column': 'table', 'delete-table': 'table',
  'align-left': 'table', 'align-center': 'table', 'align-right': 'table', 'align-default': 'table', link: 'link', image: 'image',
}

export function actionFeature(action: EditorAction | 'link' | 'image'): EditorFeature {
  return actionFeatures[action]
}
