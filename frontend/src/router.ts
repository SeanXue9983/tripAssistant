import { createRouter, createWebHistory } from 'vue-router';
import HomeView from './views/HomeView.vue';
import PlanningView from './views/PlanningView.vue';
import TripDetailView from './views/TripDetailView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/plan/:taskId', name: 'plan', component: PlanningView },
    { path: '/trips/:id', name: 'trip', component: TripDetailView },
  ],
});
