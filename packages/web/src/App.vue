<template>
  <div class="min-h-screen bg-surface text-text">
    <header class="h-14 border-b border-gray-700 flex items-center px-6 bg-card">
      <h1 class="text-lg font-bold text-primary">上下文监控</h1>
      <nav class="ml-8 flex gap-4">
        <router-link to="/" class="text-muted hover:text-text transition">仪表盘</router-link>
        <router-link to="/history" class="text-muted hover:text-text transition">历史记录</router-link>
      </nav>
    </header>
    <main class="p-6">
      <router-view />
    </main>
  </div>
</template>
