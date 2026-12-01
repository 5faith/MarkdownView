<template>
  <div class="milkdown-editor">
    <div ref="scrollEl" class="milkdown-editor__scroll">
      <div ref="rootEl" class="milkdown-editor__root" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useMarkdownStore } from '../stores/useMarkdownStore'
import { useMilkdown } from '../composables/useMilkdown'
import { getEditorScroll, saveEditorScroll } from '../shared/scrollMemory'

const store = useMarkdownStore()
/** 组件随 activeId 重建，按「标签 + 编辑模式」存取滚动位置 */
const scrollKey = `${store.activeId}:wysiwyg`

const rootEl = ref<HTMLElement | null>(null)
const scrollEl = ref<HTMLElement | null>(null)

onMounted(async () => {
  if (!rootEl.value) return
  const { createEditor } = useMilkdown(rootEl.value, scrollEl.value)
  await createEditor()
  // 等布局完成后再恢复，避免 createEditor 期间的高度变化把 scrollTop 夹回顶部
  requestAnimationFrame(() => {
    const top = getEditorScroll(scrollKey)
    if (scrollEl.value && top > 0) scrollEl.value.scrollTop = top
  })
})

onBeforeUnmount(() => {
  if (scrollEl.value) saveEditorScroll(scrollKey, scrollEl.value.scrollTop)
})
</script>

<style scoped lang="scss">
.milkdown-editor {
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;

  &__scroll {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
  }

  &__root {
    min-height: 100%;
  }
}
</style>
