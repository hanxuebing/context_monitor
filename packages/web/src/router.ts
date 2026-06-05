import { createRouter, createWebHistory } from 'vue-router';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: () => import('./views/Dashboard.vue') },
    { path: '/session/:id', name: 'session', component: () => import('./views/SessionDetail.vue') },
    { path: '/history', name: 'history', component: () => import('./views/History.vue') },
  ],
});
