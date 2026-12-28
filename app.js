// =============================================================================
// OUR FAMILY ARCHIVE — JSON-DB-DRIVEN APPLICATION
// Reads all genealogy data from ./data/family-db.json
// =============================================================================

const DB_URL = './data/family-db.json';

let DB = null;
let activeFocusId = 'elon_tsedaka';
let currentView = 'tree';
let treeMode = 'full';
let ffZoom = 1;
let ffPanX = 0;
let ffPanY = 0;
let ffIsDragging = false;
let ffDragMoved = false;
let ffDragOriginX = 0;
let ffDragOriginY = 0;
let ffStartPanX = 0;
let ffStartPanY = 0;
let ffAutoFitted = true;
let maxGen = 3;
let showOpenSlots = true;
let activeBranchFilter = null;
let artifactBranch = 'all';
let artifactLayout = 'grid';
let timelineFilter = 'all';
let mapEraFilter = 'all';
let selectedPlaceId = 'haifa';
let currentArtifactIdx = 0;

// Fan chart pan/zoom state
let fanZoom = 1;
let fanPanX = 0;
let fanPanY = 0;
let isDragging = false;
let fanDragMoved = false;
let dragStartX = 0;
let dragStartY = 0;
let fanOriginX = 0;
let fanOriginY = 0;
let worldAtlasData = null;

// Map pan/zoom state
let currentMapTransform = d3.zoomIdentity;
let mapZoomBehavior = null;

// =============================================================================
// UTILITY & GRAPH HELPERS (DERIVED DYNAMICALLY FROM DB.people)
// =============================================================================
function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function getPerson(id) {
  return (DB && DB.people && id) ? DB.people[id] || null : null;
}

function getSpouses(personId) {
  const p = getPerson(personId);
  if (!p) return [];
  const ids = new Set(Array.isArray(p.spouseIds) ? p.spouseIds : []);
  Object.values(DB.people).forEach(other => {
    if (Array.isArray(other.spouseIds) && other.spouseIds.includes(personId)) {
      ids.add(other.id);
    }
  });
  return Array.from(ids).map(getPerson).filter(Boolean);
}

function getChildren(personId) {
  if (!DB || !DB.people || !personId) return [];
  return Object.values(DB.people).filter(
    other => other.fatherId === personId || other.motherId === personId
  );
}

function getChildrenOfCouple(idA, idB, excludeIds = []) {
  const excluded = new Set(excludeIds.filter(Boolean));
  return Object.values(DB.people).filter(other => {
    if (excluded.has(other.id)) return false;
    const matchA = idA && (other.fatherId === idA || other.motherId === idA);
    const matchB = idB && (other.fatherId === idB || other.motherId === idB);
    if (idA && idB) return matchA || matchB;
    return matchA || matchB;
  });
}

function getSiblings(personId) {
  const p = getPerson(personId);
  if (!p || (!p.fatherId && !p.motherId)) return [];
  return Object.values(DB.people).filter(other => {
    if (other.id === personId) return false;
    const sameFather = p.fatherId && other.fatherId === p.fatherId;
    const sameMother = p.motherId && other.motherId === p.motherId;
    return sameFather || sameMother;
  });
}

function getResolvedDocs(person) {
  if (!person || !Array.isArray(person.docs)) return [];
  const snapshots = (DB && DB.snapshots) || {};
  return person.docs.map(d => {
    const snap = d.snapshotId && snapshots[d.snapshotId] ? snapshots[d.snapshotId].content : d.snapshot || '';
    return Object.assign({}, d, { snapshot: snap });
  });
}

function buildAhnenMap(rootPersonId, maxDepth = 6) {
  const map = {};
  const visited = new Set();

  function walk(personId, ahnen, depth) {
    if (!personId || depth > maxDepth) return;
    const person = getPerson(personId);
    if (!person) return;
    const visitKey = `${personId}:${ahnen}`;
    if (visited.has(visitKey)) return;
    visited.add(visitKey);
    map[ahnen] = person;
    if (person.fatherId) walk(person.fatherId, ahnen * 2, depth + 1);
    if (person.motherId) walk(person.motherId, ahnen * 2 + 1, depth + 1);
  }

  walk(rootPersonId, 1, 0);
  return map;
}

function getRootPersonId(rootKey) {
  if (rootKey && DB && DB.people && DB.people[rootKey]) return rootKey;
  if (rootKey && DB && DB.meta && DB.meta.roots && DB.meta.roots[rootKey]) return DB.meta.roots[rootKey];
  return (DB && DB.people && DB.people[activeFocusId]) ? activeFocusId : 'elon_tsedaka';
}

function branchForAhnen(ahnen, ahnenMap) {
  if (ahnenMap && ahnenMap[ahnen] && ahnenMap[ahnen].branch) {
    return ahnenMap[ahnen].branch;
  }
  if (ahnen === 1 && ahnenMap && ahnenMap[1]) return ahnenMap[1].branch || 'modern';
  // Walk up to nearest known descendant/ancestor branch in ahnenMap
  let curr = Math.floor(ahnen / 2);
  while (curr >= 1) {
    if (ahnenMap && ahnenMap[curr] && ahnenMap[curr].branch) return ahnenMap[curr].branch;
    curr = Math.floor(curr / 2);
  }
  return 'modern';
}

function relationLabel(ahnen) {
  if (ahnen === 1) return 'Selected Person';
  const gen = Math.floor(Math.log2(ahnen));
  const isMale = ahnen % 2 === 0;
  let x = ahnen;
  while (x > 3) x = Math.floor(x / 2);
  const side = x === 2 ? 'Paternal' : 'Maternal';
  if (gen === 1) return isMale ? 'Father' : 'Mother';
  if (gen === 2) return `${side} ${isMale ? 'Grandfather' : 'Grandmother'}`;
  if (gen === 3) return `${side} Great-${isMale ? 'Grandfather' : 'Grandmother'}`;
  return `${side} ${gen - 2}× Great-${isMale ? 'Grandfather' : 'Grandmother'}`;
}

const BRANCH_ORDER = ['tsedaka', 'ambar', 'samra', 'zimmermann', 'vladykina', 'miller', 'skalnik'];

const BRANCH_THEME = {
  tsedaka: {
    color: '#B87333',
    pill: 'bg-[#FAF0E4] border-[#E0C3A1] text-[#7D4B1E] hover:bg-[#F3E1CC]',
    pillRing: 'ring-2 ring-[#B87333] shadow-sm',
    cardBg: 'bg-[#FAF0E4]',
    cardBorder: 'border-[#E0C3A1] hover:border-[#B87333]',
    dot: 'bg-[#B87333]',
    tag: 'text-[#865022]',
    cardRing: 'ring-2 ring-[#B87333]/75',
    badge: 'bg-[#F1DFC9] text-[#6E421B] border-[#DFC19E]',
    subCenter: 'bg-[#F1DFC9] border-[#C99A6B] text-[#4E2F16]',
    fan: { fill: '#F1DFC9', stroke: '#B87333', text: '#4E2F16', sub: '#7D4B1E' }
  },
  ambar: {
    color: '#3B7F5A',
    pill: 'bg-[#E7F4EC] border-[#B2D6C1] text-[#24593C] hover:bg-[#D7EBDF]',
    pillRing: 'ring-2 ring-[#3B7F5A] shadow-sm',
    cardBg: 'bg-[#E7F4EC]',
    cardBorder: 'border-[#B2D6C1] hover:border-[#3B7F5A]',
    dot: 'bg-[#3B7F5A]',
    tag: 'text-[#275D40]',
    cardRing: 'ring-2 ring-[#3B7F5A]/75',
    badge: 'bg-[#DAEBE1] text-[#245239] border-[#B5D6C3]',
    subCenter: 'bg-[#DAEBE1] border-[#78AE8E] text-[#1E402E]',
    fan: { fill: '#DAEBE1', stroke: '#3B7F5A', text: '#1E402E', sub: '#275D40' }
  },
  samra: {
    color: '#B5485C',
    pill: 'bg-[#FAECEF] border-[#E5BAC3] text-[#862E3E] hover:bg-[#F4DCE1]',
    pillRing: 'ring-2 ring-[#B5485C] shadow-sm',
    cardBg: 'bg-[#FAECEF]',
    cardBorder: 'border-[#E5BAC3] hover:border-[#B5485C]',
    dot: 'bg-[#B5485C]',
    tag: 'text-[#862E3E]',
    cardRing: 'ring-2 ring-[#B5485C]/75',
    badge: 'bg-[#F4DBE0] text-[#7D2939] border-[#E3B7C0]',
    subCenter: 'bg-[#F4DBE0] border-[#CF7C8C] text-[#5E1E2A]',
    fan: { fill: '#F4DBE0', stroke: '#B5485C', text: '#5E1E2A', sub: '#862E3E' }
  },
  zimmermann: {
    color: '#1E7E85',
    pill: 'bg-[#E5F4F5] border-[#A7D6DA] text-[#155B61] hover:bg-[#D3EBED]',
    pillRing: 'ring-2 ring-[#1E7E85] shadow-sm',
    cardBg: 'bg-[#E5F4F5]',
    cardBorder: 'border-[#A7D6DA] hover:border-[#1E7E85]',
    dot: 'bg-[#1E7E85]',
    tag: 'text-[#155B61]',
    cardRing: 'ring-2 ring-[#1E7E85]/75',
    badge: 'bg-[#D5ECEE] text-[#14555A] border-[#A6D4D8]',
    subCenter: 'bg-[#D5ECEE] border-[#66AEB4] text-[#114448]',
    fan: { fill: '#D5ECEE', stroke: '#1E7E85', text: '#114448', sub: '#155B61' }
  },
  vladykina: {
    color: '#3A6EA5',
    pill: 'bg-[#E8F1FA] border-[#B4CDE7] text-[#264F7B] hover:bg-[#D7E6F5]',
    pillRing: 'ring-2 ring-[#3A6EA5] shadow-sm',
    cardBg: 'bg-[#E8F1FA]',
    cardBorder: 'border-[#B4CDE7] hover:border-[#3A6EA5]',
    dot: 'bg-[#3A6EA5]',
    tag: 'text-[#264F7B]',
    cardRing: 'ring-2 ring-[#3A6EA5]/75',
    badge: 'bg-[#DAE8F6] text-[#224970] border-[#B3CCE6]',
    subCenter: 'bg-[#DAE8F6] border-[#78A0CA] text-[#1D3C5E]',
    fan: { fill: '#DAE8F6', stroke: '#3A6EA5', text: '#1D3C5E', sub: '#264F7B' }
  },
  miller: {
    color: '#734D96',
    pill: 'bg-[#F2EDF8] border-[#CEBCE2] text-[#523370] hover:bg-[#E7DDF2]',
    pillRing: 'ring-2 ring-[#734D96] shadow-sm',
    cardBg: 'bg-[#F2EDF8]',
    cardBorder: 'border-[#CEBCE2] hover:border-[#734D96]',
    dot: 'bg-[#734D96]',
    tag: 'text-[#523370]',
    cardRing: 'ring-2 ring-[#734D96]/75',
    badge: 'bg-[#E8DFF3] text-[#4E2F6B] border-[#CCB8E0]',
    subCenter: 'bg-[#E8DFF3] border-[#A384C2] text-[#3D2454]',
    fan: { fill: '#E8DFF3', stroke: '#734D96', text: '#3D2454', sub: '#523370' }
  },
  skalnik: {
    color: '#7A772A',
    pill: 'bg-[#F4F3E3] border-[#D4D1A1] text-[#57551A] hover:bg-[#EAE8CE]',
    pillRing: 'ring-2 ring-[#7A772A] shadow-sm',
    cardBg: 'bg-[#F4F3E3]',
    cardBorder: 'border-[#D4D1A1] hover:border-[#7A772A]',
    dot: 'bg-[#7A772A]',
    tag: 'text-[#57551A]',
    cardRing: 'ring-2 ring-[#7A772A]/75',
    badge: 'bg-[#EAE8CE] text-[#525017] border-[#D2CF9E]',
    subCenter: 'bg-[#EAE8CE] border-[#AEAA61] text-[#424012]',
    fan: { fill: '#EAE8CE', stroke: '#7A772A', text: '#424012', sub: '#57551A' }
  },
  modern: {
    color: '#231F1B',
    pill: 'bg-[#F1F2F4] border-[#C9CDD5] text-[#231F1B] hover:bg-[#E5E7EB]',
    pillRing: 'ring-2 ring-[#231F1B] shadow-sm',
    cardBg: 'bg-[#F1F2F4]',
    cardBorder: 'border-[#C2C7D0] hover:border-[#231F1B]',
    dot: 'bg-[#231F1B]',
    tag: 'text-[#231F1B]',
    cardRing: 'ring-2 ring-[#231F1B]/60',
    badge: 'bg-[#ECEEF1] text-[#231F1B] border-[#C4C9D2]',
    subCenter: 'bg-[#ECEEF1] border-[#9AA2B0] text-[#1F242D]',
    fan: { fill: '#EAECEF', stroke: '#334155', text: '#1E293B', sub: '#475569' }
  }
};

function getBranchTheme(branch) {
  return BRANCH_THEME[branch] || BRANCH_THEME.modern;
}

function branchColors(branch, isFilled) {
  if (!isFilled) {
    return { fill: '#F2ECE0', stroke: '#CFC3AD', text: '#7A7063', sub: '#7A7063' };
  }
  return getBranchTheme(branch).fan;
}

