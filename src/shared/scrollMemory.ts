/**
 * 编辑区滚动位置记忆。
 *
 * 标签切换时编辑器组件会按 activeId 整实例重建（撤销栈隔离），
 * 重建后从第一行开始；这里按标签 id 记住滚动位置，挂载时恢复。
 */
const scrollTops = new Map<string, number>()

export function saveEditorScroll(tabId: string, top: number): void {
  if (!tabId) return
  scrollTops.set(tabId, top)
}

export function getEditorScroll(tabId: string): number {
  return tabId ? (scrollTops.get(tabId) ?? 0) : 0
}
