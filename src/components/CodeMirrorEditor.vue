<template>
  <div ref="wrapperEl" class="cm-editor-wrapper">
    <Codemirror
      :model-value="modelValue"
      :extensions="extensions"
      :indent-with-tab="true"
      :tab-size="2"
      :style="{ height: '100%' }"
      @change="$emit('update:modelValue', $event)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Codemirror } from 'vue-codemirror'
import { basicSetup } from 'codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { json } from '@codemirror/lang-json'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { xml } from '@codemirror/lang-xml'
import { markdown } from '@codemirror/lang-markdown'
import { oneDark } from '@codemirror/theme-one-dark'
import { useMarkdownStore } from '../stores/useMarkdownStore'
import { getEditorScroll, saveEditorScroll } from '../shared/scrollMemory'
import { getLanguageFromExtension } from '../utils/fileType'

const props = defineProps<{
  modelValue: string
  fileName: string
}>()

defineEmits<{
  'update:modelValue': [value: string]
}>()

const store = useMarkdownStore()
/** 组件随 activeId 重建，按「标签 + 编辑模式」存取滚动位置 */
const scrollKey = `${store.activeId}:code`
const wrapperEl = ref<HTMLElement | null>(null)

/** CM6 的滚动容器（组件内部生成，只能按类名取） */
function scroller(): HTMLElement | null {
  return wrapperEl.value?.querySelector<HTMLElement>('.cm-scroller') ?? null
}

onMounted(() => {
  // 等 CM6 完成首次布局后再恢复滚动
  requestAnimationFrame(() => {
    const el = scroller()
    const top = getEditorScroll(scrollKey)
    if (el && top > 0) el.scrollTop = top
  })
})

onBeforeUnmount(() => {
  const el = scroller()
  if (el) saveEditorScroll(scrollKey, el.scrollTop)
})

const languageExtension = computed(() => {
  const lang = getLanguageFromExtension(props.fileName)
  switch (lang) {
    case 'javascript': return javascript()
    case 'html': return html()
    case 'css': return css()
    case 'json': return json()
    case 'python': return python()
    case 'rust': return rust()
    case 'xml': return xml()
    case 'markdown': return markdown()
    default: return []
  }
})

const themeExtension = computed(() => {
  return store.theme === 'dark' ? oneDark : []
})

const extensions = computed(() => {
  return [basicSetup, languageExtension.value, themeExtension.value].flat()
})
</script>

<style scoped lang="scss">
.cm-editor-wrapper {
  width: 100%;
  height: 100%;
  overflow: hidden;

  :deep(.cm-editor) {
    height: 100%;
  }

  /* CM6 基础主题把 .cm-scroller 写死为 monospace，必须显式覆盖才能用内置字体 */
  :deep(.cm-scroller) {
    font-family: var(--monospace);
  }
}
</style>
