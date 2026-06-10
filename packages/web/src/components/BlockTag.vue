<template>
  <span
    class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium border whitespace-nowrap shrink-0"
    :class="colorClass"
  >
    <span>{{ displayLabel }}</span>
    <span v-if="subLabel" class="opacity-70 font-mono">{{ subLabel }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  type: string;
  label?: string;
  subLabel?: string;
}>();

const displayLabel = computed(() => props.label ?? props.type);

const colorClass = computed(() => {
  switch (props.type) {
    case 'tool':
    case 'tool_use':
      return 'bg-primary/15 text-primary border-primary/40';
    case 'tool_result':
      return 'bg-blue-500/15 text-blue-300 border-blue-500/40';
    case 'thinking':
      return 'bg-yellow-500/15 text-yellow-300 border-yellow-500/40';
    case 'text':
      return 'bg-gray-500/10 text-gray-300 border-gray-500/30';
    case 'error':
    case 'api_error':
      return 'bg-danger/15 text-danger border-danger/40';
    case 'skill_listing':
    case 'mcp_instructions_delta':
    case 'command_permissions':
    case 'task_reminder':
      return 'bg-green-500/15 text-green-300 border-green-500/40';
    default:
      return 'bg-gray-500/15 text-gray-300 border-gray-500/40';
  }
});
</script>
