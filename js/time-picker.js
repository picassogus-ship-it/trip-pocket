// Trip Pocket — Apple-Style Non-Looping Glass Time Picker (00-23 / 00-59)
// Top stops strictly at 00, bottom stops strictly at 23 (hours) and 59 (minutes).

const ITEM_HEIGHT = 40; // px per wheel row

let pickerOverlayEl = null;
let hourWheelEl = null;
let minWheelEl = null;
let previewEl = null;
let titleEl = null;
let clearBtnEl = null;

let activeInputId = null;
let activeAllowEmpty = false;
let selectedHour = 9;
let selectedMinute = 0;

const boundInputs = new Map(); // inputId -> { buttonEl, valueSpan, placeholder, label, allowEmpty }

function pad2(n) {
  return String(Math.max(0, Number(n) || 0)).padStart(2, '0');
}

function parseHHMM(val) {
  const m = String(val || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const min = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return { h, min };
}

function updatePreview() {
  if (previewEl) {
    previewEl.textContent = `${pad2(selectedHour)}:${pad2(selectedMinute)}`;
  }
  highlightWheelSelection(hourWheelEl, selectedHour);
  highlightWheelSelection(minWheelEl, selectedMinute);
}

function highlightWheelSelection(wheelEl, val) {
  if (!wheelEl) return;
  wheelEl.querySelectorAll('.apple-wheel-item').forEach((item) => {
    const itemVal = Number(item.dataset.val);
    if (itemVal === val) {
      item.classList.add('is-selected');
    } else {
      item.classList.remove('is-selected');
    }
  });
}

function scrollWheelTo(wheelEl, index, smooth = false) {
  if (!wheelEl) return;
  wheelEl.scrollTo({
    top: index * ITEM_HEIGHT,
    behavior: smooth ? 'smooth' : 'auto'
  });
}

function ensurePickerDOM() {
  if (pickerOverlayEl) return;

  const overlay = document.createElement('div');
  overlay.id = 'apple-time-picker-modal';
  overlay.className = 'fixed inset-0 z-[90] hidden modal-backdrop flex items-center justify-center p-4';
  overlay.innerHTML = `
    <div class="apple-time-sheet w-full max-w-[320px] rounded-[28px] overflow-hidden animate-modal-pop">
      <div class="px-5 pt-4 pb-3 flex items-center justify-between border-b border-black/[0.06]">
        <div>
          <div id="apple-tp-title" class="text-[13px] font-semibold text-[#1d1d1f]">เลือกเวลา</div>
          <div class="text-[11px] text-[#86868b]">เลื่อนบนสุด 00 • ล่างสุด 59</div>
        </div>
        <div id="apple-tp-preview" class="apple-tp-preview-pill">09:00</div>
      </div>

      <div class="px-5 pt-3 pb-2">
        <div class="grid grid-cols-2 text-center text-[11px] font-medium text-[#86868b] mb-1.5">
          <span>ชั่วโมง (00–23)</span>
          <span>นาที (00–59)</span>
        </div>

        <div class="apple-wheel-stage relative grid grid-cols-2 gap-2">
          <!-- Center Apple Selection Bar -->
          <div class="apple-wheel-highlight" aria-hidden="true"></div>
          <div class="apple-wheel-colon" aria-hidden="true">:</div>

          <!-- Hours Wheel (00..23, strictly non-looping) -->
          <div id="apple-tp-hours" class="apple-wheel-col" role="listbox" aria-label="ชั่วโมง"></div>

          <!-- Minutes Wheel (00..59, strictly non-looping) -->
          <div id="apple-tp-minutes" class="apple-wheel-col" role="listbox" aria-label="นาที"></div>
        </div>

        <!-- Quick Minute Presets -->
        <div class="mt-3 flex items-center justify-center gap-1.5">
          <button type="button" data-quick-min="0" class="apple-tp-chip">:00</button>
          <button type="button" data-quick-min="15" class="apple-tp-chip">:15</button>
          <button type="button" data-quick-min="30" class="apple-tp-chip">:30</button>
          <button type="button" data-quick-min="45" class="apple-tp-chip">:45</button>
        </div>
      </div>

      <div class="px-4 py-3 mt-1 bg-black/[0.025] border-t border-black/[0.06] flex items-center justify-between gap-2">
        <button type="button" id="apple-tp-clear" class="hidden px-3 py-2 rounded-full text-xs font-medium text-rose-600 hover:bg-rose-50 transition">
          ไม่ระบุ
        </button>
        <div class="flex items-center gap-2 ml-auto">
          <button type="button" id="apple-tp-cancel" class="px-4 py-2 rounded-full text-xs font-medium text-[#515154] bg-white/80 hover:bg-white border border-black/[0.08] transition">
            ยกเลิก
          </button>
          <button type="button" id="apple-tp-confirm" class="px-5 py-2 rounded-full text-xs font-semibold text-white bg-[#0071e3] hover:bg-[#0077ed] shadow-sm transition">
            ตกลง
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  pickerOverlayEl = overlay;
  hourWheelEl = overlay.querySelector('#apple-tp-hours');
  minWheelEl = overlay.querySelector('#apple-tp-minutes');
  previewEl = overlay.querySelector('#apple-tp-preview');
  titleEl = overlay.querySelector('#apple-tp-title');
  clearBtnEl = overlay.querySelector('#apple-tp-clear');

  // Populate Hours 00..23
  const hourHtml = Array.from({ length: 24 }, (_, h) =>
    `<button type="button" class="apple-wheel-item" data-val="${h}" role="option">${pad2(h)}</button>`
  ).join('');
  hourWheelEl.innerHTML = `<div class="apple-wheel-spacer"></div>${hourHtml}<div class="apple-wheel-spacer"></div>`;

  // Populate Minutes 00..59
  const minHtml = Array.from({ length: 60 }, (_, m) =>
    `<button type="button" class="apple-wheel-item" data-val="${m}" role="option">${pad2(m)}</button>`
  ).join('');
  minWheelEl.innerHTML = `<div class="apple-wheel-spacer"></div>${minHtml}<div class="apple-wheel-spacer"></div>`;

  // Scroll sync (with smooth snap detection)
  let hourScrollTimer = null;
  hourWheelEl.addEventListener('scroll', () => {
    const idx = Math.min(23, Math.max(0, Math.round(hourWheelEl.scrollTop / ITEM_HEIGHT)));
    if (idx !== selectedHour) {
      selectedHour = idx;
      updatePreview();
    }
    clearTimeout(hourScrollTimer);
    hourScrollTimer = setTimeout(() => {
      const snapped = Math.min(23, Math.max(0, Math.round(hourWheelEl.scrollTop / ITEM_HEIGHT)));
      selectedHour = snapped;
      updatePreview();
    }, 90);
  }, { passive: true });

  let minScrollTimer = null;
  minWheelEl.addEventListener('scroll', () => {
    const idx = Math.min(59, Math.max(0, Math.round(minWheelEl.scrollTop / ITEM_HEIGHT)));
    if (idx !== selectedMinute) {
      selectedMinute = idx;
      updatePreview();
    }
    clearTimeout(minScrollTimer);
    minScrollTimer = setTimeout(() => {
      const snapped = Math.min(59, Math.max(0, Math.round(minWheelEl.scrollTop / ITEM_HEIGHT)));
      selectedMinute = snapped;
      updatePreview();
    }, 90);
  }, { passive: true });

  // Direct click on any number item scrolls it cleanly to center
  hourWheelEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.apple-wheel-item');
    if (!btn) return;
    selectedHour = Number(btn.dataset.val);
    scrollWheelTo(hourWheelEl, selectedHour, true);
    updatePreview();
  });

  minWheelEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.apple-wheel-item');
    if (!btn) return;
    selectedMinute = Number(btn.dataset.val);
    scrollWheelTo(minWheelEl, selectedMinute, true);
    updatePreview();
  });

  // Quick minute chips (:00, :15, :30, :45)
  overlay.querySelectorAll('[data-quick-min]').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedMinute = Number(chip.getAttribute('data-quick-min'));
      scrollWheelTo(minWheelEl, selectedMinute, true);
      updatePreview();
    });
  });

  // Close & Confirm actions
  const closePicker = () => {
    pickerOverlayEl?.classList.add('hidden');
    activeInputId = null;
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closePicker();
  });
  overlay.querySelector('#apple-tp-cancel')?.addEventListener('click', closePicker);

  clearBtnEl?.addEventListener('click', () => {
    if (activeInputId) {
      setAppleTimeValue(activeInputId, '');
    }
    closePicker();
  });

  overlay.querySelector('#apple-tp-confirm')?.addEventListener('click', () => {
    if (activeInputId) {
      setAppleTimeValue(activeInputId, `${pad2(selectedHour)}:${pad2(selectedMinute)}`);
    }
    closePicker();
  });
}

function openAppleTimePicker(inputId) {
  ensurePickerDOM();
  const meta = boundInputs.get(inputId);
  const inputEl = document.getElementById(inputId);
  if (!inputEl || !meta) return;

  activeInputId = inputId;
  activeAllowEmpty = Boolean(meta.allowEmpty);

  if (titleEl) titleEl.textContent = meta.label || 'เลือกเวลา';
  if (clearBtnEl) {
    clearBtnEl.classList.toggle('hidden', !activeAllowEmpty);
  }

  const parsed = parseHHMM(inputEl.value);
  if (parsed) {
    selectedHour = parsed.h;
    selectedMinute = parsed.min;
  } else {
    selectedHour = meta.defaultHour ?? 9;
    selectedMinute = meta.defaultMinute ?? 0;
  }

  pickerOverlayEl.classList.remove('hidden');
  updatePreview();

  // Position wheels right after becoming visible
  requestAnimationFrame(() => {
    scrollWheelTo(hourWheelEl, selectedHour, false);
    scrollWheelTo(minWheelEl, selectedMinute, false);
    updatePreview();
  });
}

/**
 * Attach Apple-style non-looping time picker to an input element by ID.
 * Hides the native <input> and renders a crisp Apple pill trigger button in its place.
 */
export function attachAppleTimePicker(inputId, options = {}) {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;

  // Avoid double-binding
  if (boundInputs.has(inputId)) {
    setAppleTimeValue(inputId, inputEl.value);
    return;
  }

  const {
    label = 'เลือกเวลา',
    placeholder = '--:--',
    allowEmpty = false,
    defaultHour = 9,
    defaultMinute = 0
  } = options;

  inputEl.type = 'hidden';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'apple-time-trigger w-full';
  btn.setAttribute('aria-label', label);
  btn.innerHTML = `
    <span class="apple-time-trigger-value"></span>
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="apple-time-trigger-icon shrink-0"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
  `;

  inputEl.insertAdjacentElement('afterend', btn);

  const valueSpan = btn.querySelector('.apple-time-trigger-value');
  boundInputs.set(inputId, {
    buttonEl: btn,
    valueSpan,
    placeholder,
    label,
    allowEmpty,
    defaultHour,
    defaultMinute
  });

  btn.addEventListener('click', () => openAppleTimePicker(inputId));

  setAppleTimeValue(inputId, inputEl.value);
}

/**
 * Programmatically set time value ("HH:MM" or "") and sync Apple pill button display
 */
export function setAppleTimeValue(inputId, value) {
  const inputEl = document.getElementById(inputId);
  if (!inputEl) return;
  const clean = value ? String(value).trim() : '';
  inputEl.value = clean;

  const meta = boundInputs.get(inputId);
  if (meta && meta.valueSpan) {
    if (clean) {
      meta.valueSpan.textContent = clean;
      meta.buttonEl.classList.remove('is-empty');
    } else {
      meta.valueSpan.textContent = meta.placeholder || '--:--';
      meta.buttonEl.classList.add('is-empty');
    }
  }
}
