// Trip Pocket — Main Application Controller

import {
  state,
  registerUser,
  loginUser,
  resetUserPassword,
  loginDemoAccount,
  restoreSession,
  logoutUser,
  getUpcomingTrip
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
import { initDashboard, renderDashboard, openUpcomingTripPopup } from './ui-dashboard.js';
import { initPlanner, renderPlanner, openTripEditor, openQuickEditStopModal } from './ui-planner.js';
import { initMemories, renderMemories } from './ui-memories.js';
import { initSettings, renderSettings } from './ui-settings.js';

let currentView = 'dashboard'; // 'dashboard' | 'planner' | 'memories' | 'settings'

function updateHeaderProfile() {
  if (!state.user) return;
  const avatarUrl = state.user.avatar || generateAvatarPlaceholder(state.user.name);
  const topAvatar = document.getElementById('nav-user-avatar');
  const topName = document.getElementById('nav-user-name');
  const topPhone = document.getElementById('nav-user-phone');
  const drawerAvatar = document.getElementById('drawer-user-avatar');
  const drawerName = document.getElementById('drawer-user-name');
  const drawerPhone = document.getElementById('drawer-user-phone');

  if (topAvatar) topAvatar.src = avatarUrl;
  if (topName) topName.textContent = state.user.name;
  if (topPhone) topPhone.textContent = state.user.phone;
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

  // Password Recovery / Reset Modal
  const resetModal = document.getElementById('reset-password-modal');
  const resetForm = document.getElementById('reset-password-form');
  const closeResetModal = () => {
    resetModal?.classList.add('hidden');
    resetForm?.reset();
  };

  document.getElementById('open-reset-password-btn')?.addEventListener('click', () => {
    const typedPhone = document.getElementById('signin-phone')?.value || '';
    const resetPhoneEl = document.getElementById('reset-phone');
    if (resetPhoneEl && typedPhone) resetPhoneEl.value = typedPhone;
    resetModal?.classList.remove('hidden');
    refreshIcons();
  });

  document.getElementById('close-reset-modal')?.addEventListener('click', closeResetModal);
  document.getElementById('cancel-reset-modal')?.addEventListener('click', closeResetModal);
  resetModal?.addEventListener('click', (e) => {
    if (e.target.id === 'reset-password-modal') closeResetModal();
  });

  resetForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = document.getElementById('reset-phone').value;
    const name = document.getElementById('reset-name').value;
    const newPassword = document.getElementById('reset-new-password').value;
    const confirmPassword = document.getElementById('reset-confirm-password').value;

    if (newPassword !== confirmPassword) {
      alertError('รหัสผ่านไม่ตรงกัน', 'กรุณากรอกรหัสผ่านใหม่ทั้งสองช่องให้ตรงกันครับ');
      return;
    }

    try {
      const updatedUser = await resetUserPassword({ phone, name, newPassword });
      closeResetModal();
      const signinPhoneEl = document.getElementById('signin-phone');
      const signinPassEl = document.getElementById('signin-password');
      if (signinPhoneEl) signinPhoneEl.value = updatedUser.phone;
      if (signinPassEl) signinPassEl.value = '';
      alertSuccess('ตั้งรหัสผ่านใหม่สำเร็จ!', 'คุณสามารถใช้รหัสผ่านใหม่เข้าสู่ระบบได้ทันทีครับ');
    } catch (err) {
      alertError('กู้คืนรหัสผ่านไม่สำเร็จ', err.message);
    }
  });
}

const SVG_EYE_OPEN = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>`;
const SVG_EYE_CLOSED = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>`;

function initPasswordToggles() {
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.innerHTML = SVG_EYE_OPEN;
    btn.title = 'แสดงรหัสผ่าน';
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = document.getElementById(targetId);
      if (!input) return;
      const isShowing = input.type === 'text';
      input.type = isShowing ? 'password' : 'text';
      btn.innerHTML = isShowing ? SVG_EYE_OPEN : SVG_EYE_CLOSED;
      btn.title = isShowing ? 'แสดงรหัสผ่าน' : 'ซ่อนรหัสผ่าน';
      btn.classList.toggle('text-sky-600', !isShowing);
      btn.classList.toggle('text-slate-400', isShowing);
    });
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
  document.getElementById('dock-logout-btn')?.addEventListener('click', handleLogout);

  // Top Notification Bell shortcut -> opens Upcoming Trip Route Popup (or Planner if none)
  document.getElementById('top-upcoming-bell-btn')?.addEventListener('click', () => {
    const trip = getUpcomingTrip();
    if (trip) {
      openUpcomingTripPopup(trip);
    } else {
      switchView('planner');
    }
  });
}

function initNativeAppZoomLock() {
  const isInsideInteractiveMap = (target) => {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(
      target.closest('#gmap-picker-canvas, #leaflet-picker-canvas, #world-memories-map')
    );
  };

  // Block iOS Safari pinch-to-zoom gestures outside interactive maps
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((evtName) => {
    document.addEventListener(
      evtName,
      (e) => {
        if (!isInsideInteractiveMap(e.target)) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
  });

  // Block multi-finger pinch zoom outside interactive maps
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches && e.touches.length > 1 && !isInsideInteractiveMap(e.target)) {
        e.preventDefault();
      }
    },
    { passive: false }
  );
}

async function bootstrap() {
  initNativeAppZoomLock();
  initAuthUI();
  initPasswordToggles();
  initNavigation();
  initMapPickerControls();

  initDashboard({
    refreshHeaderProfile: updateHeaderProfile,
    goToView: (view) => switchView(view),
    openTripEditor: (tripId) => {
      switchView('planner');
      openTripEditor(tripId);
    },
    openQuickEditStop: (trip, stopId, onSaved) => {
      openQuickEditStopModal(trip, stopId, onSaved);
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
      renderPlanner();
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
