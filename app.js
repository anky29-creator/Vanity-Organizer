/* ==========================================================================
   Vanity & Routine Organizer — Interactive App Logic
   Zero JSON UI · Linked to Google Sheets · Persisted in localStorage
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEYS = {
    products: 'vanity_organizer_products_v2',
    weekly: 'vanity_organizer_weekly_v2',
    checks: 'vanity_organizer_daily_checks_v2',
    lastSync: 'vanity_organizer_last_sync_v2',
  };

  const DATA = window.VANITY_DATA;
  const DAY_INDEX_TO_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const TODAY_SHORT = DAY_INDEX_TO_SHORT[new Date().getDay()];
  const TODAY_ISO = new Date().toISOString().slice(0, 10);

  // Application State
  const state = {
    activeTab: 'shelf',
    products: loadProducts(),
    weekly: loadWeekly(),
    dailyChecks: loadDailyChecks(),
    selectedRoutineDay: TODAY_SHORT,
    showAllPm: false,
    selectedMakeupLook: 'All Makeup',
    filters: {
      search: '',
      type: 'All',
      size: 'All',
      zone: 'All',
      status: 'ActiveAll',
    },
    selectedMixIds: [],
    ruleSeverityFilter: 'all',
  };

  /* ------------------------------------------------------------------------
     Persistence Helpers
     ------------------------------------------------------------------------ */
  function loadProducts() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.products);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {
      // Fallback to synced sheet snapshot
    }
    return clone(DATA.initialProducts);
  }

  function saveProducts() {
    try {
      localStorage.setItem(STORAGE_KEYS.products, JSON.stringify(state.products));
    } catch (_) {}
  }

  function loadWeekly() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.weekly);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length === 7) return parsed;
      }
    } catch (_) {}
    return clone(DATA.weeklyDefaults);
  }

  function saveWeekly() {
    try {
      localStorage.setItem(STORAGE_KEYS.weekly, JSON.stringify(state.weekly));
    } catch (_) {}
  }

  function loadDailyChecks() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.checks);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.date === TODAY_ISO) {
          return { am: {}, pm: {}, makeup: {}, hairBody: {}, ...parsed };
        }
      }
    } catch (_) {}
    return { date: TODAY_ISO, am: {}, pm: {}, makeup: {}, hairBody: {} };
  }

  function saveDailyChecks() {
    try {
      localStorage.setItem(STORAGE_KEYS.checks, JSON.stringify(state.dailyChecks));
    } catch (_) {}
  }

  function clone(val) {
    return JSON.parse(JSON.stringify(val));
  }

  /* ------------------------------------------------------------------------
     Domain Helpers (Freshness / PAO / Sorting / Formatting)
     ------------------------------------------------------------------------ */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isSmallSize(size) {
    const s = (size || '').toLowerCase();
    return s.includes('mini') || s.includes('sample') || s.includes('travel');
  }

  function getStepOrder(category) {
    const match = String(category || '').match(/^(\d+)/);
    if (match) return parseInt(match[1], 10);
    const lower = String(category || '').toLowerCase();
    if (lower.includes('body')) return 20;
    if (lower.includes('hair')) return 30;
    return 99;
  }

  function computeFreshness(product) {
    if (product.status === 'Finished') {
      return { label: 'Finished', tone: 'neutral', daysLeft: null, detail: 'Marked finished' };
    }
    if (product.status === 'Unopened Backup') {
      return { label: 'Unopened', tone: 'slate', daysLeft: null, detail: 'Not opened yet' };
    }
    if (!product.dateOpened) {
      return {
        label: 'Add Open Date',
        tone: 'neutral',
        daysLeft: null,
        detail: `${product.shelfLifeMonths || 12}M PAO · Click Edit to log open date`,
      };
    }
    const opened = new Date(product.dateOpened + 'T00:00:00');
    if (Number.isNaN(opened.getTime())) {
      return { label: 'Fresh', tone: 'sage', daysLeft: null, detail: '' };
    }
    const months = Number(product.shelfLifeMonths) || 12;
    const expiry = new Date(opened);
    expiry.setMonth(expiry.getMonth() + months);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((expiry - todayStart) / (1000 * 60 * 60 * 24));
    const expiryLabel = expiry.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

    if (diffDays < 0) {
      return {
        label: 'Past PAO — Check!',
        tone: 'berry',
        daysLeft: diffDays,
        detail: `Opened ${formatShortDate(product.dateOpened)} · PAO passed (${expiryLabel})`,
      };
    }
    if (diffDays <= 45) {
      return {
        label: 'Use Soon',
        tone: 'amber',
        daysLeft: diffDays,
        detail: `${diffDays}d left (${expiryLabel})`,
      };
    }
    return {
      label: 'Fresh',
      tone: 'sage',
      daysLeft: diffDays,
      detail: `Fresh until ${expiryLabel}`,
    };
  }

  function formatShortDate(iso) {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function getActiveProducts() {
    return state.products.filter((p) => p.status !== 'Finished');
  }

  function getDisplayTitle(p) {
    if (p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase())) {
      return `${p.brand} ${p.name}`;
    }
    return p.name;
  }

  function getFocusMeta(focusName) {
    return (
      DATA.focusOptions.find((f) => f.name === focusName) || {
        name: focusName,
        note: 'Stick to gentle hydration and barrier care.',
        tone: 'sage',
      }
    );
  }

  function showToast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2800);
  }

  /* ------------------------------------------------------------------------
     Tab Navigation
     ------------------------------------------------------------------------ */
  function setActiveTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === `panel-${tabName}`);
    });
    renderAll();
  }

  /* ------------------------------------------------------------------------
     TAB 1: MY SHELF
     ------------------------------------------------------------------------ */
  function renderShelf() {
    const active = getActiveProducts();
    document.getElementById('shelfTabCount').textContent = active.length;

    const skincareCount = active.filter((p) => p.type === 'Skincare').length;
    const makeupCount = active.filter((p) => p.type === 'Makeup').length;
    const hairBodyCount = active.filter((p) => p.type === 'Hair & Body').length;
    const miniCount = active.filter((p) => isSmallSize(p.size)).length;
    const panCount = active.filter((p) => p.status === 'Use Up First').length;

    // Summary Strip
    const strip = document.getElementById('shelfSummaryStrip');
    const summaryItems = [
      { key: 'all', label: 'Active Products', value: active.length, extra: '' },
      { key: 'skincare', label: 'Face Skincare', value: skincareCount, extra: '' },
      { key: 'makeup', label: 'Makeup', value: makeupCount, extra: '' },
      { key: 'hairbody', label: 'Hair & Body', value: hairBodyCount, extra: '' },
      { key: 'minis', label: 'Minis & Travel', value: miniCount, extra: '' },
      { key: 'pan', label: 'Use Up First', value: panCount, extra: panCount > 0 ? 'summary-pill--amber' : '' },
    ];

    strip.innerHTML = summaryItems
      .map((item) => {
        const isCurrent =
          (item.key === 'skincare' && state.filters.type === 'Skincare') ||
          (item.key === 'makeup' && state.filters.type === 'Makeup') ||
          (item.key === 'hairbody' && state.filters.type === 'Hair & Body') ||
          (item.key === 'minis' && state.filters.size === 'Small') ||
          (item.key === 'pan' && state.filters.status === 'Use Up First');
        return `
          <button type="button" class="summary-pill ${item.extra} ${isCurrent ? 'is-active' : ''}" data-quick-filter="${item.key}">
            <span class="summary-pill-value">${item.value}</span>
            <span class="summary-pill-label">${item.label}</span>
          </button>
        `;
      })
      .join('');

    // Populate Zone Filter Dropdown
    const zoneSelect = document.getElementById('shelfZoneFilter');
    const currentZoneVal = state.filters.zone;
    zoneSelect.innerHTML =
      '<option value="All">All Storage Zones</option>' +
      DATA.storageZones
        .map((z) => `<option value="${escapeHtml(z.name)}">${escapeHtml(z.shortName)}</option>`)
        .join('');
    zoneSelect.value = currentZoneVal;

    // Filter Products
    const q = state.filters.search.trim().toLowerCase();
    const filtered = state.products.filter((p) => {
      const fresh = computeFreshness(p);
      if (state.filters.status === 'ActiveAll' && p.status === 'Finished') return false;
      if (state.filters.status === 'Use Up First' && p.status !== 'Use Up First') return false;
      if (state.filters.status === 'Unopened Backup' && p.status !== 'Unopened Backup') return false;
      if (state.filters.status === 'Finished' && p.status !== 'Finished') return false;
      if (state.filters.status === 'Alerts') {
        if (p.status === 'Finished') return false;
        if (fresh.label !== 'Past PAO — Check!' && fresh.label !== 'Use Soon') return false;
      }

      if (state.filters.type !== 'All' && p.type !== state.filters.type) return false;
      if (state.filters.size === 'Small' && !isSmallSize(p.size)) return false;
      if (state.filters.size !== 'All' && state.filters.size !== 'Small' && p.size !== state.filters.size) {
        return false;
      }
      if (state.filters.zone !== 'All' && p.zone !== state.filters.zone) return false;

      if (q) {
        const hay = [
          p.name,
          p.brand,
          p.type,
          p.category,
          p.actives,
          p.tags,
          p.zone,
          p.howToUse,
          p.notes,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Sort: Skincare -> Makeup -> Hair & Body, then Step Order
    const typeRank = { Skincare: 1, Makeup: 2, 'Hair & Body': 3 };
    filtered.sort((a, b) => {
      const tr = (typeRank[a.type] || 9) - (typeRank[b.type] || 9);
      if (tr !== 0) return tr;
      return getStepOrder(a.category) - getStepOrder(b.category);
    });

    const hasActiveFilters =
      q !== '' ||
      state.filters.type !== 'All' ||
      state.filters.size !== 'All' ||
      state.filters.zone !== 'All' ||
      state.filters.status !== 'ActiveAll';

    document.getElementById('shelfResultsCount').textContent = `Showing ${filtered.length} ${
      filtered.length === 1 ? 'product' : 'products'
    }`;
    document.getElementById('clearFiltersBtn').style.display = hasActiveFilters ? 'inline-flex' : 'none';

    const grid = document.getElementById('shelfProductGrid');
    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <p style="margin: 0 0 10px; font-weight: 600;">No products match these filters.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="emptyClearBtn">Show Active Shelf</button>
        </div>
      `;
      const btn = document.getElementById('emptyClearBtn');
      if (btn) btn.addEventListener('click', resetShelfFilters);
      return;
    }

    grid.innerHTML = filtered
      .map((p) => {
        const fresh = computeFreshness(p);
        const zoneShort =
          (DATA.storageZones.find((z) => z.name === p.zone) || {}).shortName || p.zone || 'Unassigned';
        const statusBadge =
          p.status === 'Use Up First'
            ? `<span class="badge badge-amber">Use Up First</span>`
            : p.status === 'Unopened Backup'
            ? `<span class="badge badge-slate">Unopened Backup</span>`
            : '';

        return `
          <article class="product-card ${p.status === 'Finished' ? 'is-finished' : ''}">
            <div class="product-card-top">
              <div>
                <div class="product-category">${escapeHtml(p.type)} · ${escapeHtml(p.category)}</div>
                <h3 class="product-title">${escapeHtml(p.name)}</h3>
                <div class="product-brand">${escapeHtml(p.brand || '')}</div>
              </div>
              <span class="badge badge-${fresh.tone}">${escapeHtml(fresh.label)}</span>
            </div>

            <div class="product-meta-row">
              <span class="meta-tag">${escapeHtml(p.size)}${p.amount ? ` · ${escapeHtml(p.amount)}` : ''}</span>
              <span class="meta-tag">${escapeHtml(p.whenToUse || 'Anytime')}</span>
              <span class="meta-tag">${escapeHtml(zoneShort)}</span>
              ${statusBadge}
            </div>

            ${
              p.actives
                ? `<div class="product-meta-row">
                    ${p.actives
                      .split(',')
                      .map((a) => `<span class="badge badge-clay">${escapeHtml(a.trim())}</span>`)
                      .join('')}
                  </div>`
                : ''
            }

            ${p.howToUse ? `<p class="product-howto">${escapeHtml(p.howToUse)}</p>` : ''}
            ${p.notes ? `<p class="product-note">${escapeHtml(p.notes)}</p>` : ''}

            <div class="product-card-footer">
              <span class="pao-caption">${escapeHtml(fresh.detail)}</span>
              <div class="card-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-action="mix" data-id="${escapeHtml(p.id)}" title="Check compatibility">
                  Mix Check
                </button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-id="${escapeHtml(p.id)}">
                  Edit
                </button>
                <button type="button" class="btn btn-soft btn-sm" data-action="toggle-finish" data-id="${escapeHtml(p.id)}">
                  ${p.status === 'Finished' ? 'Restore' : 'Finish'}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function resetShelfFilters() {
    state.filters = {
      search: '',
      type: 'All',
      size: 'All',
      zone: 'All',
      status: 'ActiveAll',
    };
    document.getElementById('shelfSearchInput').value = '';
    document.getElementById('shelfSizeFilter').value = 'All';
    document.getElementById('shelfZoneFilter').value = 'All';
    document.getElementById('shelfStatusFilter').value = 'ActiveAll';
    document.querySelectorAll('#shelfTypeFilter .segmented-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.type === 'All');
    });
    renderShelf();
  }

  /* ------------------------------------------------------------------------
     TAB 2: TODAY'S ROUTINE
     ------------------------------------------------------------------------ */
  function isProductForTonight(product, focusName) {
    const tags = (product.tags || '').toLowerCase();
    const when = (product.whenToUse || '').toLowerCase();
    const focus = focusName.toLowerCase();

    if (product.status === 'Unopened Backup' || product.status === 'Finished') return false;
    if (product.type !== 'Skincare') return false;
    if (!when.includes('pm') && !when.includes('weekly')) return false;

    if (tags.includes('mask') && !tags.includes('daily')) {
      return focus.includes('mask');
    }
    if (tags.includes('exfoliate') && !tags.includes('daily')) {
      return focus.includes('exfoliate');
    }
    if (tags.includes('retinoid') && !tags.includes('daily')) {
      return focus.includes('retinoid');
    }
    return true;
  }

  function renderRoutine() {
    const selectedDayObj =
      state.weekly.find((d) => d.day === state.selectedRoutineDay) || state.weekly[0];
    const focusMeta = getFocusMeta(selectedDayObj.focus);

    // Banner
    const banner = document.getElementById('todayBanner');
    banner.innerHTML = `
      <div>
        <div class="today-focus-label">
          ${selectedDayObj.day === TODAY_SHORT ? `Today · ${selectedDayObj.fullDay}` : `Previewing ${selectedDayObj.fullDay}`}
        </div>
        <h3 class="today-focus-title">Tonight's Focus: ${escapeHtml(selectedDayObj.focus)}</h3>
        <p class="today-focus-note">${escapeHtml(selectedDayObj.note || focusMeta.note)}</p>
      </div>
      <div class="day-switcher" role="group" aria-label="Choose day of week">
        ${state.weekly
          .map((d) => {
            const isSel = d.day === state.selectedRoutineDay;
            const isTod = d.day === TODAY_SHORT;
            return `<button type="button" class="day-chip ${isSel ? 'is-selected' : ''} ${
              isTod ? 'is-today' : ''
            }" data-routine-day="${d.day}">${d.day}${isTod ? ' •' : ''}</button>`;
          })
          .join('')}
      </div>
    `;

    // AM Face Skincare Steps
    const amSteps = state.products
      .filter(
        (p) =>
          p.type === 'Skincare' &&
          p.status !== 'Finished' &&
          p.status !== 'Unopened Backup' &&
          (p.whenToUse || '').toLowerCase().includes('am')
      )
      .sort((a, b) => getStepOrder(a.category) - getStepOrder(b.category));

    // PM Face Skincare Steps
    const allPmCandidates = state.products
      .filter(
        (p) =>
          p.type === 'Skincare' &&
          p.status !== 'Finished' &&
          p.status !== 'Unopened Backup' &&
          ((p.whenToUse || '').toLowerCase().includes('pm') ||
            (p.whenToUse || '').toLowerCase().includes('weekly'))
      )
      .sort((a, b) => getStepOrder(a.category) - getStepOrder(b.category));

    const pmTonightSteps = allPmCandidates.filter((p) => isProductForTonight(p, selectedDayObj.focus));
    const pmSkippedSteps = allPmCandidates.filter((p) => !isProductForTonight(p, selectedDayObj.focus));

    const amDoneCount = amSteps.filter((p) => state.dailyChecks.am[p.id]).length;
    const pmDoneCount = pmTonightSteps.filter((p) => state.dailyChecks.pm[p.id]).length;

    const amPct = amSteps.length ? Math.round((amDoneCount / amSteps.length) * 100) : 0;
    const pmPct = pmTonightSteps.length ? Math.round((pmDoneCount / pmTonightSteps.length) * 100) : 0;

    const grid = document.getElementById('skincareRoutineGrid');
    grid.innerHTML = `
      <div class="routine-card">
        <div class="routine-card-header">
          <div>
            <h3 class="routine-card-title">Morning (AM) Face Skincare</h3>
            <p class="routine-card-sub">Thin → Thick · ${amDoneCount} of ${amSteps.length} done today</p>
          </div>
          ${
            amDoneCount > 0
              ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-check="am">Reset</button>`
              : `<span class="badge badge-sage">Daily AM</span>`
          }
        </div>
        <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${amPct}%"></div></div>
        <ol class="step-list">
          ${
            amSteps.length > 0
              ? amSteps.map((p, idx) => renderStepItem(p, `AM ${idx + 1}`, 'am', false)).join('')
              : `<li class="step-item"><div class="step-body"><p class="step-desc" style="margin:0;">No AM face skincare products added yet — click <strong>Add Product</strong> anytime.</p></div></li>`
          }
        </ol>
      </div>

      <div class="routine-card">
        <div class="routine-card-header">
          <div>
            <h3 class="routine-card-title">Evening (PM) Face Skincare</h3>
            <p class="routine-card-sub">${escapeHtml(selectedDayObj.focus)} · ${pmDoneCount} of ${
      pmTonightSteps.length
    } done</p>
          </div>
          <div style="display:flex; gap:6px; align-items:center;">
            ${
              pmSkippedSteps.length > 0
                ? `<button type="button" class="btn btn-soft btn-sm" id="toggleAllPmBtn">
                     ${state.showAllPm ? 'Hide Skipped' : `Show Skipped (${pmSkippedSteps.length})`}
                   </button>`
                : ''
            }
            ${
              pmDoneCount > 0
                ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-check="pm">Reset</button>`
                : ''
            }
          </div>
        </div>
        <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${pmPct}%"></div></div>
        <ol class="step-list">
          ${
            pmTonightSteps.length > 0
              ? pmTonightSteps.map((p, idx) => renderStepItem(p, `PM ${idx + 1}`, 'pm', false)).join('')
              : `<li class="step-item"><div class="step-body"><p class="step-desc" style="margin:0;">No PM face skincare products added yet.</p></div></li>`
          }
          ${
            state.showAllPm
              ? pmSkippedSteps
                  .map((p) => renderStepItem(p, 'Skip Tonight', 'pm', true, selectedDayObj.focus))
                  .join('')
              : ''
          }
        </ol>
      </div>
    `;

    // Makeup Section
    const allMakeup = state.products
      .filter((p) => p.type === 'Makeup' && p.status !== 'Finished' && p.status !== 'Unopened Backup')
      .sort((a, b) => getStepOrder(a.category) - getStepOrder(b.category));

    const filteredMakeup =
      state.selectedMakeupLook === 'All Makeup'
        ? allMakeup
        : allMakeup.filter((p) =>
            (p.tags || '').toLowerCase().includes(state.selectedMakeupLook.toLowerCase())
          );

    const makeupDoneCount = filteredMakeup.filter((p) => state.dailyChecks.makeup[p.id]).length;
    const makeupPct = filteredMakeup.length
      ? Math.round((makeupDoneCount / filteredMakeup.length) * 100)
      : 0;

    const makeupCard = document.getElementById('makeupRoutineCard');
    makeupCard.innerHTML = `
      <div class="routine-card-header">
        <div>
          <h3 class="routine-card-title">Makeup Application Order — Creams Before Powders</h3>
          <p class="routine-card-sub">Filter by look · ${makeupDoneCount} of ${filteredMakeup.length} steps checked</p>
        </div>
        ${
          makeupDoneCount > 0
            ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-check="makeup">Reset</button>`
            : ''
        }
      </div>

      <div class="look-pills" role="group" aria-label="Select makeup look">
        ${DATA.makeupLooks
          .map(
            (look) => `
          <button type="button" class="look-pill ${
            state.selectedMakeupLook === look ? 'is-active' : ''
          }" data-makeup-look="${escapeHtml(look)}">${escapeHtml(look)}</button>
        `
          )
          .join('')}
      </div>

      <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${makeupPct}%"></div></div>
      <ol class="step-list">
        ${
          filteredMakeup.length > 0
            ? filteredMakeup.map((p, idx) => renderStepItem(p, `Step ${idx + 1}`, 'makeup', false)).join('')
            : `<li class="step-item"><div class="step-body"><p class="step-desc" style="margin:0;">No makeup items tagged for <strong>${escapeHtml(
                state.selectedMakeupLook
              )}</strong> yet.</p></div></li>`
        }
      </ol>
    `;

    // Hair & Body Care Section
    const hairBodyItems = state.products
      .filter((p) => p.type === 'Hair & Body' && p.status !== 'Finished' && p.status !== 'Unopened Backup')
      .sort((a, b) => getStepOrder(a.category) - getStepOrder(b.category));

    const hbDoneCount = hairBodyItems.filter((p) => state.dailyChecks.hairBody[p.id]).length;
    const hbPct = hairBodyItems.length ? Math.round((hbDoneCount / hairBodyItems.length) * 100) : 0;

    const hbCard = document.getElementById('hairBodyRoutineCard');
    hbCard.innerHTML = `
      <div class="routine-card-header">
        <div>
          <h3 class="routine-card-title">Hair &amp; Body Care Routine</h3>
          <p class="routine-card-sub">Body peel nights (Mon/Thu), daily body care &amp; wash-day hair order · ${hbDoneCount} of ${hairBodyItems.length} checked</p>
        </div>
        ${
          hbDoneCount > 0
            ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-check="hairBody">Reset</button>`
            : `<span class="badge badge-clay">${hairBodyItems.length} products</span>`
        }
      </div>
      <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${hbPct}%"></div></div>
      <ol class="step-list">
        ${
          hairBodyItems.length > 0
            ? hairBodyItems
                .map((p) => {
                  const isBody = (p.category || '').toLowerCase().includes('body');
                  const tagLabel = isBody ? 'Body' : 'Hair';
                  const isTonightHighlight =
                    (selectedDayObj.focus.toLowerCase().includes('exfoliate') &&
                      (p.tags || '').toLowerCase().includes('exfoliate')) ||
                    (selectedDayObj.focus.toLowerCase().includes('mask') && !isBody);
                  return renderStepItem(
                    p,
                    isTonightHighlight ? `${tagLabel} · Tonight` : tagLabel,
                    'hairBody',
                    false
                  );
                })
                .join('')
            : `<li class="step-item"><div class="step-body"><p class="step-desc" style="margin:0;">No hair or body products added yet.</p></div></li>`
        }
      </ol>
    `;
  }

  function renderStepItem(p, stepLabel, bucket, isSkipped, focusName) {
    const checked = Boolean(state.dailyChecks[bucket] && state.dailyChecks[bucket][p.id]);
    const fresh = computeFreshness(p);
    const zoneShort =
      (DATA.storageZones.find((z) => z.name === p.zone) || {}).shortName || p.zone || '';
    const freshnessAlert =
      fresh.label === 'Past PAO — Check!' || fresh.label === 'Use Soon'
        ? `<span class="badge badge-${fresh.tone}">${escapeHtml(fresh.label)}</span>`
        : '';

    return `
      <li class="step-item ${checked ? 'is-done' : ''} ${isSkipped ? 'is-skipped' : ''}">
        ${
          isSkipped
            ? ''
            : `<input type="checkbox" class="step-checkbox" data-check-bucket="${bucket}" data-check-id="${escapeHtml(
                p.id
              )}" ${checked ? 'checked' : ''} aria-label="Mark ${escapeHtml(getDisplayTitle(p))} complete" />`
        }
        <div class="step-body">
          <div class="step-header">
            <span class="step-num">${escapeHtml(stepLabel)}</span>
            <span class="step-name">${escapeHtml(getDisplayTitle(p))}</span>
            <span class="step-cat">${escapeHtml(p.category)}</span>
          </div>
          ${
            isSkipped
              ? `<p class="step-desc">Rest tonight (reserved for <strong>${escapeHtml(
                  p.tags || 'other nights'
                )}</strong> — tonight is ${escapeHtml(focusName)}).</p>`
              : `<p class="step-desc">${escapeHtml(p.howToUse || p.notes || '')}</p>`
          }
          <div class="step-tags">
            <span class="meta-tag">Grab from: ${escapeHtml(zoneShort)}</span>
            <span class="meta-tag">${escapeHtml(p.whenToUse || p.size)}</span>
            ${p.status === 'Use Up First' ? '<span class="badge badge-amber">Use Up First</span>' : ''}
            ${freshnessAlert}
          </div>
        </div>
      </li>
    `;
  }

  /* ------------------------------------------------------------------------
     TAB 3: WEEKLY SCHEDULE
     ------------------------------------------------------------------------ */
  function renderWeekly() {
    const active = getActiveProducts();
    const amHighlights = active
      .filter(
        (p) =>
          p.type === 'Skincare' &&
          p.status !== 'Unopened Backup' &&
          (p.whenToUse || '').toLowerCase().includes('am')
      )
      .map((p) => getDisplayTitle(p));

    const weekGrid = document.getElementById('weeklyCycleGrid');
    weekGrid.innerHTML = state.weekly
      .map((dayObj, index) => {
        const isToday = dayObj.day === TODAY_SHORT;
        const pmTreatments = getPmKeyTreatmentsForFocus(dayObj.focus, active);

        return `
          <div class="day-card ${isToday ? 'is-today' : ''} ${dayObj.done ? 'is-done' : ''}">
            <div class="day-card-head">
              <span class="day-name">${escapeHtml(dayObj.day)}</span>
              ${isToday ? '<span class="badge badge-clay">Today</span>' : ''}
            </div>

            <select class="day-focus-select" data-day-focus-index="${index}" aria-label="${escapeHtml(
          dayObj.fullDay
        )} evening focus">
              ${DATA.focusOptions
                .map(
                  (opt) =>
                    `<option value="${escapeHtml(opt.name)}" ${
                      dayObj.focus === opt.name ? 'selected' : ''
                    }>${escapeHtml(opt.name)}</option>`
                )
                .join('')}
            </select>

            <div>
              <div class="day-block-label">PM / Body &amp; Hair Focus</div>
              <p class="day-block-text">${escapeHtml(pmTreatments.join(', ') || 'Hydration & barrier')}</p>
            </div>

            <div>
              <div class="day-block-label">AM Highlights</div>
              <p class="day-block-text">${escapeHtml(amHighlights.join(', ') || 'Daily staples')}</p>
            </div>

            <p class="day-note">${escapeHtml(dayObj.note)}</p>

            <label class="day-done-toggle">
              <input type="checkbox" data-day-done-index="${index}" ${dayObj.done ? 'checked' : ''} />
              <span>${dayObj.done ? 'Done this week' : 'Mark done'}</span>
            </label>
          </div>
        `;
      })
      .join('');

    // Pan / Use Up First Queue
    const queue = active.filter((p) => p.status === 'Use Up First');
    document.getElementById('panQueueCount').textContent = `${queue.length} ${
      queue.length === 1 ? 'item' : 'items'
    }`;

    const queueEl = document.getElementById('panQueueList');
    if (queue.length === 0) {
      queueEl.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1; padding: 26px;">
          All "Use Up First" minis are finished! Mark any item as <strong>Use Up First</strong> on My Shelf to add it here.
        </div>
      `;
      return;
    }

    queueEl.innerHTML = queue
      .map((p) => {
        const zoneShort =
          (DATA.storageZones.find((z) => z.name === p.zone) || {}).shortName || p.zone;
        return `
          <div class="queue-item">
            <div>
              <h4 class="queue-item-title">${escapeHtml(getDisplayTitle(p))}</h4>
              <p class="queue-item-meta">
                ${escapeHtml(p.size)}${p.amount ? ` (${escapeHtml(p.amount)})` : ''} · ${escapeHtml(
          p.category
        )} · ${escapeHtml(zoneShort)}
              </p>
              <p class="queue-item-reason">${escapeHtml(p.notes || p.howToUse || 'Priority to finish')}</p>
            </div>
            <button type="button" class="btn btn-soft btn-sm" data-pan-finish="${escapeHtml(p.id)}">
              Finished ✓
            </button>
          </div>
        `;
      })
      .join('');
  }

  function getPmKeyTreatmentsForFocus(focus, activeProducts) {
    const f = focus.toLowerCase();
    const open = activeProducts.filter((p) => p.status !== 'Unopened Backup');
    if (f.includes('exfoliate')) {
      return open
        .filter((p) => (p.tags || '').toLowerCase().includes('exfoliate'))
        .map((p) => getDisplayTitle(p));
    }
    if (f.includes('retinoid')) {
      return open
        .filter((p) => (p.tags || '').toLowerCase().includes('retinoid'))
        .map((p) => getDisplayTitle(p));
    }
    if (f.includes('mask')) {
      return open
        .filter(
          (p) =>
            (p.tags || '').toLowerCase().includes('mask') ||
            (p.category || '').toLowerCase().includes('hair')
        )
        .map((p) => getDisplayTitle(p));
    }
    return open
      .filter(
        (p) =>
          (p.tags || '').toLowerCase().includes('recovery') ||
          ((p.category || '').toLowerCase().includes('body') && (p.tags || '').toLowerCase().includes('daily'))
      )
      .map((p) => getDisplayTitle(p));
  }

  /* ------------------------------------------------------------------------
     TAB 4: ORGANIZE SPACE
     ------------------------------------------------------------------------ */
  function renderSpace() {
    const active = getActiveProducts();

    // Insights
    const minisInDaily = active.filter(
      (p) => p.zone === 'Daily Grab (Counter/Vanity)' && isSmallSize(p.size)
    );
    const missingOpenDate = active.filter((p) => p.status !== 'Unopened Backup' && !p.dateOpened);
    const expiringItems = active.filter((p) => {
      const f = computeFreshness(p);
      return f.label === 'Past PAO — Check!' || f.label === 'Use Soon';
    });
    const hairBodyDaily = active.filter(
      (p) => p.type === 'Hair & Body' && p.zone === 'Daily Grab (Counter/Vanity)'
    );

    const insightsEl = document.getElementById('spaceInsightsRow');
    insightsEl.innerHTML = `
      <div class="insight-card">
        <h3 class="insight-title">
          <span class="badge badge-clay">Big vs. Small</span>
          Vanity Balance
        </h3>
        <p class="insight-body">
          ${
            minisInDaily.length === 0
              ? 'Great separation! Your travel/mini items are kept out of Daily Grab so they stop hiding behind tall bottles.'
              : `${minisInDaily.length} small item(s) are currently in Daily Grab — consider moving them to Mini & Sample Hub.`
          }
        </p>
      </div>
      <div class="insight-card">
        <h3 class="insight-title">
          <span class="badge badge-${expiringItems.length > 0 ? 'berry' : 'sage'}">Freshness</span>
          PAO Checkup
        </h3>
        <p class="insight-body">
          ${
            expiringItems.length > 0
              ? `${expiringItems.map((p) => getDisplayTitle(p)).join(', ')} — inspect or move to Daily Grab to finish.`
              : missingOpenDate.length > 0
              ? `${missingOpenDate.length} open item(s) need an open date — tap Edit on My Shelf to start automatic PAO tracking.`
              : 'Every open product on your vanity is well within its PAO window.'
          }
        </p>
      </div>
      <div class="insight-card">
        <h3 class="insight-title">
          <span class="badge badge-slate">Counter Tip</span>
          Jumbo &amp; Body Care
        </h3>
        <p class="insight-body">
          ${
            hairBodyDaily.length > 0
              ? `${hairBodyDaily.length} Hair & Body staple(s) in Daily Grab — keep jumbo body pumps near the shower to free up face vanity space.`
              : 'Your face vanity stays uncluttered with Hair & Body treatments stored separately.'
          }
        </p>
      </div>
    `;

    // Zones Grid
    const zonesGrid = document.getElementById('storageZonesGrid');
    zonesGrid.innerHTML = DATA.storageZones
      .map((zone) => {
        const items = active.filter((p) => p.zone === zone.name);
        const smallCount = items.filter((p) => isSmallSize(p.size)).length;
        const fullCount = items.length - smallCount;
        const fullPct = items.length ? Math.round((fullCount / items.length) * 100) : 0;
        const smallPct = items.length ? 100 - fullPct : 0;

        return `
          <div class="zone-card">
            <div class="zone-header">
              <div>
                <h3 class="zone-title">${escapeHtml(zone.name)}</h3>
              </div>
              <div class="zone-counts">
                <span class="badge badge-neutral">${items.length} total</span>
                ${fullCount > 0 ? `<span class="badge badge-slate">${fullCount} full</span>` : ''}
                ${smallCount > 0 ? `<span class="badge badge-clay">${smallCount} mini/travel</span>` : ''}
              </div>
            </div>

            <div class="size-ratio-bar" title="${fullCount} full size · ${smallCount} mini/travel">
              <div class="size-ratio-full" style="width:${fullPct}%"></div>
              <div class="size-ratio-small" style="width:${smallPct}%"></div>
            </div>

            <div class="zone-guidance">
              <div>
                <strong>What Belongs Here</strong>
                ${escapeHtml(zone.belongs)}
              </div>
              <div>
                <strong>Recommended Container</strong>
                ${escapeHtml(zone.container)}
              </div>
            </div>

            ${
              items.length === 0
                ? `<p style="margin: 4px 0; font-size: 0.84rem; color: var(--ink-muted);">No active products currently assigned to this zone.</p>`
                : `<ul class="zone-item-list">
                    ${items
                      .map(
                        (p) => `
                      <li class="zone-item">
                        <div class="zone-item-info">
                          <span class="zone-item-name">${escapeHtml(getDisplayTitle(p))}</span>
                          <span class="zone-item-sub">${escapeHtml(p.size)}${
                          p.amount ? ` · ${escapeHtml(p.amount)}` : ''
                        } · ${escapeHtml(p.category)}</span>
                        </div>
                        <select class="zone-move-select" data-move-product-id="${escapeHtml(
                          p.id
                        )}" aria-label="Move ${escapeHtml(getDisplayTitle(p))} to another zone">
                          ${DATA.storageZones
                            .map(
                              (z) =>
                                `<option value="${escapeHtml(z.name)}" ${
                                  z.name === p.zone ? 'selected' : ''
                                }>${escapeHtml(z.shortName)}</option>`
                            )
                            .join('')}
                        </select>
                      </li>
                    `
                      )
                      .join('')}
                  </ul>`
            }
          </div>
        `;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     TAB 5: HOW-TO & MIX CHECK
     ------------------------------------------------------------------------ */
  function productTextForRules(p) {
    return [p.brand, p.name, p.category, p.actives, p.notes, p.howToUse].join(' ').toLowerCase();
  }

  function evaluateSelectedMix(selectedProducts) {
    const verdicts = [];
    const seenRuleIds = new Set();

    for (let i = 0; i < selectedProducts.length; i++) {
      for (let j = i + 1; j < selectedProducts.length; j++) {
        const p1 = selectedProducts[i];
        const p2 = selectedProducts[j];
        const t1 = productTextForRules(p1);
        const t2 = productTextForRules(p2);

        DATA.pairingRules.forEach((rule) => {
          const a1 = rule.groupA.some((kw) => t1.includes(kw));
          const b2 = rule.groupB.some((kw) => t2.includes(kw));
          const a2 = rule.groupA.some((kw) => t2.includes(kw));
          const b1 = rule.groupB.some((kw) => t1.includes(kw));

          if ((a1 && b2) || (a2 && b1)) {
            const pairKey = `${rule.id}:${[p1.id, p2.id].sort().join('-')}`;
            if (!seenRuleIds.has(pairKey)) {
              seenRuleIds.add(pairKey);
              verdicts.push({
                rule,
                p1,
                p2,
              });
            }
          }
        });
      }
    }

    const sevOrder = { danger: 0, caution: 1, safe: 2 };
    verdicts.sort((a, b) => sevOrder[a.rule.severity] - sevOrder[b.rule.severity]);
    return verdicts;
  }

  function getLayerSortScore(p) {
    const t = productTextForRules(p);
    // Specific orderings for user's real products
    if (t.includes('tower 28') || t.includes('hypochlorous')) return 101;
    if (t.includes('rose water')) return 102;
    if (p.type === 'Skincare') return 100 + getStepOrder(p.category);
    if (p.type === 'Makeup') return 200 + getStepOrder(p.category);
    if (t.includes('body peel')) return 301;
    if (t.includes('crème de corps') || t.includes('creme de corps')) return 302;
    if (t.includes('dream coat')) return 401;
    if (t.includes('mousse')) return 402;
    if (t.includes('hair oil') || t.includes('elixir ultime')) return 403;
    return 500 + getStepOrder(p.category);
  }

  function renderMixTab() {
    const active = getActiveProducts().filter((p) => p.status !== 'Unopened Backup');
    const faceAndMakeup = active.filter((p) => p.type === 'Skincare' || p.type === 'Makeup');
    const hairAndBody = active.filter((p) => p.type === 'Hair & Body');

    state.selectedMixIds = state.selectedMixIds.filter((id) => active.some((p) => p.id === id));

    const groupsEl = document.getElementById('mixChipGroups');
    groupsEl.innerHTML = `
      <div>
        <p class="mix-group-label">Face Skincare &amp; Makeup</p>
        <div class="mix-chips">
          ${faceAndMakeup
            .map((p) => {
              const sel = state.selectedMixIds.includes(p.id);
              return `<button type="button" class="mix-chip ${sel ? 'is-selected' : ''}" data-mix-id="${escapeHtml(
                p.id
              )}">${escapeHtml(getDisplayTitle(p))}</button>`;
            })
            .join('')}
        </div>
      </div>
      <div>
        <p class="mix-group-label">Hair &amp; Body Care</p>
        <div class="mix-chips">
          ${hairAndBody
            .map((p) => {
              const sel = state.selectedMixIds.includes(p.id);
              return `<button type="button" class="mix-chip ${sel ? 'is-selected' : ''}" data-mix-id="${escapeHtml(
                p.id
              )}">${escapeHtml(getDisplayTitle(p))}</button>`;
            })
            .join('')}
        </div>
      </div>
    `;

    // Mix Results Box
    const selectedProducts = state.selectedMixIds
      .map((id) => active.find((p) => p.id === id))
      .filter(Boolean);

    const resultsEl = document.getElementById('mixResultsBox');
    if (selectedProducts.length < 2) {
      resultsEl.innerHTML = `
        <p style="margin:0; font-size:0.88rem; color:var(--ink-secondary);">
          ${
            selectedProducts.length === 0
              ? 'Select 2 or more of your products above (for example, <strong>Color Wow Dream Coat</strong> + <strong>Kérastase Hair Oil</strong>, or <strong>Nécessaire Body Peel</strong> + <strong>Kiehl\'s Crème de Corps</strong>) to see live compatibility and layering order.'
              : `<strong>${escapeHtml(getDisplayTitle(selectedProducts[0]))}</strong> selected — tap one more product to check how they pair.`
          }
        </p>
      `;
    } else {
      const verdicts = evaluateSelectedMix(selectedProducts);
      const hasDanger = verdicts.some((v) => v.rule.severity === 'danger');
      const hasCaution = verdicts.some((v) => v.rule.severity === 'caution');

      const headline = hasDanger
        ? '<span class="badge badge-berry">Conflict Found</span> Separate these products'
        : hasCaution
        ? '<span class="badge badge-amber">Heads Up</span> Mind the timing or layering order'
        : '<span class="badge badge-sage">Great Match</span> Safe to layer together';

      const ordered = [...selectedProducts].sort((a, b) => getLayerSortScore(a) - getLayerSortScore(b));

      resultsEl.innerHTML = `
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-weight:700; font-size:0.95rem;">
          ${headline}
        </div>
        <div class="mix-verdict-list">
          ${
            verdicts.length > 0
              ? verdicts
                  .map((v) => {
                    const badgeClass =
                      v.rule.severity === 'danger'
                        ? 'badge-berry'
                        : v.rule.severity === 'caution'
                        ? 'badge-amber'
                        : 'badge-sage';
                    return `
                      <div class="verdict-item verdict-item--${v.rule.severity}">
                        <div class="verdict-top">
                          <span class="verdict-pair">${escapeHtml(getDisplayTitle(v.p1))} + ${escapeHtml(
                      getDisplayTitle(v.p2)
                    )}</span>
                          <span class="badge ${badgeClass}">${escapeHtml(v.rule.verdict)}</span>
                        </div>
                        <p class="verdict-why">${escapeHtml(v.rule.why)}</p>
                        <p class="verdict-do"><strong>What to do:</strong> ${escapeHtml(v.rule.instead)}</p>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="verdict-item verdict-item--safe">
                   <div class="verdict-top">
                     <span class="verdict-pair">No known ingredient conflicts</span>
                     <span class="badge badge-sage">SAFE TO LAYER</span>
                   </div>
                   <p class="verdict-why">These products can be used together. Apply in the recommended order below and let each layer settle.</p>
                 </div>`
          }
        </div>
        <div class="order-strip">
          <div class="day-block-label">Recommended Application Order</div>
          <div class="order-pills">
            ${ordered
              .map(
                (p, idx) =>
                  `${idx > 0 ? '<span class="order-arrow">→</span>' : ''}<span class="order-step-pill">${
                    idx + 1
                  }. ${escapeHtml(getDisplayTitle(p))}</span>`
              )
              .join('')}
          </div>
        </div>
      `;
    }

    // Pairing Rules Cheat Sheet
    const filteredRules =
      state.ruleSeverityFilter === 'all'
        ? DATA.pairingRules
        : DATA.pairingRules.filter((r) => r.severity === state.ruleSeverityFilter);

    document.getElementById('pairingRulesList').innerHTML = filteredRules
      .map((r) => {
        const badgeClass =
          r.severity === 'danger'
            ? 'badge-berry'
            : r.severity === 'caution'
            ? 'badge-amber'
            : 'badge-sage';
        return `
          <div class="rule-row">
            <div class="verdict-top">
              <span class="verdict-pair">${escapeHtml(r.pairing)}</span>
              <span class="badge ${badgeClass}">${escapeHtml(r.verdict)}</span>
            </div>
            <p class="verdict-why">${escapeHtml(r.why)}</p>
            <p class="verdict-do"><strong>Instead:</strong> ${escapeHtml(r.instead)}</p>
          </div>
        `;
      })
      .join('');

    // Live Shelf Freshness Audit
    const alerts = getActiveProducts()
      .map((p) => ({ product: p, fresh: computeFreshness(p) }))
      .filter((x) => x.fresh.label === 'Past PAO — Check!' || x.fresh.label === 'Use Soon');

    const auditBox = document.getElementById('freshnessAuditBox');
    if (alerts.length > 0) {
      auditBox.innerHTML = `
        <div class="verdict-item verdict-item--caution" style="margin: 12px 0 4px;">
          <div class="verdict-top">
            <span class="verdict-pair">On Your Shelf Right Now</span>
            <span class="badge badge-berry">${alerts.length} to check</span>
          </div>
          ${alerts
            .map(
              (a) =>
                `<p class="pao-detail"><strong>${escapeHtml(getDisplayTitle(a.product))}</strong> — <span class="badge badge-${
                  a.fresh.tone
                }">${escapeHtml(a.fresh.label)}</span> (${escapeHtml(a.fresh.detail)})</p>`
            )
            .join('')}
        </div>
      `;
    } else {
      auditBox.innerHTML = '';
    }

    // PAO Guide List
    document.getElementById('paoGuideList').innerHTML = DATA.paoGuide
      .map(
        (g) => `
        <div class="pao-row">
          <div class="pao-row-head">
            <span class="pao-cat">${escapeHtml(g.category)}</span>
            <span class="badge badge-neutral">${escapeHtml(g.shelfLife)}</span>
          </div>
          <p class="pao-detail"><strong>Watch for:</strong> ${escapeHtml(g.warning)}</p>
          <p class="pao-detail"><strong>Tip:</strong> ${escapeHtml(g.tip)}</p>
        </div>
      `
      )
      .join('');
  }

  /* ------------------------------------------------------------------------
     Product Modal (Add / Edit / Remove)
     ------------------------------------------------------------------------ */
  function populateCategorySelect(type, selectedCat) {
    const select = document.getElementById('prodCategory');
    const list = DATA.categories[type] || DATA.categories.Skincare;
    select.innerHTML = list
      .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
      .join('');
    if (selectedCat && !list.includes(selectedCat)) {
      const opt = document.createElement('option');
      opt.value = selectedCat;
      opt.textContent = selectedCat;
      select.appendChild(opt);
    }
    if (selectedCat) select.value = selectedCat;
  }

  function populateZoneSelect(selectedZone) {
    const select = document.getElementById('prodZone');
    select.innerHTML = DATA.storageZones
      .map((z) => `<option value="${escapeHtml(z.name)}">${escapeHtml(z.name)}</option>`)
      .join('');
    if (selectedZone) select.value = selectedZone;
  }

  function openProductModal(productId) {
    const product = productId ? state.products.find((p) => p.id === productId) : null;
    document.getElementById('productModalTitle').textContent = product
      ? 'Edit Product'
      : 'Add Product to Shelf';
    document.getElementById('deleteProductBtn').style.display = product ? 'inline-flex' : 'none';

    const type = product ? product.type : 'Skincare';
    document.getElementById('prodId').value = product ? product.id : '';
    document.getElementById('prodName').value = product ? product.name : '';
    document.getElementById('prodBrand').value = product ? product.brand : '';
    document.getElementById('prodType').value = type;
    populateCategorySelect(type, product ? product.category : '');
    document.getElementById('prodSize').value = product ? product.size : 'Full Size';
    document.getElementById('prodAmount').value = product ? product.amount : '';

    const whenSelect = document.getElementById('prodWhen');
    const whenVal = product ? product.whenToUse : 'AM & PM';
    if (whenVal && ![...whenSelect.options].some((o) => o.value === whenVal)) {
      const opt = document.createElement('option');
      opt.value = whenVal;
      opt.textContent = whenVal;
      whenSelect.appendChild(opt);
    }
    whenSelect.value = whenVal;

    populateZoneSelect(product ? product.zone : 'Daily Grab (Counter/Vanity)');
    document.getElementById('prodStatus').value = product ? product.status : 'Active';
    document.getElementById('prodOpened').value = product ? product.dateOpened : '';
    document.getElementById('prodShelfLife').value = product ? product.shelfLifeMonths || 12 : 12;
    document.getElementById('prodTags').value = product ? product.tags : 'Daily';
    document.getElementById('prodActives').value = product ? product.actives : '';
    document.getElementById('prodHowTo').value = product ? product.howToUse : '';
    document.getElementById('prodNotes').value = product ? product.notes : '';

    document.getElementById('productModalBackdrop').classList.add('is-open');
    setTimeout(() => document.getElementById('prodName').focus(), 40);
  }

  function closeProductModal() {
    document.getElementById('productModalBackdrop').classList.remove('is-open');
  }

  /* ------------------------------------------------------------------------
     Google Sheet Live CSV Sync & Spreadsheet CSV Download (No JSON UI)
     ------------------------------------------------------------------------ */
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field);
          field = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          i++;
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows;
  }

  async function pullLatestFromGoogleSheet() {
    const statusBox = document.getElementById('syncStatusBox');
    const btn = document.getElementById('pullFromSheetBtn');
    btn.disabled = true;
    btn.textContent = 'Syncing from Google Sheet...';

    const csvUrl = `https://docs.google.com/spreadsheets/d/${DATA.sheet.id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(
      DATA.sheet.tabs.shelf.name
    )}`;

    try {
      const res = await fetch(csvUrl, { mode: 'cors' });
      const text = await res.text();
      if (!res.ok || text.trim().startsWith('<!DOCTYPE') || text.includes('ServiceLogin')) {
        throw new Error('Sheet is private');
      }
      const rows = parseCsv(text);
      if (rows.length < 2) {
        throw new Error('No product rows found');
      }

      const headers = rows[0].map((h) => h.trim().toLowerCase());
      const col = (name) => headers.findIndex((h) => h.includes(name));

      const parsedProducts = rows
        .slice(1)
        .filter((r) => (r[0] || '').trim() !== '')
        .map((r, idx) => ({
          id: `sheet-${idx + 1}`,
          name: (r[col('product')] ?? r[0] ?? '').trim(),
          brand: (r[col('brand')] ?? r[1] ?? '').trim(),
          type: (r[col('type')] ?? r[2] ?? 'Skincare').trim() || 'Skincare',
          category: (r[col('category')] ?? r[3] ?? '').trim(),
          size: (r[col('size')] ?? r[4] ?? 'Full Size').trim(),
          amount: (r[col('amount')] ?? r[5] ?? '').trim(),
          whenToUse: (r[col('when')] ?? r[6] ?? 'AM & PM').trim(),
          tags: (r[col('tag')] ?? r[7] ?? '').trim(),
          actives: (r[col('active')] ?? r[8] ?? '').trim(),
          zone: (r[col('zone')] ?? r[9] ?? 'Daily Grab (Counter/Vanity)').trim(),
          status: (r[col('status')] ?? r[10] ?? 'Active').trim(),
          dateOpened: (r[col('opened')] ?? r[11] ?? '').trim(),
          shelfLifeMonths: parseInt(r[col('shelf life')] ?? r[12] ?? '12', 10) || 12,
          howToUse: (r[col('how to')] ?? r[14] ?? '').trim(),
          notes: (r[col('note')] ?? r[15] ?? '').trim(),
        }));

      if (parsedProducts.length === 0) throw new Error('Empty sheet');

      state.products = parsedProducts;
      saveProducts();
      const nowStamp = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      localStorage.setItem(STORAGE_KEYS.lastSync, nowStamp);
      updateSyncCaption();
      renderAll();

      statusBox.innerHTML = `<strong>Synced ${parsedProducts.length} products</strong> directly from your Google Sheet at ${escapeHtml(
        nowStamp
      )}.`;
      showToast(`Synced ${parsedProducts.length} products from Google Sheet`);
    } catch (_) {
      statusBox.innerHTML =
        '<strong>Could not read live yet:</strong> Your Google Sheet is currently private. Follow the 3 quick steps below (Share → Anyone with the link · Viewer), then click <strong>Pull Latest from Google Sheet</strong> again.';
      showToast('Sheet is private — set link sharing to Viewer for live sync');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Pull Latest from Google Sheet';
    }
  }

  function downloadShelfCsv() {
    const headers = [
      'Product Name',
      'Brand',
      'Type',
      'Step / Category',
      'Size',
      'Amount',
      'When to Use',
      'Night / Look Tag',
      'Key Actives',
      'Storage Zone',
      'Status',
      'Date Opened',
      'Shelf Life (Mo)',
      'Freshness (Auto)',
      'How to Use',
      'Notes',
    ];
    const csvEscape = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [
      headers.map(csvEscape).join(','),
      ...state.products.map((p) => {
        const fresh = computeFreshness(p).label;
        return [
          p.name,
          p.brand,
          p.type,
          p.category,
          p.size,
          p.amount,
          p.whenToUse,
          p.tags,
          p.actives,
          p.zone,
          p.status,
          p.dateOpened,
          p.shelfLifeMonths,
          fresh,
          p.howToUse,
          p.notes,
        ]
          .map(csvEscape)
          .join(',');
      }),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-shelf-${TODAY_ISO}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Downloaded spreadsheet CSV for Google Sheets');
  }

  function updateSyncCaption() {
    const last = localStorage.getItem(STORAGE_KEYS.lastSync);
    const el = document.getElementById('headerSyncCaption');
    el.textContent = last ? `Synced with Google Sheet · ${last}` : 'Linked to Google Sheet';
  }

  /* ------------------------------------------------------------------------
     Render Orchestrator & Event Wiring
     ------------------------------------------------------------------------ */
  function renderAll() {
    renderShelf();
    if (state.activeTab === 'routine') renderRoutine();
    if (state.activeTab === 'weekly') renderWeekly();
    if (state.activeTab === 'space') renderSpace();
    if (state.activeTab === 'mix') renderMixTab();
  }

  function bindEvents() {
    // Primary Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
    });

    // Header Actions
    document.getElementById('addProductBtn').addEventListener('click', () => openProductModal(null));
    document.getElementById('openSyncModalBtn').addEventListener('click', () => {
      document.getElementById('syncModalBackdrop').classList.add('is-open');
    });

    // Sync Modal Controls
    document.getElementById('closeSyncModalBtn').addEventListener('click', () => {
      document.getElementById('syncModalBackdrop').classList.remove('is-open');
    });
    document.getElementById('syncModalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'syncModalBackdrop') {
        e.target.classList.remove('is-open');
      }
    });
    document.getElementById('pullFromSheetBtn').addEventListener('click', pullLatestFromGoogleSheet);
    document.getElementById('downloadCsvBtn').addEventListener('click', downloadShelfCsv);
    document.getElementById('resetSnapshotBtn').addEventListener('click', () => {
      state.products = clone(DATA.initialProducts);
      state.weekly = clone(DATA.weeklyDefaults);
      saveProducts();
      saveWeekly();
      localStorage.removeItem(STORAGE_KEYS.lastSync);
      updateSyncCaption();
      renderAll();
      document.getElementById('syncModalBackdrop').classList.remove('is-open');
      showToast('Restored synced Google Sheet snapshot');
    });

    // Shelf Summary Quick Filters
    document.getElementById('shelfSummaryStrip').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-quick-filter]');
      if (!btn) return;
      const key = btn.dataset.quickFilter;
      resetShelfFilters();
      if (key === 'skincare') state.filters.type = 'Skincare';
      if (key === 'makeup') state.filters.type = 'Makeup';
      if (key === 'hairbody') state.filters.type = 'Hair & Body';
      if (key === 'minis') state.filters.size = 'Small';
      if (key === 'pan') state.filters.status = 'Use Up First';

      document.getElementById('shelfSizeFilter').value = state.filters.size;
      document.getElementById('shelfStatusFilter').value = state.filters.status;
      document.querySelectorAll('#shelfTypeFilter .segmented-btn').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.type === state.filters.type);
      });
      renderShelf();
    });

    // Shelf Filter Controls
    document.getElementById('shelfSearchInput').addEventListener('input', (e) => {
      state.filters.search = e.target.value;
      renderShelf();
    });

    document.getElementById('shelfTypeFilter').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-type]');
      if (!btn) return;
      state.filters.type = btn.dataset.type;
      document.querySelectorAll('#shelfTypeFilter .segmented-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderShelf();
    });

    document.getElementById('shelfSizeFilter').addEventListener('change', (e) => {
      state.filters.size = e.target.value;
      renderShelf();
    });

    document.getElementById('shelfZoneFilter').addEventListener('change', (e) => {
      state.filters.zone = e.target.value;
      renderShelf();
    });

    document.getElementById('shelfStatusFilter').addEventListener('change', (e) => {
      state.filters.status = e.target.value;
      renderShelf();
    });

    document.getElementById('clearFiltersBtn').addEventListener('click', resetShelfFilters);

    // Shelf Card Actions
    document.getElementById('shelfProductGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      const action = btn.dataset.action;

      if (action === 'edit') {
        openProductModal(id);
      } else if (action === 'toggle-finish') {
        const prod = state.products.find((p) => p.id === id);
        if (!prod) return;
        prod.status = prod.status === 'Finished' ? 'Active' : 'Finished';
        saveProducts();
        renderAll();
        showToast(
          prod.status === 'Finished'
            ? `Marked "${prod.name}" as finished`
            : `Restored "${prod.name}" to active shelf`
        );
      } else if (action === 'mix') {
        if (!state.selectedMixIds.includes(id)) {
          state.selectedMixIds = [id, ...state.selectedMixIds].slice(0, 4);
        }
        setActiveTab('mix');
      }
    });

    // Routine Interactions (Delegated)
    document.getElementById('panel-routine').addEventListener('click', (e) => {
      const dayBtn = e.target.closest('[data-routine-day]');
      if (dayBtn) {
        state.selectedRoutineDay = dayBtn.dataset.routineDay;
        renderRoutine();
        return;
      }
      if (e.target.id === 'toggleAllPmBtn') {
        state.showAllPm = !state.showAllPm;
        renderRoutine();
        return;
      }
      const lookBtn = e.target.closest('[data-makeup-look]');
      if (lookBtn) {
        state.selectedMakeupLook = lookBtn.dataset.makeupLook;
        renderRoutine();
        return;
      }
      const resetBtn = e.target.closest('[data-reset-check]');
      if (resetBtn) {
        const bucket = resetBtn.dataset.resetCheck;
        state.dailyChecks[bucket] = {};
        saveDailyChecks();
        renderRoutine();
      }
    });

    document.getElementById('panel-routine').addEventListener('change', (e) => {
      if (e.target.matches('.step-checkbox')) {
        const bucket = e.target.dataset.checkBucket;
        const id = e.target.dataset.checkId;
        if (!state.dailyChecks[bucket]) state.dailyChecks[bucket] = {};
        state.dailyChecks[bucket][id] = e.target.checked;
        saveDailyChecks();
        renderRoutine();
      }
    });

    // Weekly Schedule Interactions
    document.getElementById('panel-weekly').addEventListener('change', (e) => {
      if (e.target.matches('[data-day-focus-index]')) {
        const idx = parseInt(e.target.dataset.dayFocusIndex, 10);
        const newFocus = e.target.value;
        const meta = getFocusMeta(newFocus);
        state.weekly[idx].focus = newFocus;
        state.weekly[idx].note = meta.note;
        saveWeekly();
        renderWeekly();
        showToast(`${state.weekly[idx].fullDay} set to ${newFocus}`);
      } else if (e.target.matches('[data-day-done-index]')) {
        const idx = parseInt(e.target.dataset.dayDoneIndex, 10);
        state.weekly[idx].done = e.target.checked;
        saveWeekly();
        renderWeekly();
      }
    });

    document.getElementById('panel-weekly').addEventListener('click', (e) => {
      const panBtn = e.target.closest('[data-pan-finish]');
      if (panBtn) {
        const prod = state.products.find((p) => p.id === panBtn.dataset.panFinish);
        if (prod) {
          prod.status = 'Finished';
          saveProducts();
          renderAll();
          showToast(`Way to go! Finished "${prod.name}"`);
        }
      }
    });

    document.getElementById('resetWeekChecksBtn').addEventListener('click', () => {
      state.weekly.forEach((d) => {
        d.done = false;
      });
      saveWeekly();
      renderWeekly();
      showToast('Weekly checkmarks reset');
    });

    // Organize Space Zone Move
    document.getElementById('storageZonesGrid').addEventListener('change', (e) => {
      if (e.target.matches('[data-move-product-id]')) {
        const prod = state.products.find((p) => p.id === e.target.dataset.moveProductId);
        if (!prod) return;
        prod.zone = e.target.value;
        saveProducts();
        renderAll();
        const short = (DATA.storageZones.find((z) => z.name === prod.zone) || {}).shortName || prod.zone;
        showToast(`Moved "${prod.name}" to ${short}`);
      }
    });

    // Mix Checker Interactions
    document.getElementById('mixChipGroups').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-mix-id]');
      if (!chip) return;
      const id = chip.dataset.mixId;
      if (state.selectedMixIds.includes(id)) {
        state.selectedMixIds = state.selectedMixIds.filter((x) => x !== id);
      } else {
        state.selectedMixIds.push(id);
      }
      renderMixTab();
    });

    document.getElementById('clearMixSelectionBtn').addEventListener('click', () => {
      state.selectedMixIds = [];
      renderMixTab();
    });

    document.getElementById('ruleFilterGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-severity]');
      if (!btn) return;
      state.ruleSeverityFilter = btn.dataset.severity;
      document.querySelectorAll('#ruleFilterGroup .segmented-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
      renderMixTab();
    });

    // Product Modal Events
    document.getElementById('prodType').addEventListener('change', (e) => {
      populateCategorySelect(e.target.value, '');
    });
    document.getElementById('closeProductModalBtn').addEventListener('click', closeProductModal);
    document.getElementById('cancelProductModalBtn').addEventListener('click', closeProductModal);
    document.getElementById('productModalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'productModalBackdrop') closeProductModal();
    });

    document.getElementById('productForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('prodId').value;
      const payload = {
        id: id || `p-${Date.now()}`,
        name: document.getElementById('prodName').value.trim(),
        brand: document.getElementById('prodBrand').value.trim(),
        type: document.getElementById('prodType').value,
        category: document.getElementById('prodCategory').value,
        size: document.getElementById('prodSize').value,
        amount: document.getElementById('prodAmount').value.trim(),
        whenToUse: document.getElementById('prodWhen').value,
        zone: document.getElementById('prodZone').value,
        status: document.getElementById('prodStatus').value,
        dateOpened: document.getElementById('prodOpened').value,
        shelfLifeMonths: parseInt(document.getElementById('prodShelfLife').value, 10) || 12,
        tags: document.getElementById('prodTags').value.trim(),
        actives: document.getElementById('prodActives').value.trim(),
        howToUse: document.getElementById('prodHowTo').value.trim(),
        notes: document.getElementById('prodNotes').value.trim(),
      };

      if (id) {
        const idx = state.products.findIndex((p) => p.id === id);
        if (idx !== -1) state.products[idx] = payload;
        showToast(`Updated "${payload.name}"`);
      } else {
        state.products.push(payload);
        showToast(`Added "${payload.name}" to your shelf`);
      }

      saveProducts();
      closeProductModal();
      renderAll();
    });

    document.getElementById('deleteProductBtn').addEventListener('click', () => {
      const id = document.getElementById('prodId').value;
      const prod = state.products.find((p) => p.id === id);
      if (!prod) return;
      state.products = state.products.filter((p) => p.id !== id);
      saveProducts();
      closeProductModal();
      renderAll();
      showToast(`Removed "${prod.name}"`);
    });

    // Escape closes modals
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeProductModal();
        document.getElementById('syncModalBackdrop').classList.remove('is-open');
      }
    });
  }

  // Initialize
  updateSyncCaption();
  bindEvents();
  renderAll();
})();
