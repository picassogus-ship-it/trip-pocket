// Trip Pocket — Main Application Controller

import {
  state,
  registerUser,
  loginUser,
  loginDemoAccount,
  restoreSession,
  logoutUser
} from './store.js';
import {
  refreshIcons,
  generateAvatarPlaceholder,
  alertSuccess,
  alertError,
  confirmAction,
  showToast
} from './utils.js';
import { initMapPickerControls } from './maps.js';
import { initDashboard, renderDashboard } from './ui-dashboard.js';
import { initPlanner, renderPlanner, openTripEditor } from './ui-planner.js';
import { initMemories, renderMemories } from './ui-memories.js';
import { initSettings, renderSettings } from './ui-settings.js';

let currentView = 'dashboard'; // 'dashboard' | 'planner' | 'memories' | 'settings'

function updateHeaderProfile() {
  if (!state.user) return;
  const avatarUrl = state.user.avatar || generateAvatarPlaceholder(state.user.name);
  const topAvatar = document.getElementById('nav-user-avatar');
  const topName = document.getElementById('nav-user-name');
  const drawerAvatar = document.getElementById('drawer-user-avatar');
  const drawerName = document.getElementById('drawer-user-name');
  const drawerPhone = document.getElementById('drawer-user-phone');

  if (topAvatar) topAvatar.src = avatarUrl;
  if (topName) topName.textContent = state.user.name;
  if (drawerAvatar) drawerAvatar.src = avatarUrl;
  if (drawerName) drawerName.textContent = state.user.name;
  if (drawerPhone) drawerPhone.textContent = state.user.phone;
}

function showAppShell() {
  document.getElementById('auth-view')?.classList.add('hidden');
  document.getElementById('app-shell')?.classList.remove('hidden');
  document.body.classList.add('logged-in');
  updateHeaderProfile();
  switchView('dashboard');
}

function showAuthScreen() {
  document.getElementById('app-shell')?.classList.add('hidden');
  document.getElementById('auth-view')?.classList.remove('hidden');
  document.body.classList.remove('logged-in');
  closeMobileDrawer();
  refreshIcons();
}

export function switchView(viewName) {
  currentView = viewName;

  ['dashboard', 'planner', 'memories', 'settings'].forEach((v) => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.classList.toggle('hidden', v !== viewName);
  });

  // Update Desktop Nav, Drawer Nav & Mobile Bottom Nav active states
  document.querySelectorAll('[data-nav-view]').forEach((btn) => {
    const active = btn.getAttribute('data-nav-view') === viewName;
    btn.classList.toggle('active', active);
  });

  if (viewName === 'dashboard') renderDashboard();
  if (viewName === 'planner') renderPlanner();
  if (viewName === 'memories') renderMemories();
  if (viewName === 'settings') renderSettings();

  closeMobileDrawer();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  refreshIcons();
}

function openMobileDrawer() {
  const drawer = document.getElementById('mobile-drawer');
  const panel = document.getElementById('mobile-drawer-panel');
  if (!drawer || !panel) return;
  drawer.classList.remove('hidden');
  requestAnimationFrame(() => {
    panel.classList.remove('-translate-x-full');
  });
}

function closeMobileDrawer() {
  const drawer = document.getElementById('mobile-drawer');
  const panel = document.getElementById('mobile-drawer-panel');
  if (!drawer || !panel) return;
  panel.classList.add('-translate-x-full');
  setTimeout(() => {
    drawer.classList.add('hidden');
  }, 220);
}

