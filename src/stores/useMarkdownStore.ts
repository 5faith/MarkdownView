import { defineStore } from 'pinia'
import { computed, ref, watchEffect } from 'vue'
import DEFAULT_CONTENT from '../assets/TEMPLATE.md?raw'
import type { AppFont, AppTheme, CaretPosition, FileIcon, MarkdownFile } from '../types'
import { loadPreferences, savePreferences } from '../utils/preferences'
import { diskPathEquals, normalizeDiskPath } from '../utils/localImage'
import { showConfirm } from '../composables/showConfirm'

let fileCounter = 0
function createId(): string {
  fileCounter += 1
  return `file-${Date.now()}-${fileCounter}`
}

export const useMarkdownStore = defineStore('markdown', () => {
  const prefs = loadPreferences()

  // 立即应用主题到 DOM，不依赖 Vue 响应式时序
  document.documentElement.dataset.theme = prefs.theme

  const tabs = ref<MarkdownFile[]>([])
  const activeId = ref<string>('')
  const theme = ref<AppTheme>(prefs.theme)
  const font = ref<AppFont>(prefs.font)
  const fontSize = ref(prefs.fontSize)
  const fileIcon = ref<FileIcon>(prefs.fileIcon)
  const sourceMode = ref(prefs.sourceMode)
  const typewriter = ref(prefs.typewriter)
  const showOutline = ref(prefs.showOutline)
  const showFileTree = ref(prefs.workspacePath ? prefs.showFileTree : false)
  const outlineWidth = ref(prefs.outlineWidth)
  const loading = ref(false)
  const workspacePath = ref(prefs.workspacePath)
  const readingMode = ref(false)
  const fileTreeWidth = ref(prefs.fileTreeWidth)
  const fileTreeVersion = ref(0)
  /** 文件树「定位当前文件」请求：每次点按钮都换新对象，同名文件也能重新触发展开/滚动 */
  const revealRequest = ref<{ path: string; seq: number } | null>(null)
  const searchDebounceMs = ref(prefs.searchDebounceMs)
  const searchIntervalMs = ref(prefs.searchIntervalMs)
  const imageDir = ref(prefs.imageDir)
  const caret = ref<CaretPosition>({ line: 1, col: 1 })

  // 字体栈：正文/界面默认系统界面栈，代码默认系统等宽栈（CSS 默认值在 global.scss §4.3）
  const SYSTEM_STACK = 'system-ui, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'
  const MONO_STACK = 'Consolas, "Courier New", "JetBrains Mono", monospace'

  // 外观设置写成根元素内联变量；''（系统默认）移除内联覆盖，走 CSS 默认值
  function applyAppearance() {
    const root = document.documentElement
    root.style.setProperty('--text-size', `${fontSize.value}px`)
    if (font.value === 'mono') {
      root.style.setProperty('--text-font', MONO_STACK)
      root.style.setProperty('--title-font', MONO_STACK)
      root.style.setProperty('--monospace', MONO_STACK)
      return
    }
    if (font.value === '') {
      root.style.removeProperty('--text-font')
      root.style.removeProperty('--title-font')
      root.style.removeProperty('--monospace')
      return
    }
    // 本地字体：正文/界面用所选字体（带系统栈兜底），代码保持等宽
    const family = font.value.replace(/"/g, '')
    const textStack = `"${family}", ${SYSTEM_STACK}`
    root.style.setProperty('--text-font', textStack)
    root.style.setProperty('--title-font', textStack)
    root.style.setProperty('--monospace', MONO_STACK)
  }
  applyAppearance()

  const activeFile = computed(
    () => tabs.value.find((t) => t.id === activeId.value) ?? null,
  )
  const content = computed(() => activeFile.value?.content ?? '')
  const fileName = computed(() => activeFile.value?.name ?? 'Untitled')
  const isSaved = computed(() => activeFile.value?.saved ?? true)

  watchEffect(() => {
    savePreferences({
      theme: theme.value,
      font: font.value,
      fontSize: fontSize.value,
      fileIcon: fileIcon.value,
      sourceMode: sourceMode.value,
      typewriter: typewriter.value,
      showOutline: showOutline.value,
      showFileTree: showFileTree.value,
      outlineWidth: outlineWidth.value,
      fileTreeWidth: fileTreeWidth.value,
      searchDebounceMs: searchDebounceMs.value,
      searchIntervalMs: searchIntervalMs.value,
      imageDir: imageDir.value,
      workspacePath: workspacePath.value,
    })
  })

  // 字体/字号变化立即写回根元素，无需重建组件
  watchEffect(applyAppearance)

  // 文件关联图标：Windows 侧写 HKCU ProgId 与 icons/ 图标；非 Windows 由 Rust 端 no-op
  async function applyFileIcon() {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('set_file_icon', { useFileIcon: fileIcon.value === 'doc' })
  }

  async function setFileIcon(value: FileIcon) {
    const prev = fileIcon.value
    fileIcon.value = value
    try {
      await applyFileIcon()
    } catch (e) {
      fileIcon.value = prev
      const { message } = await import('@tauri-apps/plugin-dialog')
      await message(`设置文件图标失败：${e}`, { title: '文件图标', kind: 'error' })
    }
  }

  let unwatchFile: (() => void) | null = null

  async function startFileWatch(path: string) {
    stopFileWatch()
    try {
      const { watch } = await import('@tauri-apps/plugin-fs')
      unwatchFile = await watch(path, async (event) => {
        const kind = event.type
        if (typeof kind === 'object' && 'modify' in kind) {
          const file = tabs.value.find((t) => t.path === path)
          if (file) {
            const { readTextFile } = await import('@tauri-apps/plugin-fs')
            try {
              const text = await readTextFile(path)
              file.content = text
              file.saved = true
            } catch { /* silent */ }
          }
        }
      }, { delayMs: 300 })
    } catch { /* watch not supported or permission denied */ }
  }

  function stopFileWatch() {
    unwatchFile?.()
    unwatchFile = null
  }

  async function reloadActiveFile() {
    const file = activeFile.value
    if (!file?.path) return

    if (!file.saved) {
      const confirmed = await showConfirm({
        title: 'Reload File',
        message: 'File has unsaved changes. Reload from disk will overwrite them.',
        confirmLabel: 'Reload',
        cancelLabel: 'Keep mine',
      })
      if (!confirmed) return
    }

    try {
      const { readTextFile } = await import('@tauri-apps/plugin-fs')
      const text = await readTextFile(file.path)
      file.content = text
      file.saved = true
    } catch { /* silent */ }
  }

  function hasUnsaved(): boolean {
    return tabs.value.some((t) => !t.saved)
  }

  function addTab(file?: Partial<MarkdownFile>): string {
    const id = createId()
    const tab: MarkdownFile = {
      id,
      path: file?.path ?? '',
      content: file?.content ?? '',
      name: file?.name ?? 'Untitled',
      saved: file?.saved ?? true,
    }
    tabs.value.push(tab)
    activeId.value = id
    return id
  }

  function closeTab(id: string): void {
    const idx = tabs.value.findIndex((t) => t.id === id)
    if (idx === -1) return
    tabs.value.splice(idx, 1)
    if (tabs.value.length === 0) {
      activeId.value = ''
      return
    }
    if (activeId.value === id) {
      const nextIdx = Math.min(idx, tabs.value.length - 1)
      activeId.value = tabs.value[nextIdx]!.id
    }
  }

  function closeOtherTabs(id: string): void {
    const keep = tabs.value.find((t) => t.id === id)
    if (!keep) return
    tabs.value = [keep]
    activeId.value = id
  }

  /** 关闭 id 左侧的全部标签（id 本身保留） */
  function closeTabsToLeft(id: string): void {
    const idx = tabs.value.findIndex((t) => t.id === id)
    if (idx <= 0) return
    tabs.value.splice(0, idx)
    if (!tabs.value.find((t) => t.id === activeId.value)) activeId.value = id
  }

  /** 关闭 id 右侧的全部标签（id 本身保留） */
  function closeTabsToRight(id: string): void {
    const idx = tabs.value.findIndex((t) => t.id === id)
    if (idx === -1 || idx >= tabs.value.length - 1) return
    tabs.value.splice(idx + 1)
    if (!tabs.value.find((t) => t.id === activeId.value)) activeId.value = id
  }

  function closeAllTabs(): void {
    tabs.value = []
    activeId.value = ''
  }

  function closeTabsInWorkspace(wsPath: string): void {
    tabs.value = tabs.value.filter((t) => !t.path.startsWith(wsPath))
    if (tabs.value.length === 0) {
      activeId.value = ''
    } else if (!tabs.value.find((t) => t.id === activeId.value)) {
      activeId.value = tabs.value[0]!.id
    }
  }

  function closeTabsUnderPath(path: string): void {
    const prefix = path.replace(/[\\/]+$/, '') + /[\\/]/.test(path) ? '' : ''
    void prefix
    const sep = path.includes('\\') ? '\\' : '/'
    const base = path.replace(/[\\/]+$/, '')
    tabs.value = tabs.value.filter((t) => t.path !== base && !t.path.startsWith(base + sep))
    if (!tabs.value.find((t) => t.id === activeId.value)) {
      activeId.value = tabs.value.length > 0 ? tabs.value[0]!.id : ''
    }
  }

  function hasUnsavedInWorkspace(wsPath: string): boolean {
    return tabs.value.some((t) => t.path.startsWith(wsPath) && !t.saved)
  }

  function switchTab(id: string) {
    activeId.value = id
  }

  /** 标签拖拽排序：把 fromId 移到 toId 的位置（toId 之后的标签后移一位） */
  function moveTab(fromId: string, toId: string) {
    if (fromId === toId) return
    const from = tabs.value.findIndex((t) => t.id === fromId)
    const to = tabs.value.findIndex((t) => t.id === toId)
    if (from === -1 || to === -1) return
    const [tab] = tabs.value.splice(from, 1)
    if (tab) tabs.value.splice(to, 0, tab)
  }

  function revealInFileTree(path: string) {
    if (!path) return
    // 与目录树节点路径同一套规范化：链接里的 ./、../ 与分隔符差异不能影响匹配
    revealRequest.value = { path: normalizeDiskPath(path), seq: (revealRequest.value?.seq ?? 0) + 1 }
  }

  watchEffect(async () => {
    const file = activeFile.value
    if (file?.path) {
      startFileWatch(file.path)
      if (file.saved) {
        try {
          const { readTextFile } = await import('@tauri-apps/plugin-fs')
          const text = await readTextFile(file.path)
          file.content = text
          file.saved = true
        } catch { /* silent */ }
      }
    } else {
      stopFileWatch()
    }
  })

  function setContent(value: string) {
    const file = activeFile.value
    if (file) {
      file.content = value
      file.saved = false
    }
  }

  function setCaret(pos: CaretPosition) {
    caret.value = pos
  }

  function toggleOutline() {
    showOutline.value = !showOutline.value
  }

  function toggleSourceMode() {
    sourceMode.value = !sourceMode.value
  }

  function toggleReadingMode() {
    readingMode.value = !readingMode.value
  }

  function setCurrentFile(file: MarkdownFile) {
    // 同一文件可能从目录树（/）、链接（./、..、\）等不同写法打开，按规范化路径去重
    const existing = tabs.value.find(
      (t) => t.path !== '' && diskPathEquals(t.path, file.path),
    )

    if (existing) {
      activeId.value = existing.id
      existing.content = file.content
      existing.saved = true
      return
    }
    const id = addTab(file)
    activeId.value = id
  }

  function markSaved() {
    const file = activeFile.value
    if (file) {
      file.saved = true
    }
  }

  function newFile() {
    addTab()
  }

  function initDefault() {
    const hasLaunched = localStorage.getItem('markdownview-launched')
    if (tabs.value.length === 0) {
      if (!hasLaunched) {
        // 名字必须带 .md 扩展名，否则 activeIsMarkdown 判定为否会走 CodeMirror
        addTab({ content: DEFAULT_CONTENT, name: '未命名.md', saved: true })
        localStorage.setItem('markdownview-launched', '1')
      }
    }
  }

  function loadDefaultContent() {
    addTab({ content: DEFAULT_CONTENT, name: 'TEMPLATE.md', saved: true })
  }

  function setWorkspace(path: string) {
    workspacePath.value = path
    showFileTree.value = true
  }

  function clearWorkspace() {
    workspacePath.value = ''
    showFileTree.value = false
  }

  function toggleFileTree() {
    if (!workspacePath.value) return
    showFileTree.value = !showFileTree.value
  }

  function setFileTreeWidth(width: number) {
    fileTreeWidth.value = width
  }

  function refreshFileTree() {
    fileTreeVersion.value++
  }

  function setOutlineWidth(width: number) {
    outlineWidth.value = width
  }

  return {
    tabs,
    activeId,
    activeFile,
    content,
    theme,
    font,
    fontSize,
    fileIcon,
    sourceMode,
    typewriter,
    caret,
    showOutline,
    showFileTree,
    outlineWidth,
    loading,
    workspacePath,
    readingMode,
    fileTreeWidth,
    fileTreeVersion,
    revealRequest,
    searchDebounceMs,
    searchIntervalMs,
    imageDir,
    fileName,
    isSaved,
    hasUnsaved,
    addTab,
    closeTab,
    closeOtherTabs,
    closeTabsToLeft,
    closeTabsToRight,
    closeAllTabs,
    closeTabsInWorkspace,
    closeTabsUnderPath,
    hasUnsavedInWorkspace,
    switchTab,
    moveTab,
    revealInFileTree,
    setContent,
    setCaret,
    toggleOutline,
    toggleSourceMode,
    toggleReadingMode,
    setCurrentFile,
    markSaved,
    newFile,
    initDefault,
    loadDefaultContent,
    setWorkspace,
    clearWorkspace,
    toggleFileTree,
    setFileTreeWidth,
    setOutlineWidth,
    reloadActiveFile,
    refreshFileTree,
    applyFileIcon,
    setFileIcon,
  }
})