function getDataOrigin(person, docsList) {
  if (person && person.dataOrigin) return person.dataOrigin;
  const srcs = Array.isArray(person && person.sources) ? person.sources : [];
  const docs = Array.isArray(docsList) ? docsList : [];
  const hasUser = srcs.some(s => /user-provided|user-confirmed|eli ambar|family/i.test(String(s)))
    || docs.some(d => /user-provided/i.test(String((d && d.status) || '')))
    || (person && /user-provided|user-confirmed|confirmed by|eli|family/i.test(String((person.notes || '') + ' ' + (person.story || ''))));
  const hasExternal = docs.some(d => d && d.url)
    || srcs.some(s => !/user-provided|user-confirmed|profile record/i.test(String(s)));
  if (hasUser && hasExternal) return 'User-Provided + Public Source';
  if (hasExternal && !hasUser) return 'Public Source';
  return 'User-Provided';
}

function originBadgeHtml(origin) {
  if (origin === 'User-Provided + Public Source') {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E5F2EC] border border-[#B8D7C8] text-[#245A43]">${esc(origin)}</span>`;
  }
  if (origin === 'Public Source') {
    return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E6EFF7] border border-[#BDD1E3] text-[#294E70]">${esc(origin)}</span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#F8EFE0] border border-[#E2C99F] text-[#7D4F18]">${esc(origin)}</span>`;
}

// =============================================================================
// HEADER, LEGEND & IMMEDIATE FAMILY STRIP
// =============================================================================
function renderChromeFromDb() {
  const meta = DB.meta || {};
  document.title = meta.title || 'Our Family Archive';
  const titleEl = document.getElementById('archiveTitle');
  const subEl = document.getElementById('archiveSubtitle');
  const monoEl = document.getElementById('archiveMonogram');
  if (titleEl) titleEl.textContent = meta.title || 'Our Family Archive';
  if (subEl) subEl.textContent = meta.subtitle || '';
  if (monoEl) monoEl.textContent = meta.monogram || 'FA';

  const legendEl = document.getElementById('fullFamilyLegend');
  if (legendEl && meta.branches) {
    const items = BRANCH_ORDER
      .map(key => meta.branches[key])
      .filter(Boolean)
      .map(b => `<span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full" style="background:${esc(b.color)}"></span>${esc(b.legend || b.label)}</span>`);
    items.push('<span class="inline-flex items-center gap-1.5">Click any card to view dossier, Docs &amp; Sub-Tree</span>');
    legendEl.innerHTML = items.join('');
  }

  renderHeaderBranchPills();
}

// =============================================================================
// VIEW SWITCHING
// =============================================================================
function switchView(view) {
  currentView = view;
  document.querySelectorAll('.view-section').forEach(s => s.classList.add('hidden'));
  document.getElementById(`view-${view}`).classList.remove('hidden');

  document.querySelectorAll('.nav-pill').forEach(btn => {
    const active = btn.dataset.view === view;
    btn.classList.toggle('tab-active', active);
    btn.classList.toggle('text-[#475569]', !active);
  });

  if (view === 'tree') {
    if (treeMode === 'full') renderFullFamily();
    else renderFanChart();
  }
  if (view === 'artifacts') renderArtifacts();
  if (view === 'timeline') renderTimeline();
  if (view === 'places') {
    renderPlacesList();
    renderPlaceDetail(selectedPlaceId);
    renderMap();
  }
  if (view === 'summary') renderSummary();
  if (window.lucide) lucide.createIcons();
}

function populateFanFocusSelect() {
  const sel = document.getElementById('fanFocusSelect');
  if (!sel || !DB || !DB.people) return;
  const preferredOrder = [
    'elon_tsedaka',
    'eyal_zimmermann',
    'maor_zimmermann',
    'noami_zimmermann',
    'david_tsedaka',
    'vered_tsedaka',
    'assaf_zimmermann',
    'inna_vladykina',
    'evgeniy_vladykin',
    'avraham_tsedaka',
    'nira_amber',
    'valeriy_vladykin',
    'evelina_vladykina'
  ];
  const eligible = Object.values(DB.people).filter(p => p.fatherId || p.motherId);
  const byId = new Map(eligible.map(p => [p.id, p]));
  const ordered = [];
  preferredOrder.forEach(id => {
    if (byId.has(id)) {
      ordered.push(byId.get(id));
      byId.delete(id);
    }
  });
  Array.from(byId.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach(p => ordered.push(p));

  if (!ordered.some(p => p.id === activeFocusId) && ordered.length) {
    activeFocusId = ordered[0].id;
  }
  sel.innerHTML = ordered
    .map(p => `<option value="${esc(p.id)}" ${p.id === activeFocusId ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('');
}

function switchFanFocus(personId) {
  if (!DB || !DB.people || !DB.people[personId]) return;
  activeFocusId = personId;
  fanPanX = 0;
  fanPanY = 0;
  fanZoom = 1;
  const sel = document.getElementById('fanFocusSelect');
  if (sel && sel.value !== personId) sel.value = personId;
  renderFanChart();
  closePersonDrawer();
  const focusPerson = getPerson(personId);
  showToast(`Viewing ancestor fan for ${focusPerson ? focusPerson.name : personId}`);
}

function renderHeaderBranchPills() {
  const wrap = document.getElementById('headerBranchFilters');
  const branches = (DB && DB.meta && DB.meta.branches) || {};
  if (!wrap) return;

  const keys = BRANCH_ORDER.filter(k => branches[k]);
  wrap.innerHTML = keys.map(key => {
    const b = branches[key];
    const th = getBranchTheme(key);
    const isActive = activeBranchFilter === key;
    const isDimmed = activeBranchFilter && !isActive;
    return `
      <button type="button" data-branch-filter="${esc(key)}" title="${isActive ? 'Click to show all family lines' : `Highlight ${esc(b.legend || b.label)}`}"
        class="branch-filter-pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium transition cursor-pointer ${th.pill} ${isActive ? th.pillRing : ''} ${isDimmed ? 'opacity-40 hover:opacity-85' : ''}">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${esc(b.color || th.color)}"></span>
        <span>${esc(b.label)}</span>
      </button>`;
  }).join('');

  wrap.querySelectorAll('.branch-filter-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.branchFilter;
      activeBranchFilter = activeBranchFilter === key ? null : key;
      renderHeaderBranchPills();
      if (currentView !== 'tree') switchView('tree');
      else if (treeMode === 'full') renderFullFamily();
      else renderFanChart();
      if (activeBranchFilter) {
        showToast(`Highlighting ${branches[activeBranchFilter].label} branch (click again to clear)`);
      } else {
        showToast('Showing all family branches');
      }
    });
  });
}

// =============================================================================
// VIEW 1A: FULL FAMILY OVERVIEW (DRIVEN BY DB.people)
// =============================================================================
function personCardHtml(personId, roleOverride, branchOverride) {
  const p = getPerson(personId);
  if (!p) {
    return `
      <div class="text-left w-[205px] rounded-xl border border-dashed border-[#C9BFA9] bg-[#FAF6EE]/70 px-3.5 py-2.5">
        <div class="text-[9.5px] uppercase tracking-[0.11em] font-semibold text-[#7A7063]">Open Slot</div>
        <div class="font-serif-archival text-[13.5px] text-[#665E54] mt-0.5">${esc(roleOverride || 'Unrecorded')}</div>
        <div class="text-[10px] text-[#8B8175] mt-0.5">Add in data/family-db.json</div>
      </div>`;
  }
  const branch = branchOverride || p.branch || 'modern';
  const th = getBranchTheme(branch);
  const filterCls = !activeBranchFilter
    ? ''
    : (branch === activeBranchFilter ? `${th.cardRing} shadow-md` : 'opacity-25 hover:opacity-75');
  return `
    <button type="button" data-person-id="${esc(p.id)}"
      class="ff-card text-left w-[205px] rounded-xl border ${th.cardBorder} ${th.cardBg} ${filterCls} px-3.5 py-2.5 shadow-sm hover:shadow transition cursor-pointer">
      <div class="flex items-center gap-1.5 mb-1">
        <span class="w-2 h-2 rounded-full ${th.dot} shrink-0"></span>
        <span class="text-[9.5px] uppercase tracking-[0.11em] font-semibold ${th.tag} truncate">${esc(roleOverride || p.relation || '')}</span>
      </div>
      <div class="font-serif-archival text-[15px] font-semibold leading-snug text-[#231F1B] truncate">${esc(p.name)}</div>
      <div class="text-[11px] text-[#554E45] mt-0.5 truncate">${esc(p.dates || 'Dates pending')}</div>
      ${p.birthplace ? `<div class="text-[10.5px] text-[#665E54] truncate">${esc(p.birthplace)}</div>` : ''}
    </button>`;
}

function personInlineLink(personId, customLabel) {
  const p = getPerson(personId);
  if (!p) return '';
  const hasBranch = getSpouses(personId).length > 0 || getChildren(personId).length > 0;
  return `<button type="button" data-person-id="${esc(personId)}" class="ff-inline underline decoration-dotted underline-offset-2 hover:text-[#231F1B] font-semibold cursor-pointer">${esc(customLabel || p.name)}${hasBranch ? '<span class="ml-0.5 text-[8.5px] opacity-60 no-underline">▾</span>' : ''}</button>`;
}

function otherChildrenPillHtml(idA, idB, excludeIds, labelPrefix = 'Other children:', extraItemsHtml = []) {
  const kids = getChildrenOfCouple(idA, idB, excludeIds);
  const parts = kids.map(ch => {
    const grandKids = getChildren(ch.id);
    const suffix = grandKids.length
      ? ` (${grandKids.map(g => g.name.split(' ')[0]).join(', ')})`
      : (ch.dates && ch.dates.startsWith('b.') ? ` ${ch.dates}` : '');
    return `${personInlineLink(ch.id, ch.name)}${esc(suffix)}`;
  });
  extraItemsHtml.forEach(h => parts.push(h));
  if (!parts.length) return '';
  return `<div class="text-[10px] text-[#665E54] bg-[#FAF6EE] border border-[#E6DCCA] rounded-full px-3 py-0.5 inline-block max-w-[432px] leading-relaxed">${esc(labelPrefix)} ${parts.join(' · ')}</div>`;
}

function renderFullFamily() {
  const wrap = document.getElementById('fullFamilyTree');
  if (!wrap || !DB) return;

  const totalPeople = Object.keys(DB.people).length;
  document.getElementById('treeStats').textContent = `${totalPeople} family members in database`;

  const dRoot = getRootPersonId('david');
  const iRoot = getRootPersonId('inna');
  const eRoot = getRootPersonId('elon');

  const dAhnen = buildAhnenMap(dRoot, 4);
  const iAhnen = buildAhnenMap(iRoot, 4);

  const idOf = (map, k) => (map[k] ? map[k].id : null);

  // Build Zimmermann children cards dynamically (rendered parallel to Elon in Generation V)
  const veredKids = getChildrenOfCouple('assaf_zimmermann', 'vered_tsedaka');
  const vkWidth = veredKids.length ? veredKids.length * 205 + Math.max(0, veredKids.length - 1) * 8 : 0;
  const vkGap = veredKids.length ? Math.max(24, Math.round(460 - vkWidth / 2 - 102.5)) : 0;
  const vkRightSpacer = veredKids.length
    ? Math.max(0, Math.round((346.5 + vkWidth / 2) * 2 - vkWidth - vkGap - 205))
    : 0;
  const veredKidsGroupHtml = veredKids.length
    ? `
      <div class="flex flex-col items-center shrink-0">
        ${veredKids.length > 1 ? `
          <div class="w-px h-2 bg-[#1E7E85]/50"></div>
          <div class="relative flex items-start gap-2 w-full">
            <div class="absolute top-0 left-[102.5px] right-[102.5px] h-px bg-[#1E7E85]/50"></div>
            ${veredKids.map(() => `<div class="w-[205px] flex justify-center"><div class="w-px h-2.5 bg-[#1E7E85]/50"></div></div>`).join('')}
          </div>
        ` : `<div class="w-px h-[18px] bg-[#1E7E85]/50"></div>`}
        <div class="flex items-start justify-center gap-2">
          ${veredKids.map(k => personCardHtml(k.id, 'Zimmermann')).join('')}
        </div>
      </div>`
    : '';

  // Also include Ezra/Rachel Ambar and Eliyahu/Julia Samra (plus Judge Daoud Samra) in Generation I
  const samraExtra = getPerson('daoud_samra')
    ? [`Brother: ${personInlineLink('daoud_samra', 'Judge Daoud Samra')} (1877–1960)`]
    : [];

  wrap.innerHTML = `
    <!-- Generation I -->
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.14em] text-[#8B8175] font-semibold mb-2">Generation I · Ottoman Turkey, Iraq &amp; USSR</div>
      <div class="flex items-start justify-center gap-4">
        <div class="flex flex-col items-center space-y-2">
          ${personCardHtml(idOf(dAhnen, 11), 'Tsedaka')}
        </div>
        <div class="flex flex-col items-center space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(dAhnen, 12), 'Ambar')}
            <span class="text-[#3B7F5A] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(dAhnen, 13), 'Ambar')}
          </div>
        </div>
        <div class="flex flex-col items-center space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(dAhnen, 14), 'Samra')}
            <span class="text-[#B5485C] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(dAhnen, 15), 'Samra')}
          </div>
          ${samraExtra.length ? `<div class="text-[10px] text-[#665E54] bg-[#FAF6EE] border border-[#E6DCCA] rounded-full px-3 py-0.5 inline-block">${samraExtra.join(' · ')}</div>` : ''}
        </div>
        <div class="flex flex-col items-center space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(iAhnen, 12), 'Miller')}
            <span class="text-[#734D96] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(iAhnen, 13), 'Miller')}
          </div>
          ${otherChildrenPillHtml(idOf(iAhnen, 12), idOf(iAhnen, 13), [idOf(iAhnen, 6)])}
        </div>
        <div class="flex flex-col items-center space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(iAhnen, 14), 'Skalnik')}
            <span class="text-[#7A772A] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(iAhnen, 15), 'Skalnik')}
          </div>
          ${otherChildrenPillHtml(idOf(iAhnen, 14), idOf(iAhnen, 15), [idOf(iAhnen, 7)])}
        </div>
      </div>
    </div>

    <!-- Subtle vertical connectors -->
    <div class="flex items-center justify-center gap-5 -my-3 pointer-events-none">
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#B87333]/50"></div></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#3B7F5A]/50"></div></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#734D96]/50"></div></div>
    </div>

    <!-- Generation II -->
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.14em] text-[#8B8175] font-semibold mb-2">Generation II · Turkey, Iraq, Siberia &amp; Birobidzhan</div>
      <div class="flex items-start justify-center gap-5">
        <div class="space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(dAhnen, 4), 'Tsedaka')}
            <span class="text-[#B87333] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(dAhnen, 5), 'Tsedaka')}
          </div>
          ${otherChildrenPillHtml(idOf(dAhnen, 4), idOf(dAhnen, 5), [idOf(dAhnen, 2)])}
        </div>
        <div class="space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(dAhnen, 6), 'Ambar')}
            <span class="text-[#3B7F5A] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(dAhnen, 7), 'Ambar · née Samra')}
          </div>
          ${otherChildrenPillHtml(idOf(dAhnen, 6), idOf(dAhnen, 7), [idOf(dAhnen, 3)])}
        </div>
        <div class="space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(iAhnen, 4), 'Vladykin')}
            <span class="text-[#3A6EA5] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(iAhnen, 5), 'Vladykin')}
          </div>
          ${otherChildrenPillHtml(idOf(iAhnen, 4), idOf(iAhnen, 5), [idOf(iAhnen, 2)])}
        </div>
        <div class="space-y-2">
          <div class="flex items-center gap-2">
            ${personCardHtml(idOf(iAhnen, 6), 'Miller')}
            <span class="text-[#734D96] text-xs font-serif-archival">+</span>
            ${personCardHtml(idOf(iAhnen, 7), 'Miller · née Skalnik')}
          </div>
          ${otherChildrenPillHtml(idOf(iAhnen, 6), idOf(iAhnen, 7), [idOf(iAhnen, 3)], 'Also:')}
        </div>
      </div>
    </div>

    <!-- Vertical connectors down to Generation III -->
    <div class="flex items-center justify-center gap-5 -my-3 pointer-events-none">
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#B87333]/50"></div></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#3B7F5A]/50"></div></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#3A6EA5]/50"></div></div>
    </div>

    <!-- Generation III -->
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.14em] text-[#8B8175] font-semibold mb-2">Generation III · Israel &amp; Russian Federation</div>
      <div class="flex items-center justify-center gap-4">
        <div class="flex items-center gap-2">
          ${personCardHtml(idOf(dAhnen, 2), 'Tsedaka')}
          <span class="text-[#B87333] text-xs font-serif-archival">+</span>
          ${personCardHtml(idOf(dAhnen, 3), 'Tsedaka · née Amber')}
        </div>
        <div class="w-[24px]"></div>
        <div class="flex items-center gap-2">
          ${personCardHtml(idOf(iAhnen, 2), 'Vladykin')}
          <span class="text-[#3A6EA5] text-xs font-serif-archival">+</span>
          ${personCardHtml(idOf(iAhnen, 3), 'Vladykin · née Miller')}
        </div>
      </div>
    </div>

    <!-- Vertical connectors down to Generation IV -->
    <div class="flex items-center justify-center gap-4 -my-3 pointer-events-none">
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#B87333]/50"></div></div>
      <div class="w-[24px]"></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#3A6EA5]/50"></div></div>
    </div>

    <!-- Generation IV -->
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.14em] text-[#8B8175] font-semibold mb-2">Generation IV · Israel, UK, Russia &amp; USA</div>
      <div class="flex items-start justify-center gap-2">
        <div class="w-[432px] flex items-center justify-center gap-1.5">
          ${personCardHtml('assaf_zimmermann', 'Zimmermann')}
          <span class="text-[#1E7E85] font-semibold text-xs" title="Married">♥</span>
          ${personCardHtml('vered_tsedaka', 'Zimmermann · née Tsedaka')}
        </div>
        <span class="w-3 h-px bg-[#D9CEBA] mt-[38px]"></span>
        <div class="w-[432px] flex items-center justify-center gap-1.5">
          ${personCardHtml(dRoot, 'Tsedaka')}
          <span class="text-[#B87333] font-semibold text-xs" title="Married">♥</span>
          ${personCardHtml(iRoot, 'Tsedaka · née Vladykina')}
        </div>
        <span class="w-3 h-px bg-[#D9CEBA] mt-[38px]"></span>
        ${personCardHtml('evgeniy_vladykin', 'Vladykin')}
      </div>
    </div>

    <!-- Vertical connectors down to Generation V -->
    <div class="flex items-center justify-center gap-2 -my-3 pointer-events-none">
      <div class="w-[432px] flex justify-center">${veredKids.length ? '<div class="w-px h-5 bg-[#1E7E85]/50"></div>' : ''}</div>
      <div class="w-3"></div>
      <div class="w-[432px] flex justify-center"><div class="w-px h-5 bg-[#B87333]/50"></div></div>
      <div class="w-3"></div>
      <div class="w-[205px]"></div>
    </div>

    <!-- Generation V -->
    <div class="text-center">
      <div class="text-[10px] uppercase tracking-[0.14em] text-[#8B8175] font-semibold mb-1.5">Generation V · UK &amp; USA</div>
      <div class="flex items-start justify-center">
        ${veredKidsGroupHtml}
        ${veredKids.length ? `<div style="width:${vkGap}px" class="shrink-0"></div>` : ''}
        <div class="flex flex-col items-center shrink-0">
          <div class="w-px h-[18px] bg-[#B87333]/50"></div>
          ${personCardHtml(eRoot, 'Tsedaka')}
        </div>
        ${veredKids.length ? `<div style="width:${vkRightSpacer}px" class="shrink-0"></div>` : ''}
      </div>
    </div>
  `;

  wrap.querySelectorAll('.ff-card, .ff-inline').forEach(btn => {
    btn.addEventListener('click', e => {
      if (ffDragMoved) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      const pid = btn.dataset.personId;
      if (pid) openPersonDrawer(pid);
    });
  });
}

function setTreeMode(mode) {
  treeMode = mode;
  const fullEl = document.getElementById('fullFamilyContainer');
  const fanEl = document.getElementById('fanContainer');
  const fanCtrls = document.getElementById('fanControlsGroup');
  document.querySelectorAll('.mode-pill').forEach(btn => {
    const act = btn.dataset.mode === mode;
    btn.classList.toggle('tab-active', act);
    btn.classList.toggle('text-[#475569]', !act);
  });
  if (mode === 'full') {
    fullEl.classList.remove('hidden');
    fanEl.classList.add('hidden');
    fanCtrls.classList.add('hidden');
    fanCtrls.classList.remove('flex');
    renderFullFamily();
    if (ffAutoFitted) requestAnimationFrame(fitFfZoom);
    else applyFfTransform();
  } else {
    fullEl.classList.add('hidden');
    fanEl.classList.remove('hidden');
    fanCtrls.classList.remove('hidden');
    fanCtrls.classList.add('flex');
    renderFanChart();
  }
  if (window.lucide) lucide.createIcons();
}

function clampFfPan() {
  const container = document.getElementById('fullFamilyContainer');
  const tree = document.getElementById('fullFamilyTree');
  if (!container || !tree) return;
  const cw = container.clientWidth || 1000;
  const ch = container.clientHeight || 600;
  const scaledW = (tree.offsetWidth || 2080) * ffZoom;
  const scaledH = (tree.offsetHeight || 760) * ffZoom;
  const margin = 20;

  if (scaledW <= cw - margin * 2) {
    ffPanX = (cw - scaledW) / 2;
  } else {
    const minX = cw - scaledW - margin;
    const maxX = margin;
    ffPanX = Math.max(minX, Math.min(maxX, ffPanX));
  }

  if (scaledH <= ch - margin * 2) {
    ffPanY = (ch - scaledH) / 2;
  } else {
    const minY = ch - scaledH - margin;
    const maxY = margin;
    ffPanY = Math.max(minY, Math.min(maxY, ffPanY));
  }
}

function applyFfTransform() {
  clampFfPan();
  const scaleWrap = document.getElementById('fullFamilyScaleWrap');
  const label = document.getElementById('ffZoomLabel');
  if (scaleWrap) {
    scaleWrap.style.transform = `translate3d(${Math.round(ffPanX)}px, ${Math.round(ffPanY)}px, 0) scale(${ffZoom})`;
  }
  if (label) label.textContent = `${Math.round(ffZoom * 100)}%`;
}

function zoomFfAt(nextZoom, anchorX, anchorY) {
  const container = document.getElementById('fullFamilyContainer');
  if (!container) return;
  const clamped = Math.max(0.3, Math.min(2.0, Math.round(nextZoom * 100) / 100));
  const cx = anchorX != null ? anchorX : container.clientWidth / 2;
  const cy = anchorY != null ? anchorY : container.clientHeight / 2;
  const worldX = (cx - ffPanX) / ffZoom;
  const worldY = (cy - ffPanY) / ffZoom;
  ffZoom = clamped;
  ffPanX = cx - worldX * ffZoom;
  ffPanY = cy - worldY * ffZoom;
  ffAutoFitted = false;
  applyFfTransform();
}

function fitFfZoom() {
  const container = document.getElementById('fullFamilyContainer');
  const tree = document.getElementById('fullFamilyTree');
  if (!container || !tree) return;
  const cw = Math.max(320, container.clientWidth);
  const ch = Math.max(320, container.clientHeight);
  const tw = tree.offsetWidth || 2080;
  const th = tree.offsetHeight || 760;
  const padX = 20;
  const padTop = 16;
  const padBottom = 16;
  const ratio = Math.min((cw - padX * 2) / tw, (ch - padTop - padBottom) / th, 1.15);
  ffZoom = Math.max(0.35, Math.round(ratio * 100) / 100);
  ffPanX = (cw - tw * ffZoom) / 2;
  ffPanY = padTop + Math.max(0, (ch - padTop - padBottom - th * ffZoom) / 2);
  ffAutoFitted = true;
  applyFfTransform();
}

function resetFf100() {
  const container = document.getElementById('fullFamilyContainer');
  const tree = document.getElementById('fullFamilyTree');
  if (!container || !tree) return;
  const cw = container.clientWidth || 1000;
  const ch = container.clientHeight || 600;
  const tw = tree.offsetWidth || 2080;
  const th = tree.offsetHeight || 760;
  ffZoom = 1;
  ffPanX = (cw - tw) / 2;
  ffPanY = Math.min(40, (ch - th) / 2);
  ffAutoFitted = false;
  applyFfTransform();
}

// =============================================================================
// VIEW 1B: HALF-CIRCLE FAN CHART (DYNAMICALLY COMPUTED FROM DB.people)
// =============================================================================
function shortenName(name) {
  if (name.length <= 16) return name;
  return name.slice(0, 15) + '…';
}

function renderFanChart() {
  if (!DB) return;
  const container = document.getElementById('fanContainer');
  const svg = d3.select('#fanSvg');
  const w = container.clientWidth || 960;
  const h = container.clientHeight || 560;
  svg.attr('viewBox', `0 0 ${w} ${h}`);
  svg.selectAll('*').remove();

  const ahnenMap = buildAhnenMap(getRootPersonId(activeFocusId), maxGen + 1);

  const defs = svg.append('defs');
  const pat = defs.append('pattern')
    .attr('id', 'hatchPattern')
    .attr('width', 8)
    .attr('height', 8)
    .attr('patternUnits', 'userSpaceOnUse')
    .attr('patternTransform', 'rotate(45)');
  pat.append('rect').attr('width', 8).attr('height', 8).attr('fill', '#F6F0E4');
  pat.append('line').attr('x1', 0).attr('y1', 0).attr('x2', 0).attr('y2', 8)
    .attr('stroke', '#DDD2BE').attr('stroke-width', 1.6);

  const cx = w / 2;
  const cy = h - 38;
  const maxRadius = Math.min(w * 0.46, h - 76);

  const scaledR = maxRadius * fanZoom;
  const maxOffsetX = Math.max(0, scaledR - w * 0.35);
  const maxPanDown = Math.max(0, scaledR - h * 0.65);
  const maxPanUp = Math.max(0, h * 0.22);
  fanPanX = Math.max(-maxOffsetX, Math.min(maxOffsetX, fanPanX));
  fanPanY = Math.max(-maxPanUp, Math.min(maxPanDown, fanPanY));

  const rootG = svg.append('g')
    .attr('transform', `translate(${cx + fanPanX}, ${cy + fanPanY}) scale(${fanZoom})`);

  const recordedCount = Object.keys(ahnenMap).length;
  const unverifiedCount = Object.values(ahnenMap).filter(p => p.status && p.status !== 'PROVEN').length;
  document.getElementById('treeStats').textContent =
    `${recordedCount} ancestors on this chart · ${unverifiedCount} lead${unverifiedCount === 1 ? '' : 's'}`;

  const r0 = Math.max(58, maxRadius / (maxGen + 0.65));
  const ringStep = (maxRadius - r0) / (maxGen - 1 || 1);

  const arcSelf = d3.arc()
    .innerRadius(0)
    .outerRadius(r0)
    .startAngle(-Math.PI / 2)
    .endAngle(Math.PI / 2);

  const selfData = ahnenMap[1];
  const selfBranch = selfData ? selfData.branch : 'modern';
  const selfColors = branchColors(selfBranch, true);
  const selfG = rootG.append('g').attr('class', 'fan-node')
    .attr('opacity', activeBranchFilter && selfBranch !== activeBranchFilter ? 0.25 : 1)
    .on('click', () => { if (!fanDragMoved && selfData) openPersonDrawer(selfData.id); });

  selfG.append('path')
    .attr('d', arcSelf())
    .attr('fill', selfColors.fill)
    .attr('stroke', selfColors.stroke)
    .attr('stroke-width', 1.8);

  if (selfData) {
    selfG.append('text')
      .attr('y', -r0 * 0.46)
      .attr('text-anchor', 'middle')
      .attr('fill', selfColors.text)
      .attr('font-family', 'Georgia, serif')
      .attr('font-weight', '600')
      .attr('font-size', Math.max(12, Math.min(16, r0 * 0.2)))
      .text(selfData.name);

    const subText = [selfData.dates, (selfData.birthplace || '').split(',')[0]].filter(Boolean).join(' · ');
    selfG.append('text')
      .attr('y', -r0 * 0.24)
      .attr('text-anchor', 'middle')
      .attr('fill', '#4E6576')
      .attr('font-size', 10.5)
      .text(subText);
  }

  for (let gen = 1; gen < maxGen; gen++) {
    const innerR = r0 + (gen - 1) * ringStep;
    const outerR = innerR + ringStep - 3;
    const count = Math.pow(2, gen);
    const startBase = Math.pow(2, gen);
    const span = Math.PI / count;

    for (let i = 0; i < count; i++) {
      const ahnen = startBase + i;
      const person = ahnenMap[ahnen];
      if (!person && !showOpenSlots) continue;

      const branch = branchForAhnen(ahnen, ahnenMap);
      const isFilled = !!person;
      const colors = branchColors(branch, isFilled);

      const startAngle = -Math.PI / 2 + i * span;
      const endAngle = startAngle + span;
      const midAngle = (startAngle + endAngle) / 2;

      const arc = d3.arc()
        .innerRadius(innerR + 2)
        .outerRadius(outerR)
        .startAngle(startAngle + 0.008)
        .endAngle(endAngle - 0.008)
        .cornerRadius(4);

      const g = rootG.append('g')
        .attr('class', 'fan-node')
        .attr('opacity', activeBranchFilter && branch !== activeBranchFilter ? 0.22 : 1)
        .on('click', () => {
          if (fanDragMoved) return;
          if (person) openPersonDrawer(person.id);
          else openEmptySlotDrawer(ahnen, ahnenMap);
        });

      g.append('path')
        .attr('d', arc())
        .attr('class', isFilled ? '' : 'hatched-slot')
        .attr('fill', isFilled ? colors.fill : 'url(#hatchPattern)')
        .attr('stroke', colors.stroke)
        .attr('stroke-width', isFilled ? 1.4 : 1)
        .attr('stroke-dasharray', (!isFilled || (person && person.status === 'HYPOTHESIS')) ? '4 3' : null);

      const midR = (innerR + outerR) / 2;
      const labelX = Math.sin(midAngle) * midR;
      const labelY = -Math.cos(midAngle) * midR;

      let rotDeg = (midAngle * 180) / Math.PI;
      if (gen >= 3) {
        rotDeg = midAngle < 0 ? rotDeg + 90 : rotDeg - 90;
      } else {
        rotDeg = rotDeg * 0.45;
      }

      if (isFilled) {
        g.append('text')
          .attr('transform', `translate(${labelX}, ${labelY}) rotate(${rotDeg})`)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'middle')
          .attr('fill', colors.text)
          .attr('font-family', 'Georgia, serif')
          .attr('font-weight', '600')
          .attr('font-size', gen === 1 ? 14 : (gen === 2 ? 11.5 : 9.5))
          .text(gen >= 3 ? shortenName(person.name) : person.name);

        if (gen === 1) {
          g.append('text')
            .attr('transform', `translate(${labelX}, ${labelY + 15}) rotate(${rotDeg})`)
            .attr('text-anchor', 'middle')
            .attr('fill', colors.sub || colors.text)
            .attr('font-size', 10)
            .text((person.birthplace || '').slice(0, 28));
        }
      } else if (gen <= 3) {
        g.append('text')
          .attr('transform', `translate(${labelX}, ${labelY}) rotate(${rotDeg})`)
          .attr('text-anchor', 'middle')
          .attr('dominant-baseline', 'middle')
          .attr('fill', '#8A8072')
          .attr('font-size', gen === 2 ? 10 : 8.5)
          .text(gen === 2 ? 'Open Grandparent' : 'Open Slot');
      }
    }
  }

  const fatherP = ahnenMap[2];
  const motherP = ahnenMap[3];
  const leftSideLabel = fatherP ? `PATERNAL · ${fatherP.name.toUpperCase()}` : 'PATERNAL LINE';
  const rightSideLabel = motherP ? `MATERNAL · ${motherP.name.toUpperCase()}` : 'MATERNAL LINE';

  rootG.append('text')
    .attr('x', -maxRadius * 0.62)
    .attr('y', 22)
    .attr('text-anchor', 'middle')
    .attr('fill', fatherP ? getBranchTheme(fatherP.branch).color : '#665E54')
    .attr('font-size', 10.5)
    .attr('letter-spacing', '0.1em')
    .text(leftSideLabel);

  rootG.append('text')
    .attr('x', maxRadius * 0.62)
    .attr('y', 22)
    .attr('text-anchor', 'middle')
    .attr('fill', motherP ? getBranchTheme(motherP.branch).color : '#665E54')
    .attr('font-size', 10.5)
    .attr('letter-spacing', '0.1em')
    .text(rightSideLabel);
}

// =============================================================================
// UNIFIED PERSON DRAWER (WORKS FOR ALL PEOPLE IN DB.people)
// =============================================================================
function subNodeBtn(node) {
  const hasSub = node.id && (getSpouses(node.id).length > 0 || getChildren(node.id).length > 0);
  return `<button type="button" data-nav-id="${esc(node.id)}" class="sub-nav-btn text-left px-2.5 py-1.5 rounded-lg border bg-[#FCF9F3] border-[#D9CEBA] text-[#231F1B] hover:bg-[#ECE4D4] transition cursor-pointer">
    <span class="block text-[11px] font-serif-archival font-semibold leading-tight">${esc(node.label)}${hasSub ? ' <span class="font-sans text-[9px] opacity-60">▾</span>' : ''}</span>
    ${node.note ? `<span class="block text-[9px] text-[#665E54] mt-0.5 leading-tight">${esc(node.note)}</span>` : ''}
  </button>`;
}

function renderSubTreeBlock({ centerLabel, centerNote, branch, parents = [], spouses = [], children = [], siblings = [], related = [] }) {
  if (!parents.length && !spouses.length && !children.length && !siblings.length && !related.length) return '';
  const centerTint = getBranchTheme(branch).subCenter;

  const parentHtml = parents.length ? `
    <div class="flex flex-wrap items-center justify-center gap-1.5">
      ${parents.map((p, idx) => `${idx > 0 ? '<span class="text-[#9E9484] text-[10px]">+</span>' : ''}${subNodeBtn(p)}`).join('')}
    </div>
    <div class="h-3 w-px bg-[#C9BFA9] mx-auto"></div>` : '';

  const centerRow = `
    <div class="flex flex-wrap items-center justify-center gap-1.5">
      <div class="px-3 py-1.5 rounded-lg border-2 ${centerTint} text-center shadow-sm">
        <span class="block text-[11.5px] font-serif-archival font-semibold leading-tight">${esc(centerLabel)}</span>
        ${centerNote ? `<span class="block text-[9px] opacity-75 mt-0.5 leading-tight">${esc(centerNote)}</span>` : ''}
      </div>
      ${spouses.map(sp => `<span class="text-[#9E9484] text-xs font-serif-archival">+</span>${subNodeBtn(sp)}`).join('')}
    </div>`;

  const childrenHtml = children.length ? `
    <div class="h-3 w-px bg-[#C9BFA9] mx-auto"></div>
    <div class="text-[8.5px] uppercase tracking-[0.12em] text-[#665E54] text-center mb-1.5">Children</div>
    <div class="flex flex-wrap items-stretch justify-center gap-1.5">
      ${children.map(ch => subNodeBtn(ch)).join('')}
    </div>` : '';

  const siblingsHtml = siblings.length ? `
    <div class="mt-3 pt-2.5 border-t border-dashed border-[#DFD5C3]">
      <div class="text-[8.5px] uppercase tracking-[0.12em] text-[#665E54] text-center mb-1.5">Siblings</div>
      <div class="flex flex-wrap items-center justify-center gap-1.5">
        ${siblings.map(sb => subNodeBtn(sb)).join('')}
      </div>
    </div>` : '';

  const relatedHtml = related.length ? `
    <div class="mt-3 pt-2.5 border-t border-dashed border-[#DFD5C3]">
      <div class="text-[8.5px] uppercase tracking-[0.12em] text-[#665E54] text-center mb-1.5">Related Links</div>
      <div class="flex flex-wrap items-center justify-center gap-1.5">
        ${related.map(rl => subNodeBtn(rl)).join('')}
      </div>
    </div>` : '';

  return `
    <div class="bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-3.5">
      <div class="text-[9.5px] uppercase tracking-[0.12em] text-[#665E54] font-semibold mb-2.5 flex items-center justify-between">
        <span>Family Sub-Tree</span>
        <span class="font-normal normal-case tracking-normal opacity-75">Tap any name</span>
      </div>
      ${parentHtml}
      ${centerRow}
      ${childrenHtml}
      ${siblingsHtml}
      ${relatedHtml}
    </div>`;
}

function showDrawerShell() {
  const overlay = document.getElementById('personOverlay');
  const drawer = document.getElementById('personDrawer');
  overlay.classList.remove('hidden');
  setTimeout(() => overlay.classList.remove('opacity-0'), 10);
  drawer.classList.remove('translate-x-full');
}

function closePersonDrawer() {
  const overlay = document.getElementById('personOverlay');
  const drawer = document.getElementById('personDrawer');
  overlay.classList.add('opacity-0');
  drawer.classList.add('translate-x-full');
  setTimeout(() => overlay.classList.add('hidden'), 180);
}

function openEmptySlotDrawer(ahnen, ahnenMap) {
  const childAhnen = Math.floor(ahnen / 2);
  const child = ahnenMap[childAhnen];
  const fieldName = ahnen % 2 === 0 ? 'fatherId' : 'motherId';
  document.getElementById('personDrawerContent').innerHTML = `
    <div class="flex items-start justify-between gap-3 mb-5">
      <div>
        <span class="inline-block text-[10px] uppercase tracking-[0.12em] px-2 py-0.5 rounded-full border border-[#D9CEBA] bg-[#FAF6EE] text-[#665E54] font-semibold mb-1">${esc(relationLabel(ahnen))}</span>
        <h2 class="font-serif-archival text-2xl font-semibold text-[#231F1B]">Open Research Slot</h2>
      </div>
      <button id="closeDrawerBtn" type="button" class="w-8 h-8 rounded-full hover:bg-[#ECE4D4] flex items-center justify-center cursor-pointer">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
    </div>
    <div class="p-4 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] text-sm text-[#665E54] leading-relaxed space-y-2">
      <p>No record has been added for this ancestor yet.</p>
      ${child ? `<p class="text-xs">To add them to <code class="px-1 py-0.5 rounded bg-[#ECE4D4] text-[#231F1B]">data/family-db.json</code>, create a new entry under <code class="px-1 py-0.5 rounded bg-[#ECE4D4] text-[#231F1B]">people</code> and set <code class="px-1 py-0.5 rounded bg-[#ECE4D4] text-[#231F1B]">"${fieldName}"</code> on <strong>${esc(child.name)}</strong> (<code class="px-1 py-0.5 rounded bg-[#ECE4D4] text-[#231F1B]">${esc(child.id)}</code>).</p>` : ''}
    </div>`;
  document.getElementById('closeDrawerBtn').addEventListener('click', closePersonDrawer);
  showDrawerShell();
  if (window.lucide) lucide.createIcons();
}

function openPersonDrawer(personId, tab = 'story') {
  const p = getPerson(personId);
  if (!p) return;

  const branch = p.branch || 'modern';
  const initials = p.name.split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const badgeClass = getBranchTheme(branch).badge;

  const father = getPerson(p.fatherId);
  const mother = getPerson(p.motherId);
  const parents = [];
  if (father) parents.push({ id: father.id, label: father.name, note: 'Father' });
  if (mother) parents.push({ id: mother.id, label: mother.name, note: 'Mother' });

  const spouses = getSpouses(p.id).map(sp => ({ id: sp.id, label: sp.name, note: 'Spouse' }));
  const children = getChildren(p.id).map(ch => ({
    id: ch.id,
    label: ch.name,
    note: ch.childNote || (ch.dates && ch.dates !== 'Dates pending' ? ch.dates : 'Child')
  }));
  const siblings = getSiblings(p.id).map(sb => ({
    id: sb.id,
    label: sb.name,
    note: sb.dates && sb.dates !== 'Dates pending' ? sb.dates : 'Sibling'
  }));
  const related = (p.relatedLinks || [])
    .map(rl => {
      const target = getPerson(rl.personId);
      return target ? { id: target.id, label: target.name, note: rl.label } : null;
    })
    .filter(Boolean);

  const subTreeHtml = renderSubTreeBlock({
    centerLabel: p.name,
    centerNote: p.dates || p.relation,
    branch,
    parents,
    spouses,
    children,
    siblings,
    related
  });

  const docs = getResolvedDocs(p);
  const dataOrigin = getDataOrigin(p, docs);

  let tabBody = '';
  if (tab === 'story') {
    const storyParas = String(p.story || 'No narrative recorded yet.')
      .split(/\n{2,}/)
      .map(para => `<p class="font-serif-archival text-[15px] leading-relaxed text-[#231F1B]">${renderRichText(para.trim(), branch)}</p>`)
      .join('');
    tabBody = `
      <div class="space-y-4">
        ${subTreeHtml}
        <div class="space-y-3">${storyParas}</div>
        <div class="grid grid-cols-2 gap-3 text-xs">
          <div class="bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-3">
            <span class="block text-[#665E54] uppercase tracking-wider text-[10px] mb-1">Birthplace</span>
            <span class="font-medium text-[#231F1B]">${esc(p.birthplace || 'Unknown')}</span>
          </div>
          <div class="bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-3">
            <span class="block text-[#665E54] uppercase tracking-wider text-[10px] mb-1">Status</span>
            <span class="font-medium text-[#231F1B]">${esc(p.status || 'PROVEN')}</span>
          </div>
          ${p.residence ? `
          <div class="col-span-2 bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-3">
            <span class="block text-[#665E54] uppercase tracking-wider text-[10px] mb-1">Residence</span>
            <span class="font-medium text-[#231F1B]">${esc(p.residence)}</span>
          </div>` : ''}
          <div class="col-span-2 bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-3 flex items-center justify-between gap-2">
            <span class="text-[#665E54] uppercase tracking-wider text-[10px]">Data Origin</span>
            ${originBadgeHtml(dataOrigin)}
          </div>
        </div>
      </div>`;
  } else if (tab === 'family') {
    const familyCards = [];
    if (father) familyCards.push({ label: 'Father', person: father });
    if (mother) familyCards.push({ label: 'Mother', person: mother });
    spouses.forEach(sp => familyCards.push({ label: 'Spouse', person: getPerson(sp.id) }));
    children.forEach(ch => familyCards.push({ label: ch.note || 'Child', person: getPerson(ch.id) }));
    siblings.forEach(sb => familyCards.push({ label: 'Sibling', person: getPerson(sb.id) }));
    related.forEach(rl => familyCards.push({ label: rl.note, person: getPerson(rl.id) }));

    tabBody = `
      <div class="space-y-3 text-sm">
        ${subTreeHtml}
        <div class="space-y-2">
          ${familyCards.length ? familyCards.map(item => `
            <button type="button" data-nav-id="${esc(item.person.id)}" class="sub-nav-btn w-full text-left p-3 rounded-xl border border-[#E6DCCA] bg-[#FAF6EE] hover:bg-[#ECE4D4] transition cursor-pointer">
              <span class="block text-[10px] uppercase tracking-wider text-[#665E54]">${esc(item.label)}</span>
              <span class="font-serif-archival font-semibold text-[#231F1B]">${esc(item.person.name)}</span>
              ${item.person.dates ? `<span class="block text-[11px] text-[#665E54] mt-0.5">${esc(item.person.dates)}</span>` : ''}
            </button>`).join('') : '<div class="p-4 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] text-xs text-[#665E54]">No linked relatives recorded yet.</div>'}
        </div>
      </div>`;
  } else if (tab === 'sources') {
    const customSources = (p.sources || []).filter(s => !docs.some(d => d.title === s));
    if (!docs.length && !customSources.length) {
      tabBody = `<div class="p-4 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] space-y-2 text-xs text-[#665E54]">
        <div class="flex items-center justify-between gap-2">
          <span class="font-semibold text-[#231F1B]">User-Provided Family Data</span>
          ${originBadgeHtml(dataOrigin)}
        </div>
        <p>Facts shown for this person come from family records. Add entries under <code class="font-mono">people.${esc(p.id)}.docs</code> in <code class="font-mono">data/family-db.json</code> as sources are found.</p>
      </div>`;
    } else {
      tabBody = `<div class="space-y-2.5">
        ${docs.map((d, idx) => {
          const badge = d.status === 'Direct Link'
            ? 'bg-[#E3ECE7] text-[#3C5B4B] border-[#B8CEBF]'
            : d.status === 'Archived Snapshot'
              ? 'bg-[#F4EAE0] text-[#8A562C] border-[#DEC4AB]'
              : d.status === 'Not Linked'
                ? 'bg-[#ECE4D4] text-[#665E54] border-[#D9CEBA]'
                : 'bg-[#E6E2DC] text-[#231F1B] border-[#CFC6B8]';
          return `
            <div class="p-3.5 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] space-y-2">
              <div>
                <span class="inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border font-semibold mb-1 ${badge}">${esc(d.status || 'Source')} · ${esc(d.type || 'Record')}</span>
                <div class="font-serif-archival text-sm font-semibold text-[#231F1B] leading-snug">${esc(d.title)}</div>
              </div>
              ${d.note ? `<p class="text-xs text-[#665E54] leading-relaxed">${esc(d.note)}</p>` : ''}
              ${d.image ? `
                <a href="${esc(d.image)}" target="_blank" rel="noopener noreferrer" class="block overflow-hidden rounded-lg border border-[#D9CEBA] bg-white hover:opacity-95 transition">
                  <img src="${esc(d.image)}" alt="${esc(d.title)}" loading="lazy" class="w-full max-h-48 object-cover" />
                </a>` : ''}
              <div class="flex flex-wrap items-center gap-2 pt-0.5">
                ${d.image ? `<a href="${esc(d.image)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#231F1B] text-[#FCF9F3] text-[11px] font-medium hover:bg-[#3A332C] transition">Open full photo ↗</a>` : ''}
                ${d.url && d.url !== d.image ? `<a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#231F1B] text-[#FCF9F3] text-[11px] font-medium hover:bg-[#3A332C] transition">Open online ↗</a>` : ''}
                ${d.snapshot ? `<button type="button" data-snap-idx="${idx}" class="toggle-snap inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#C9BFA9] bg-[#FCF9F3] text-[#231F1B] text-[11px] font-medium hover:bg-[#ECE4D4] transition cursor-pointer">View saved transcript</button>
                <button type="button" data-dl-idx="${idx}" class="dl-snap inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#C9BFA9] bg-[#FCF9F3] text-[#665E54] text-[11px] font-medium hover:bg-[#ECE4D4] hover:text-[#231F1B] transition cursor-pointer">Download .txt</button>` : ''}
              </div>
              ${d.snapshot ? `<pre id="snap-pre-${idx}" class="hidden mt-2 p-3 rounded-lg bg-[#FCF9F3] border border-[#D9CEBA] text-[11px] font-mono text-[#231F1B] whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto custom-scroll">${esc(d.snapshot)}</pre>` : ''}
            </div>`;
        }).join('')}
        ${customSources.length ? `
          <div class="pt-1">
            <p class="text-[10px] uppercase tracking-wider text-[#665E54] font-semibold mb-1.5">Additional Source Notes</p>
            <ul class="space-y-1.5 text-xs text-[#231F1B]">
              ${customSources.map(s => `<li class="p-2.5 rounded-lg bg-[#FAF6EE] border border-[#E6DCCA]">${esc(s)}</li>`).join('')}
            </ul>
          </div>` : ''}
      </div>`;
    }
  } else {
    tabBody = `
      <div class="space-y-3">
        <div class="p-4 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] text-sm text-[#231F1B] leading-relaxed">
          ${esc(p.notes || 'No research notes saved yet.')}
        </div>
        <div class="p-3 rounded-xl bg-[#F6F8FB] border border-[#DCE3EC] text-[11px] text-[#5C6B7C] font-mono">
          Record ID: ${esc(p.id)}
        </div>
      </div>`;
  }

  document.getElementById('personDrawerContent').innerHTML = `
    <div class="flex items-start justify-between gap-3 mb-5">
      <div class="flex items-center gap-3.5">
        ${p.photo
          ? `<a href="${esc(p.photo)}" target="_blank" rel="noopener noreferrer" title="View full portrait" class="shrink-0"><img src="${esc(p.photo)}" alt="${esc(p.name)}" class="w-14 h-14 rounded-full object-cover object-top border-2 ${badgeClass} shadow-sm hover:opacity-90 transition" /></a>`
          : `<div class="w-12 h-12 rounded-full border ${badgeClass} flex items-center justify-center font-serif-archival text-lg font-semibold shrink-0">${esc(initials)}</div>`}
        <div>
          <span class="inline-block text-[10px] uppercase tracking-[0.12em] px-2 py-0.5 rounded-full border ${badgeClass} font-semibold mb-1">${esc(p.relation || branch)}</span>
          <h2 class="font-serif-archival text-2xl font-semibold leading-tight text-[#231F1B]">${esc(p.name)}</h2>
          <p class="text-xs text-[#665E54] mt-0.5">${esc(p.dates || 'Dates pending')}</p>
        </div>
      </div>
      <button id="closeDrawerBtn" type="button" class="w-8 h-8 rounded-full hover:bg-[#ECE4D4] flex items-center justify-center cursor-pointer">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
    </div>

    <div class="flex items-center gap-1 p-1 rounded-full bg-[#ECE4D4] mb-5">
      ${['story', 'family', 'sources', 'notes'].map(t => {
        const label = t === 'sources' ? `Docs (${docs.length})` : t;
        return `<button data-ptab="${t}" type="button" class="ptab flex-1 py-1 rounded-full text-xs font-medium capitalize cursor-pointer transition ${tab === t ? 'tab-active' : 'text-[#665E54]'}">${label}</button>`;
      }).join('')}
    </div>

    <div>${tabBody}</div>

    <div class="mt-6 pt-4 border-t border-[#E6DCCA] flex items-center justify-between gap-2">
      <span class="inline-flex items-center gap-1.5 text-[11px] text-[#665E54]">
        <i data-lucide="database" class="w-3 h-3"></i>data/family-db.json
      </span>
      <button id="showInTreeBtn" type="button" class="px-4 py-2 rounded-xl border border-[#D9CEBA] bg-[#FAF6EE] text-[#231F1B] text-xs font-medium hover:bg-[#ECE4D4] transition cursor-pointer">Show in Tree</button>
    </div>
  `;

  document.getElementById('closeDrawerBtn').addEventListener('click', closePersonDrawer);
  document.getElementById('showInTreeBtn').addEventListener('click', () => {
    closePersonDrawer();
    switchView('tree');
  });
  document.querySelectorAll('.ptab').forEach(btn => {
    btn.addEventListener('click', () => openPersonDrawer(personId, btn.dataset.ptab));
  });
  document.querySelectorAll('.sub-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => openPersonDrawer(btn.dataset.navId, 'story'));
  });
  document.querySelectorAll('.toggle-snap').forEach(btn => {
    btn.addEventListener('click', () => {
      const pre = document.getElementById('snap-pre-' + btn.dataset.snapIdx);
      if (!pre) return;
      const hidden = pre.classList.toggle('hidden');
      btn.textContent = hidden ? 'View saved transcript' : 'Hide transcript';
    });
  });
  document.querySelectorAll('.dl-snap').forEach(btn => {
    btn.addEventListener('click', () => {
      const d = docs[parseInt(btn.dataset.dlIdx, 10)];
      if (!d || !d.snapshot) return;
      downloadTextFile(
        (d.title || 'archival_record').replace(/[^a-z0-9]+/gi, '_').toLowerCase() + '.txt',
        d.snapshot,
        'text/plain;charset=utf-8'
      );
      showToast('Downloaded offline transcript (.txt)');
    });
  });

  showDrawerShell();
  if (window.lucide) lucide.createIcons();
}

// =============================================================================
// VIEW 2: ARTIFACTS
// =============================================================================
function getFilteredArtifacts() {
  const all = (DB && DB.artifacts) || [];
  return artifactBranch === 'all' ? all : all.filter(a => a.branch === artifactBranch);
}

function renderArtifacts() {
  const list = getFilteredArtifacts();
  const container = document.getElementById('artifactsContainer');
  if (!container) return;

  if (artifactLayout === 'grid') {
    container.className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4';
    container.innerHTML = list.map((a, idx) => {
      const isTs = a.branch === 'tsedaka';
      const isAmb = a.branch === 'ambar';
      const tagClass = isTs ? 'bg-[#EFE1D2] text-[#6E4523]'
        : isAmb ? 'bg-[#DDE7E0] text-[#2F4E3E]'
          : 'bg-[#DCE5EC] text-[#2D4759]';
      const tagLabel = isTs ? 'Tsedaka · Turkey'
        : isAmb ? 'Ambar · Iraq'
          : 'Multi-Branch';
      return `
        <article data-art-idx="${idx}" class="art-card bg-[#FCF9F3] border border-[#D9CEBA] rounded-2xl p-5 card-shadow hover:border-[#B87D4B] transition cursor-pointer flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-center justify-between gap-2 mb-3">
              <span class="text-[10px] uppercase tracking-[0.12em] font-semibold px-2.5 py-0.5 rounded-full ${tagClass}">${tagLabel}</span>
              <span class="text-[11px] font-mono text-[#665E54]">${esc(a.era)}</span>
            </div>
            ${a.image ? `<div class="mb-3 overflow-hidden rounded-xl border border-[#DFD5C3] bg-[#F6F1E7]"><img src="${esc(a.image)}" alt="${esc(a.title)}" loading="lazy" class="w-full h-36 object-cover" /></div>` : ''}
            <h3 class="font-serif-archival text-lg font-semibold leading-snug text-[#231F1B] mb-2">${esc(a.title)}</h3>
            <p class="text-xs text-[#665E54] leading-relaxed">${esc(a.summary)}</p>
          </div>
          <div class="pt-3 border-t border-[#E6DCCA] flex items-center justify-between text-[11px] text-[#665E54]">
            <span class="font-medium text-[#231F1B]">${esc(a.records || '')}</span>
            <span class="underline">Inspect →</span>
          </div>
        </article>`;
    }).join('');
  } else {
    container.className = 'bg-[#FCF9F3] border border-[#D9CEBA] rounded-2xl card-shadow overflow-hidden divide-y divide-[#E6DCCA]';
    container.innerHTML = list.map((a, idx) => `
      <div data-art-idx="${idx}" class="art-card px-5 py-3.5 hover:bg-[#FAF6EE] transition cursor-pointer flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1">
          <span class="font-serif-archival text-base font-semibold text-[#231F1B]">${esc(a.title)}</span>
          <span class="ml-2 text-[11px] text-[#665E54]">${esc(a.type)}</span>
        </div>
        <div class="flex items-center gap-4 text-xs text-[#665E54]">
          <span class="font-mono">${esc(a.era)}</span>
          <span>${esc(a.records || '')}</span>
        </div>
      </div>`).join('');
  }

  document.querySelectorAll('.art-card').forEach(el => {
    el.addEventListener('click', () => openArtifactModal(parseInt(el.dataset.artIdx, 10)));
  });
}

function openArtifactModal(idx) {
  const list = getFilteredArtifacts();
  if (!list.length) return;
  currentArtifactIdx = (idx + list.length) % list.length;
  const a = list[currentArtifactIdx];
  document.getElementById('artCounter').textContent = `${currentArtifactIdx + 1} / ${list.length}`;
  document.getElementById('artModalTitle').textContent = a.title;
  document.getElementById('artModalBody').innerHTML = `
    <div class="grid grid-cols-1 md:grid-cols-5 gap-6">
      <div class="md:col-span-3 bg-[#24201C] border border-white/10 rounded-2xl p-6 sm:p-8 flex flex-col justify-between min-h-[260px]">
        <div>
          <p class="text-[10px] uppercase tracking-[0.18em] text-[#C9BFA9] mb-2">Archival Index Card · ${esc(a.type)}</p>
          <h3 class="font-serif-archival text-2xl sm:text-3xl font-semibold text-[#F6F1E7] leading-snug mb-4">${esc(a.title)}</h3>
          ${a.image ? `
            <a href="${esc(a.image)}" target="_blank" rel="noopener noreferrer" class="block mb-4 overflow-hidden rounded-xl border border-white/15 bg-black/40 hover:opacity-95 transition">
              <img src="${esc(a.image)}" alt="${esc(a.title)}" class="w-full max-h-[420px] object-contain" />
            </a>` : ''}
          <p class="text-sm text-[#DDD4C5] leading-relaxed">${esc(a.summary)}</p>
        </div>
        <div class="mt-6 pt-4 border-t border-white/10 flex flex-wrap gap-3 text-xs text-[#C9BFA9]">
          <span>Span: <strong class="text-white">${esc(a.era)}</strong></span>
          <span>Volume: <strong class="text-white">${esc(a.records || '—')}</strong></span>
          <span>Language: <strong class="text-white">${esc(a.language || '—')}</strong></span>
        </div>
      </div>

      <div class="md:col-span-2 space-y-5">
        <div>
          <h4 class="text-xs uppercase tracking-[0.14em] text-[#C9BFA9] mb-2">Key Facts</h4>
          <ul class="space-y-2 text-xs text-[#E8E0D2] list-disc list-inside leading-relaxed">
            ${(a.keyFacts || []).map(f => `<li>${esc(f)}</li>`).join('')}
          </ul>
        </div>
        ${a.nextStep ? `
        <div class="p-4 rounded-xl bg-white/5 border border-white/10">
          <h4 class="text-xs uppercase tracking-[0.14em] text-[#C9BFA9] mb-1.5">Recommended Next Step</h4>
          <p class="text-xs text-[#F6F1E7] leading-relaxed">${esc(a.nextStep)}</p>
        </div>` : ''}
        ${a.image ? `
        <a href="${esc(a.image)}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-[#F6F1E7] text-[#231F1B] text-xs font-semibold hover:bg-white transition">
          <span>Open Full-Resolution Photo</span>
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
        </a>` : ''}
        ${a.url && a.url !== a.image ? `
        <a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center justify-center gap-2 w-full py-2.5 px-4 rounded-xl bg-[#F6F1E7] text-[#231F1B] text-xs font-semibold hover:bg-white transition">
          <span>Open Primary Archive</span>
          <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
        </a>` : ''}
      </div>
    </div>
  `;
  document.getElementById('artifactModal').classList.remove('hidden');
  document.getElementById('artifactModal').classList.add('flex');
  if (window.lucide) lucide.createIcons();
}

// =============================================================================
// VIEW 3: TIMELINE
// =============================================================================
function renderTimeline() {
  const all = (DB && DB.timeline) || [];
  const items = timelineFilter === 'all' ? all : all.filter(ev => ev.kind === 'family');

  document.getElementById('timelineContainer').innerHTML = items.map(ev => {
    const badge = getBranchTheme(ev.branch).badge;
    return `
      <article class="grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-5 items-start">
        <div class="sm:col-span-3 sm:text-right pt-1">
          <span class="font-serif-archival text-2xl sm:text-3xl font-semibold text-[#231F1B]">${esc(ev.year)}</span>
          <span class="block text-[11px] text-[#665E54] mt-0.5">${esc(ev.place || '')}</span>
        </div>
        <div class="sm:col-span-9 bg-[#FCF9F3] border border-[#D9CEBA] rounded-2xl p-5 card-shadow">
          <div class="flex flex-wrap items-center gap-2 mb-2">
            <span class="text-[10px] uppercase tracking-[0.12em] font-semibold px-2.5 py-0.5 rounded-full border ${badge}">${ev.kind === 'family' ? 'Verified Family Record' : 'Historical Context'}</span>
            <span class="text-[11px] text-[#665E54]">${esc(ev.source || '')}</span>
          </div>
          <h3 class="font-serif-archival text-lg font-semibold text-[#231F1B] mb-1.5">${esc(ev.title)}</h3>
          <p class="text-sm text-[#4A433B] leading-relaxed">${esc(ev.description)}</p>
        </div>
      </article>`;
  }).join('');
}

// =============================================================================
// VIEW 4: PLACES (D3 + TOPOJSON VECTOR MAP)
// =============================================================================
async function loadWorldAtlas() {
  if (worldAtlasData) return worldAtlasData;
  try {
    const res = await fetch('https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    worldAtlasData = await res.json();
    return worldAtlasData;
  } catch (e) {
    return null;
  }
}

async function renderMap() {
  const places = (DB && DB.places) || [];
  const arcs = (DB && DB.migrationArcs) || [];
  const svg = d3.select('#placesSvg');
  const status = document.getElementById('mapStatus');
  const box = svg.node().getBoundingClientRect();
  const w = box.width || 760;
  const h = box.height || 460;
  svg.attr('viewBox', `0 0 ${w} ${h}`);
  svg.selectAll('*').remove();

  const viewport = svg.append('g').attr('id', 'mapViewport');

  const projection = d3.geoNaturalEarth1()
    .center([22, 34])
    .scale(w * 0.28)
    .translate([w / 2, h / 2]);

  const path = d3.geoPath().projection(projection);

  const grat = viewport.append('path')
    .datum(d3.geoGraticule10())
    .attr('d', path)
    .attr('fill', 'none')
    .attr('stroke', '#C2CEDB')
    .attr('stroke-width', 0.6);

  const topo = await loadWorldAtlas();
  let countryPaths = null;
  if (topo && window.topojson) {
    const countries = topojson.feature(topo, topo.objects.countries);
    countryPaths = viewport.append('g')
      .selectAll('path')
      .data(countries.features)
      .enter()
      .append('path')
      .attr('d', path)
      .attr('fill', '#FAF7F0')
      .attr('stroke', '#B8C4D0')
      .attr('stroke-width', 0.7);
  }

  const visibleArcs = mapEraFilter === 'all' ? arcs : arcs.filter(a => a.era === mapEraFilter);

  const arcPaths = [];
  visibleArcs.forEach(arc => {
    const fromP = places.find(p => p.id === arc.from);
    const toP = places.find(p => p.id === arc.to);
    if (!fromP || !toP) return;
    const color = getBranchTheme(arc.branch).color;
    arcPaths.push(
      viewport.append('path')
        .datum({ type: 'LineString', coordinates: [fromP.coords, toP.coords] })
        .attr('d', path)
        .attr('fill', 'none')
        .attr('stroke', color)
        .attr('stroke-width', 1.8)
        .attr('class', 'route-arc')
        .attr('opacity', 0.8)
    );
  });

  const markerGroups = [];
  places.forEach(p => {
    const pt = projection(p.coords);
    if (!pt) return;
    const color = getBranchTheme(p.branch).color;
    const active = p.id === selectedPlaceId;
    const faded = mapEraFilter !== 'all' && p.era !== mapEraFilter && p.id !== 'haifa';

    const g = viewport.append('g')
      .attr('transform', `translate(${pt[0]}, ${pt[1]})`)
      .style('cursor', 'pointer')
      .attr('opacity', faded ? 0.35 : 1)
      .on('click', event => {
        event.stopPropagation();
        selectedPlaceId = p.id;
        renderPlaceDetail(p.id);
        renderPlacesList();
        renderMap();
      });

    const halo = active ? g.append('circle').attr('r', 12).attr('fill', color).attr('opacity', 0.25) : null;
    const dot = g.append('circle')
      .attr('r', active ? 7 : 5.5)
      .attr('fill', color)
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2);

    const labelText = p.name.split(',')[0];
    const label = g.append('text')
      .attr('y', -11)
      .attr('text-anchor', 'middle')
      .attr('font-size', active ? 11 : 9.5)
      .attr('font-weight', active ? '700' : '600')
      .attr('fill', '#142033')
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 3)
      .attr('paint-order', 'stroke')
      .text(labelText);

    markerGroups.push({ p, halo, dot, label, active });
  });

  function applyZoomScaling(t) {
    const k = t.k || 1;
    viewport.attr('transform', t);
    grat.attr('stroke-width', 0.6 / k);
    if (countryPaths) countryPaths.attr('stroke-width', 0.7 / k);
    arcPaths.forEach(ap => ap.attr('stroke-width', Math.max(0.15, 1.8 / k)));
    const isIsraelClose = k >= 5;
    markerGroups.forEach(({ p, halo, dot, label, active }) => {
      const baseR = active ? 7.5 : 5.5;
      dot.attr('r', baseR / k).attr('stroke-width', 1.8 / k);
      if (halo) halo.attr('r', 13 / k);
      const fontSize = (active ? 11.5 : 10) / k;
      label
        .attr('font-size', fontSize)
        .attr('stroke-width', 3 / k)
        .attr('y', (p.id === 'hodhasharon' ? 14 : (p.id === 'beit-lid' ? -13 : -10)) / k)
        .attr('opacity', (!isIsraelClose && p.isIsraelCluster && p.id !== 'haifa' && !active) ? 0 : 1);
    });
    status.textContent = `${topo ? 'Scroll/drag to zoom' : 'Offline graticule'} · ${Math.round(k * 100)}%${isIsraelClose ? ' · Israel detail' : ''}`;
  }

  mapZoomBehavior = d3.zoom()
    .scaleExtent([1, 42])
    .on('zoom', event => {
      currentMapTransform = event.transform;
      applyZoomScaling(event.transform);
    });

  svg.call(mapZoomBehavior);
  svg.call(mapZoomBehavior.transform, currentMapTransform);
  applyZoomScaling(currentMapTransform);

  const zoomToIsrael = () => {
    const pt = projection([34.92, 32.02]);
    if (!pt) return;
    const k = 22;
    const tx = w / 2 - pt[0] * k;
    const ty = h / 2 - pt[1] * k;
    svg.transition().duration(600).call(
      mapZoomBehavior.transform,
      d3.zoomIdentity.translate(tx, ty).scale(k)
    );
  };
  const btnIsr = document.getElementById('mapZoomIsraelBtn');
  const btnIn = document.getElementById('mapZoomInBtn');
  const btnOut = document.getElementById('mapZoomOutBtn');
  const btnReset = document.getElementById('mapZoomResetBtn');
  if (btnIsr) btnIsr.onclick = zoomToIsrael;
  if (btnIn) btnIn.onclick = () => svg.transition().duration(250).call(mapZoomBehavior.scaleBy, 1.8);
  if (btnOut) btnOut.onclick = () => svg.transition().duration(250).call(mapZoomBehavior.scaleBy, 0.55);
  if (btnReset) btnReset.onclick = () => svg.transition().duration(450).call(mapZoomBehavior.transform, d3.zoomIdentity);
}

function renderPlaceDetail(id) {
  const places = (DB && DB.places) || [];
  const p = places.find(x => x.id === id) || places[0];
  if (!p) return;
  const badge = getBranchTheme(p.branch).badge;

  document.getElementById('placeDetailPanel').innerHTML = `
    <div class="space-y-4">
      <div>
        <span class="inline-block text-[10px] uppercase tracking-[0.12em] font-semibold px-2.5 py-0.5 rounded-full ${badge} mb-2">${esc(p.years || '')} · ${esc(p.role || '')}</span>
        <h3 class="font-serif-archival text-2xl font-semibold text-[#231F1B]">${esc(p.name)}</h3>
        <p class="text-[11px] font-mono text-[#665E54] mt-1">${esc(p.latLabel || '')}</p>
      </div>
      <p class="text-sm text-[#4A433B] leading-relaxed">${esc(p.summary || '')}</p>
      <div class="p-3 rounded-xl bg-[#FAF6EE] border border-[#E6DCCA] text-xs space-y-1">
        <span class="block text-[10px] uppercase tracking-wider text-[#665E54]">Indexed Volume</span>
        <span class="font-semibold text-[#231F1B]">${esc(p.recordsCount || '—')}</span>
      </div>
      <div>
        <span class="block text-[10px] uppercase tracking-wider text-[#665E54] mb-1.5">Connected Lines</span>
        <ul class="space-y-1 text-xs text-[#231F1B]">
          ${(p.people || []).map(x => `<li class="px-2.5 py-1.5 rounded-lg bg-[#FAF6EE] border border-[#E6DCCA]">${esc(x)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `;
}

function renderPlacesList() {
  const places = (DB && DB.places) || [];
  document.getElementById('placesList').innerHTML = places.map(p => {
    const active = p.id === selectedPlaceId;
    return `
      <button data-place-id="${esc(p.id)}" type="button"
        class="place-chip text-left p-2.5 rounded-xl border transition cursor-pointer ${active ? 'bg-[#231F1B] text-[#FCF9F3] border-[#231F1B]' : 'bg-[#FCF9F3] text-[#231F1B] border-[#D9CEBA] hover:bg-[#FAF6EE]'}">
        <span class="block font-serif-archival text-xs font-semibold truncate">${esc(p.name)}</span>
        <span class="block text-[10px] ${active ? 'text-[#C9BFA9]' : 'text-[#665E54]'}">${esc(p.years || '')}</span>
      </button>`;
  }).join('');

  document.querySelectorAll('.place-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedPlaceId = btn.dataset.placeId;
      renderPlaceDetail(selectedPlaceId);
      renderPlacesList();
      renderMap();
    });
  });
}

// =============================================================================
// VIEW 5: SUMMARY (DRIVEN BY DB.summary)
// =============================================================================
function renderRichText(text, branch = 'tsedaka') {
  const supColor = branch === 'ambar' ? '#5E7F6E' : '#B87D4B';
  let html = esc(text || '');
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a class="underline hover:text-[#231F1B]" href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(/\[(\d+)\]/g, `<sup class="font-sans text-xs" style="color:${supColor}">[$1]</sup>`);
  return html;
}

function renderSummary() {
  const sum = DB && DB.summary;
  const navEl = document.getElementById('summaryNav');
  const articleEl = document.getElementById('summaryArticle');
  if (!sum || !navEl || !articleEl) return;

  const navItems = (sum.sections || []).map(sec => {
    const hover = sec.branch === 'ambar' ? 'hover:text-[#5E7F6E]' : 'hover:text-[#B87D4B]';
    return `<a href="#${esc(sec.id)}" class="text-[#231F1B] ${hover} transition">${esc(sec.navLabel || sec.heading)}</a>`;
  });
  navItems.push('<a href="#sum-questions" class="text-[#231F1B] hover:text-[#53748C] transition">IV. Next Research Questions</a>');
  navItems.push('<a href="#sum-notes" class="text-[#231F1B] hover:text-[#665E54] transition">V. Sources &amp; Notes</a>');
  navEl.innerHTML = navItems.join('');

  const sectionsHtml = (sum.sections || []).map(sec => {
    const headingColor = sec.branch === 'tsedaka' ? 'text-[#8A562C]' : sec.branch === 'ambar' ? 'text-[#3C5B4B]' : '';
    const paras = (sec.paragraphs || []).map(p => `<p>${renderRichText(p, sec.branch)}</p>`).join('');
    const callout = sec.callout
      ? `<p class="font-sans text-xs text-[#665E54] bg-[#FAF6EE] border border-[#E6DCCA] rounded-lg p-3"><strong>${esc(sec.callout.label)}:</strong> ${renderRichText(sec.callout.text, sec.branch)}</p>`
      : '';
    return `
      <section id="${esc(sec.id)}" class="space-y-3">
        <h3 class="text-xl font-semibold ${headingColor}">${esc(sec.heading)}</h3>
        ${paras}
        ${callout}
      </section>`;
  }).join('');

  const questionsHtml = (sum.researchQuestions || []).length ? `
    <section id="sum-questions" class="space-y-3 font-sans">
      <h3 class="font-serif-archival text-xl font-semibold text-[#231F1B]">${esc(sum.researchQuestionsHeading || 'Next Research Questions')}</h3>
      <ol class="list-decimal list-inside space-y-2 text-sm text-[#231F1B] bg-[#FAF6EE] border border-[#E6DCCA] rounded-xl p-4">
        ${sum.researchQuestions.map(q => `<li><strong>${esc(q.label)}:</strong> ${renderRichText(q.text)}</li>`).join('')}
      </ol>
    </section>` : '';

  const footnotesHtml = (sum.footnotes || []).length ? `
    <section id="sum-notes" class="space-y-2 font-sans text-xs text-[#665E54] border-t border-[#E6DCCA] pt-5">
      <h3 class="font-serif-archival text-base font-semibold text-[#231F1B] mb-2">${esc(sum.footnotesHeading || 'Footnotes & Primary Indexes')}</h3>
      ${sum.footnotes.map(f => `<p>[${esc(f.num)}] ${renderRichText(f.text)}</p>`).join('')}
    </section>` : '';

  articleEl.innerHTML = `
    <div class="border-b border-[#E6DCCA] pb-5">
      <p class="font-sans text-[11px] uppercase tracking-[0.16em] text-[#665E54] font-semibold mb-2">${esc(sum.eyebrow || '')}</p>
      <h2 class="text-3xl sm:text-4xl font-semibold leading-tight">${esc(sum.title || '')}</h2>
      <p class="font-sans text-sm text-[#665E54] mt-2">${esc(sum.subtitle || '')}</p>
    </div>
    ${sectionsHtml}
    ${questionsHtml}
    ${footnotesHtml}
  `;
}

// =============================================================================
// SEARCH MODAL (⌘K) — SEARCHES ALL PEOPLE, PLACES, TIMELINE & ARCHIVES
// =============================================================================
const searchModal = document.getElementById('searchModal');
const searchInput = document.getElementById('searchInput');

function openSearch() {
  searchModal.classList.remove('hidden');
  searchModal.classList.add('flex');
  searchInput.value = '';
  renderSearchResults('');
  setTimeout(() => searchInput.focus(), 40);
}

function closeSearch() {
  searchModal.classList.add('hidden');
  searchModal.classList.remove('flex');
}

function renderSearchResults(q) {
  if (!DB) return;
  const needle = q.trim().toLowerCase();
  const hits = [];

  Object.values(DB.people || {}).forEach(p => {
    const hay = `${p.name} ${p.surname || ''} ${p.birthplace || ''} ${p.residence || ''} ${p.relation || ''} ${p.notes || ''}`.toLowerCase();
    if (!needle || hay.includes(needle)) {
      hits.push({
        type: 'Person',
        title: p.name,
        sub: [p.relation, p.birthplace || p.residence].filter(Boolean).join(' · '),
        action: () => openPersonDrawer(p.id)
      });
    }
  });

  (DB.places || []).forEach(p => {
    if (!needle || p.name.toLowerCase().includes(needle) || (p.summary || '').toLowerCase().includes(needle)) {
      hits.push({
        type: 'Place',
        title: p.name,
        sub: p.role || p.years || '',
        action: () => { selectedPlaceId = p.id; switchView('places'); }
      });
    }
  });

  (DB.artifacts || []).forEach((a, idx) => {
    if (!needle || a.title.toLowerCase().includes(needle) || (a.summary || '').toLowerCase().includes(needle)) {
      hits.push({
        type: 'Archive',
        title: a.title,
        sub: `${a.era} · ${a.records || ''}`,
        action: () => { artifactBranch = 'all'; switchView('artifacts'); openArtifactModal(idx); }
      });
    }
  });

  (DB.timeline || []).forEach(ev => {
    if (needle && (`${ev.year} ${ev.title} ${ev.place || ''} ${ev.description || ''}`.toLowerCase().includes(needle))) {
      hits.push({
        type: 'Timeline',
        title: `${ev.year} — ${ev.title}`,
        sub: ev.place || '',
        action: () => switchView('timeline')
      });
    }
  });

  const el = document.getElementById('searchResults');
  if (!hits.length) {
    el.innerHTML = '<p class="text-xs text-[#665E54] text-center py-6">No matching people, places, timeline events, or archives.</p>';
    return;
  }
  el.innerHTML = hits.slice(0, 14).map((h, i) => `
    <button data-hit="${i}" type="button" class="search-hit w-full text-left px-3 py-2 rounded-xl hover:bg-[#ECE4D4] flex items-center justify-between gap-3 cursor-pointer">
      <div class="min-w-0">
        <span class="block text-sm font-medium text-[#231F1B] truncate">${esc(h.title)}</span>
        <span class="block text-[11px] text-[#665E54] truncate">${esc(h.sub)}</span>
      </div>
      <span class="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#ECE4D4] text-[#665E54] shrink-0">${esc(h.type)}</span>
    </button>`).join('');

  document.querySelectorAll('.search-hit').forEach(btn => {
    btn.addEventListener('click', () => {
      const hit = hits[parseInt(btn.dataset.hit, 10)];
      closeSearch();
      hit.action();
    });
  });
}

// =============================================================================
// STANDARDIZED DATA EXPORT (JSON v2.0, GEDCOM 5.5.1, CSV)
// =============================================================================
function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseStandardName(fullName, fallbackSurname) {
  const clean = String(fullName || '').replace(/\s+/g, ' ').trim();
  const nickMatch = clean.match(/^(.+?)\s*\(([^)]+)\)\s*(.*)$/);
  if (nickMatch) {
    const givenName = nickMatch[1].trim();
    const alternateName = nickMatch[2].trim();
    const surname = nickMatch[3].trim() || fallbackSurname || '';
    return { givenName, alternateName, surname };
  }
  const parts = clean.split(' ');
  if (parts.length > 1) {
    return { givenName: parts.slice(0, -1).join(' '), alternateName: '', surname: parts[parts.length - 1] };
  }
  return { givenName: clean, alternateName: '', surname: fallbackSurname || '' };
}

function buildStandardizedArchive() {
  const peopleList = Object.values(DB.people || {});
  const individuals = peopleList.map(p => {
    const nm = parseStandardName(p.name, p.surname || '');
    const docs = getResolvedDocs(p);
    return {
      id: p.id,
      fullName: p.name,
      givenName: nm.givenName,
      alternateName: nm.alternateName,
      surname: nm.surname,
      relation: p.relation || '',
      branch: p.branch || 'modern',
      status: p.status || 'PROVEN',
      dataOrigin: getDataOrigin(p, docs),
      dates: p.dates || '',
      birthPlace: p.birthplace || '',
      residence: p.residence || '',
      story: p.story || '',
      notes: p.notes || '',
      sources: Array.isArray(p.sources) ? p.sources : [],
      documents: docs.map(d => ({
        title: d.title,
        type: d.type || '',
        status: d.status || '',
        url: d.url || '',
        note: d.note || ''
      })),
      fatherId: p.fatherId || null,
      motherId: p.motherId || null,
      spouseIds: getSpouses(p.id).map(sp => sp.id)
    };
  });

  const families = [];
  const pairToFam = {};
  let famCounter = 1;

  function ensureFamily(p1, p2) {
    const key = [p1 || '', p2 || ''].sort().join('|');
    if (pairToFam[key]) return pairToFam[key];
    const fam = {
      id: `F${famCounter++}`,
      husbandId: p1 || null,
      wifeId: p2 || null,
      childrenIds: []
    };
    pairToFam[key] = fam;
    families.push(fam);
    return fam;
  }

  individuals.forEach(ind => {
    if (ind.fatherId || ind.motherId) {
      const fam = ensureFamily(ind.fatherId, ind.motherId);
      if (!fam.childrenIds.includes(ind.id)) fam.childrenIds.push(ind.id);
    }
    (ind.spouseIds || []).forEach(spId => {
      ensureFamily(ind.id, spId);
    });
  });

  return {
    schema: 'our-family-archive/2.0',
    title: (DB.meta && DB.meta.title) || 'Our Family Archive',
    exportedAt: new Date().toISOString(),
    counts: {
      individuals: individuals.length,
      families: families.length,
      events: (DB.timeline || []).length,
      places: (DB.places || []).length,
      artifacts: (DB.artifacts || []).length
    },
    individuals,
    families,
    events: DB.timeline || [],
    places: DB.places || [],
    artifacts: DB.artifacts || []
  };
}

function gedcomWrapNote(tag, text) {
  const clean = String(text || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const lines = [];
  const maxLen = 200;
  lines.push(`1 ${tag} ${clean.slice(0, maxLen)}`);
  for (let i = maxLen; i < clean.length; i += maxLen) {
    lines.push(`2 CONC ${clean.slice(i, i + maxLen)}`);
  }
  return lines;
}

function buildGedcom551(data) {
  const indiPtr = {};
  data.individuals.forEach((ind, idx) => { indiPtr[ind.id] = `@I${idx + 1}@`; });

  const famsByIndi = {};
  const famcByIndi = {};
  data.families.forEach(f => {
    if (f.husbandId) (famsByIndi[f.husbandId] ||= []).push(`@${f.id}@`);
    if (f.wifeId) (famsByIndi[f.wifeId] ||= []).push(`@${f.id}@`);
    f.childrenIds.forEach(cid => { if (!famcByIndi[cid]) famcByIndi[cid] = `@${f.id}@`; });
  });

  const out = [
    '0 HEAD',
    '1 SOUR OUR_FAMILY_ARCHIVE',
    '2 NAME Our Family Archive',
    '2 VERS 2.0',
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
    `1 DATE ${new Date().toUTCString().split(' ').slice(1, 4).join(' ').toUpperCase()}`,
    '1 FILE our_family_archive.ged'
  ];

  data.individuals.forEach(ind => {
    const ptr = indiPtr[ind.id];
    out.push(`0 ${ptr} INDI`);
    const given = (ind.givenName || ind.fullName || '').trim();
    const sur = (ind.surname || '').trim();
    out.push(`1 NAME ${given}${sur ? ` /${sur}/` : ''}`.trim());
    if (ind.alternateName) out.push(`2 NICK ${ind.alternateName}`);
    if (ind.dates || ind.birthPlace) {
      out.push('1 BIRT');
      if (ind.dates) out.push(`2 DATE ${ind.dates}`);
      if (ind.birthPlace) out.push(`2 PLAC ${ind.birthPlace}`);
    }
    if (ind.residence) {
      out.push('1 RESI');
      out.push(`2 PLAC ${ind.residence}`);
    }
    const noteParts = [
      ind.dataOrigin ? `Data Origin: ${ind.dataOrigin}` : '',
      ind.relation ? `Relation: ${ind.relation}` : '',
      ind.story || '',
      ind.notes ? `Notes: ${ind.notes}` : ''
    ].filter(Boolean);
    out.push(...gedcomWrapNote('NOTE', noteParts.join(' | ')));
    if (famcByIndi[ind.id]) out.push(`1 FAMC ${famcByIndi[ind.id]}`);
    (famsByIndi[ind.id] || []).forEach(fp => out.push(`1 FAMS ${fp}`));
  });

  data.families.forEach(f => {
    out.push(`0 @${f.id}@ FAM`);
    if (f.husbandId && indiPtr[f.husbandId]) out.push(`1 HUSB ${indiPtr[f.husbandId]}`);
    if (f.wifeId && indiPtr[f.wifeId]) out.push(`1 WIFE ${indiPtr[f.wifeId]}`);
    f.childrenIds.forEach(cid => { if (indiPtr[cid]) out.push(`1 CHIL ${indiPtr[cid]}`); });
  });

  out.push('0 TRLR');
  return out.join('\r\n') + '\r\n';
}

function buildPeopleCsv(data) {
  const headers = ['id', 'full_name', 'surname', 'relation', 'branch', 'status', 'data_origin', 'dates', 'birthplace', 'residence', 'father_id', 'mother_id', 'sources_count', 'notes'];
  const escCsv = v => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const rows = [headers.join(',')];
  data.individuals.forEach(ind => {
    rows.push([
      ind.id, ind.fullName, ind.surname, ind.relation, ind.branch,
      ind.status, ind.dataOrigin || 'User-Provided', ind.dates, ind.birthPlace, ind.residence,
      ind.fatherId || '', ind.motherId || '',
      (ind.sources || []).length + (ind.documents || []).length,
      ind.notes || ''
    ].map(escCsv).join(','));
  });
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

// =============================================================================
// EVENT WIRING & BOOTSTRAP
// =============================================================================
function bindUiEvents() {
  document.querySelectorAll('.nav-pill').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.querySelectorAll('.mode-pill').forEach(btn => {
    btn.addEventListener('click', () => setTreeMode(btn.dataset.mode));
  });

  const fanFocusSelect = document.getElementById('fanFocusSelect');
  if (fanFocusSelect) {
    fanFocusSelect.addEventListener('change', e => switchFanFocus(e.target.value));
  }

  document.getElementById('ffZoomOutBtn').addEventListener('click', () => zoomFfAt(ffZoom - 0.12));
  document.getElementById('ffZoomInBtn').addEventListener('click', () => zoomFfAt(ffZoom + 0.12));
  document.getElementById('ffZoomFitBtn').addEventListener('click', fitFfZoom);
  document.getElementById('ffZoomResetBtn').addEventListener('click', resetFf100);

  // Full Family Canvas: Left-click drag to pan (anywhere, even starting on a card) + wheel pan/zoom
  const ffContainer = document.getElementById('fullFamilyContainer');
  ffContainer.addEventListener('dragstart', e => e.preventDefault());
  ffContainer.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('#ffZoomOutBtn, #ffZoomInBtn, #ffZoomFitBtn, #ffZoomResetBtn')) return;
    ffIsDragging = true;
    ffDragMoved = false;
    ffDragOriginX = e.clientX;
    ffDragOriginY = e.clientY;
    ffStartPanX = ffPanX;
    ffStartPanY = ffPanY;
  });
  window.addEventListener('pointermove', e => {
    if (!ffIsDragging) return;
    const dx = e.clientX - ffDragOriginX;
    const dy = e.clientY - ffDragOriginY;
    if (!ffDragMoved && Math.hypot(dx, dy) > 5) {
      ffDragMoved = true;
      ffAutoFitted = false;
    }
    if (ffDragMoved) {
      ffPanX = ffStartPanX + dx;
      ffPanY = ffStartPanY + dy;
      applyFfTransform();
    }
  });
  const endFfDrag = () => {
    if (!ffIsDragging) return;
    ffIsDragging = false;
    if (ffDragMoved) {
      setTimeout(() => { ffDragMoved = false; }, 0);
    }
  };
  window.addEventListener('pointerup', endFfDrag);
  window.addEventListener('pointercancel', endFfDrag);
  window.addEventListener('blur', endFfDrag);
  ffContainer.addEventListener('wheel', e => {
    e.preventDefault();
    const rect = ffContainer.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      zoomFfAt(ffZoom * factor, e.clientX - rect.left, e.clientY - rect.top);
    } else {
      ffPanX -= e.deltaX;
      ffPanY -= e.deltaY;
      ffAutoFitted = false;
      applyFfTransform();
    }
  }, { passive: false });

  document.getElementById('genSelect').addEventListener('change', e => {
    maxGen = parseInt(e.target.value, 10);
    renderFanChart();
  });
  document.getElementById('toggleOpenSlots').addEventListener('change', e => {
    showOpenSlots = e.target.checked;
    renderFanChart();
  });
  document.getElementById('zoomInBtn').addEventListener('click', () => {
    fanZoom = Math.min(2.6, +(fanZoom * 1.2).toFixed(2));
    renderFanChart();
  });
  document.getElementById('zoomOutBtn').addEventListener('click', () => {
    fanZoom = Math.max(0.65, +(fanZoom / 1.2).toFixed(2));
    renderFanChart();
  });
  document.getElementById('zoomResetBtn').addEventListener('click', () => {
    fanZoom = 1; fanPanX = 0; fanPanY = 0;
    renderFanChart();
  });

  const fanContainer = document.getElementById('fanContainer');
  fanContainer.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    isDragging = true;
    fanDragMoved = false;
    fanOriginX = e.clientX;
    fanOriginY = e.clientY;
    dragStartX = e.clientX - fanPanX;
    dragStartY = e.clientY - fanPanY;
  });
  window.addEventListener('pointermove', e => {
    if (!isDragging) return;
    if (!fanDragMoved && Math.hypot(e.clientX - fanOriginX, e.clientY - fanOriginY) > 5) {
      fanDragMoved = true;
    }
    if (fanDragMoved) {
      fanPanX = e.clientX - dragStartX;
      fanPanY = e.clientY - dragStartY;
      renderFanChart();
    }
  });
  window.addEventListener('pointerup', () => {
    if (!isDragging) return;
    isDragging = false;
    if (fanDragMoved) {
      setTimeout(() => { fanDragMoved = false; }, 0);
    }
  });
  fanContainer.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      fanZoom = Math.max(0.65, Math.min(2.6, +(fanZoom * factor).toFixed(2)));
    } else {
      fanPanX -= e.deltaX;
      fanPanY -= e.deltaY;
    }
    renderFanChart();
  }, { passive: false });

  document.getElementById('personOverlay').addEventListener('click', closePersonDrawer);

  document.getElementById('artCloseBtn').addEventListener('click', () => {
    document.getElementById('artifactModal').classList.add('hidden');
    document.getElementById('artifactModal').classList.remove('flex');
  });
  document.getElementById('artPrevBtn').addEventListener('click', () => openArtifactModal(currentArtifactIdx - 1));
  document.getElementById('artNextBtn').addEventListener('click', () => openArtifactModal(currentArtifactIdx + 1));

  document.querySelectorAll('.artifact-filter').forEach(btn => {
    btn.addEventListener('click', () => {
      artifactBranch = btn.dataset.branch;
      document.querySelectorAll('.artifact-filter').forEach(b => {
        b.classList.toggle('tab-active', b === btn);
        b.classList.toggle('text-[#665E54]', b !== btn);
      });
      renderArtifacts();
    });
  });
  document.getElementById('artifactGridBtn').addEventListener('click', () => {
    artifactLayout = 'grid';
    document.getElementById('artifactGridBtn').classList.add('tab-active');
    document.getElementById('artifactListBtn').classList.remove('tab-active');
    renderArtifacts();
  });
  document.getElementById('artifactListBtn').addEventListener('click', () => {
    artifactLayout = 'list';
    document.getElementById('artifactListBtn').classList.add('tab-active');
    document.getElementById('artifactGridBtn').classList.remove('tab-active');
    renderArtifacts();
  });

  document.getElementById('tlAllBtn').addEventListener('click', () => {
    timelineFilter = 'all';
    document.getElementById('tlAllBtn').classList.add('tab-active');
    document.getElementById('tlFamilyBtn').classList.remove('tab-active');
    document.getElementById('tlAllBtn').classList.remove('text-[#665E54]');
    document.getElementById('tlFamilyBtn').classList.add('text-[#665E54]');
    renderTimeline();
  });
  document.getElementById('tlFamilyBtn').addEventListener('click', () => {
    timelineFilter = 'family';
    document.getElementById('tlFamilyBtn').classList.add('tab-active');
    document.getElementById('tlAllBtn').classList.remove('tab-active');
    document.getElementById('tlFamilyBtn').classList.remove('text-[#665E54]');
    document.getElementById('tlAllBtn').classList.add('text-[#665E54]');
    renderTimeline();
  });

  document.querySelectorAll('.era-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      mapEraFilter = btn.dataset.era;
      document.querySelectorAll('.era-btn').forEach(b => {
        b.classList.toggle('tab-active', b === btn);
        b.classList.toggle('text-[#665E54]', b !== btn);
      });
      renderMap();
    });
  });

  document.getElementById('openSearchBtn').addEventListener('click', openSearch);
  document.getElementById('closeSearchBtn').addEventListener('click', closeSearch);
  searchInput.addEventListener('input', e => renderSearchResults(e.target.value));
  searchModal.addEventListener('click', e => { if (e.target === searchModal) closeSearch(); });
  window.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openSearch();
    } else if (e.key === 'Escape') {
      closeSearch();
      closePersonDrawer();
      document.getElementById('artifactModal').classList.add('hidden');
      document.getElementById('artifactModal').classList.remove('flex');
    }
  });

  document.getElementById('exportGedcomBtn').addEventListener('click', () => {
    const data = buildStandardizedArchive();
    downloadTextFile('our_family_archive.ged', buildGedcom551(data), 'text/plain;charset=utf-8');
    showToast(`Exported GEDCOM 5.5.1 (${data.counts.individuals} people, ${data.counts.families} families)`);
  });
  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    const data = buildStandardizedArchive();
    downloadTextFile('our_family_archive_standardized.json', JSON.stringify(data, null, 2), 'application/json;charset=utf-8');
    showToast(`Exported Standard JSON (${data.counts.individuals} people, ${data.counts.families} families)`);
  });
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const data = buildStandardizedArchive();
    downloadTextFile('our_family_archive_people.csv', buildPeopleCsv(data), 'text/csv;charset=utf-8');
    showToast(`Exported People CSV (${data.counts.individuals} rows)`);
  });

  window.addEventListener('resize', () => {
    if (currentView === 'tree' && treeMode === 'full' && ffAutoFitted) fitFfZoom();
    if (currentView === 'tree' && treeMode === 'fan') renderFanChart();
    if (currentView === 'places') renderMap();
  });

  document.getElementById('dbFileInput').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      initWithDb(JSON.parse(text));
    } catch (err) {
      document.getElementById('dbLoadErrorText').textContent = `Invalid JSON file: ${err.message}`;
    }
  });
}

function initWithDb(data) {
  DB = data;
  document.getElementById('dbLoadFallback').classList.add('hidden');
  document.getElementById('appMain').classList.remove('hidden');

  renderChromeFromDb();
  populateFanFocusSelect();
  setTreeMode('full');
  requestAnimationFrame(fitFfZoom);
  if (window.lucide) lucide.createIcons();
}

async function loadDatabase() {
  try {
    const res = await fetch(DB_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    initWithDb(data);
  } catch (err) {
    document.getElementById('appMain').classList.add('hidden');
    document.getElementById('dbLoadFallback').classList.remove('hidden');
    document.getElementById('dbLoadErrorText').textContent = err.message || '';
    if (window.lucide) lucide.createIcons();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  bindUiEvents();
  loadDatabase();
});