function initAuthUI() {
  const tabSignin = document.getElementById('auth-tab-signin');
  const tabSignup = document.getElementById('auth-tab-signup');
  const formSignin = document.getElementById('signin-form');
  const formSignup = document.getElementById('signup-form');

  const setAuthMode = (mode) => {
    const isSignup = mode === 'signup';
    formSignin?.classList.toggle('hidden', isSignup);
    formSignup?.classList.toggle('hidden', !isSignup);

    tabSignin?.classList.toggle('bg-white', !isSignup);
    tabSignin?.classList.toggle('text-sky-700', !isSignup);
    tabSignin?.classList.toggle('shadow-sm', !isSignup);
    tabSignin?.classList.toggle('text-slate-500', isSignup);

    tabSignup?.classList.toggle('bg-white', isSignup);
    tabSignup?.classList.toggle('text-sky-700', isSignup);
    tabSignup?.classList.toggle('shadow-sm', isSignup);
    tabSignup?.classList.toggle('text-slate-500', !isSignup);
  };

  tabSignin?.addEventListener('click', () => setAuthMode('signin'));
  tabSignup?.addEventListener('click', () => setAuthMode('signup'));
  document.getElementById('go-signup-link')?.addEventListener('click', () => setAuthMode('signup'));
  document.getElementById('go-signin-link')?.addEventListener('click', () => setAuthMode('signin'));

  // Sign In (Phone + Password)
  formSignin?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = document.getElementById('signin-phone').value;
    const password = document.getElementById('signin-password').value;
    try {
      const user = await loginUser({ phone, password });
      formSignin.reset();
      showAppShell();
      showToast(`ยินดีต้อนรับกลับ, ${user.name}!`);
    } catch (err) {
      alertError('เข้าสู่ระบบไม่สำเร็จ', err.message);
    }
  });

  // Sign Up (Name + Phone + Password)
  formSignup?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('signup-name').value;
    const phone = document.getElementById('signup-phone').value;
    const password = document.getElementById('signup-password').value;
    try {
      const user = await registerUser({ name, phone, password });
      formSignup.reset();
      showAppShell();
      alertSuccess('สร้างบัญชี Trip Pocket สำเร็จ!', `ยินดีต้อนรับคุณ ${user.name} เริ่มวางแผนและบันทึกการเดินทางกันเลย`);
    } catch (err) {
      alertError('สมัครสมาชิกไม่สำเร็จ', err.message);
    }
  });

  // 1-Click Demo Account
  document.getElementById('demo-login-btn')?.addEventListener('click', async () => {
    const user = await loginDemoAccount();
    showAppShell();
    showToast(`เข้าสู่บัญชีตัวอย่าง (${user.name}) เรียบร้อย!`);
  });
}

function initNavigation() {
  document.querySelectorAll('[data-nav-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-nav-view');
      if (target) switchView(target);
    });
  });

  document.getElementById('hamburger-btn')?.addEventListener('click', openMobileDrawer);
  document.getElementById('close-drawer-btn')?.addEventListener('click', closeMobileDrawer);
  document.getElementById('mobile-drawer-overlay')?.addEventListener('click', closeMobileDrawer);

  const handleLogout = async () => {
    const ok = await confirmAction('ออกจากระบบ Trip Pocket?', 'ต้องการออกจากระบบใช่หรือไม่?', 'ออกจากระบบ', 'warning');
    if (!ok) return;
    logoutUser();
    showAuthScreen();
    showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
  };

  document.getElementById('nav-logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('drawer-logout-btn')?.addEventListener('click', handleLogout);
}

async function bootstrap() {
  initAuthUI();
  initNavigation();
  initMapPickerControls();

  initDashboard({
    refreshHeaderProfile: updateHeaderProfile,
    goToView: (view) => switchView(view),
    openTripEditor: (tripId) => {
      switchView('planner');
      openTripEditor(tripId);
    },
    createTripFromWishlist: (wishItem) => {
      switchView('planner');
      openTripEditor(null, wishItem);
    }
  });

  initPlanner({
    onDataChanged: () => {
      renderDashboard();
      renderMemories();
    }
  });

  initMemories({
    onDataChanged: () => {
      renderDashboard();
    }
  });

  initSettings({
    onProfileChanged: () => {
      updateHeaderProfile();
      renderDashboard();
    },
    onLogout: () => {
      logoutUser();
      showAuthScreen();
      showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
    }
  });

  // Restore active session if exists
  const user = await restoreSession();
  if (user) {
    showAppShell();
  } else {
    showAuthScreen();
  }
  refreshIcons();
}

document.addEventListener('DOMContentLoaded', bootstrap);
