/* ============================================================================
 * 펫코도니아 크루 업무 그룹웨어 · 프론트엔드 (SPA)
 * - 해시 라우터 26개 화면 + 인수인계
 * - 백엔드: Apps Script 웹앱 (/exec), 이름+PIN 로그인
 * ==========================================================================*/
'use strict';

var state = { token: '', user: null, date: todayStr(), me: null };

/* ------------------------------ utils ------------------------------ */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function pad2(n) { return (n < 10 ? '0' : '') + n; }
function todayStr() {
  var d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function nowHM() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
function addDays(s, n) {
  var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function weekdayKo(s) {
  if (!s) return '';
  var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
  return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
}
function monthOf(s) { return String(s || '').substring(0, 7); }
function daysInMonth(m) { var p = m.split('-'); return new Date(+p[0], +p[1], 0).getDate(); }
function minutes(t) { if (!t) return 0; var p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
function hhmm(m) { m = Math.max(0, Math.round(m)); return pad2(Math.floor(m / 60)) + ':' + pad2(m % 60); }
function dateKo(s) { return s ? (+s.substring(5, 7)) + '월 ' + (+s.substring(8, 10)) + '일(' + weekdayKo(s) + ')' : ''; }
function nf(n) { return (n === null || n === undefined || n === '') ? '-' : n; }
function initial(name) { return (name || '?').substring(0, 1); }
function money(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

function toast(msg, ms) {
  var t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(t._tm);
  t._tm = setTimeout(function () { t.hidden = true; }, ms || 2400);
}
function modal(html) {
  var root = $('#modalRoot');
  root.innerHTML = '<div class="modal-bg" data-close="1"><div class="modal">' + html + '</div></div>';
  root.querySelector('.modal-bg').addEventListener('click', function (e) {
    if (e.target.getAttribute('data-close')) closeModal();
  });
  return root.querySelector('.modal');
}
function closeModal() { $('#modalRoot').innerHTML = ''; }

/* ------------------------------ api ------------------------------ */
function apiUrl() {
  var q = new URLSearchParams(location.search).get('api');
  if (q) { localStorage.setItem('petko_api', q); }
  return (window.PETKO_API || localStorage.getItem('petko_api') || '').trim();
}
function setApiUrl(u) { localStorage.setItem('petko_api', (u || '').trim()); }

function ApiError(code, message) { this.code = code; this.message = message; }

function api(action, params) {
  var url = apiUrl();
  if (!url) return Promise.reject(new ApiError('no_api', '웹앱 주소가 설정되지 않았습니다.'));
  var body = Object.assign({ action: action, token: state.token }, params || {});
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body),
    redirect: 'follow'
  }).then(function (r) { return r.json(); }).then(function (j) {
    if (!j.ok) {
      var PUBLIC = ['guardian', 'salon_consent', 'salon_consent_save'];
      if (['expired', 'bad_token', 'no_token'].indexOf(j.code) >= 0 && PUBLIC.indexOf(action) < 0) { signOut(true); }
      throw new ApiError(j.code, j.error || '오류가 발생했습니다.');
    }
    state.token = state.token || '';
    /* v1.5.1 — 쓰기 액션이면 화면 캐시를 전부 버려서 다음 그리기가 새 값을 바로 보여준다. */
    if (WRITE_ACTIONS[action]) cacheBust('');
    return j.data;
  });
}

function guard(promise) {
  return promise.catch(function (e) {
    if (e instanceof ApiError) {
      if (e.code === 'no_api') { renderSetup(); return null; }
      toast(e.message);
    } else {
      toast('연결 실패: ' + e.message);
    }
    throw e;
  }).catch(function (e) { console.warn(e); return null; });
}

/* ------------------------------ v1.5.1 즉시 렌더 캐시 (Stale-While-Revalidate) ------------------------------
 * 탭을 누르면 localStorage/메모리에 있는 지난 데이터를 "즉시(0ms)" 그리고,
 * 백그라운드에서 최신을 받아 값이 바뀌었을 때만 다시 그린다. 스피너로 화면을 막지 않는다. */
var MEM = {};
var CACHE_VER = 'v151_1';
var CACHE_MAX_AGE = 1000 * 60 * 60 * 6;   // 6시간 지난 값은 그리지 않는다

/** 쓰기(저장·결제·상태변경) 액션 — 성공하면 화면 캐시를 비운다. */
var WRITE_ACTIONS = {
  cart_add: 1, cart_update: 1, cart_pay: 1, cart_cancel: 1, service_use: 1, service_today: 1,
  pickdrop_assign: 1, pickdrop_complete: 1, pickdrop_note: 1, pickdrop_reopen: 1, pickdrop_geo_save: 1,
  pickdrop_service: 1, notice_read: 1,
  salon_book: 1, salon_status: 1, salon_record_save: 1, salon_consent_save: 1, salon_remind: 1,
  issue_save: 1, issue_review: 1, stock_move: 1, inventory_save: 1,
  master_save: 1, master_delete: 1, settings_save: 1, price_save: 1,
  body_save: 1, session_check: 1, media_save: 1, media_review: 1, media_upload: 1, media_approve: 1,
  media_feedback: 1, photogenic_set: 1, report_save: 1, report_approve: 1, report_send: 1,
  leave_new: 1, leave_confirm: 1, leave_assign: 1, leave_substitute_answer: 1,
  supply_save: 1, supply_review: 1, resign_save: 1, resign_review: 1, briefing_save: 1,
  dog_save: 1, owner_save: 1, staff_save: 1, shift_save: 1, board_role: 1, board_assign: 1,
  task_toggle: 1, form_save: 1, form_review: 1, close_confirm: 1, close_save: 1, attendance_mark: 1,
  assign_save: 1, training_save: 1, handover_save: 1, onboarding_save: 1, peer_save: 1, company_save: 1,
  narrative_save: 1, voc_save: 1, quote_save: 1, quote_pay: 1, eval_period_set: 1, eval_discipline: 1
};

function cacheUser() {
  return String((state.user && (state.user.staff_id || state.user.이름)) || 'anon');
}
function cacheKey(action, params) {
  return 'pk' + CACHE_VER + ':' + cacheUser() + ':' + action + ':' + JSON.stringify(params || {});
}
function cacheRead(key) {
  if (MEM[key]) return MEM[key];
  try {
    var raw = localStorage.getItem(key);
    if (!raw) return null;
    var o = JSON.parse(raw);
    if (!o || o.v === undefined || o.v === null) return null;
    if (o.t && (Date.now() - o.t) > CACHE_MAX_AGE) { localStorage.removeItem(key); return null; }
    MEM[key] = o;
    return o;
  } catch (e) { return null; }
}
function cacheWrite(key, v) {
  var o = { t: Date.now(), v: v };
  MEM[key] = o;
  try {
    localStorage.setItem(key, JSON.stringify(o));
  } catch (e) {
    /* 용량 초과 — 이전 캐시를 비우고 한 번 더 */
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('pk') === 0) localStorage.removeItem(k);
      });
      MEM = {};
      localStorage.setItem(key, JSON.stringify(o));
    } catch (e2) { }
  }
}
function sameJson(a, b) {
  try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
}

/* 같은 요청이 이미 진행 중이면 그 약속을 재사용한다(중복 호출 제거). */
var INFLIGHT = {};
function apiOnce(action, params) {
  var key = cacheKey(action, params);
  if (INFLIGHT[key]) return INFLIGHT[key];
  var p = api(action, params).then(function (d) { delete INFLIGHT[key]; return d; }, function (e) { delete INFLIGHT[key]; throw e; });
  INFLIGHT[key] = p;
  return p;
}
function cacheBust(prefix) {
  Object.keys(MEM).forEach(function (k) { if (!prefix || k.indexOf(prefix) >= 0) delete MEM[k]; });
  try {
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('pk') === 0 && (!prefix || k.indexOf(prefix) >= 0)) localStorage.removeItem(k);
    });
  } catch (e) { }
}

/** 액션 이름이 들어간 캐시를 모두 버린다(쓰기 직후 화면 갱신용). */
function cacheBustAction(action) { cacheBust(':' + action + ':'); }

/**
 * swr(action, params, apply, opts)
 *  - 캐시가 있으면 apply(데이터, {cached:true}) 를 동기(0ms)로 먼저 호출
 *  - 이어서 api() 로 최신을 받아 바뀐 경우에만 apply(데이터, {cached:false})
 */
function swr(action, params, apply, opts) {
  opts = opts || {};
  var key = cacheKey(action, params);
  var hit = opts.noStore ? null : cacheRead(key);
  var painted = false;
  if (hit) {
    try { apply(hit.v, { cached: true, age: Date.now() - (hit.t || 0) }); painted = true; }
    catch (e) { console.warn('cache paint', e); painted = false; }
  }
  var p = apiOnce(action, params).then(function (d) {
    if (!d) return d;
    if (!opts.noStore) cacheWrite(key, d);
    if (painted && sameJson(hit.v, d) && !opts.forcePaint) return d;
    try { apply(d, { cached: false, age: 0 }); } catch (e2) { console.error(e2); }
    return d;
  });
  p.catch(function (e) {
    if (e instanceof ApiError) {
      if (e.code === 'no_api') { renderSetup(); return; }
      toast(e.message);
    } else if (e) {
      toast('연결 실패: ' + (e.message || e));
    }
  });
  return p;
}

/** 로그인 직후 주요 탭을 조용히 데워 둔다 — 다음 탭 클릭이 0ms 가 되도록. */
function prefetchCore() {
  if (!state.token || !state.user) return;
  var exec = !!state.user.canExec;
  var list = exec
    ? [['exec_home', { date: state.date }], ['board', { date: state.date }], ['cart_get', { status: '미결제' }],
       ['pickdrop_map', { date: state.date }], ['inventory', {}], ['salon_board', { date: state.date }], ['dogs', { q: '' }], ['owners', { q: '' }]]
    : [['board', { date: state.date }], ['cart_get', { status: '미결제' }], ['dogs', { q: '' }]];
  var i = 0;
  var later = (typeof setTimeout === 'function') ? setTimeout : function (fn) { fn(); };
  function one(it) {
    var key = cacheKey(it[0], it[1]);
    var hit = cacheRead(key);
    if (hit && (Date.now() - (hit.t || 0)) < 45000) return;
    apiOnce(it[0], it[1]).then(function (d) {
      if (d) cacheWrite(key, d);
    }).catch(function () { });
  }
  function next() {
    if (i >= list.length) return;
    var a = list[i++];
    var b = list[i]; if (b) i++;
    one(a);
    if (b) { later(function () { one(b); }, 120); }
    later(next, 260);
  }
  later(next, 30);
}

/** 경영총괄 계정이면 경영총괄 홈, 아니면 크루 보드로 들어간다. */
function defaultRouteForUser(user) {
  if (user && (user.canExec === true || user.역할 === '경영총괄')) return '#/exec';
  return '#/board';
}

/* ------------------------------ auth ------------------------------ */
function signOut(silent) {
  state.token = ''; state.user = null; state.me = null;
  localStorage.removeItem('petko_token');
  try { cacheBust(''); } catch (e) { }
  location.hash = '#/login';
  if (!silent) toast('로그아웃되었습니다.');
}

function saveToken(t) { state.token = t; localStorage.setItem('petko_token', t); }

function boot() {
  if (new URLSearchParams(location.search).has('demo')) { hideBoot(); viewLogin(); return; }
  if (/^#\/(quote|guardian|consent|pay)\//.test(location.hash || '')) { hideBoot(); route(); return; }
  var saved = localStorage.getItem('petko_token');
  if (!apiUrl()) { renderSetup(); return; }
  if (!saved) { location.hash = '#/login'; route(); hideBoot(); return; }
  state.token = saved;
  api('me', {}).then(function (d) {
    state.user = d.user; state.me = d;
    hideBoot();
    if (!location.hash || location.hash === '#' || location.hash === '#/' || location.hash === '#/login') {
      location.hash = defaultRouteForUser(state.user);
    }
    route();
    prefetchCore();
  }).catch(function (e) {
    hideBoot();
    if (e.code === 'no_api') renderSetup();
    else { localStorage.removeItem('petko_token'); state.token = ''; location.hash = '#/login'; route(); }
  });
}
function hideBoot() { var b = $('#boot'); if (b) b.style.display = 'none'; }

function renderSetup() {
  hideBoot();
  $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
  var v = $('#view'); v.hidden = false;
  v.innerHTML = '<div class="card" style="max-width:460px;margin:60px auto">' +
    '<div class="card-t"><span class="dot"></span>웹앱 주소 설정</div>' +
    '<p class="muted" style="margin-top:0">Apps Script 웹앱 <b>/exec</b> 주소를 넣어 주세요. 이 기기에만 저장됩니다.</p>' +
    '<label class="f"><input id="apiIn" type="text" placeholder="https://script.google.com/macros/s/.../exec" value="' + esc(localStorage.getItem('petko_api') || '') + '"></label>' +
    '<button class="btn primary block" id="apiSave">주소 저장</button></div>';
  $('#apiSave').onclick = function () {
    var u = $('#apiIn').value.trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(u)) { toast('…/exec 주소를 정확히 넣어 주세요.'); return; }
    setApiUrl(u); location.href = location.pathname + location.search + '#/login'; location.reload();
  };
}

/* ------------------------------ shell ------------------------------ */
function showShell(on) {
  $('#hdr').hidden = !on; $('#tabs').hidden = !on;
  $('#side').hidden = !on;
  $('#view').hidden = false;
}

function paintShell(user) {
  if (!user) return;
  $('#hdrName').textContent = user.호칭 || user.이름;
  $('#hdrDate').textContent = dateKo(state.date);
  var eg = $('#sideExec');
  if (eg) eg.style.display = user.canExec ? '' : 'none';
  var t0 = $('#tabs a[data-nav="board"]');
  if (t0) {
    if (user.canExec) { t0.setAttribute('href', '#/exec'); t0.setAttribute('data-nav2', 'exec'); t0.querySelector('span:last-child').textContent = '경영'; }
    else { t0.setAttribute('href', '#/board'); t0.removeAttribute('data-nav2'); }
  }
  $$('#side a').forEach(function (a) {
    var lead = a.getAttribute('data-lead'), admin = a.getAttribute('data-admin'), photo = a.getAttribute('data-photo');
    var master = a.getAttribute('data-master'), exec = a.getAttribute('data-exec');
    a.style.display = (lead && !user.canLead) || (admin && !user.canAdmin) || (photo && !user.canPhoto) ||
      (master && !user.canMaster) || (exec && !user.canExec) ? 'none' : '';
  });
}

function setNav(key) {
  $$('[data-nav]').forEach(function (a) {
    a.classList.toggle('on', a.getAttribute('data-nav') === key || a.getAttribute('data-nav2') === key);
  });
}

/* ------------------------------ router ------------------------------ */
var routes = [
  [/^#?\/?login$/, viewLogin, 'login'],
  [/^#\/exec\/?$/, viewExec, 'exec'],
  [/^#\/ceo\/?$/, viewExec, 'exec'],
  [/^#\/salon\/stats\/?$/, viewSalonStats, 'salon'],
  [/^#\/salon\/?$/, viewSalon, 'salon'],
  [/^#\/cart\/?$/, viewCart, 'cart'],
  [/^#\/inventory\/?$/, viewInventory, 'inventory'],
  [/^#\/master(?:\?[^]*)?\/?$/, viewMaster, 'master'],
  [/^#\/guardian\/([^/]+)\/?$/, viewGuardianPublic, 'public'],
  [/^#\/consent\/([^/]+)\/?$/, viewConsentPublic, 'public'],
  [/^#\/pay\/([^/]+)\/?$/, viewPay, 'billing'],
  [/^#\/pickdrop\/?$/, viewPickdrop, 'pickdrop'],
  [/^#\/board\/assign\/?$/, viewBoardAssign, 'board'],
  [/^#\/board\/?$/, viewBoard, 'board'],
  [/^#\/today\/checkin\/?$/, viewCheckin, 'checkin'],
  [/^#\/dogs\/new(?:\?owner=([^&]+))?\/?$/, function (m) { viewDogForm('', m || ''); }, 'dogs'],
  [/^#\/dogs\/([^/]+)\/edit\/?$/, function (id) { viewDogForm(id); }, 'dogs'],
  [/^#\/dogs\/([^/]+)\/?$/, viewDog, 'dogs'],
  [/^#\/dogs\/?$/, viewDogs, 'dogs'],
  [/^#\/owners\/new\/?$/, function () { viewOwnerForm(''); }, 'dogs'],
  [/^#\/owners\/([^/]+)\/edit\/?$/, function (id) { viewOwnerForm(id); }, 'dogs'],
  [/^#\/owners\/([^/]+)\/?$/, viewOwner, 'dogs'],
  [/^#\/owners\/?$/, viewOwners, 'dogs'],
  [/^#\/org\/?$/, viewOrg, 'org'],
  [/^#\/eval\/analysis\/?$/, viewEvalAnalysis, 'eval'],
  [/^#\/eval\/?$/, viewEval, 'eval'],
  [/^#\/onboarding\/?$/, viewOnboarding, 'onboarding'],
  [/^#\/hrcase\/?$/, viewHrcase, 'hrcase'],
  [/^#\/resign\/?$/, viewResign, 'resign'],
  [/^#\/supplies\/?$/, viewSupplies, 'supplies'],
  [/^#\/staff\/([^/]+)\/?$/, viewStaffCard, 'org'],
  [/^#\/billing\/?$/, function (m) { viewBilling('quote'); }, 'billing'],
  [/^#\/billing\/price\/?$/, function () { viewBilling('price'); }, 'billing'],
  [/^#\/quote\/([^/]+)\/?$/, function (id) { viewQuote(id); }, 'public'],
  [/^#\/bodycheck\/([^/]+)\/?$/, viewBodyForm, 'bodycheck'],
  [/^#\/bodycheck\/?$/, viewBodyList, 'bodycheck'],
  [/^#\/report\/([^/]+)\/?$/, viewReport, 'form'],
  [/^#\/media\/review\/?$/, viewMediaReview, 'review'],
  [/^#\/media\/board\/?$/, viewMediaBoard, 'media'],
  [/^#\/photogenic\/?$/, viewPhotogenic, 'photogenic'],
  [/^#\/shift\/edit\/?$/, viewShiftEdit, 'shiftedit'],
  [/^#\/shift\/me\/?$/, viewShiftMe, 'shiftme'],
  [/^#\/shift\/?$/, viewShift, 'shift'],
  [/^#\/leave\/new\/?$/, viewLeaveNew, 'leave'],
  [/^#\/leave\/substitute\/?$/, viewLeaveSub, 'sub'],
  [/^#\/leave\/check\/?$/, viewLeaveCheck, 'lcheck'],
  [/^#\/attendance\/?$/, viewAttendance, 'att'],
  [/^#\/assign\/me\/?$/, viewAssignMe, 'assignme'],
  [/^#\/assign\/?$/, viewAssign, 'assign'],
  [/^#\/training\/([^/]+)\/?$/, viewTraining, 'assign'],
  [/^#\/report-form\/status\/?$/, viewFormStatus, 'fstatus'],
  [/^#\/report-form\/close\/?$/, viewFormClose, 'close'],
  [/^#\/report-form\/?$/, viewForm, 'form'],
  [/^#\/tasks\/?$/, viewTasks, 'tasks'],
  [/^#\/admin\/?$/, viewAdmin, 'admin'],
  [/^#\/handover\/?$/, viewHandover, 'handover'],
  [/^#\/more\/?$/, viewMore, 'more']
];

function route() {
  /* v1.6.0 — 픽드랍 라이브맵을 벗어나면 20초 갱신을 멈춘다. */
  if (typeof PD !== 'undefined' && PD.poll && (location.hash || '').indexOf('#/pickdrop') !== 0) pdPollStop();
  var hash = location.hash || '';
  if (!hash || hash === '#' || hash === '#/' || hash.indexOf('#/') !== 0) {
    hash = defaultRouteForUser(state.user);
    location.hash = hash;
  }
  for (var i = 0; i < routes.length; i++) {
    var m = hash.match(routes[i][0]);
    if (m) {
      if (routes[i][2] !== 'login' && routes[i][2] !== 'public') {
        if (!state.token) { location.hash = '#/login'; return; }
        showShell(true);
        paintShell(state.user);
        setNav(routes[i][2]);
      }
      try { routes[i][1].apply(null, m.slice(1)); }
      catch (e) { console.error(e); $('#view').innerHTML = '<div class="card">화면을 그리지 못했습니다: ' + esc(e.message) + '</div>'; }
      window.scrollTo(0, 0);
      $('#side').classList.remove('open');
      return;
    }
  }
  location.hash = defaultRouteForUser(state.user);
}

/* ------------------------------ shared ui ------------------------------ */
function stat(k, v, alert) {
  return '<div class="stat' + (alert ? ' alert' : '') + '"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>';
}
function pageHead(title, sub, right) {
  return '<div class="page-h"><div><h1>' + esc(title) + '</h1>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>' +
    '<div class="right">' + (right || '') + '</div></div>';
}
function dateNav(id, date) {
  return '<div class="row" id="' + id + '" data-date="' + date + '">' +
    '<button class="btn sm" data-act="date" data-d="-1">◀</button>' +
    '<span class="chip pink">' + esc(dateKo(date)) + '</span>' +
    '<button class="btn sm" data-act="date" data-d="1">▶</button>' +
    '<button class="btn sm ghost" data-act="date" data-d="0">오늘</button></div>';
}
function bindDateNav(id, rerender) {
  var box = $('#' + id);
  if (!box) return;
  box.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act="date"]');
    if (!b) return;
    var d = b.getAttribute('data-d');
    state.date = d === '0' ? todayStr() : addDays(box.getAttribute('data-date'), +d);
    rerender();
  });
}


/* ------------------------------ 말풍선 · 피드백 · ⭐ UI ------------------------------ */
var COMMENT_MAX = 90;

/* 담당 선생님 말풍선 — 보호자에게 보이는 코멘트(내부피드백은 절대 여기로 오지 않는다). */
function bubble(opt) {
  opt = opt || {};
  if (!opt.코멘트) return '';
  var who = opt.이름 || opt.코멘트작성자 || '담당 선생님';
  var cls = 'tb' + (opt.small ? ' sm' : '') + (opt.pink ? ' pink' : '') + (opt.compact ? ' tb-compact' : '');
  return '<div class="' + cls + '">' +
    '<div class="tb-av">' + esc(initial(who)) + '</div>' +
    '<div class="tb-main"><div class="tb-who"><b>' + esc(who) + '</b>' +
      (opt.배지 ? '<span class="tb-badge">' + esc(opt.배지) + '</span>' : '') +
      (opt.slotLabel ? '<span class="tb-slot">' + esc(opt.slotLabel) + (opt.날짜 ? ' · ' + esc(dateKo(opt.날짜)) : '') + '</span>' : '') +
    '</div><div class="tb-bubble">' + esc(opt.코멘트) + '</div></div></div>';
}

/* 내부 피드백 — 팀장·대표가 촬영 선생님에게 주는 기록(보호자 비노출). */
function feedbackBox(o) {
  if (!o || !o.내부피드백) return '';
  return '<div class="fb"><div class="fb-av">' + esc(initial(o.피드백작성자 || '관리')) + '</div>' +
    '<div class="fb-main"><div class="fb-h">선생님 피드백 · ' + esc(o.피드백작성자 || '팀장') +
      '<span class="fb-tag">내부 전용</span></div>' + esc(o.내부피드백) +
      (o.피드백시각 ? '<div class="muted" style="font-size:10.5px;margin-top:3px">' + esc(o.피드백시각) + '</div>' : '') +
    '</div></div>';
}

function starToggle(id, checked, canPhotogenic) {
  return '<div class="star-row' + (checked ? ' on' : '') + (canPhotogenic ? '' : ' disabled') + '">' +
    '<label><input type="checkbox" id="' + esc(id) + '"' + (checked ? ' checked' : '') + (canPhotogenic ? '' : ' disabled') + '> ⭐ 포토제닉 추천</label>' +
    '<span class="star-hint' + (canPhotogenic ? '' : ' bad') + '">' +
      (canPhotogenic ? 'SNS 게시 후보함(#/photogenic)으로 모입니다.' : '촬영동의·SNS동의가 모두 Y인 개체만 지정할 수 있습니다.') +
    '</span></div>';
}

function readStar(id, was) {
  var el = $('#' + id);
  if (!el) return '';
  if (el.checked) return 'Y';
  return was === 'Y' ? 'N' : '';
}

/* 팀장·대표 → 촬영 선생님 내부 피드백 작성 */
function feedbackModal(mediaId, cur, dogName, rerender) {
  var m = modal('<h3>선생님 피드백 · 내부 전용</h3>' +
    '<div class="small muted" style="margin-bottom:8px">' + esc(dogName || '') +
    ' 촬영 선생님에게만 보입니다. <b>보호자 화면·타임라인에는 표시되지 않습니다.</b> 개인 인사카드의 코칭 이력에도 남습니다.</div>' +
    '<textarea class="fb-input" id="fbIn" maxlength="400" rows="4" placeholder="칭찬 · 코칭 · 보완 요청">' + esc(cur || '') + '</textarea>' +
    '<div class="foot"><button class="btn primary block" id="fbGo">피드백 저장</button></div>' +
    '<button class="btn ghost block" data-close="1" style="margin-top:8px">닫기</button>');
  m.querySelector('#fbGo').onclick = function () {
    var body = m.querySelector('#fbIn').value.trim();
    if (!body) { toast('피드백 내용을 입력해 주세요.'); return; }
    api('media_feedback', { media_id: mediaId, 내부피드백: body })
      .then(function (r) { if (r) { toast('피드백 저장 · 선생님께 전달'); closeModal(); if (rerender) rerender(); } })
      .catch(function () {});
  };
  m.querySelector('[data-close]').onclick = closeModal;
}

/* ------------------------------ media 자동 보정 ------------------------------ */
/* 사진: 중앙 크롭(1:1 / 4:5) + 자동 밝기 보정. 영상: 파이프라인(자동크롭·음소거·밝기보정) 기록. */
function processImage(file, opts) {
  opts = opts || {};
  var ratio = opts.ratio || '4:5';           // '1:1' | '4:5' | '원본'
  var maxSide = opts.max || 900;
  var quality = opts.quality || 0.82;
  var target = opts.target || 0.56;
  return new Promise(function (resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      try {
        var aspect = ratio === '1:1' ? 1 : ratio === '4:5' ? 0.8 : img.width / img.height;
        var sw, sh, sx, sy;
        if (img.width / img.height > aspect) { sh = img.height; sw = sh * aspect; sx = (img.width - sw) / 2; sy = 0; }
        else { sw = img.width; sh = sw / aspect; sx = 0; sy = (img.height - sh) / 2; }
        var scale = Math.min(1, maxSide / Math.max(sw, sh));
        var dw = Math.round(sw * scale), dh = Math.round(sh * scale);
        var c = document.createElement('canvas');
        c.width = dw; c.height = dh;
        var ctx = c.getContext('2d');
        // 밝기 측정(축소 샘플)
        var probe = document.createElement('canvas');
        probe.width = 40; probe.height = Math.max(1, Math.round(40 * dh / dw));
        probe.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, probe.width, probe.height);
        var d = probe.getContext('2d').getImageData(0, 0, probe.width, probe.height).data;
        var sum = 0, n = 0;
        for (var i = 0; i < d.length; i += 4) { sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++; }
        var avg = n ? sum / n : 0.5;
        var gain = Math.max(0.75, Math.min(1.9, target / Math.max(0.12, avg)));
        var pct = Math.round((gain - 1) * 100);
        ctx.filter = 'brightness(' + gain.toFixed(2) + ') saturate(1.03) contrast(1.02)';
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
        ctx.filter = 'none';
        var dataUrl = c.toDataURL('image/jpeg', quality);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: dataUrl, ratio: ratio, brightness: (pct > 0 ? '+' : '') + pct + '%',
                  gain: gain, w: dw, h: dh, bytes: Math.round(dataUrl.length * 0.75) });
      } catch (e) { URL.revokeObjectURL(url); reject(e); }
    };
    img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('이미지를 읽지 못했습니다.')); };
    img.src = url;
  });
}

function videoPipeline(file) {
  return {
    name: file ? file.name : '', bytes: file ? file.size : 0,
    steps: ['자동 크롭', '자동 음소거', '밝기 보정'], flags: { 자동크롭: true, 자동음소거: true, 밝기보정: true, 비율: '9:16' }
  };
}

function pipelineChips(steps) {
  return '<div class="row" style="gap:6px;margin:6px 0">' + steps.map(function (s) {
    return '<span class="chip ok">' + esc(s) + '</span>';
  }).join('') + '</div>';
}

/* ------------------------------ login ------------------------------ */
function viewLogin() {
  var demo = new URLSearchParams(location.search).has('demo');
  showShell(false);
  var v = $('#view');
  v.innerHTML = '<div class="login"><div class="login-box">' +
    '<div class="login-mark">PETKODONIA</div>' +
    '<div class="login-sub">크루 업무 그룹웨어 · ISLAND FOR ALL PET.</div>' +
    '<label class="f"><span class="l">이름</span><input id="lgName" type="text" placeholder="이름을 입력하세요" autocomplete="username"></label>' +
    '<label class="f"><span class="l">PIN (4자리)</span><input id="lgPin" type="text" inputmode="numeric" maxlength="4" placeholder="••••" autocomplete="current-password"></label>' +
    '<div class="login-err" id="lgErr"></div>' +
    '<button class="btn primary block" id="lgGo" style="margin-top:8px">로그인</button>' +
    (demo ? '<div class="chip warn" style="margin-top:10px">미리보기 모드 · 실제 로그인은 배포 후</div>' : '') +
    '<div class="muted" style="margin-top:14px;text-align:center">PIN을 잊었다면 경영지원(내선)에 문의하세요.</div>' +
    '<div style="text-align:center;margin-top:14px"><a class="muted" href="#" id="lgApi">웹앱 주소 설정</a></div>' +
    '</div></div>';
  var go = function () {
    if (demo) { $('#lgErr').textContent = '미리보기 모드입니다. (배포 후 실제 로그인)'; return; }
    var name = $('#lgName').value.trim(), pin = $('#lgPin').value.trim();
    if (!name || !pin) { $('#lgErr').textContent = '이름과 PIN을 입력해 주세요.'; return; }
    $('#lgGo').disabled = true;
    api('login', { name: name, pin: pin }).then(function (d) {
      saveToken(d.token);
      state.user = d.user;
      state.date = todayStr();
      $('#lgErr').textContent = '';
      /* v1.5.1 — me 를 기다리지 않고 바로 들어간다(첫 화면 4초 단축). me 는 뒤에서 채운다. */
      location.hash = defaultRouteForUser(state.user);
      route();
      prefetchCore();
      apiOnce('me', {}).then(function (me) {
        state.me = me;
        if (me && me.user) state.user = me.user;
      }).catch(function () { });
    }).catch(function (e) {
      $('#lgGo').disabled = false;
      $('#lgErr').textContent = e.message || '로그인에 실패했습니다.';
    });
  };
  $('#lgGo').onclick = go;
  $('#lgPin').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
  $('#lgName').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#lgPin').focus(); });
  $('#lgApi').onclick = function (e) { e.preventDefault(); renderSetup(); };
}

/* ------------------------------ 0. 경영총괄 홈 (exec) ------------------------------ */
function execKpi(label, value, sub, alert, href) {
  var inner = '<div class="k">' + esc(label) + '</div><div class="v">' + esc(value) + '</div>' +
    (sub ? '<div class="muted small">' + esc(sub) + '</div>' : '');
  var cls = 'stat' + (alert ? ' alert' : '');
  return href ? '<a class="' + cls + '" href="' + esc(href) + '" style="display:block;text-decoration:none">' + inner + '</a>'
              : '<div class="' + cls + '">' + inner + '</div>';
}

function execPaint(d, meta) {
  if (!d || !d.date) return;
  var box = $('#exRoot');
  if (!box) return;
  var s = d.매출 || {}, u = d.미결제 || {}, o = d.운영 || {}, p = d.대기 || {}, st = d.재고 || {}, br = d.브리핑 || {};
  var de = o.등원 || {}, sa = o.펫살롱 || {}, is = o.이슈 || {}, md = o.영상 || {}, mb = o.멍바디 || {}, rp = o.보고 || {};
  var html = '';

  /* 1) 오늘 매출 · 미결제 */
  html += '<div class="grid g4" style="margin-bottom:12px">' +
    execKpi('오늘 실결제', money(s.실결제) + '원', '정가 ' + money(s.정가) + ' · 할인 ' + money(s.할인), false, '#/cart') +
    execKpi('결제 건수', s.건수 + '건', (s.수단 && s.수단.length) ? s.수단.map(function (x) { return x.수단 + ' ' + money(x.금액); }).join(' · ') : '오늘 결제 없음', false, '#/pay') +
    execKpi('미결제', money(u.합계) + '원', u.건수 + '건 · 보호자 ' + u.보호자수 + '명' + (u.가장오래된 ? ' · ' + u.가장오래된 + '부터' : ''), u.건수 > 0, '#/cart') +
    execKpi('결재·확인 대기', p.총 + '건', (p.항목 || []).map(function (x) { return x.label + ' ' + x.n; }).join(' · ') || '대기 없음', p.총 > 0) +
    '</div>';

  /* 2) 당일 운영 */
  html += '<div class="card"><div class="card-t"><span class="dot"></span>오늘 운영' +
    '<span class="chip' + (meta && meta.cached ? '' : ' ok') + '" style="margin-left:auto">' + (meta && meta.cached ? '캐시 · 즉시' : '실시간') + '</span></div>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap">' +
    '<a class="chip ok" href="#/today/checkin">등원 ' + de.입실 + '/' + de.예정 + '</a>' +
    '<a class="chip" href="#/today/checkin">유치원 ' + de.유치원 + ' · 호텔 ' + de.호텔 + '</a>' +
    (de.미등원 ? '<span class="chip warn">미등원 ' + de.미등원 + '</span>' : '') +
    (de.지연 ? '<span class="chip warn">지연 ' + de.지연 + '</span>' : '') +
    '<a class="chip ' + (sa.남음 ? 'warn' : '') + '" href="#/salon">펫살롱 ' + sa.완료 + '/' + sa.건수 + (sa.남음 ? ' · 남음 ' + sa.남음 : '') + (sa.노쇼 ? ' · 노쇼 ' + sa.노쇼 : '') + '</a>' +
    '<a class="chip ' + (is.높음 ? 'bad' : (is.열림 ? 'warn' : 'ok')) + '" href="#/dogs">이슈 ' + (is.열림 + is.확인) + (is.높음 ? ' (높음 ' + is.높음 + ')' : '') + '</a>' +
    '<a class="chip ' + (md.미승인 ? 'warn' : 'ok') + '" href="#/media/review">영상 미승인 ' + md.미승인 + '</a>' +
    '<a class="chip ' + (md.미촬영 ? 'warn' : '') + '" href="#/media/board">4슬롯 누락 ' + md.미촬영 + '</a>' +
    '<a class="chip ' + (mb.미체크 ? 'warn' : 'ok') + '" href="#/bodycheck">멍바디 ' + mb.미체크 + '/' + mb.대상 + '</a>' +
    '<a class="chip ' + (rp.미제출 ? 'warn' : 'ok') + '" href="#/report-form/status">보고 미제출 ' + rp.미제출 + '/' + rp.대상 + '</a>' +
    '</div></div>';

  /* 3) 결재 대기 + 재고 */
  html += '<div class="grid g2" style="margin-top:12px">';
  html += '<div class="card"><div class="card-t"><span class="dot"></span>결재·확인 대기 <span class="muted">' + p.총 + '건</span></div>' +
    ((p.항목 || []).length ? '<div class="row" style="gap:6px;flex-wrap:wrap">' + p.항목.map(function (x) {
      return '<a class="chip warn" href="' + esc(x.hash) + '">' + esc(x.label) + ' ' + x.n + '</a>';
    }).join('') + '</div>' : '<div class="muted small">대기 중인 결재가 없습니다.</div>') + '</div>';
  html += '<div class="card"><div class="card-t"><span class="dot"></span>재고 부족·위험 <span class="muted">' + (st.부족 + st.위험) + '건</span></div>' +
    ((st.품목 || []).length ? '<div class="row" style="gap:6px;flex-wrap:wrap">' + st.품목.map(function (x) {
      return '<a class="chip ' + (x.상태 === '위험' ? 'bad' : 'warn') + '" href="#/inventory">' + esc(x.품목명) + ' ' + x.현재고 + '/' + x.안전재고 + '</a>';
    }).join('') + '</div>' : '<div class="muted small">부족 품목이 없습니다. 재고액 ' + money(st.총재고액) + '원</div>') + '</div>';
  html += '</div>';

  /* 4) 팀장 일일업무 브리핑 */
  html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot" style="background:' + (br.완료 ? '#2E7D32' : '#B26A00') + '"></span>팀장 일일업무 브리핑' +
    '<span class="chip ' + (br.완료 ? 'ok' : 'warn') + '" style="margin-left:auto">' +
    (br.완료 ? '완료 · ' + esc(br.작성자 || '') + ' ' + esc(String(br.완료시각 || '').substring(11, 16)) : (br.지연 ? '기준 ' + esc(br.기준시각) + ' 지남' : '기준 ' + esc(br.기준시각 || '07:40'))) + '</span></div>' +
    '<div class="muted small" style="margin-bottom:6px">' + esc(br.요약 || '자동 요약 없음') + '</div>' +
    (br.본문 ? '<div style="white-space:pre-wrap;line-height:1.55;font-size:14px;max-height:190px;overflow:auto">' + esc(br.본문) + '</div>'
             : '<div class="muted">아직 오늘 브리핑이 등록되지 않았습니다. <a href="#/board">타임라인 보드</a>에서 작성하세요.</div>') +
    '</div>';

  /* 5) 바로가기 */
  html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>바로가기</div>' +
    '<div class="row" style="gap:8px;flex-wrap:wrap">' + (d.바로가기 || []).map(function (x) {
      return '<a class="btn sm" href="' + esc(x.hash) + '">' + esc(x.icon) + ' ' + esc(x.label) +
        (x.badge ? ' <span class="chip mini">' + esc(x.badge) + '</span>' : '') + '</a>';
    }).join('') + '</div></div>';

  box.innerHTML = html;
}

function viewExec() {
  if (!(state.user && state.user.canExec)) {
    $('#view').innerHTML = pageHead('경영총괄', '권한이 없습니다') +
      '<div class="empty">이 화면은 <b>경영지원 · 센터장 · 대표 · 대표원장</b> 전용입니다.</div>';
    return;
  }
  var v = $('#view');
  v.innerHTML = pageHead('경영총괄', dateKo(state.date) + ' · 오늘 매출·운영·결재를 한 화면에',
    dateNav('exDate', state.date) + '<button class="btn sm" id="exReload">새로고침</button>') +
    '<div id="exRoot"><div class="empty">불러오는 중…</div></div>';
  bindDateNav('exDate', viewExec);
  var rl = $('#exReload');
  if (rl) rl.onclick = function () { cacheBustAction('exec_home'); viewExec(); toast('새로 불러왔습니다'); };
  swr('exec_home', { date: state.date }, execPaint);
}

/* ------------------------------ 1. 타임라인 보드 ------------------------------ */
var TEAM_ORDER = ['1팀', '2팀', '3팀', '운영', '메디컬', '스타일샵', '행정팀', '별도', '경영'];
var LEAD_ROLES = ['팀장', '실장', '센터장', '대표', '대표원장', '경영지원'];
var SHIFT_CODES = ['케F', '케M', '케O', '책O', '책M', '운O', '운M', '메O', '메N', '메B', '미용', '지원', '교육', '휴', '연차', '병가', '공가', '동원'];
var OFF_CODES = ['휴', '연차', '병가', '공가', '동원', '교육'];

function isLeadRole(r) { return LEAD_ROLES.indexOf(String(r || '')) >= 0; }
function teamOf(st) { return st.팀 || st.파트 || '기타'; }
function groupByTeam(list) {
  var map = {}, keys = [];
  list.forEach(function (st) {
    var t = teamOf(st);
    if (!map[t]) { map[t] = []; keys.push(t); }
    map[t].push(st);
  });
  keys.sort(function (a, b) {
    var ia = TEAM_ORDER.indexOf(a), ib = TEAM_ORDER.indexOf(b);
    if (ia < 0) ia = 99; if (ib < 0) ib = 99;
    return ia - ib || (a < b ? -1 : 1);
  });
  return keys.map(function (t) {
    var members = map[t].slice().sort(function (x, y) {
      var lx = isLeadRole(x.역할) ? 0 : 1, ly = isLeadRole(y.역할) ? 0 : 1;
      return lx - ly || (x.이름 < y.이름 ? -1 : 1);
    });
    return { team: t, members: members };
  });
}

function viewBoard() {
  var v = $('#view');
  v.innerHTML = pageHead('타임라인 보드', '오늘 누가 어느 아이를 맡고 있는지 한 화면에', dateNav('bDate', state.date)) +
    '<div id="bBrief"></div>' +
    '<div id="bChalk"></div>' +
    '<div id="bStats" class="grid g4" style="margin-bottom:12px"></div>' +
    '<div id="bDuty"></div><div id="bMed"></div><div id="bBody"><div class="empty">불러오는 중…</div></div>';
  bindDateNav('bDate', viewBoard);
  swr('board', { date: state.date }, function (d) {
    if (!d) return;
    boardPaint(d);
  });
}


/* ---- 팀장 일일업무 브리핑 ---- */
function briefAutoLines(a) {
  var out = [];
  a = a || {};
  if (a.등원) {
    out.push('■ 등원 ' + (a.등원.입실 + a.등원.예정) + '마리 (유치원 ' + a.등원.유치원 + ' / 호텔 ' + a.등원.호텔 + ')');
    if ((a.등원.명단 || []).length) {
      out.push('  ' + a.등원.명단.map(function (x) {
        return x.이름 + ' ' + (x.입실 || x.예정 || '') + '(' + x.사업부 + ')';
      }).join(', '));
    }
    if (a.등원.예정) out.push('  미입실 ' + a.등원.예정 + '마리 — 도착 확인');
  }
  if ((a.투약 || []).length) {
    out.push('■ 투약: ' + a.투약.map(function (m) {
      return m.이름 + ' ' + (m.약물명 || '약물') + (m.용량 ? ' ' + m.용량 : '') + (m.시간 ? ' ' + m.시간 : '');
    }).join(', '));
  }
  if (a.멍바디) out.push('■ 멍바디 대상 ' + a.멍바디.대상 + ' · 미체크 ' + a.멍바디.미체크);
  (a.멍바디 && a.멍바디.주의 || []).forEach(function (w) { out.push('  주의 ' + w.이름 + ' · ' + w.판정); });
  if ((a.휴무 || []).length) out.push('■ 휴무·연차: ' + a.휴무.map(function (o) { return o.이름 + '(' + o.코드 + ')'; }).join(', '));
  if ((a.대체 || []).length) out.push('■ 대체근무: ' + a.대체.map(function (o) { return o.이름 + ' → ' + (o.대체자 || '미정'); }).join(', '));
  if ((a.미배정 || []).length) out.push('■ 미배정 ' + a.미배정.length + '건: ' + a.미배정.map(function (m) { return (m.이름 || m.유형) + ' ' + (m.start || ''); }).join(', '));
  if (a.보고) out.push('■ 업무보고 미제출 ' + a.보고.미제출 + '/' + a.보고.대상);
  return out.join('\n');
}

function briefCardHtml(d) {
  var br = d.briefing || {}, a = br.auto || {}, b = br.briefing || null;
  var done = !!br.완료;
  var stamp = done ? ('완료 · ' + esc(b.작성자 || '') + ' ' + esc(txt2((b.완료시각 || ''), 5, 16))) : (br.지연 ? ('미완료 · 기준 ' + esc(br.기준시각 || '07:40') + ' 지남') : ('기준 ' + esc(br.기준시각 || '07:40')));
  var chips = [];
  if (a.등원) {
    chips.push('<span class="chip">등원 ' + (a.등원.입실 + a.등원.예정) + ' · 유치원 ' + a.등원.유치원 + ' / 호텔 ' + a.등원.호텔 + '</span>');
    if (a.등원.예정) chips.push('<span class="chip warn">미입실 ' + a.등원.예정 + '</span>');
  }
  (a.투약 || []).forEach(function (m) { chips.push('<span class="chip bad">💊 ' + esc(m.이름) + ' ' + esc(m.시간 || '') + '</span>'); });
  if (a.멍바디) chips.push('<span class="chip ' + (a.멍바디.미체크 ? 'warn' : 'ok') + '">멍바디 미체크 ' + a.멍바디.미체크 + '/' + a.멍바디.대상 + '</span>');
  (a.멍바디 && a.멍바디.주의 || []).forEach(function (w) { chips.push('<span class="chip bad">' + esc(w.이름) + ' ' + esc(w.판정) + '</span>'); });
  (a.휴무 || []).forEach(function (o) { chips.push('<span class="chip">휴무 ' + esc(o.이름) + '(' + esc(o.코드) + ')</span>'); });
  (a.대체 || []).forEach(function (o) { chips.push('<span class="chip">대체 ' + esc(o.이름) + '→' + esc(o.대체자 || '미정') + '</span>'); });
  (a.미배정 || []).forEach(function (m) { chips.push('<span class="chip bad">미배정 ' + esc(m.이름 || m.유형) + ' ' + esc(m.start || '') + '</span>'); });

  var h = '<div class="card" style="margin-bottom:12px;border-color:' + (done ? '#BFE3C8' : '#F3D9A4') + '">' +
    '<div class="card-t"><span class="dot" style="background:' + (done ? '#2E7D32' : '#B26A00') + '"></span>팀장 일일업무 브리핑' +
    '<span class="chip ' + (done ? 'ok' : 'warn') + '" style="margin-left:auto">' + stamp + '</span></div>' +
    '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">' + chips.join('') + '</div>' +
    '<div style="white-space:pre-wrap;line-height:1.55;font-size:14px;' + (done ? '' : 'color:var(--idle)') + '">' +
    (b && b.본문 ? esc(b.본문) : '아직 오늘 브리핑이 등록되지 않았습니다.') + '</div>';
  if (d.canLead) {
    h += '<details style="margin-top:8px"' + (done ? '' : ' open') + '>' +
      '<summary class="small" style="cursor:pointer">브리핑 작성 · 수정</summary>' +
      '<label class="f" style="margin-top:6px"><span class="l">브리핑 메모</span>' +
      '<textarea id="brBody" rows="3" placeholder="오늘 등원·투약·주의 개체·인력 배치 전달사항">' + esc((b && b.본문) || '') + '</textarea></label>' +
      '<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">' +
      '<button class="btn sm" id="brAuto">자동 요약 불러오기</button>' +
      '<button class="btn sm" id="brSave">저장</button>' +
      '<button class="btn sm primary" id="brDone">브리핑 완료</button></div></details>';
  }
  return h + '</div>';
}

function txt2(v, a, b) { return String(v || '').substring(a, b); }

function bindBrief(d) {
  var body = $('#brBody');
  if (!body) return;
  var auto = $('#brAuto'), save = $('#brSave'), done = $('#brDone');
  if (auto) auto.onclick = function () {
    body.value = briefAutoLines((d.briefing || {}).auto || {});
  };
  if (save) save.onclick = function () { briefSend(body.value, 'save'); };
  if (done) done.onclick = function () { briefSend(body.value, 'complete'); };
  function briefSend(text, op) {
    if (op === 'complete' && !String(text || '').trim()) { toast('브리핑 내용을 입력해 주세요.'); return; }
    api('briefing_save', { date: d.date, body: text, op: op }).then(function (r) {
      if (!r) return;
      toast(op === 'complete' ? '브리핑 완료 · 크루 보드에 노출' : '브리핑 저장');
      var merged = Object.assign({}, window._board, { briefing: r });
      window._board = merged;
      $('#bBrief').innerHTML = briefCardHtml(merged);
      bindBrief(merged);
    }).catch(function (e) { toast(e.message || '저장 실패'); });
  }
}

/* ---- 칠판 6역할 근무표 (화이트보드 실물과 같은 요약 스트립) ---- */
function chalkStripHtml(d) {
  var c = d.칠판;
  if (!c) return '';
  var cyc = c.순환 || {};
  var done = c.확정 === '확정';
  var h = '<div class="chalk card' + (done ? ' chalk-done' : '') + '">' +
    '<div class="card-t"><span class="dot" style="background:#1F1F1F"></span>칠판 6역할 근무표' +
    (cyc.순환 ? '<span class="chip" title="화·수·목 밀어내기">화·수·목 <b>' + esc(cyc.순환) + '</b>' +
      (cyc.앞팀 ? ' ' + esc(cyc.앞팀) + ' 풀타임 / ' + esc(cyc.뒤팀) + ' 오후' : '') + '</span>' : '') +
    '<span class="chip ' + (done ? 'ok' : 'warn') + '" style="margin-left:auto">' + esc(c.확정) + '</span>' +
    (c.canEdit ? '<button class="btn sm" id="chalkConfirm">' + (done ? '확정 해제' : '확정') + '</button>' : '') +
    '</div><div class="chalk-grid">';
  (c.roles || []).forEach(function (r) {
    var tag = r.저장 ? '<span class="chip ok tiny">저장</span>' : (r.비움 ? '<span class="chip tiny">비움</span>' : '<span class="chip tiny">자동</span>');
    h += '<div class="chalk-card' + (r.저장 ? ' saved' : '') + '" data-role="' + esc(r.역할) + '">' +
      '<div class="chalk-h"><span>' + esc(r.아이콘) + ' ' + esc(r.역할) + '</span>' + tag +
      (c.canEdit ? '<button class="chalk-add" data-role="' + esc(r.역할) + '" title="배정">＋</button>' : '') + '</div>' +
      '<div class="chalk-hint">' + esc(r.안내 || '') + '</div>' +
      '<div class="chalk-people">' + ((r.items || []).length ? (function () {
        var all = r.items, shown = all.slice(0, 6);
        var out = shown.map(function (i) {
          var cls = /보조|동행/.test(i.구분) ? ' sub' : (/당번/.test(i.구분) ? ' duty' : '');
          return '<span class="chalk-chip' + cls + '"' + (i.코드 ? ' title="' + esc(i.코드 + ' ' + (i.시작 || '') + '~' + (i.종료 || '')) + '"' : '') + '>' +
            esc(i.이름) + (i.구분 ? '<i>' + esc(i.구분) + '</i>' : '') + '</span>';
        }).join('');
        if (all.length > shown.length) out += '<span class="chalk-chip more">+' + (all.length - shown.length) + '</span>';
        return out;
      })() : '<span class="muted small">미배정</span>') + '</div></div>';
  });
  h += '</div>';
  var att = c.근태 || {};
  h += '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center">';
  if (cyc.제외팀) h += '<span class="chip tiny">화·수·목 제외 ' + esc(cyc.제외팀) + '</span>';
  if (att.출근 || att.퇴근) {
    h += '<span class="chip tiny' + (att.지각 ? ' warn' : '') + '">근태 출근 ' + att.출근 + ' · 퇴근 ' + att.퇴근 +
      (att.지각 ? ' · 지각 ' + att.지각 : '') + '</span>';
  }
  h += '<span class="muted small">' + (c.canEdit ? '칸의 ＋ 로 배정·수정 · 날짜마다 누적 저장' : '날짜별 실제 근무 기록') + '</span>';
  return h + '</div></div>';
}

function bindChalk(d) {
  var c = d.칠판;
  if (!c) return;
  $$('.chalk-add').forEach(function (b) {
    b.onclick = function () { chalkRoleModal(d, b.getAttribute('data-role')); };
  });
  var cf = $('#chalkConfirm');
  if (cf) cf.onclick = function () {
    api('board_role', { date: d.date, op: 'confirm', on: c.확정 === '확정' ? '0' : '1' }).then(function (r) {
      if (!r) return;
      toast(r.확정 === '확정' ? '칠판 확정 · ' + d.date : '확정 해제 · ' + d.date);
      window._board = Object.assign({}, window._board, { 칠판: r });
      chalkRepaint();
    }).catch(function (e) { toast(e.message || '실패'); });
  };
}

function chalkRepaint() {
  var d = window._board || {};
  if ($('#bChalk')) { $('#bChalk').innerHTML = chalkStripHtml(d); bindChalk(d); }
}

function chalkRoleModal(d, role) {
  var c = d.칠판 || {}, list = c.roles || [], r = null;
  for (var i = 0; i < list.length; i++) if (list[i].역할 === role) r = list[i];
  r = r || { items: [] };
  var assigned = {};
  (r.items || []).forEach(function (x) { if (!x.자동) assigned[x.staff_id] = x; });
  var duty = c.근무자 || [];
  var h = '<h3>' + esc(role) + ' · ' + esc(d.date) + '(' + esc(d.요일 || weekdayKo(d.date)) + ')</h3>' +
    '<div class="muted small" style="margin-bottom:8px">근무자를 눌러 배정/해제합니다 · ' + esc(r.안내 || '') + '</div>';
  if (!duty.length) h += '<div class="empty">이 날짜 근무표에 근무자가 없습니다. 근무 편성에서 먼저 등록해 주세요.</div>';
  h += '<div class="row" style="gap:6px;flex-wrap:wrap">';
  duty.forEach(function (p) {
    var on = !!assigned[p.staff_id];
    h += '<button class="chip pick' + (on ? ' ok on' : '') + '" data-sid="' + esc(p.staff_id) + '">' +
      esc(p.이름) + ' <span class="muted">' + esc(p.코드) + ' ' + esc(p.시작 || '') + '~' + esc(p.종료 || '') + '</span></button>';
  });
  h += '</div><div class="muted small" style="margin-top:10px">배정은 이 날짜에만 쌓입니다 — 다른 날짜의 실제 근무 기록은 바뀌지 않습니다.</div>';
  var m = modal(h);
  $$('.chip.pick', m).forEach(function (b) {
    b.onclick = function () {
      var sid = b.getAttribute('data-sid');
      var on = b.classList.contains('on');
      api('board_role', { date: d.date, '역할': role, staff_id: sid, op: on ? 'remove' : 'add' }).then(function (res) {
        if (!res) return;
        window._board = Object.assign({}, window._board, { '칠판': res });
        chalkRepaint();
        closeModal();
        chalkRoleModal(window._board, role);
        toast(on ? '해제 · ' + role : '배정 · ' + role);
      }).catch(function (e) { toast(e.message || '배정 실패'); });
    };
  });
}

function boardPaint(d) {
  window._board = d;
  if ($('#bBrief')) { $('#bBrief').innerHTML = briefCardHtml(d); bindBrief(d); }
  if ($('#bChalk')) { $('#bChalk').innerHTML = chalkStripHtml(d); bindChalk(d); }
  var s = d.summary;
  $('#bStats').innerHTML =
    stat('등원 예정', s.등원예정) + stat('입실', s.입실) + stat('미배정 블록', s.미배정블록, s.미배정블록 > 0) +
    stat('지연', s.지연, s.지연 > 0) + stat('멍바디 미체크', s.멍바디미체크, s.멍바디미체크 > 0) +
    stat('승인대기', s.승인대기, s.승인대기 > 0) + stat('보고 미제출', s.보고미제출, s.보고미제출 > 0) + stat('연차', s.연차);

  // 오늘 근무 N명 · 휴무/연차 M명
  var off = d.offDuty || [];
  var dh = '<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px">' +
    '<span class="chip ok">오늘 근무 ' + d.staff.length + '명</span>' +
    '<span class="chip warn">휴무·연차 ' + off.length + '명</span>';
  off.forEach(function (o) {
    dh += '<span class="chip" style="cursor:default">' + esc(o.이름) + ' <b style="font-weight:700">' + esc(o.코드) + '</b></span>';
  });
  dh += '<span style="flex:1"></span>';
  if (d.canLead) dh += '<button class="btn sm primary" id="bDutyEdit">근무 편성 편집</button>';
  dh += '</div>';
  $('#bDuty').innerHTML = dh;
  var be = $('#bDutyEdit');
  if (be) be.onclick = function () { dutyEditMode = !dutyEditMode; boardPaint(window._board); };

  // 투약 카드
  var meds = d.투약 || [];
  $('#bMed').innerHTML = meds.length
    ? '<div class="card" style="border-color:#F3BFBF;background:#FDECEC;margin-bottom:12px"><div class="card-t" style="color:#C80808"><span class="dot" style="background:#C80808"></span>💊 오늘 투약 ' + meds.length + '명 — 급여 전 확인</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' + meds.map(function (m) {
        return '<a class="chip bad" href="#/dogs/' + esc(m.dog_id) + '">' + esc(m.이름) + ' · ' + esc(m.약물명 || '약물') +
          (m.투약용량 ? ' ' + esc(m.투약용량) : '') + (m.투약시간 ? ' (' + esc(m.투약시간) + ')' : '') + (m.투약보관 ? ' · ' + esc(m.투약보관) : '') + '</a>';
      }).join('') + '</div></div>'
    : '';

  if (dutyEditMode) { renderDutyEdit(d); return; }
  $('#bBody').innerHTML = boardHtml(d);
  bindBoard(d);
}

var dutyEditMode = false;
var dutyPick = '';

function renderDutyEdit(d) {
  var teams = {};
  (d.allStaff || []).forEach(function (st) { var t = teamOf(st); (teams[t] = teams[t] || []); });
  TEAM_ORDER.forEach(function (t) { teams[t] = teams[t] || []; });
  (d.staff || []).forEach(function (st) { teams[teamOf(st)] = teams[teamOf(st)] || []; });
  var keys = Object.keys(teams).sort(function (a, b) {
    var ia = TEAM_ORDER.indexOf(a), ib = TEAM_ORDER.indexOf(b);
    if (ia < 0) ia = 99; if (ib < 0) ib = 99;
    return ia - ib || (a < b ? -1 : 1);
  });
  var onIds = {};
  (d.staff || []).forEach(function (st) { onIds[st.staff_id] = st; });
  var offIds = {};
  (d.offDuty || []).forEach(function (st) { offIds[st.staff_id] = st; });
  var all = d.allStaff || [];

  var html = '<div class="range-note" style="margin-bottom:10px">직원 칩을 조별 구역으로 <b>끌어다 놓으면</b> 근무표에 바로 반영됩니다. 휴무·연차 구역으로 옮기면 휴무 처리됩니다. (모바일: 칩 탭 → 구역 탭)</div>';
  html += '<div class="grid g3" style="align-items:start">';
  keys.forEach(function (t) {
    html += dutyZone(t, t, all.filter(function (st) { return teamOf(st) === t; }), onIds, offIds);
  });
  html += dutyZone('off', '휴무·연차', all.filter(function (st) { return offIds[st.staff_id]; }), onIds, offIds);
  html += '</div>';
  html += '<div class="muted small" style="margin-top:10px">근무표에 없는 인원을 조로 옮기면 코드 <b>지원</b>으로 출근 처리됩니다. 코드는 칩의 선택상자에서 변경할 수 있습니다.</div>';
  $('#bBody').innerHTML = html;
  bindDutyEdit(d);
}

function dutyZone(key, label, list, onIds, offIds) {
  var isOff = key === 'off';
  var h = '<div class="duty-zone" data-zone="' + esc(key) + '" data-kind="' + (isOff ? 'off' : 'team') + '">' +
    '<div class="duty-zone-h">' + esc(label) + ' <span class="muted">' + list.length + '명</span></div><div class="duty-zone-b">';
  list.sort(function (a, b) { return (isLeadRole(a.역할) ? 0 : 1) - (isLeadRole(b.역할) ? 0 : 1) || (a.이름 < b.이름 ? -1 : 1); });
  if (!list.length) h += '<div class="muted small">비어 있음</div>';
  list.forEach(function (st) {
    var on = onIds[st.staff_id], off = offIds[st.staff_id];
    var code = on ? on.코드 : (off ? off.코드 : '휴');
    h += '<div class="duty-chip' + (isLeadRole(st.역할) ? ' lead' : '') + '" draggable="true" data-sid="' + esc(st.staff_id) + '">' +
      '<div class="row" style="gap:6px"><b>' + esc(st.이름) + '</b>' +
      '<span class="who-tag">' + esc(st.직급군 || (isLeadRole(st.역할) ? '팀장급' : '일반사원')) + '</span>' +
      '<span class="muted small" style="margin-left:auto">' + esc(st.파트) + '</span></div>' +
      '<select class="duty-code" data-sid="' + esc(st.staff_id) + '">' + optHtml(SHIFT_CODES, code) + '</select></div>';
  });
  return h + '</div></div>';
}

function bindDutyEdit(d) {
  var zones = $$('.duty-zone');
  $$('.duty-chip').forEach(function (chip) {
    chip.addEventListener('dragstart', function (e) {
      e.dataTransfer.setData('text/plain', chip.getAttribute('data-sid'));
      e.dataTransfer.effectAllowed = 'move';
    });
    chip.addEventListener('click', function (e) {
      if (e.target.tagName === 'SELECT') return;
      dutyPick = dutyPick === chip.getAttribute('data-sid') ? '' : chip.getAttribute('data-sid');
      $$('.duty-chip').forEach(function (c) { c.classList.toggle('picked', c.getAttribute('data-sid') === dutyPick); });
    });
  });
  zones.forEach(function (z) {
    z.addEventListener('dragover', function (e) { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', function () { z.classList.remove('over'); });
    z.addEventListener('drop', function (e) {
      e.preventDefault(); z.classList.remove('over');
      var sid = e.dataTransfer.getData('text/plain');
      if (sid) dutyMove(sid, z.getAttribute('data-zone'), z.getAttribute('data-kind'));
    });
    z.addEventListener('click', function (e) {
      if (e.target.closest('.duty-chip') || !dutyPick) return;
      dutyMove(dutyPick, z.getAttribute('data-zone'), z.getAttribute('data-kind'));
      dutyPick = '';
    });
  });
  $$('.duty-code').forEach(function (sel) {
    sel.addEventListener('change', function () {
      var sid = sel.getAttribute('data-sid');
      var code = sel.value;
      var isOff = OFF_CODES.indexOf(code) >= 0;
      api('board_duty', { date: d.date, staff_id: sid, op: isOff ? 'off' : 'on', code: code })
        .then(function (r) { if (r) { toast('근무코드 ' + code); boardPaint(r); } }).catch(function () {});
    });
  });
}

function dutyMove(sid, zone, kind) {
  var d = window._board || {};
  var p = { date: d.date, staff_id: sid, op: kind === 'off' ? 'off' : 'team' };
  if (kind === 'off') { p.code = '휴'; p.team = ''; }
  else p.team = zone;
  api('board_duty', p).then(function (r) {
    if (!r) return;
    var who = ((d.allStaff || []).filter(function (x) { return x.staff_id === sid; })[0] || {}).이름 || sid;
    toast(who + ' → ' + (kind === 'off' ? '휴무' : zone));
    boardPaint(r);
  }).catch(function (e) { toast(e.message || '변경에 실패했습니다.'); });
}

function boardHtml(d) {
  var H0 = 8, H1 = 20, cols = H1 - H0;
  var head = '<div class="board-head"><div>크루</div>';
  for (var h = H0; h < H1; h++) head += '<div>' + h + '</div>';
  head += '</div>';
  var rows = '';
  groupByTeam(d.staff).forEach(function (g) {
    rows += '<div class="board-team">' + esc(g.team) + ' <span style="font-weight:400;color:var(--idle)">· ' + g.members.length + '명</span></div>';
    g.members.forEach(function (st) {
      rows += '<div class="board-row"><div class="board-who"><b>' + esc(st.이름) +
        ' <span class="who-tag">' + esc(st.직급군 || (isLeadRole(st.역할) ? '팀장급' : '일반사원')) + '</span></b>' +
        '<span class="muted">' + esc(st.코드) + ' ' + esc(st.시작 || '') + '~' + esc(st.종료 || '') + '</span></div>';
      for (var hh = H0; hh < H1; hh++) {
        rows += '<div class="board-cell" data-hour="' + hh + '" data-staff="' + esc(st.staff_id) + '"></div>';
      }
      rows += '</div>';
    });
  });
  if (!d.staff.length) rows = '<div class="empty">오늘 출근 인원이 근무표에 없습니다.</div>';
  var html = '<div class="board-wrap"><div class="board">' + head + rows + '</div></div>';
  // 모바일: 시간순 리스트
  var byHour = {};
  d.blocks.forEach(function (b) {
    var h = Math.max(H0, Math.min(H1 - 1, Math.floor(minutes(b.start) / 60)));
    (byHour[h] = byHour[h] || []).push(b);
  });
  var mHtml = '';
  Object.keys(byHour).map(Number).sort(function (a, b) { return a - b; }).forEach(function (h) {
    mHtml += '<div class="m-hour">' + h + ':00</div>';
    byHour[h].forEach(function (b) {
      var color = b.상태 === '지연' ? 'var(--bad)' : b.상태 === '미배정' ? '#9b9b9b' : typeColor(b.유형);
      mHtml += '<div class="m-blk" data-block="' + esc(b.block_id) + '"><span class="bar" style="background:' + color + '"></span>' +
        '<div><div class="t">' + (b.투약 ? '💊 ' : '') + esc(b.dog || b.유형) + ' · ' + esc(b.유형) + '</div>' +
        '<div class="muted">' + esc(b.start) + '~' + esc(b.end) + ' · ' + esc(b.상태) + (b.staff_id ? '' : ' · 미배정') + '</div></div></div>';
    });
  });
  html += '<div class="mobile-blocks">' + (mHtml || '<div class="empty">오늘 배정된 블록이 없습니다.</div>') + '</div>';
  html += '<div class="legend"><span><i style="background:#C80808"></i>케어</span>' +
    '<span><i style="background:#E51B54"></i>훈련</span><span><i style="background:#2B4C7E"></i>이동</span>' +
    '<span><i style="background:#0E7C66"></i>멍바디</span><span><i style="background:#9b9b9b"></i>미배정</span>' +
    '<span><i style="background:#C80808"></i>지연</span><span>💊 투약 개체</span></div>';
  return html;
}

function typeColor(t) {
  return ({ '훈련': '#E51B54', '케어': '#C80808', '멍바디': '#0E7C66', '이동': '#2B4C7E', '아쿠아': '#2E86AB',
    '재활': '#6A4C93', '살롱': '#B5651D', '진료': '#8E0B2B', '리포트': '#4F4F4F', '영상': '#A0522D',
    '등원': '#C80808', '하원': '#7A7A7A', '인계': '#4F4F4F', '휴식': '#9B9B9B' })[t] || '#C80808';
}

function bindBoard(d) {
  var cells = {};
  $$('.board-cell').forEach(function (c) { cells[c.getAttribute('data-staff') + '|' + c.getAttribute('data-hour')] = c; });
  d.blocks.forEach(function (b) {
    var s = minutes(b.start), e = minutes(b.end);
    var h = Math.floor(s / 60);
    var cell = cells[b.staff_id + '|' + h];
    if (!cell) return;
    var colW = 100 / 12;
    var left = ((s - h * 60) / 60) * 100;
    var width = Math.max(8, ((e - s) / 60) * 100);
    var cls = 'blk' + (b.상태 === '완료' ? ' done' : '') + (b.상태 === '지연' ? ' late' : '') +
      (b.상태 === '미배정' ? ' unassigned' : '') + (b.충돌여부 === 'Y' ? ' warn' : '');
    var bg = b.상태 === '지연' ? 'var(--bad)' : (b.상태 === '미배정' ? '' : typeColor(b.유형));
    var el = document.createElement('div');
    el.className = cls;
    el.style.left = Math.min(left, 88) + '%';
    el.style.width = 'calc(' + Math.min(width, 100 - left) + '% - 2px)';
    if (bg) el.style.background = bg;
    el.setAttribute('data-block', b.block_id);
    el.setAttribute('draggable', 'true');
    el.innerHTML = '<div class="d">' + (b.투약 ? '💊 ' : '') + esc(b.dog || b.유형) + '</div><div>' + esc(b.유형) + ' ' + esc(b.start) + '</div>';
    el.addEventListener('dragstart', function (e) {
      e.dataTransfer.setData('text/plain', b.block_id);
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', function () { el.classList.remove('dragging'); });
    cell.appendChild(el);
  });

  // 블록 드래그 앤 드롭 → 다른 크루 행·시간대로 재배정
  var body = $('#bBody');
  body.addEventListener('dragover', function (e) {
    var c = e.target.closest('.board-cell');
    if (c) { e.preventDefault(); c.classList.add('drop-hint'); }
  });
  body.addEventListener('dragleave', function (e) {
    var c = e.target.closest('.board-cell');
    if (c) c.classList.remove('drop-hint');
  });
  body.addEventListener('drop', function (e) {
    var cell = e.target.closest('.board-cell');
    if (!cell) return;
    e.preventDefault();
    $$('.board-cell').forEach(function (x) { x.classList.remove('drop-hint'); });
    var id = e.dataTransfer.getData('text/plain');
    var b = d.blocks.filter(function (x) { return x.block_id === id; })[0];
    if (!b) return;
    var hour = +cell.getAttribute('data-hour'), staffId = cell.getAttribute('data-staff');
    var rect = cell.getBoundingClientRect();
    var frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    var mins = Math.min(55, Math.round(frac * 60 / 5) * 5);
    var start = pad2(hour) + ':' + pad2(mins);
    var dur = Math.max(10, minutes(b.end) - minutes(b.start));
    var endM = hour * 60 + mins + dur;
    var end = pad2(Math.floor(endM / 60)) + ':' + pad2(endM % 60);
    moveBlockDrag(b, staffId, start, end);
  });
  $('#bBody').addEventListener('click', function (e) {
    var t = e.target.closest('[data-block]');
    if (!t) return;
    var id = t.getAttribute('data-block');
    var b = d.blocks.filter(function (x) { return x.block_id === id; })[0];
    if (b) blockModal(b, d);
  });
}

function moveBlockDrag(b, staffId, start, end, reason) {
  api('board_assign', { block_id: b.block_id, staff_id: staffId, start: start, end: end, reason: reason || '' })
    .then(function (r) {
      if (!r) return;
      toast('이동 완료 · ' + r.start + '~' + r.end + (r.warnings.length ? ' (경고 ' + r.warnings.length + ')' : ''));
      viewBoard();
    }).catch(function (e) {
      if (e.code === 'need_reason') {
        askReason(b, '경고가 있어 사유가 필요합니다.', function (txt2) { moveBlockDrag(b, staffId, start, end, txt2); });
      } else toast(e.message || '이동에 실패했습니다.');
    });
}
function askReason(b, msg, cb) {
  var m = modal('<h3>이동 사유</h3><div class="muted small">' + esc(b.dog || b.유형) + ' 블록 이동 · ' + esc(msg) + '</div>' +
    '<label class="f"><span class="l">사유</span><input id="rsnIn" type="text" placeholder="예: 오후 케어 부하 조정"></label>' +
    '<button class="btn primary block" id="rsnGo">이동</button>');
  m.querySelector('#rsnGo').onclick = function () {
    var t = m.querySelector('#rsnIn').value.trim();
    if (!t) { toast('사유를 입력해 주세요.'); return; }
    closeModal(); cb(t);
  };
}

function blockModal(b, d) {
  var who = d.staff.map(function (s) { return { id: s.staff_id, n: s.이름 }; });
  var html = '<h3>' + esc(b.dog || b.유형) + ' · ' + esc(b.유형) + '</h3>' +
    '<div class="kv"><div class="k">시간</div><div>' + esc(b.start) + '~' + esc(b.end) + '</div>' +
    '<div class="k">상태</div><div>' + esc(b.상태) + '</div>' +
    '<div class="k">출처</div><div>' + esc(b.출처 || '-') + '</div>' +
    '<div class="k">메모</div><div>' + esc(b.note || '-') + '</div>' +
    (b.충돌여부 === 'Y' ? '<div class="k">충돌</div><div style="color:#C80808">' + esc(b.충돌사유) + '</div>' : '') + '</div><div class="dotline"></div>';
  if (state.user && state.user.canLead) {
    html += '<label class="f"><span class="l">담당 크루 재배정</span><select id="bkStaff">' +
      who.map(function (w) { return '<option value="' + esc(w.id) + '"' + (w.id === b.staff_id ? ' selected' : '') + '>' + esc(w.n) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="f"><span class="l">사유 (경고 시 필수)</span><input id="bkReason" type="text" placeholder="예: 부하 조정"></label>' +
      '<button class="btn primary block" id="bkGo">재배정</button>';
  } else {
    html += '<div class="muted">재배정은 팀장·실장·센터장만 할 수 있습니다.</div>';
  }
  html += '<div class="foot"><button class="btn ghost block" data-close="1">닫기</button></div>';
  var m = modal(html);
  m.querySelector('[data-close]').onclick = closeModal;
  var go = m.querySelector('#bkGo');
  if (go) go.onclick = function () {
    api('board_assign', { block_id: b.block_id, staff_id: m.querySelector('#bkStaff').value, reason: m.querySelector('#bkReason').value })
      .then(function (r) {
        if (!r) return;
        toast(r.warnings && r.warnings.length ? '재배정 완료 (경고 ' + r.warnings.length + '건)' : '재배정 완료');
        closeModal(); viewBoard();
      }).catch(function () {});
  };
}

/* 3. 재배정 전용 화면 */
function viewBoardAssign() {
  var v = $('#view');
  v.innerHTML = pageHead('블록 재배정', '미배정·지연 블록을 크루에게 배정', dateNav('baDate', state.date)) + '<div id="baBody" class="empty">불러오는 중…</div>';
  bindDateNav('baDate', viewBoardAssign);
  swr('board', { date: state.date }, function (d) {
    if (!d) return;
    var targets = d.blocks.filter(function (b) { return b.상태 === '미배정' || b.상태 === '지연' || !b.staff_id; });
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>미배정·지연 ' + targets.length + '건</div>';
    if (!targets.length) html += '<div class="empty">처리할 블록이 없습니다.</div>';
    targets.forEach(function (b) {
      html += '<div class="list-item"><div class="avatar" style="background:' + typeColor(b.유형) + ';color:#fff">' + esc((b.dog || b.유형).substring(0, 1)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(b.dog || b.유형) + '</b> · ' + esc(b.유형) + '</div>' +
        '<div class="muted">' + esc(b.start) + '~' + esc(b.end) + ' · ' + esc(b.상태) + '</div></div>' +
        '<button class="btn sm" data-assign="' + esc(b.block_id) + '">배정</button></div>';
    });
    html += '</div>';
    $('#baBody').innerHTML = html;
    $('#baBody').className = '';
    $('#baBody').addEventListener('click', function (e) {
      var t = e.target.closest('[data-assign]');
      if (!t) return;
      var b = d.blocks.filter(function (x) { return x.block_id === t.getAttribute('data-assign'); })[0];
      blockModal(b, d);
    });
  });
}

/* 4. 등원/퇴원 체크 */
function viewCheckin() {
  var v = $('#view');
  v.innerHTML = pageHead('등원·퇴원 체크', '실제 입실·퇴원 시각을 기록', dateNav('ckDate', state.date)) + '<div id="ckBody" class="empty">불러오는 중…</div>';
  bindDateNav('ckDate', viewCheckin);
  api('sessions', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>오늘 세션 ' + d.sessions.length + '건</div>';
    d.sessions.forEach(function (s) {
      var badge = s.상태 === '입실' ? 'ok' : s.상태 === '퇴원' ? '' : s.상태 === '미등원' ? 'bad' : 'warn';
      html += '<div class="list-item"><div class="avatar">' + esc(initial(s.이름)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(s.이름) + '</b> <span class="muted">' + esc(s.견종) + ' · ' + esc(s.사업부) + '</span></div>' +
        '<div class="muted">예정 ' + esc(s.예정등원 || '-') + ' / 입실 ' + esc(s.실제입실 || '-') +
        ' · 하원 ' + esc(s.예정하원 || '-') + ' / 퇴원 ' + esc(s.실제퇴원 || '-') + '</div>' +
        (s.지연사유 ? '<div class="small" style="color:#C80808">지연: ' + esc(s.지연사유) + '</div>' : '') + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">' +
        '<span class="chip ' + badge + '">' + esc(s.상태) + '</span>' +
        '<div class="row" style="gap:4px">' +
        '<button class="btn sm" data-in="' + esc(s.session_id) + '">입실</button>' +
        '<button class="btn sm" data-out="' + esc(s.session_id) + '">퇴원</button></div></div></div>';
    });
    html += '</div>';
    $('#ckBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var i = e.target.closest('[data-in]'), o = e.target.closest('[data-out]');
      if (!i && !o) return;
      var id = (i || o).getAttribute(i ? 'data-in' : 'data-out');
      var kind = i ? 'in' : 'out';
      if (kind === 'in') {
        var m = modal('<h3>입실 체크</h3><label class="f"><span class="l">지연 사유 (선택)</span>' +
          '<select id="dly"><option value="">없음</option><option>보호자 사정</option><option>교통</option><option>픽업 지연</option><option>기타</option></select></label>' +
          '<button class="btn primary block" id="dlyGo">입실 기록</button>');
        m.querySelector('#dlyGo').onclick = function () {
          api('session_check', { session_id: id, kind: 'in', delay_reason: m.querySelector('#dly').value })
            .then(function (r) { if (r) { toast('입실 ' + r.patch['실제입실']); closeModal(); viewCheckin(); } }).catch(function () {});
        };
      } else {
        api('session_check', { session_id: id, kind: 'out' })
          .then(function (r) { if (r) { toast('퇴원 ' + r.patch['실제퇴원']); viewCheckin(); } }).catch(function () {});
      }
    }, { once: true });
  });
}

/* 5. 개체 목록 */
function viewDogs() {
  var v = $('#view');
  v.innerHTML = pageHead('아이들', '등원견 프로필 · 배식·투약 · 보호자 연결',
    '<div class="row" style="gap:8px"><input id="dogQ" type="text" placeholder="이름·견종 검색" style="width:170px">' +
    '<a class="btn sm primary" href="#/dogs/new">+ 개체 등록</a></div>') + '<div id="dgBody" class="empty">불러오는 중…</div>';
  var load = function () {
    swr('dogs', { q: $('#dogQ').value }, function (d) {
      if (!d) return;
      var html = '<div class="grid g3">';
      d.dogs.forEach(function (x) {
        html += '<a class="card" href="#/dogs/' + esc(x.dog_id) + '" style="display:block">' +
          '<div class="row">' +
          (x.사진URL
            ? '<div style="width:44px;height:55px;border-radius:8px;overflow:hidden;flex:0 0 44px"><img src="' + esc(x.사진URL) + '" alt="" style="width:100%;height:100%;object-fit:cover"></div>'
            : '<div class="avatar">' + esc(initial(x.이름)) + '</div>') +
          '<div style="flex:1;min-width:0"><div><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.별칭 || '') + '</span></div>' +
          '<div class="muted">' + esc(x.견종) + ' · ' + esc(x.체중구간) + ' · ' + esc(x.사업부 || '-') + '</div></div>' +
          (x.투약여부 === '있음' ? '<span class="chip bad">💊 투약</span>' : '') +
          (x.이슈 ? '<span class="chip bad">이슈 ' + x.이슈 + '</span>' : '') +
          (x.미결제 ? '<span class="chip warn">미결제 ' + money(x.미결제) + '</span>' : '') +
          '<span class="chip ' + (x.상태 === '재원' ? 'ok' : '') + '">' + esc(x.상태) + '</span></div>' +
          (x.현이용서비스 && x.현이용서비스.length ? '<div class="row" style="gap:3px;margin-top:5px">' + svcChips(x.현이용서비스) + '</div>' : '') +
          '<div class="dotline"></div>' +
          '<div class="muted">보호자 ' + esc(x.보호자 || '-') + ' · 멍바디 ' + esc(x.멍바디요일 || '-') +
          ' · 촬영동의 ' + esc(x.촬영동의 || '-') + '</div></a>';
      });
      html += '</div>';
      $('#dgBody').outerHTML = d.dogs.length ? html : '<div class="empty">조건에 맞는 개체가 없습니다. <a href="#/dogs/new">+ 개체 등록</a></div>';
    });
  };
  $('#dogQ').addEventListener('input', function () { clearTimeout(window._dq); window._dq = setTimeout(load, 250); });
  load();
}

/* 6. 개체 카드 */
function kv(k, val) { return '<div class="k">' + esc(k) + '</div><div>' + (val === null || val === undefined || val === '' ? '-' : String(val)) + '</div>'; }

function viewDog(id) {
  var v = $('#view');
  v.innerHTML = pageHead('개체 카드', 'loading', '<a class="btn sm" href="#/dogs">목록</a>') + '<div id="dBody" class="empty">불러오는 중…</div>';
  api('dog', { id: id }).then(function (d) {
    if (!d) return;
    var g = d.dog, own = d.owner, en = d.enroll || {};
    var html = pageHead(g.이름 + ' (' + g.견종 + ')',
      (g.별칭 ? '별칭 ' + g.별칭 + ' · ' : '') + g.dog_id + ' · ' + (en.사업부 || '-') + (en.요일 ? ' · ' + en.요일 : ''),
      '<a class="btn sm" href="#/dogs">목록</a>' +
      '<a class="btn sm primary" href="#/dogs/' + esc(g.dog_id) + '/edit">프로필 수정</a>' +
      '<a class="btn sm" href="#/bodycheck/' + esc(g.dog_id) + '">멍바디 입력</a>');
    /* v1.5.0 — 현 이용서비스 · 이슈 체크 · 장바구니 · 보호자 뷰 · 미용 */
    html += '<div class="card" style="padding:11px"><div class="row" style="margin-bottom:6px">' +
      '<b class="small">현 이용서비스</b> ' + (svcChips(d.현이용서비스) || '<span class="muted">없음</span>') +
      '<span class="spacer"></span>' +
      '<button class="btn sm" id="dgIssue">⚠️ 이슈 체크</button>' +
      '<a class="btn sm" href="#/cart">🛒 장바구니' + (d.미결제 ? ' ' + money(d.미결제) : '') + '</a>' +
      '<a class="btn sm" href="#/salon">✂️ 미용 예약</a>' +
      '<button class="btn sm" id="dgGuardian">보호자 뷰</button></div>';
    if (d.issues && d.issues.length) {
      html += '<div class="dotline"></div>' + d.issues.map(function (it) {
        return '<div class="cart-line"><span class="chip bad">' + esc(it.구분) + '</span> <b>' + esc(it.사유) + '</b>' +
          '<span class="muted">' + esc(it.날짜) + ' · ' + esc(it.심각도) + ' · ' + esc(it.상태) +
          (it.내부메모 ? ' · ' + esc(it.내부메모) : '') + '</span></div>';
      }).join('');
    }
    if (d.cart && d.cart.lines.length) {
      html += '<div class="dotline"></div><div class="muted"><b>미결제 ' + d.cart.건수 + '건 · ' + money(d.cart.합계) + '원</b></div>' +
        d.cart.lines.map(function (l) {
          return '<div class="cart-line"><span class="muted">' + esc(l.날짜) + '</span> ' + esc(l.항목명) +
            (l.할인액 ? ' <span class="muted">할인 ' + money(l.할인액) + '</span>' : '') +
            '<span class="spacer"></span>' + money(l.금액) + '원</div>';
        }).join('');
    }
    if (d.펫살롱 && d.펫살롱.다음) {
      html += '<div class="dotline"></div><div class="muted">다음 미용 · <b>' + esc(d.펫살롱.다음.날짜) + ' ' + esc(d.펫살롱.다음.시작) +
        '</b> ' + esc(d.펫살롱.다음.메뉴) + ' · ' + esc(d.펫살롱.다음.미용사) + '</div>';
    }
    if (d.미용기록 && d.미용기록.length) {
      html += '<div class="dotline"></div>' + d.미용기록.slice(0, 3).map(function (r) {
        return '<div class="muted">' + esc(r.날짜) + ' 미용 · ' + esc(r.승인상태) + (r.코멘트 ? ' · “' + esc(r.코멘트) + '”' : '') + '</div>';
      }).join('');
    }
    html += '</div>';

    // 투약 배지 — 있으면 최상단 경고 카드
    if (g.투약여부 === '있음') {
      html += '<div class="card" style="border-color:#F3BFBF;background:#FDECEC;margin-bottom:12px">' +
        '<div class="card-t" style="color:#C80808"><span class="dot" style="background:#C80808"></span>💊 투약 중 — 급여 전 반드시 확인</div>' +
        '<div class="kv">' + kv('약물명', g.약물명) + kv('1회 용량·방법', [g.투약용량, g.투약방법].filter(function (x) { return x; }).join(' / ')) +
        kv('투약 시간', g.투약시간) + kv('보관', g.투약보관) + kv('주의', g.투약주의) + '</div></div>';
    } else {
      html += '<div class="row" style="margin-bottom:12px"><span class="chip">투약 없음</span>' +
        '<a class="btn sm ghost" href="#/dogs/' + esc(g.dog_id) + '/edit">투약 정보 입력</a></div>';
    }

    html += '<div class="grid g2">' +
      '<div class="card"><div class="card-t"><span class="dot"></span>프로필 · 기본정보</div>' +
      (g.사진URL ? '<div style="width:100%;max-width:220px;aspect-ratio:4/5;border-radius:10px;overflow:hidden;margin-bottom:10px"><img src="' + esc(g.사진URL) + '" alt="' + esc(g.이름) + '" style="width:100%;height:100%;object-fit:cover"></div>' : '') +
      '<div class="kv">' +
      kv('견종', esc(g.견종)) +
      kv('성별/중성화', esc(g.성별) + ' / ' + esc(g.중성화)) +
      kv('생년월일', esc(g.생년월일)) +
      kv('체중구간', esc(g.체중구간)) +
      kv('동물등록번호', esc(g.동물등록번호)) +
      kv('급여사료', esc(g.급여사료)) +
      kv('알러지', esc(g.알러지)) +
      kv('주요질병', esc(g.주요질병)) +
      kv('배변', esc(g.배변)) +
      kv('양치', esc(g.양치)) +
      kv('멍바디 요일', esc(g.멍바디요일)) +
      kv('촬영·SNS 동의', esc(g.촬영동의) + ' / ' + esc(g.SNS동의)) +
      kv('등록일', esc(g.등록일)) +
      '</div></div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>월간 멍바디</div>' +
      (d.bodychecks.length ? '<table><thead><tr><th>날짜</th><th>체중</th><th>체온</th><th>판정</th></tr></thead><tbody>' +
        d.bodychecks.map(function (b) {
          return '<tr><td>' + esc(b.날짜.substring(5)) + '</td><td>' + esc(b.체중kg || '-') + '</td><td>' + esc(b.체온) + '</td>' +
            '<td><span class="chip ' + (b.판정 === '정상' ? 'ok' : b.판정 === '주의' ? 'warn' : 'bad') + '">' + esc(b.판정) + '</span></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="empty">기록 없음</div>') +
      '</div></div>';

    // 담당 선생님 한마디 타임라인 — 보호자에게 보이는 화면과 같다(내부피드백은 오지 않는다).
    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>담당 선생님 한마디' +
      '<span class="muted small">최근 ' + ((d.media || []).length) + '건</span></div>' +
      ((d.media && d.media.length) ? d.media.map(function (m) {
        return bubble({ 이름: (m.촬영자 && m.촬영자.이름) || m.코멘트작성자, 배지: m.촬영자 && m.촬영자.배지,
          코멘트: m.코멘트, slotLabel: m.slotLabel, 날짜: m.날짜 });
      }).join('') : '<div class="empty">아직 등록된 한마디가 없습니다. 4슬롯 업로드에서 담당 선생님이 한 줄 남길 수 있어요.</div>') +
      '<div class="tb-preview" style="margin-left:0">보호자 타임라인에 이렇게 보입니다.</div></div>';

    // 배식·급여 상세
    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>배식·급여</div><div class="kv">' +
      kv('사료 종류', esc(g.사료종류 || g.급여사료)) + kv('간식', esc(g.간식)) +
      kv('1회 급여량', esc(g['1회급여량'])) + kv('급여 횟수', esc(g.급여횟수)) +
      kv('급여 시간', esc(g.급여시간)) + kv('급수 주의', esc(g.급수주의)) +
      kv('금기 음식', esc(g.금기음식 || g.알러지)) + kv('사료 지참', esc(g.사료지참)) + '</div></div>';

    // 보호자 (1:N)
    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>보호자' +
      (own ? ' <span class="muted small">' + esc(own.owner_id) + ' · 개체 ' + own.dog_count + '마리</span>' +
        '<a class="btn sm ghost" style="margin-left:auto" href="#/owners/' + esc(own.owner_id) + '">보호자 상세</a>' : '') + '</div>';
    if (!own) html += '<div class="empty">연결된 보호자가 없습니다. <a href="#/dogs/' + esc(g.dog_id) + '/edit">프로필 수정</a>에서 연결하세요.</div>';
    else {
      html += '<div class="kv">' + kv('이름', esc(own.이름)) + kv('연락처(알림톡 키)', esc(own.알림톡수신키 || own.연락처)) +
        kv('이메일', esc(own.이메일)) + kv('비상연락', esc(own.비상연락)) +
        kv('주소', esc((own.zone ? '[' + own.zone + '] ' : '') + own.주소)) +
        kv('현금영수증', esc(own.현금영수증번호)) +
        kv('동의', '촬영 ' + esc(own.사진동의 || '-') + ' · 마케팅 ' + esc(own.마케팅동의 || '-') + ' · 알림톡 ' + esc(own.알림톡동의 || '-')) +
        '</div>';
      var others = (own.dogs || []).filter(function (x) { return x.dog_id !== g.dog_id; });
      html += '<div class="dotline"></div><div class="small muted">이 보호자의 다른 개체 ' + others.length + '마리</div>';
      html += others.length
        ? '<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">' + others.map(function (x) {
            return '<a class="chip" href="#/dogs/' + esc(x.dog_id) + '">' + esc(x.이름) + ' · ' + esc(x.상태) + (x.투약여부 === '있음' ? ' 💊' : '') + '</a>';
          }).join('') + '</div>'
        : '<div class="muted small">없음</div>';
      html += '<div style="margin-top:8px"><a class="btn sm" href="#/dogs/new?owner=' + esc(own.owner_id) + '">+ 이 보호자에 개체 추가</a></div>';
    }
    html += '</div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>프리노트 (내부)</div>' +
      '<div id="noteList">' + (d.notes.length ? d.notes.map(function (n) {
        return '<div class="list-item"><div class="muted" style="width:82px">' + esc(n.날짜.substring(5)) + '</div><div style="flex:1">' + esc(n.메모) + '</div></div>';
      }).join('') : '<div class="empty">메모 없음</div>') + '</div>' +
      '<div class="row" style="margin-top:8px"><input id="noteIn" type="text" placeholder="관찰 메모 추가" style="flex:1">' +
      '<button class="btn sm primary" id="noteGo">추가</button></div></div>';
    $('#view').innerHTML = html;
    if ($('#dgIssue')) $('#dgIssue').onclick = function () { issueModal(g.dog_id); };
    if ($('#dgGuardian')) $('#dgGuardian').onclick = function () {
      guard(api('guardian_link', { dog_id: g.dog_id })).then(function (r) {
        copyText(r.url); toast('보호자 링크를 복사했습니다'); window.open(r.url, '_blank');
      });
    };
    $('#noteGo').onclick = function () {
      var memo = $('#noteIn').value.trim();
      if (!memo) return;
      api('dog_note', { dog_id: g.dog_id, memo: memo, date: todayStr() }).then(function (r) {
        if (r) { toast('메모 저장'); viewDog(g.dog_id); }
      }).catch(function () {});
    };
  });
}

/* 6-1. 개체 등록 · 프로필 수정 (멍바디 노트 정본) */
var DOG_OPTS = {
  weight: ['~8', '~12', '~16', '~20', '~24', '24+'],
  status: ['재원', '휴원', '졸업', '체험'],
  sex: ['수', '암'],
  neuter: ['Y', 'N'],
  potty: ['실외', '실내', '둘다'],
  brush: ['안해요', '주1-2회', '주3회 이상', '매일'],
  bodyday: ['월', '화', '수', '목', '금', '토'],
  yn: ['Y', 'N', '미확인'],
  dept: ['유치원', '호텔'],
  pickup: ['N', '픽업'],
  medyn: ['없음', '있음'],
  bring: ['센터 급식', '지참', '혼합']
};
function optHtml(list, cur) {
  return list.map(function (x) {
    return '<option value="' + esc(x) + '"' + (String(cur || '') === x ? ' selected' : '') + '>' + esc(x) + '</option>';
  }).join('');
}

/* 저장용 썸네일: 시트 셀 1개 50,000자 한도 안에 들어오도록 단계적으로 줄인다. */
function shrinkDataUrl(dataUrl, limit) {
  return new Promise(function (resolve) {
    var img = new Image();
    img.onload = function () {
      var ladder = [[360, 0.72], [340, 0.68], [320, 0.62], [300, 0.58], [280, 0.52], [260, 0.46], [240, 0.4], [210, 0.35]];
      for (var i = 0; i < ladder.length; i++) {
        var maxSide = ladder[i][0], q = ladder[i][1];
        var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        var w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        var url = c.toDataURL('image/jpeg', q);
        if (url.length <= limit) { resolve({ dataUrl: url, w: w, h: h, bytes: Math.round(url.length * 0.75), chars: url.length }); return; }
      }
      resolve(null);
    };
    img.onerror = function () { resolve(null); };
    img.src = dataUrl;
  });
}

function viewDogForm(id, presetOwner) {
  var isNew = !id;
  var v = $('#view');
  v.innerHTML = pageHead(isNew ? '개체 등록' : '프로필 수정', '멍바디 노트 정본 · 배식·투약 · 보호자 1:N',
    '<a class="btn sm" href="' + (isNew ? '#/dogs' : '#/dogs/' + esc(id)) + '">취소</a>') + '<div id="dfBody" class="empty">불러오는 중…</div>';

  (isNew ? Promise.resolve(null) : api('dog', { id: id })).then(function (d) {
    var g = (d && d.dog) || {}, own = (d && d.owner) || null, en = (d && d.enroll) || {};
    var ownerId = (own && own.owner_id) || '';
    var photo = g.사진URL || '';

    var html = '<div class="grid g2">';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>프로필 사진</div>' +
      '<div class="row" style="gap:14px;align-items:flex-start">' +
      '<div id="dfPhotoPrev" style="width:120px;height:150px;border-radius:12px;background:#F4EEF0;overflow:hidden;display:flex;align-items:center;justify-content:center;flex:0 0 120px">' +
      (photo ? '<img src="' + esc(photo) + '" alt="" style="width:100%;height:100%;object-fit:cover">' : '<span class="muted small">사진 없음</span>') + '</div>' +
      '<div style="flex:1;min-width:0">' +
      '<label class="f"><span class="l">사진 업로드</span><input id="dfPhoto" type="file" accept="image/*"></label>' +
      '<label class="f"><span class="l">크롭 비율</span><select id="dfRatio"><option value="4:5">4:5 (기본)</option><option value="1:1">1:1 정방형</option></select></label>' +
      '<div id="dfPhotoInfo" class="muted small">업로드 시 자동 크롭 + 자동 밝기 보정 후 저장됩니다.</div>' +
      '</div></div></div>';

    html += '<div class="card"><div class="card-t"><span class="dot"></span>기본정보</div><div class="grid g2">' +
      '<label class="f"><span class="l">이름 *</span><input id="dfName" type="text" value="' + esc(g.이름 || '') + '" placeholder="예: 보리"></label>' +
      '<label class="f"><span class="l">별칭</span><input id="dfAlias" type="text" value="' + esc(g.별칭 || '') + '"></label>' +
      '<label class="f"><span class="l">견종</span><input id="dfBreed" type="text" value="' + esc(g.견종 || '') + '" placeholder="예: 푸들"></label>' +
      '<label class="f"><span class="l">생년월일</span><input id="dfBirth" type="date" value="' + esc(g.생년월일 || '') + '"></label>' +
      '<label class="f"><span class="l">성별</span><select id="dfSex">' + optHtml(DOG_OPTS.sex, g.성별) + '</select></label>' +
      '<label class="f"><span class="l">중성화</span><select id="dfNeuter">' + optHtml(DOG_OPTS.neuter, g.중성화) + '</select></label>' +
      '<label class="f"><span class="l">체중구간</span><select id="dfWeight">' + optHtml(DOG_OPTS.weight, g.체중구간) + '</select></label>' +
      '<label class="f"><span class="l">상태</span><select id="dfStatus">' + optHtml(DOG_OPTS.status, g.상태 || '재원') + '</select></label>' +
      '<label class="f"><span class="l">동물등록번호</span><input id="dfRegNo" type="text" value="' + esc(g.동물등록번호 || '') + '"></label>' +
      '<label class="f"><span class="l">등록일</span><input id="dfRegDate" type="date" value="' + esc(g.등록일 || todayStr()) + '"></label>' +
      '</div></div></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>생활·건강</div><div class="grid g2">' +
      '<label class="f"><span class="l">급여사료(대표)</span><input id="dfFood" type="text" value="' + esc(g.급여사료 || '') + '" placeholder="예: 로얄캐닌 미니"></label>' +
      '<label class="f"><span class="l">알러지</span><input id="dfAllergy" type="text" value="' + esc(g.알러지 || '') + '" placeholder="예: 닭고기"></label>' +
      '<label class="f"><span class="l">주요질병</span><input id="dfIll" type="text" value="' + esc(g.주요질병 || '') + '"></label>' +
      '<label class="f"><span class="l">배변</span><select id="dfPotty">' + optHtml(DOG_OPTS.potty, g.배변) + '</select></label>' +
      '<label class="f"><span class="l">양치</span><select id="dfBrush">' + optHtml(DOG_OPTS.brush, g.양치) + '</select></label>' +
      '<label class="f"><span class="l">멍바디 요일</span><select id="dfBodyDay">' + optHtml(DOG_OPTS.bodyday, g.멍바디요일) + '</select></label>' +
      '<label class="f"><span class="l">촬영동의</span><select id="dfPhotoC">' + optHtml(DOG_OPTS.yn, g.촬영동의 || '미확인') + '</select></label>' +
      '<label class="f"><span class="l">SNS동의</span><select id="dfSnsC">' + optHtml(DOG_OPTS.yn, g.SNS동의 || '미확인') + '</select></label>' +
      '</div><label class="f"><span class="l">메모</span><textarea id="dfMemo" rows="2">' + esc(g.메모 || '') + '</textarea></label></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>배식·급여 상세</div><div class="grid g2">' +
      '<label class="f"><span class="l">사료 종류</span><input id="dfFeedType" type="text" value="' + esc(g.사료종류 || '') + '" placeholder="제품명·배합"></label>' +
      '<label class="f"><span class="l">간식</span><input id="dfSnack" type="text" value="' + esc(g.간식 || '') + '" placeholder="예: 동결건조 닭가슴살"></label>' +
      '<label class="f"><span class="l">1회 급여량</span><input id="dfAmount" type="text" value="' + esc(g['1회급여량'] || '') + '" placeholder="예: 80g / 스푼 1"></label>' +
      '<label class="f"><span class="l">급여 횟수</span><input id="dfTimes" type="text" value="' + esc(g.급여횟수 || '') + '" placeholder="예: 2회"></label>' +
      '<label class="f"><span class="l">급여 시간대</span><input id="dfSched" type="text" value="' + esc(g.급여시간 || '') + '" placeholder="예: 09:00 / 18:00"></label>' +
      '<label class="f"><span class="l">사료 지참 여부</span><select id="dfBring">' + optHtml(DOG_OPTS.bring, g.사료지참) + '</select></label>' +
      '<label class="f"><span class="l">급수 주의</span><input id="dfWater" type="text" value="' + esc(g.급수주의 || '') + '" placeholder="예: 식후 30분 제한"></label>' +
      '<label class="f"><span class="l">금기 음식·알러지</span><input id="dfForbid" type="text" value="' + esc(g.금기음식 || '') + '" placeholder="예: 닭고기·양파"></label>' +
      '</div></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>투약 정보</div><div class="grid g2">' +
      '<label class="f"><span class="l">투약 여부</span><select id="dfMedUse">' + optHtml(DOG_OPTS.medyn, g.투약여부 || '없음') + '</select></label>' +
      '<label class="f"><span class="l">약물명</span><input id="dfDrug" type="text" value="' + esc(g.약물명 || '') + '"></label>' +
      '<label class="f"><span class="l">1회 용량·방법</span><input id="dfDose" type="text" value="' + esc(g.투약용량 || '') + '" placeholder="예: 2.5mg 1정"></label>' +
      '<label class="f"><span class="l">투약 방법</span><input id="dfMethod" type="text" value="' + esc(g.투약방법 || '') + '" placeholder="예: 경구, 식후"></label>' +
      '<label class="f"><span class="l">투약 시간대</span><input id="dfMedTime" type="text" value="' + esc(g.투약시간 || '') + '" placeholder="예: 식후 / 12:00 / 18:00"></label>' +
      '<label class="f"><span class="l">보관 방법</span><input id="dfStore" type="text" value="' + esc(g.투약보관 || '') + '" placeholder="예: 냉장"></label>' +
      '</div><label class="f"><span class="l">투약 주의사항</span><input id="dfCaution" type="text" value="' + esc(g.투약주의 || '') + '" placeholder="예: 구토 시 즉시 보고"></label>' +
      '<div class="muted small">투약 여부가 <b>있음</b>이면 개체 카드·타임라인 보드·업무보고 섹션3에 자동으로 표시됩니다.</div></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>보호자 (1:N 연결)</div>' +
      '<div id="dfOwnerCur" class="muted small" style="margin-bottom:6px">' + (own ? '연결됨 · ' + esc(own.owner_id) + ' ' + esc(own.이름) + ' (개체 ' + own.dog_count + '마리)' : '연결된 보호자 없음') + '</div>' +
      '<label class="f"><span class="l">기존 보호자 검색</span><input id="dfOwnerQ" type="text" placeholder="이름·연락처·이메일로 검색"></label>' +
      '<div id="dfOwnerList" class="small" style="margin:6px 0"></div>' +
      '<div id="dfOwnerWarn" class="small"></div>' +
      '<button class="btn sm ghost" id="dfOwnerNew" style="margin:6px 0 12px">신규 보호자로 입력</button>' +
      '<div class="grid g2">' +
      '<label class="f"><span class="l">보호자 이름</span><input id="dfOName" type="text" value="' + esc(own ? own.이름 : '') + '"></label>' +
      '<label class="f"><span class="l">연락처 (알림톡 키)</span><input id="dfOPhone" type="text" value="' + esc(own ? own.연락처 : '') + '" placeholder="010-0000-0000"></label>' +
      '<label class="f"><span class="l">이메일</span><input id="dfOEmail" type="email" value="' + esc(own ? own.이메일 : '') + '"></label>' +
      '<label class="f"><span class="l">비상연락</span><input id="dfOEmergency" type="text" value="' + esc(own ? own.비상연락 : '') + '"></label>' +
      '<label class="f"><span class="l">현금영수증 구분</span><select id="dfOReceiptKind">' + optHtml(['미신청', '소득공제용', '지출증빙용'], (own && own.현금영수증구분) || '미신청') + '</select></label>' +
      '<label class="f"><span class="l">현금영수증 번호</span><input id="dfOReceipt" type="text" value="' + esc(own ? own.현금영수증번호 : '') + '"></label>' +
      '<label class="f"><span class="l">zone</span><input id="dfOZone" type="text" value="' + esc(own ? own.zone : '') + '" placeholder="Z1~Z4"></label>' +
      '<label class="f"><span class="l">주소</span><input id="dfOAddr" type="text" value="' + esc(own ? own.주소 : '') + '"></label>' +
      '<label class="f"><span class="l">사진동의</span><select id="dfOCPhoto">' + optHtml(DOG_OPTS.yn, own ? own.사진동의 : '미확인') + '</select></label>' +
      '<label class="f"><span class="l">마케팅동의</span><select id="dfOCMkt">' + optHtml(DOG_OPTS.yn, own ? own.마케팅동의 : '미확인') + '</select></label>' +
      '<label class="f"><span class="l">알림톡 동의</span><select id="dfOTalk">' + optHtml(DOG_OPTS.yn, own ? own.알림톡동의 : '미확인') + '</select></label>' +
      '</div>' +
      '<label class="f"><span class="l">보호자 메모</span><input id="dfOMemo" type="text" value="' + esc(own ? own.메모 : '') + '"></label>' +
      '<div id="dfOwnerDogs" style="margin-top:8px"></div>' +
      '<div class="muted small">보호자는 연락처·이메일 기준으로 중복 등록되지 않습니다. 1명의 보호자에 여러 개체를 연결할 수 있습니다.</div></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>등록 (사업부)</div><div class="grid g2">' +
      '<label class="f"><span class="l">사업부</span><select id="dfDept">' + optHtml(DOG_OPTS.dept, en.사업부 || '유치원') + '</select></label>' +
      '<label class="f"><span class="l">요일</span><input id="dfDays" type="text" value="' + esc(en.요일 || '') + '" placeholder="예: 월,수,금"></label>' +
      '<label class="f"><span class="l">픽업여부</span><select id="dfPickup">' + optHtml(DOG_OPTS.pickup, en.픽업여부 || 'N') + '</select></label>' +
      '</div></div>';

    html += '<div class="row" style="margin-top:14px"><button class="btn primary" id="dfSave">' + (isNew ? '개체 등록' : '저장') + '</button>' +
      '<button class="btn ghost" id="dfCancel">취소</button></div>';

    $('#dfBody').outerHTML = '<div id="dfBody">' + html + '</div>';

    /* ---- 값 도우미 ---- */
    function val(id2) { var el = $('#' + id2); return el ? String(el.value || '').trim() : ''; }
    function setVal(id2, v2) { var el = $('#' + id2); if (el) el.value = v2 == null ? '' : v2; }

    /* ---- 사진 ---- */
    $('#dfPhoto').addEventListener('change', function () {
      var f = this.files && this.files[0];
      if (!f) return;
      toast('자동 크롭·밝기 보정 중…', 4000);
      processImage(f, { ratio: $('#dfRatio').value, max: 900 }).then(function (res) {
        return shrinkDataUrl(res.dataUrl, 42000).then(function (small) {
          if (!small) { toast('사진을 줄이지 못했습니다. 다른 사진으로 시도해 주세요.'); return; }
          photo = small.dataUrl;
          $('#dfPhotoPrev').innerHTML = '<img src="' + esc(photo) + '" alt="" style="width:100%;height:100%;object-fit:cover">';
          $('#dfPhotoInfo').innerHTML = '<span class="chip ok">자동 크롭 ' + esc(res.ratio) + '</span> ' +
            '<span class="chip ok">밝기 ' + esc(res.brightness) + '</span> ' +
            '<span class="chip">' + small.w + '×' + small.h + ' · ' + Math.round(small.bytes / 1024) + 'KB</span>';
          toast('사진 보정 완료 (' + res.brightness + ')');
        });
      }).catch(function (e) { toast('사진 처리 실패: ' + e.message); });
    });

    /* ---- 보호자 검색/선택 ---- */
    var curOwner = own;
    function paintOwnerDogs(o) {
      var box = $('#dfOwnerDogs');
      if (!o || !o.dogs || !o.dogs.length) { box.innerHTML = ''; return; }
      var others = o.dogs.filter(function (x) { return x.dog_id !== id; });
      box.innerHTML = '<div class="small muted">이 보호자의 개체 ' + o.dogs.length + '마리' + (others.length ? ' (이 개체 제외 ' + others.length + ')' : '') + '</div>' +
        '<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">' + o.dogs.map(function (x) {
          return '<a class="chip' + (x.dog_id === id ? ' pink' : '') + '" href="#/dogs/' + esc(x.dog_id) + '">' + esc(x.이름) + ' · ' + esc(x.상태) + (x.투약여부 === '있음' ? ' 💊' : '') + '</a>';
        }).join('') + '</div>';
    }
    function applyOwner(o) {
      curOwner = o; ownerId = o.owner_id;
      setVal('dfOName', o.이름); setVal('dfOPhone', o.연락처); setVal('dfOEmail', o.이메일);
      setVal('dfOEmergency', o.비상연락); setVal('dfOReceipt', o.현금영수증번호); setVal('dfOReceiptKind', o.현금영수증구분 || '미신청');
      setVal('dfOZone', o.zone); setVal('dfOAddr', o.주소); setVal('dfOMemo', o.메모);
      setVal('dfOCPhoto', o.사진동의 || '미확인'); setVal('dfOCMkt', o.마케팅동의 || '미확인');
      setVal('dfOTalk', o.알림톡동의 || '미확인');
      $('#dfOwnerCur').innerHTML = '연결됨 · <b>' + esc(o.owner_id) + ' ' + esc(o.이름) + '</b> (개체 ' + o.dog_count + '마리)';
      $('#dfOwnerList').innerHTML = '';
      $('#dfOwnerWarn').innerHTML = '';
      paintOwnerDogs(o);
    }
    if (own) paintOwnerDogs(own);
    if (presetOwner && !own) {
      api('owner', { id: presetOwner }).then(function (r) { if (r && r.owner) applyOwner(r.owner); }).catch(function () {});
    }
    $('#dfOwnerQ').addEventListener('input', function () {
      var kw = this.value.trim();
      clearTimeout(window._owq);
      if (!kw) { $('#dfOwnerList').innerHTML = ''; return; }
      window._owq = setTimeout(function () {
        api('owners', { q: kw }).then(function (r) {
          if (!r) return;
          if (!r.owners.length) { $('#dfOwnerList').innerHTML = '<div class="muted">일치하는 보호자가 없습니다. 아래에 신규 정보를 입력하세요.</div>'; return; }
          $('#dfOwnerList').innerHTML = r.owners.slice(0, 6).map(function (o) {
            return '<div class="list-item" data-own="' + esc(o.owner_id) + '" style="cursor:pointer"><div style="flex:1"><b>' + esc(o.이름) + '</b> ' +
              '<span class="muted">' + esc(o.연락처) + ' · ' + esc(o.이메일 || '-') + '</span></div>' +
              '<span class="chip">' + o.dog_count + '마리</span></div>';
          }).join('');
          $$('[data-own]').forEach(function (el) {
            el.onclick = function () {
              var oid = el.getAttribute('data-own');
              api('owner', { id: oid }).then(function (rr) { if (rr && rr.owner) { applyOwner(rr.owner); toast('보호자 선택 · ' + rr.owner.이름); } });
            };
          });
        }).catch(function () {});
      }, 250);
    });
    $('#dfOwnerNew').onclick = function () {
      curOwner = null; ownerId = '';
      ['dfOName', 'dfOPhone', 'dfOEmail', 'dfOEmergency', 'dfOReceipt', 'dfOZone', 'dfOAddr', 'dfOMemo'].forEach(function (k2) { setVal(k2, ''); });
      setVal('dfOReceiptKind', '미신청');
      setVal('dfOCPhoto', '미확인'); setVal('dfOCMkt', '미확인'); setVal('dfOTalk', '미확인');
      $('#dfOwnerCur').innerHTML = '신규 보호자로 입력합니다.';
      $('#dfOwnerList').innerHTML = ''; $('#dfOwnerWarn').innerHTML = ''; $('#dfOwnerDogs').innerHTML = '';
      $('#dfOName').focus();
    };
    // 연락처 중복 실시간 경고(다른 보호자)
    $('#dfOPhone').addEventListener('blur', function () {
      var digits = this.value.replace(/[^0-9]/g, '');
      if (digits.length < 7) { $('#dfOwnerWarn').innerHTML = ''; return; }
      api('owners', { q: digits }).then(function (r) {
        if (!r) return;
        var hit = r.owners.filter(function (o) { return o.owner_id !== ownerId; })[0];
        $('#dfOwnerWarn').innerHTML = hit
          ? '<span class="chip warn">이미 등록된 보호자: ' + esc(hit.이름) + ' (' + esc(hit.owner_id) + ') — 위 검색에서 선택하세요. 그대로 저장하면 중복으로 차단됩니다.</span>'
          : '';
      }).catch(function () {});
    });

    /* ---- 저장 ---- */
    $('#dfSave').onclick = function () {
      var oName = val('dfOName'), oPhone = val('dfOPhone'), oEmail = val('dfOEmail');
      if (!val('dfName')) { toast('개체 이름을 입력해 주세요.'); $('#dfName').focus(); return; }
      if (!ownerId && (oPhone || oEmail) && !oName) { toast('보호자 이름을 입력해 주세요.'); $('#dfOName').focus(); return; }
      if (!ownerId && oName && !oPhone && !oEmail) { toast('보호자 연락처 또는 이메일을 입력해 주세요.'); $('#dfOPhone').focus(); return; }
      var p = {
        dog_id: id || '',
        '이름': val('dfName'), '별칭': val('dfAlias'), '견종': val('dfBreed'),
        '생년월일': val('dfBirth'), '성별': val('dfSex'), '중성화': val('dfNeuter'),
        '체중구간': val('dfWeight'), '동물등록번호': val('dfRegNo'), '사진URL': photo,
        '등록일': val('dfRegDate'), '상태': val('dfStatus'), '멍바디요일': val('dfBodyDay'),
        '촬영동의': val('dfPhotoC'), 'SNS동의': val('dfSnsC'),
        '급여사료': val('dfFood'), '알러지': val('dfAllergy'), '주요질병': val('dfIll'),
        '배변': val('dfPotty'), '양치': val('dfBrush'), '메모': val('dfMemo'),
        '사료종류': val('dfFeedType'), '간식': val('dfSnack'), '1회급여량': val('dfAmount'),
        '급여횟수': val('dfTimes'), '급여시간': val('dfSched'), '급수주의': val('dfWater'),
        '금기음식': val('dfForbid'), '사료지참': val('dfBring'),
        '투약여부': val('dfMedUse'), '약물명': val('dfDrug'), '투약용량': val('dfDose'),
        '투약방법': val('dfMethod'), '투약시간': val('dfMedTime'), '투약보관': val('dfStore'), '투약주의': val('dfCaution'),
        owner_id: ownerId,
        owner: {
          '이름': oName, '연락처': oPhone, '이메일': oEmail, '비상연락': val('dfOEmergency'),
          '현금영수증번호': val('dfOReceipt'), '현금영수증구분': val('dfOReceiptKind'), 'zone': val('dfOZone'), '주소': val('dfOAddr'),
          '사진동의': val('dfOCPhoto'), '마케팅동의': val('dfOCMkt'), '알림톡동의': val('dfOTalk'),
          '메모': val('dfOMemo')
        },
        enroll: { '사업부': val('dfDept'), '요일': val('dfDays'), '픽업여부': val('dfPickup') }
      };
      var btn = $('#dfSave'); btn.disabled = true; btn.textContent = '저장 중…';
      api('dog_save', p).then(function (r) {
        if (!r) return;
        var nid = r.dog.dog_id;
        toast(r.created ? '등록 완료 · ' + nid : '저장 완료 · ' + nid);
        location.hash = '#/dogs/' + nid;
        if (location.hash === '#/dogs/' + nid) { route(); }
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = isNew ? '개체 등록' : '저장';
        toast(e.message || '저장에 실패했습니다.');
      });
    };
    $('#dfCancel').onclick = function () { location.hash = isNew ? '#/dogs' : '#/dogs/' + id; };
  }).catch(function () {});
}

/* 6-2. 보호자 목록 */
function viewOwners() {
  var v = $('#view');
  v.innerHTML = pageHead('보호자', '연락처·동의·연결 개체 (1:N)',
    '<div class="row" style="gap:8px"><input id="owQ" type="text" placeholder="이름·연락처 검색" style="width:170px">' +
    '<a class="btn sm primary" href="#/owners/new">+ 보호자 등록</a></div>') + '<div id="owBody" class="empty">불러오는 중…</div>';
  var load = function () {
    swr('owners', { q: $('#owQ').value }, function (d) {
      if (!d) return;
      var html = '<div class="grid g2">';
      d.owners.forEach(function (o) {
        html += '<a class="card" href="#/owners/' + esc(o.owner_id) + '" style="display:block">' +
          '<div class="row"><div class="avatar">' + esc(initial(o.이름)) + '</div><div style="flex:1;min-width:0">' +
          '<div><b>' + esc(o.이름) + '</b> <span class="muted">' + esc(o.owner_id) + '</span></div>' +
          '<div class="muted">' + esc(o.연락처 || '-') + ' · ' + esc(o.email || o.이메일 || '-') + '</div></div>' +
          '<span class="chip">' + o.dog_count + '마리</span></div>' +
          '<div class="dotline"></div><div class="muted">' + (o.dogs.length ? o.dogs.map(function (x) { return esc(x.이름); }).join(', ') : '연결 개체 없음') + '</div></a>';
      });
      html += '</div>';
      $('#owBody').outerHTML = d.owners.length ? html : '<div class="empty">등록된 보호자가 없습니다.</div>';
    });
  };
  $('#owQ').addEventListener('input', function () { clearTimeout(window._owqq); window._owqq = setTimeout(load, 250); });
  load();
}

/* 6-3. 보호자 상세 */
function viewOwner(id) {
  var v = $('#view');
  v.innerHTML = pageHead('보호자', 'loading', '<a class="btn sm" href="#/owners">목록</a>') + '<div id="owD" class="empty">불러오는 중…</div>';
  api('owner', { id: id }).then(function (d) {
    if (!d) return;
    var o = d.owner;
    var html = pageHead(o.이름, o.owner_id + ' · 개체 ' + o.dog_count + '마리',
      '<a class="btn sm" href="#/owners">목록</a><a class="btn sm primary" href="#/owners/' + esc(o.owner_id) + '/edit">보호자 수정</a>' +
      '<a class="btn sm" href="#/dogs/new?owner=' + esc(o.owner_id) + '">+ 개체 추가</a>');
    html += '<div class="grid g2"><div class="card"><div class="card-t"><span class="dot"></span>연락·결제 정보</div><div class="kv">' +
      kv('연락처(알림톡 키)', esc(o.연락처)) + kv('비상연락', esc(o.비상연락)) + kv('이메일', esc(o.이메일)) +
      kv('현금영수증', esc(o.현금영수증번호)) + kv('주소', esc((o.zone ? '[' + o.zone + '] ' : '') + o.주소)) +
      kv('동의', '촬영 ' + esc(o.사진동의 || '-') + ' · 마케팅 ' + esc(o.마케팅동의 || '-') + ' · 알림톡 ' + esc(o.알림톡동의 || '-')) +
      kv('카카오 연동', esc(o.채널연동상태 || '-') + (o.kakao_id ? ' · ' + esc(o.kakao_id) : '')) +
      kv('메모', esc(o.메모)) + '</div></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>연결 개체 ' + o.dog_count + '마리</div>';
    if (!o.dogs.length) html += '<div class="empty">연결된 개체가 없습니다. <a href="#/dogs/new?owner=' + esc(o.owner_id) + '">+ 개체 추가</a></div>';
    else html += o.dogs.map(function (x) {
      var cm = (d.media || []).filter(function (mm) { return mm.dog_id === x.dog_id; })[0];
      return '<a class="list-item" href="#/dogs/' + esc(x.dog_id) + '" style="display:block">' +
        '<div class="row" style="gap:10px;flex-wrap:nowrap;align-items:flex-start"><div class="avatar">' + esc(initial(x.이름)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.견종) + ' · ' + esc(x.체중구간) + '</span></div>' +
        '<div class="muted">' + esc(x.dog_id) + ' · ' + esc(x.상태) + (x.투약여부 === '있음' ? ' · 💊 ' + esc(x.약물명 || '투약') : '') + '</div></div>' +
        '<span class="chip">카드</span></div>' +
        (cm ? bubble({ 이름: (cm.촬영자 && cm.촬영자.이름) || cm.코멘트작성자, 배지: cm.촬영자 && cm.촬영자.배지,
          코멘트: cm.코멘트, slotLabel: cm.slotLabel, 날짜: cm.날짜, small: true, compact: true }) : '') +
        '</a>';
    }).join('');
    html += '</div></div>';
    $('#owD').outerHTML = '<div id="owD">' + html + '</div>';
  });
}

/* 6-4. 보호자 등록·수정 */
function viewOwnerForm(id) {
  var isNew = !id;
  var v = $('#view');
  v.innerHTML = pageHead(isNew ? '보호자 등록' : '보호자 수정', '연락처·이메일 중복 방지 · 알림톡/카카오 키',
    '<a class="btn sm" href="#/owners">목록</a>') + '<div id="ofBody" class="empty">불러오는 중…</div>';
  (isNew ? Promise.resolve(null) : api('owner', { id: id })).then(function (d) {
    var o = (d && d.owner) || {};
    var html = '<div class="card"><div class="grid g2">' +
      '<label class="f"><span class="l">이름 *</span><input id="ofName" type="text" value="' + esc(o.이름 || '') + '"></label>' +
      '<label class="f"><span class="l">연락처 (알림톡 발송 키)</span><input id="ofPhone" type="text" value="' + esc(o.연락처 || '') + '" placeholder="010-0000-0000"></label>' +
      '<label class="f"><span class="l">이메일</span><input id="ofEmail" type="email" value="' + esc(o.이메일 || '') + '"></label>' +
      '<label class="f"><span class="l">비상연락</span><input id="ofEmergency" type="text" value="' + esc(o.비상연락 || '') + '"></label>' +
      '<label class="f"><span class="l">현금영수증 구분</span><select id="ofReceiptKind">' + optHtml(['미신청', '소득공제용', '지출증빙용'], o.현금영수증구분 || '미신청') + '</select></label>' +
      '<label class="f"><span class="l">현금영수증 번호</span><input id="ofReceipt" type="text" value="' + esc(o.현금영수증번호 || '') + '" placeholder="010-0000-0000 / 000-00-00000"></label>' +
      '<label class="f"><span class="l">zone</span><input id="ofZone" type="text" value="' + esc(o.zone || '') + '" placeholder="Z1~Z4"></label>' +
      '<label class="f"><span class="l">사진동의</span><select id="ofPhoto">' + optHtml(DOG_OPTS.yn, o.사진동의 || '미확인') + '</select></label>' +
      '<label class="f"><span class="l">마케팅동의</span><select id="ofMkt">' + optHtml(DOG_OPTS.yn, o.마케팅동의 || '미확인') + '</select></label>' +
      '<label class="f"><span class="l">알림톡 동의</span><select id="ofTalk">' + optHtml(DOG_OPTS.yn, o.알림톡동의 || '미확인') + '</select></label>' +
      '<label class="f"><span class="l">채널연동상태</span><input id="ofChannel" type="text" value="' + esc(o.채널연동상태 || '') + '" placeholder="예: 미연동 / 연동"></label>' +
      '<label class="f"><span class="l">kakao_id</span><input id="ofKakao" type="text" value="' + esc(o.kakao_id || '') + '" placeholder="카카오 로그인 연동 시 채움"></label>' +
      '<label class="f"><span class="l">카카오 연동키</span><input id="ofKakaoKey" type="text" value="' + esc(o.카카오연동키 || '') + '"></label>' +
      '</div>' +
      '<label class="f"><span class="l">주소</span><input id="ofAddr" type="text" value="' + esc(o.주소 || '') + '"></label>' +
      '<label class="f"><span class="l">메모</span><input id="ofMemo" type="text" value="' + esc(o.메모 || '') + '"></label>' +
      '<div id="ofWarn" class="small"></div>' +
      '<button class="btn primary block" id="ofSave" style="margin-top:10px">' + (isNew ? '보호자 등록' : '저장') + '</button>' +
      '<div class="muted small" style="margin-top:8px">연락처는 010-XXXX-XXXX로 정규화되어 저장되며, 4슬롯 영상·등하원·리포트 알림톡의 수신 키로 쓰입니다.</div></div>';
    $('#ofBody').outerHTML = '<div id="ofBody">' + html + '</div>';
    function val(k2) { var el = $('#' + k2); return el ? String(el.value || '').trim() : ''; }
    $('#ofPhone').addEventListener('blur', function () {
      var digits = this.value.replace(/[^0-9]/g, '');
      if (digits.length < 7) { $('#ofWarn').innerHTML = ''; return; }
      api('owners', { q: digits }).then(function (r) {
        if (!r) return;
        var hit = r.owners.filter(function (x) { return x.owner_id !== id; })[0];
        $('#ofWarn').innerHTML = hit ? '<span class="chip warn">이미 등록: ' + esc(hit.이름) + ' (' + esc(hit.owner_id) + ')</span>' : '';
      }).catch(function () {});
    });
    $('#ofSave').onclick = function () {
      if (!val('ofName')) { toast('이름을 입력해 주세요.'); return; }
      if (!val('ofPhone') && !val('ofEmail')) { toast('연락처 또는 이메일을 입력해 주세요.'); return; }
      api('owner_save', {
        owner_id: id || '', '이름': val('ofName'), '연락처': val('ofPhone'), '이메일': val('ofEmail'),
        '비상연락': val('ofEmergency'), '현금영수증번호': val('ofReceipt'), '현금영수증구분': val('ofReceiptKind'), 'zone': val('ofZone'),
        '주소': val('ofAddr'), '사진동의': val('ofPhoto'), '마케팅동의': val('ofMkt'),
        '알림톡동의': val('ofTalk'), '채널연동상태': val('ofChannel'), 'kakao_id': val('ofKakao'),
        '카카오연동키': val('ofKakaoKey'), '메모': val('ofMemo')
      }).then(function (r) {
        if (!r) return;
        toast(isNew ? '보호자 등록 · ' + r.owner_id : '저장 완료');
        location.hash = '#/owners/' + r.owner_id;
        if (location.hash === '#/owners/' + r.owner_id) route();
      }).catch(function (e) { toast(e.message || '저장에 실패했습니다.'); });
    };
  }).catch(function () {});
}

/* 6-5. 조직도 */
function viewOrg() {
  var v = $('#view');
  var canAdmin = state.user && state.user.canAdmin;
  v.innerHTML = pageHead('조직도', '대표 → 센터장·경영지원 → 팀·파트 (드래그로 조 이동)',
    canAdmin ? '<button class="btn sm primary" id="orgNew">+ 직원 등록</button>' : '') + '<div id="orgBody" class="empty">불러오는 중…</div>';
  loadOrg();
}
function loadOrg() {
  var p = (state.user && state.user.canLead) ? api('staff_list', {}) : api('staffs', {});
  p.then(function (d) {
    if (!d) return;
    window._orgList = d.staff || [];
    renderOrg(window._orgList);
  }).catch(function () {});
}
function staffChip(s, canAdmin) {
  return '<div class="org-chip' + (isLeadRole(s.역할) ? ' lead' : '') + '" data-sid="' + esc(s.staff_id) + '"' + (canAdmin ? ' draggable="true"' : '') + '>' +
    '<div class="row" style="gap:6px"><b>' + esc(s.이름) + '</b>' +
    '<span class="who-tag">' + esc(s.직급군 || (isLeadRole(s.역할) ? '팀장급' : '일반사원')) + '</span>' +
    '<span class="muted small" style="margin-left:auto">' + esc(s.등급 || '') + '</span></div>' +
    '<div class="muted small">' + esc(s.호칭 || s.직위 || '-') + ' · ' + esc(s.파트 || '-') +
    (s.상태 && s.상태 !== '재직' ? ' · <b style="color:#C80808">' + esc(s.상태) + '</b>' : '') + '</div></div>';
}
function renderOrg(list) {
  var canAdmin = state.user && state.user.canAdmin;
  var top = list.filter(function (s) { return s.역할 === '대표' || s.역할 === '센터장'; });
  var others = list.filter(function (s) { return s.역할 !== '대표'; });
  var h = '<div class="card" style="margin-bottom:12px"><div class="card-t"><span class="dot"></span>대표 · 센터장</div>' +
    '<div class="row" style="gap:10px;flex-wrap:wrap">' + top.map(function (s) {
      return '<div style="flex:1;min-width:200px">' + staffChip(s, canAdmin) + '</div>';
    }).join('') + '</div></div>';
  h += '<div class="grid g3">';
  groupByTeam(others).forEach(function (g) {
    h += '<div class="org-team" data-team="' + esc(g.team) + '"><div class="duty-zone-h">' + esc(g.team) + ' <span class="muted">' + g.members.length + '명</span></div><div class="org-team-b">' +
      g.members.map(function (s) { return staffChip(s, canAdmin); }).join('') + '</div></div>';
  });
  h += '</div>';
  if (canAdmin) h += '<div class="muted small" style="margin-top:10px">카드를 다른 조 카드로 끌어다 놓으면 소속 팀이 바뀝니다. 카드를 누르면 직위·역할·등급·승인슬롯·PIN을 수정할 수 있습니다.</div>';
  $('#orgBody').outerHTML = '<div id="orgBody">' + h + '</div>';
  bindOrg();
}
function bindOrg() {
  var canAdmin = state.user && state.user.canAdmin;
  $('#orgNew') && ($('#orgNew').onclick = function () { staffModal(null); });
  $$('.org-chip').forEach(function (chip) {
    chip.onclick = function () {
      location.hash = '#/staff/' + chip.getAttribute('data-sid');
    };
    if (canAdmin) chip.addEventListener('dragstart', function (e) {
      e.dataTransfer.setData('text/plain', chip.getAttribute('data-sid'));
    });
  });
  $$('.org-team').forEach(function (z) {
    if (!canAdmin) return;
    z.addEventListener('dragover', function (e) { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', function () { z.classList.remove('over'); });
    z.addEventListener('drop', function (e) {
      e.preventDefault(); z.classList.remove('over');
      var sid = e.dataTransfer.getData('text/plain');
      if (!sid) return;
      api('staff_save', { staff_id: sid, '팀': z.getAttribute('data-team'), reason: '조직도에서 조 이동' })
        .then(function (r) { if (r) { toast('조 이동 · ' + z.getAttribute('data-team')); loadOrg(); } })
        .catch(function (e2) { toast(e2.message || '이동 실패'); });
    });
  });
}
function staffModal(st) {
  var isNew = !st;
  st = st || {};
  var m = modal('<h3>' + (isNew ? '직원 등록' : '직원 정보 · ' + esc(st.이름)) + '</h3>' +
    '<div class="grid g2">' +
    '<label class="f"><span class="l">이름 *</span><input id="stName" type="text" value="' + esc(st.이름 || '') + '"></label>' +
    '<label class="f"><span class="l">호칭</span><input id="stNick" type="text" value="' + esc(st.호칭 || '') + '"></label>' +
    '<label class="f"><span class="l">직위</span><input id="stPos" type="text" value="' + esc(st.직위 || '') + '"></label>' +
    '<label class="f"><span class="l">역할(권한)</span><select id="stRole">' + optHtml(['크루', '팀장', '실장', '센터장', '대표', '대표원장', '경영지원', '기사'], st.역할 || '크루') + '</select></label>' +
    '<label class="f"><span class="l">파트</span><input id="stPart" type="text" value="' + esc(st.파트 || '') + '"></label>' +
    '<label class="f"><span class="l">팀(조)</span><input id="stTeam" type="text" value="' + esc(st.팀 || '') + '"></label>' +
    '<label class="f"><span class="l">운용등급</span><select id="stGrade">' + optHtml(['G0', 'G1', 'G2', 'G3'], st.등급 || 'G0') + '</select></label>' +
    '<label class="f"><span class="l">승인슬롯 (쉼표)</span><input id="stSlots" type="text" value="' + esc(st.승인슬롯 || '') + '" placeholder="케어오픈,운전"></label>' +
    '<label class="f"><span class="l">입사일</span><input id="stHire" type="date" value="' + esc(st.입사일 || '') + '"></label>' +
    '<label class="f"><span class="l">연락처</span><input id="stPhone" type="text" value="' + esc(st.연락처 || '') + '"></label>' +
    '<label class="f"><span class="l">계정 상태</span><select id="stState">' + optHtml(['재직', '승인', '중지', '퇴사'], st.상태 || '재직') + '</select></label>' +
    '<label class="f"><span class="l">기본근무</span><input id="stBase" type="text" value="' + esc(st.기본근무 || '') + '" placeholder="케어"></label>' +
    '<label class="f"><span class="l">근무요일 (예: 월수금)</span><input id="stDays" type="text" value="' + esc(st.근무요일 || '') + '" placeholder="월수금"></label>' +
    '<label class="f"><span class="l">출근기준 (비우면 자동)</span><input id="stBaseTime" type="time" value="' + esc(st.출근기준 || '') + '"></label>' +
    '<label class="f"><span class="l">퇴사예정일</span><input id="stLeave" type="date" value="' + esc(st.퇴사예정일 || '') + '"></label>' +
    '<label class="f"><span class="l">PIN (앱 로그인)</span><input id="stPin" type="text" value="' + esc(isNew ? '0000' : (st.PIN || '')) + '" placeholder="4자리"></label>' +
    '<label class="f"><span class="l">계약형태</span><select id="stContract">' + optHtml(['정규직', '계약직', '단시간', '프리랜서'], st.계약형태 || '정규직') + '</select></label>' +
    '<label class="f"><span class="l">주 소정근로시간</span><input id="stHours" type="number" min="1" max="52" value="' + esc(st.주소정근로시간 || 40) + '"></label>' +
    '<label class="f"><span class="l">급여형태</span><select id="stPayType">' + optHtml(['월급', '시급'], st.급여형태 || '월급') + '</select></label>' +
    '<label class="f"><span class="l">기준급여 (월급/시급)</span><input id="stPay" type="number" min="0" value="' + esc(st.기준급여 || '') + '" placeholder="2400000"></label>' +
    '<label class="f"><span class="l">최초근무시작일 (계약직·인턴 포함)</span><input id="stFirst" type="date" value="' + esc(st.최초근무시작일 || '') + '"></label>' +
    '<label class="f"><span class="l">중간 퇴직금 정산</span><select id="stSettled">' + optHtml(['N', 'Y'], st.중간퇴직금정산여부 || 'N') + '</select></label>' +
    '</div>' +
    (isNew ? '' : '<label class="f" style="margin-top:6px"><input type="checkbox" id="stReset"> <span class="small">PIN 초기화(0000)</span></label>') +
    '<button class="btn primary block" id="stGo" style="margin-top:10px">' + (isNew ? '등록' : '저장') + '</button>');
  m.querySelector('#stGo').onclick = function () {
    var p = {
      staff_id: st.staff_id || '', '이름': m.querySelector('#stName').value.trim(),
      '호칭': m.querySelector('#stNick').value.trim(), '직위': m.querySelector('#stPos').value.trim(),
      '역할': m.querySelector('#stRole').value, '파트': m.querySelector('#stPart').value.trim(),
      '팀': m.querySelector('#stTeam').value.trim(), '운용등급': m.querySelector('#stGrade').value,
      '승인슬롯': m.querySelector('#stSlots').value.trim(), '입사일': m.querySelector('#stHire').value,
      '연락처': m.querySelector('#stPhone').value.trim(), '상태': m.querySelector('#stState').value,
      'PIN': m.querySelector('#stPin').value.trim(),
      '기본근무': m.querySelector('#stBase').value.trim(), '근무요일': m.querySelector('#stDays').value.trim(),
      '출근기준': m.querySelector('#stBaseTime').value, '퇴사예정일': m.querySelector('#stLeave').value,
      '계약형태': m.querySelector('#stContract').value, '주소정근로시간': m.querySelector('#stHours').value,
      '급여형태': m.querySelector('#stPayType').value, '기준급여': m.querySelector('#stPay').value,
      '최초근무시작일': m.querySelector('#stFirst').value, '중간퇴직금정산여부': m.querySelector('#stSettled').value
    };
    if (!isNew && m.querySelector('#stReset').checked) p.pin_reset = '1';
    api('staff_save', p).then(function (r) {
      if (!r) return;
      toast(isNew ? '직원 등록 · ' + r.staff_id : '저장 완료');
      closeModal(); loadOrg();
    }).catch(function (e) { toast(e.message || '저장 실패'); });
  };
}

/* 6-6. 온보딩 · OJT */
function viewOnboarding() {
  var v = $('#view');
  v.innerHTML = pageHead('온보딩 · OJT', '1~4주차 + 수습 1개월 종합 · 팀장 확인 → 경영지원 제출', '') + '<div id="ojtBody" class="empty">불러오는 중…</div>';
  api('onboarding', {}).then(function (d) {
    if (!d) return;
    window._ojt = d;
    var first = (d.mine[0] && d.mine[0].주차) || '1주차';
    renderOjt(d, first);
  }).catch(function () {});
}
function ojtStatusChip(st) {
  var c = st === '최종완료' ? 'ok' : st === '보완요청' ? 'bad' : st === '작성중' ? '' : 'warn';
  return '<span class="chip ' + c + '">' + esc(st || '작성중') + '</span>';
}
function renderOjt(d, week) {
  window._ojtWeek = week;
  var mine = d.mine.filter(function (x) { return x.주차 === week; })[0] || null;
  var items = d.checklist[week] || [];
  var checked = (mine && mine.체크) || {};
  var h = '<div class="card"><div class="card-t"><span class="dot"></span>내 OJT 보고서 <span class="muted small">' + esc(d.me.이름) + ' · ' + esc(d.me.팀 || d.me.파트 || '') + ' · ' + esc(d.me.등급 || '') + '</span></div>';
  h += '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px">' + d.weeks.map(function (w) {
    var has = d.mine.filter(function (x) { return x.주차 === w; }).length;
    return '<button class="btn sm' + (w === week ? ' primary' : '') + '" data-ojtw="' + esc(w) + '">' + esc(w) + (has ? ' ●' : '') + '</button>';
  }).join('') + '</div>';
  if (mine) h += '<div class="row" style="gap:6px;margin-bottom:8px">' + ojtStatusChip(mine.상태) +
    (mine.팀장코멘트 ? '<span class="muted small">팀장 코멘트: ' + esc(mine.팀장코멘트) + '</span>' : '') + '</div>';
  if (items.length) h += '<div class="small muted" style="margin-bottom:4px">교육항목 체크</div>';
  items.forEach(function (it) {
    h += '<label class="list-item" style="cursor:pointer"><input type="checkbox" data-ojt-item="' + esc(it) + '"' + (checked[it] ? ' checked' : '') + ' style="width:auto"> <span>' + esc(it) + '</span></label>';
  });
  h += '<label class="f" style="margin-top:10px"><span class="l">보고 내용 (배운 점·과제·건의)</span><textarea id="ojtBodyIn" rows="4">' + esc(mine ? mine.보고내용 : '') + '</textarea></label>' +
    '<div class="row"><button class="btn" id="ojtSave">임시저장</button><button class="btn primary" id="ojtSubmit">제출 (팀장 확인 요청)</button></div></div>';

  if (d.canLead) {
    var pend = d.team.filter(function (x) { return x.상태 === '팀장대기' || x.상태 === '작성중'; });
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>팀 확인 대기 ' + pend.length + '건</div>';
    if (!pend.length) h += '<div class="empty">확인할 OJT가 없습니다.</div>';
    pend.forEach(function (x) {
      h += '<div class="list-item" style="display:block">' +
        '<div class="row"><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.주차) + ' · ' + esc(x.작성시각) + '</span>' + ojtStatusChip(x.상태) + '</div>' +
        '<div class="muted small" style="margin:4px 0">' + esc(x.보고내용 || '(내용 없음)') + '</div>' +
        '<div class="row" style="gap:6px"><input type="text" class="ojt-cmt" data-ojt="' + esc(x.ojt_id) + '" placeholder="팀장 코멘트" style="flex:1">' +
        '<button class="btn sm primary" data-ojt-ok="' + esc(x.ojt_id) + '">확인 완료</button>' +
        '<button class="btn sm" data-ojt-rw="' + esc(x.ojt_id) + '">보완 요청</button></div></div>';
    });
    h += '</div>';
  }
  if (d.canAdmin) {
    var sub = d.all.filter(function (x) { return x.상태 === '팀장확인·경영지원제출'; });
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>경영지원 제출함 · 최종 확인 대기 ' + sub.length + '건</div>';
    if (!sub.length) h += '<div class="empty">최종 확인할 보고서가 없습니다.</div>';
    sub.forEach(function (x) {
      h += '<div class="list-item" style="display:block">' +
        '<div class="row"><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.팀) + ' · ' + esc(x.주차) + ' · 팀장 ' + esc(x.팀장_id) + '</span>' + ojtStatusChip(x.상태) + '</div>' +
        '<div class="muted small" style="margin:4px 0">팀장 코멘트: ' + esc(x.팀장코멘트 || '-') + '</div>' +
        '<div class="muted small">' + esc(x.보고내용 || '') + '</div>' +
        '<div class="row" style="gap:6px;margin-top:6px"><select class="ojt-grade" data-ojt="' + esc(x.ojt_id) + '">' + optHtml(['G1', 'G2', 'G0'], x.등급 || 'G1') + '</select>' +
        '<button class="btn sm primary" data-ojt-app="' + esc(x.ojt_id) + '">최종 완료 · 등급 반영</button></div></div>';
    });
    h += '</div>';
  }
  $('#ojtBody').outerHTML = '<div id="ojtBody">' + h + '</div>';
  bindOjt(d, week);
}
function ojtCollectItems() {
  var o = {};
  $$('[data-ojt-item]').forEach(function (c) { o[c.getAttribute('data-ojt-item')] = c.checked; });
  return o;
}
function bindOjt(d, week) {
  $$('[data-ojtw]').forEach(function (b) { b.onclick = function () { renderOjt(d, b.getAttribute('data-ojtw')); }; });
  var save = function (submit) {
    api('onboarding_save', { week: week, items: ojtCollectItems(), body: $('#ojtBodyIn').value, submit: submit })
      .then(function (r) { if (r) { toast(submit ? '제출 완료 · 팀장 확인 대기' : '저장 완료'); viewOnboarding(); } })
      .catch(function (e) { toast(e.message || '저장 실패'); });
  };
  $('#ojtSave').onclick = function () { save(false); };
  $('#ojtSubmit').onclick = function () { save(true); };
  $$('[data-ojt-ok], [data-ojt-rw]').forEach(function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-ojt-ok') || b.getAttribute('data-ojt-rw');
      var cmt = ($$('.ojt-cmt').filter(function (i) { return i.getAttribute('data-ojt') === id; })[0] || {}).value || '';
      var dec = b.hasAttribute('data-ojt-ok') ? 'confirm' : 'rework';
      if (!cmt.trim()) { toast('팀장 코멘트를 입력해 주세요.'); return; }
      api('onboarding_review', { ojt_id: id, decision: dec, comment: cmt }).then(function (r) {
        if (r) { toast(r.상태); viewOnboarding(); }
      }).catch(function (e) { toast(e.message || '실패'); });
    };
  });
  $$('[data-ojt-app]').forEach(function (b) {
    b.onclick = function () {
      var id = b.getAttribute('data-ojt-app');
      var sel = $$('.ojt-grade').filter(function (x) { return x.getAttribute('data-ojt') === id; })[0];
      api('onboarding_approve', { ojt_id: id, grade: sel ? sel.value : 'G1', sync_grade: true }).then(function (r) {
        if (r) { toast('최종완료 · ' + r.승인등급 + (r.등급반영 ? ' (직원 등급 반영)' : '')); viewOnboarding(); }
      }).catch(function (e) { toast(e.message || '실패'); });
    };
  });
}

/* 6-7. 사안평가 (인사 연계) */
function viewHrcase() {
  var v = $('#view');
  if (!(state.user && state.user.canAdmin)) {
    v.innerHTML = pageHead('사안평가', '인사평가 연계', '') + '<div class="empty">경영지원·센터장만 열람할 수 있습니다.</div>';
    return;
  }
  v.innerHTML = pageHead('사안평가 · 인사평가', '업무보고 섹션4 자동 접수 · 회사평가 50 + 상호평가 50 = 100점', '') + '<div id="hcBody" class="empty">불러오는 중…</div>';
  api('hrcases', {}).then(function (d) {
    if (!d) return;
    var h = '<div class="grid g3" style="margin-bottom:12px">' + stat('사안 전체', d.total) + stat('미확정', d.open, d.open > 0) + stat('확정', d.done) + '</div>';
    h += '<div class="card" style="margin-bottom:12px" id="evBanner"><div class="card-t"><span class="dot"></span>인사평가 회차' +
      '<a class="btn sm ghost" style="margin-left:auto" href="#/eval">평가 화면</a></div><div id="evBannerBody" class="muted small">불러오는 중…</div></div>';
    h += '<div class="card"><div class="card-t"><span class="dot"></span>사안 ' + d.total + '건</div>';
    if (!d.cases.length) h += '<div class="empty">접수된 사안이 없습니다.</div>';
    d.cases.forEach(function (c) {
      h += '<div class="list-item" style="display:block">' +
        '<div class="row"><b>' + esc(c.이름 || c.staff_id) + '</b> <span class="chip bad">' + esc(c.구분) + '</span>' +
        '<span class="chip ' + (c.경중 === '중대' ? 'bad' : c.경중 === '보통' ? 'warn' : '') + '">' + esc(c.경중) + '</span>' +
        '<span class="muted small">' + esc(c.날짜) + ' · ' + esc(c.팀) + '</span><span class="chip ' + (c.상태 === '확정' ? 'ok' : 'warn') + '" style="margin-left:auto">' + esc(c.상태) + '</span></div>' +
        '<div class="small" style="margin:4px 0">' + esc(c.내용) + '</div>' +
        '<div class="muted small">즉시조치: ' + esc(c.즉시조치 || '-') + ' / 재발방지: ' + esc(c.재발방지 || '-') + '</div>' +
        (c.평가 ? '<div class="chip ' + (c.평가 === '감점' ? 'bad' : c.평가 === '가점' ? 'ok' : 'warn') + '" style="margin-top:6px">' + esc(c.평가) + ' · ' + esc(c.평가사유) + '</div>' : '') +
        (c.상태 !== '확정' ? '<div class="row" style="gap:6px;margin-top:6px"><select class="hc-ev" data-c="' + esc(c.case_id) + '">' + optHtml(['가점', '감점', '면담', '보류'], '면담') + '</select>' +
          '<input type="text" class="hc-rs" data-c="' + esc(c.case_id) + '" placeholder="평가 사유" style="flex:1">' +
          '<button class="btn sm primary" data-hc="' + esc(c.case_id) + '">확정</button></div>' : '') +
        '</div>';
    });
    h += '</div>';
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>회사평가 (상급자·경영지원팀 50점 · 5축 각 10점)</div>' +
      '<div class="muted small" style="margin-bottom:6px">업무수행능력 · 에티튜드 · 근태 · 고객 VOC · 그룹웨어 활용 (근태는 자동 집계 참고)</div><div id="ceRows" class="small">불러오는 중…</div></div>';
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>상호평가 (동료·상하향 · 50점 환산)</div>' +
      '<div class="grid g2"><label class="f"><span class="l">기간</span><input id="pePeriod" type="text" value="' + esc((new Date()).getFullYear() + '-' + ('0' + ((new Date()).getMonth() + 1)).slice(-2)) + '"></label>' +
      '<label class="f"><span class="l">관계</span><select id="peRel">' + optHtml(['동료', '상향', '하향'], '동료') + '</select></label></div>' +
      '<div id="pePeerList" class="small" style="max-height:150px;overflow:auto"></div>' +
      '<div id="peItems" style="margin-top:8px"></div>' +
      '<label class="f"><span class="l">코멘트</span><input id="peCm" type="text" placeholder="협업 시 인상·개선점"></label>' +
      '<button class="btn primary block" id="peGo" style="margin-top:8px">상호평가 제출</button>' +
      '<div class="muted small" style="margin-top:6px">평가자 실명은 일반 직원에게 비공개입니다. 팀장급은 20항목, 그 외는 10항목이며 유효 항목 평균 × 10으로 50점 환산합니다.</div></div>';
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>고객 VOC (칭찬·개선·민원)</div><div id="vocList" class="small">불러오는 중…</div>' +
      '<div class="grid g2" style="margin-top:8px"><label class="f"><span class="l">유형</span><select id="vocKind">' + optHtml(['칭찬', '개선', '민원'], '개선') + '</select></label>' +
      '<label class="f"><span class="l">담당 직원</span><select id="vocStaff">' + optHtml([''].concat(((state.me && state.me.staff) || []).map(function () { return ''; })), '') + '</select></label></div>' +
      '<label class="f"><span class="l">내용</span><input id="vocBody" type="text" placeholder="보호자 반응·요청"></label>' +
      '<label class="f"><span class="l">조치</span><input id="vocAction" type="text" placeholder="조치·전달 내용"></label>' +
      '<button class="btn block" id="vocGo" style="margin-top:6px">VOC 기록</button></div>';
    $('#hcBody').outerHTML = '<div id="hcBody">' + h + '</div>';
    api('eval_period', {}).then(function (ep) {
      var box = $('#evBannerBody');
      if (!box || !ep) return;
      var p = ep.기간;
      box.innerHTML = '<div class="row"><span class="chip ' + (p.열림 ? 'ok' : 'bad') + '">' + esc(p.상태) + '</span>' +
        '<span class="chip pink">' + esc(p.기간명) + '</span><span class="muted small">' + esc(p.시작일 || '-') + ' ~ ' + esc(p.종료일 || '-') + '</span></div>' +
        '<div style="margin-top:6px">' + (p.열림
          ? '지금은 평가 기간입니다 — 상호평가·회사평가 제출/수정이 열려 있습니다.'
          : '<b>' + esc(p.마감사유 || '평가 기간이 마감되었습니다.') + '</b> 회사평가·상호평가 신규 제출은 잠기고 결과 열람·서술평가만 가능합니다.' +
            ' <a href="#/eval">평가 슬롯 열기 →</a>') + '</div>';
    }).catch(function () {});

    $$('[data-hc]').forEach(function (b) {
      b.onclick = function () {
        var cid = b.getAttribute('data-hc');
        var ev = $$('.hc-ev').filter(function (x) { return x.getAttribute('data-c') === cid; })[0];
        var rs = $$('.hc-rs').filter(function (x) { return x.getAttribute('data-c') === cid; })[0];
        if (!rs.value.trim()) { toast('평가 사유를 입력해 주세요.'); return; }
        api('hrcase_eval', { case_id: cid, eval: ev.value, reason: rs.value }).then(function (r) {
          if (r) { toast('인사평가 반영 · ' + r.평가); viewHrcase(); }
        }).catch(function (e) { toast(e.message || '실패'); });
      };
    });

    // 회사평가 5축
    api('company_evals', {}).then(function (cd) {
      if (!cd) return;
      var hh = '<div class="muted small" style="margin-bottom:6px">기간 ' + esc(cd.기간) + '</div>';
      (cd.rows || []).forEach(function (r2) {
        var at = r2.근태 || {};
        hh += '<div class="list-item" style="display:block"><div class="row"><b>' + esc(r2.이름) + '</b> <span class="muted small">' + esc(r2.직급군) + ' · ' + esc(r2.팀 || r2.파트) + ' · ' + esc(r2.등급) + '</span>' +
          '<span class="chip" style="margin-left:auto">상호 ' + r2.상호50 + ' + 회사 ' + r2.회사50 + ' = ' + r2.총점 + '</span></div>' +
          '<div class="muted small">근태: 출근 ' + (at.출근일 || 0) + ' · 휴무 ' + (at.휴무일 || 0) + ' · 연차 ' + (at.연차사용 || 0) + ' · 지각 ' + (at.지각 || 0) + ' · 결근 ' + (at.결근 || 0) + '</div>' +
          '<div class="row" style="gap:4px;margin-top:4px;flex-wrap:wrap">' +
          ['업무수행능력', '에티튜드', '근태', 'VOC', '그룹웨어'].map(function (ax) {
            return '<label class="f" style="width:70px"><span class="l" style="font-size:10px">' + ax + '</span><input type="number" min="0" max="10" class="ce-ax" data-s="' + esc(r2.staff_id) + '" data-ax="' + ax + '" value="0" style="width:100%"></label>';
          }).join('') +
          '<input type="text" class="ce-reason" data-s="' + esc(r2.staff_id) + '" placeholder="사유" style="flex:1;min-width:120px">' +
          '<button class="btn sm primary" data-ce="' + esc(r2.staff_id) + '">확정</button></div></div>';
      });
      $('#ceRows').innerHTML = hh;
      $$('[data-ce]').forEach(function (b) {
        b.onclick = function () {
          var sid = b.getAttribute('data-ce');
          var payload = { staff_id: sid, period: cd.기간 };
          var total = 0, ok = true;
          ['업무수행능력', '에티튜드', '근태', 'VOC', '그룹웨어'].forEach(function (ax) {
            var el = $$('.ce-ax').filter(function (x) { return x.getAttribute('data-s') === sid && x.getAttribute('data-ax') === ax; })[0];
            var v2 = +el.value || 0;
            total += v2;
            payload[{ '업무수행능력': 'work', '에티튜드': 'attitude', '근태': 'attendance', 'VOC': 'voc', '그룹웨어': 'system' }[ax]] = v2;
          });
          if (total > 50) { toast('5축 합계가 50점을 넘습니다.'); return; }
          payload.reason = ($$('.ce-reason').filter(function (x) { return x.getAttribute('data-s') === sid; })[0] || {}).value || '';
          api('company_save', payload).then(function (r) { if (r) { toast('회사평가 확정 · ' + r.점수 + '/50'); viewHrcase(); } })
            .catch(function (e) { toast(e.message || '실패'); });
        };
      });
    }).catch(function () {});

    // 상호평가 (직급별 항목)
    api('peer_eval', {}).then(function (pd) {
      if (!pd) return;
      var targets = (pd.staff || []).filter(function (x) { return x.staff_id !== (state.user && state.user.staff_id); });
      $('#pePeerList').innerHTML = targets.map(function (x) {
        return '<label class="list-item" style="cursor:pointer"><input type="radio" name="peTarget" value="' + esc(x.staff_id) + '" style="width:auto"> ' +
          '<span>' + esc(x.이름) + ' <span class="muted small">' + esc(x.직급군) + ' · ' + esc(x.팀 || x.파트) + '</span></span></label>';
      }).join('');
      function paintItems() {
        var t = $$('input[name=peTarget]').filter(function (x) { return x.checked; })[0];
        if (!t) { $('#peItems').innerHTML = '<div class="muted small">대상을 선택하면 항목이 나타납니다.</div>'; return; }
        var tg = targets.filter(function (x) { return x.staff_id === t.value; })[0];
        $('#peItems').innerHTML = '<div class="small muted" style="margin-bottom:4px">' + tg.항목.length + '항목 (미해당은 비워 두세요)</div>' +
          tg.항목.map(function (it) {
            return '<div class="row" style="gap:6px;margin-bottom:4px"><span style="flex:1">' + esc(it) + '</span>' +
              '<select class="pe-sc" data-it="' + esc(it) + '" style="width:96px"><option value="">해당없음</option>' +
              [1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '">' + n + '점</option>'; }).join('') + '</select></div>';
          }).join('');
      }
      $$('input[name=peTarget]').forEach(function (r) { r.onchange = paintItems; });
      $('#peGo').onclick = function () {
        var t = $$('input[name=peTarget]').filter(function (x) { return x.checked; })[0];
        if (!t) { toast('평가 대상을 선택해 주세요.'); return; }
        var scores = {};
        $$('.pe-sc').forEach(function (sel) { if (sel.value) scores[sel.getAttribute('data-it')] = +sel.value; });
        if (!Object.keys(scores).length) { toast('항목 점수를 입력해 주세요.'); return; }
        api('peer_save', { period: $('#pePeriod').value, target_id: t.value, relation: $('#peRel').value, scores: scores, comment: $('#peCm').value })
          .then(function (r) { if (r) toast('상호평가 제출 · ' + r.환산50 + '/50'); })
          .catch(function (e) { toast(e.message || '실패'); });
      };
    }).catch(function () {});

    // VOC
    api('voc', {}).then(function (vd) {
      if (!vd) return;
      var targets = [];
      api('peer_eval', {}).then(function (pd) {
        targets = (pd && pd.staff) || [];
        $('#vocStaff').innerHTML = '<option value="">담당 선택</option>' + targets.map(function (x) {
          return '<option value="' + esc(x.staff_id) + '">' + esc(x.이름) + ' (' + esc(x.팀 || x.파트) + ')</option>';
        }).join('');
      }).catch(function () {});
      $('#vocList').innerHTML = vd.list.length ? vd.list.slice(0, 8).map(function (x) {
        return '<div class="list-item"><span class="chip ' + (x.유형 === '칭찬' ? 'ok' : x.유형 === '민원' ? 'bad' : 'warn') + '">' + esc(x.유형) + '</span>' +
          '<div style="flex:1">' + esc(x.내용) + '<div class="muted small">' + esc(x.보호자 || '-') + ' · ' + esc(x.담당 || '-') + ' · ' + esc(x.날짜) + '</div></div></div>';
      }).join('') : '<div class="empty">VOC 없음</div>';
      $('#vocGo').onclick = function () {
        api('voc_save', { kind: $('#vocKind').value, staff_id: $('#vocStaff').value, body: $('#vocBody').value, action: $('#vocAction').value })
          .then(function (r) { if (r) { toast('VOC 기록'); viewHrcase(); } }).catch(function (e) { toast(e.message || '실패'); });
      };
    }).catch(function () {});
  }).catch(function () {});
}

/* 6-10. 개인 인사카드 */
function viewStaffCard(sid) {
  var v = $('#view');
  v.innerHTML = pageHead('인사카드', '기본정보 · 단계 · 이력', '<a class="btn sm" href="#/org">조직도</a>') + '<div id="scBody" class="empty">불러오는 중…</div>';
  api('staff_card', { staff_id: sid }).then(function (d) {
    if (!d) return;
    var s = d.staff;
    var h = pageHead(s.이름 + ' 인사카드', (s.팀 || '-') + ' · ' + s.직급군 + ' · ' + (s.등급 || '-'),
      '<a class="btn sm" href="#/org">조직도</a>' + (d.canEdit ? '<button class="btn sm primary" id="scEdit">정보 수정</button>' : ''));
    h += '<div class="grid g2"><div class="card"><div class="card-t"><span class="dot"></span>기본정보·단계</div><div class="kv">' +
      kv('직급군', esc(s.직급군)) + kv('운용등급', esc(s.등급)) + kv('온보딩 단계', esc(d.온보딩단계)) +
      kv('역할(권한)', esc(s.역할)) + kv('팀(조)', esc(s.팀)) + kv('파트', esc(s.파트)) +
      kv('승인슬롯', esc(s.승인슬롯)) + kv('재직상태', esc(s.상태)) + kv('PIN', esc(s.PIN)) +
      kv('입사일', esc(s.입사일)) + kv('연락처', esc(s.연락처)) + '</div></div>';
    h += '<div class="card"><div class="card-t"><span class="dot"></span>집계</div><div class="grid g3">' +
      stat('연차 사용', d.leave.사용일수 + '일') + stat('연차 잔여', (d.leave.잔여 && d.leave.잔여.잔여 !== undefined ? d.leave.잔여.잔여 : '-') + '일') +
      stat('대체근무', d.대체횟수 + '회') + stat('평정점수', d.평정점수, d.평정점수 < 0) + stat('사안', d.사안.length, d.사안.length > 0) +
      stat('VOC', ((d.VOC && d.VOC.건수) || 0) + '건 (칭찬 ' + ((d.VOC && d.VOC.칭찬) || 0) + ')') + '</div>' +
      '<div class="muted small" style="margin-top:8px">평정점수 = 사안평가 가점(+1)·감점(-1) 합계 · 대체근무는 대체로그 기준</div></div></div>';
    var ct = d.계약 || {}, sv = d.퇴직금 || {};
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>계약 · 법정 퇴직금' +
      (sv.통산적용 ? '<span class="chip warn" style="margin-left:6px">계속근로 통산</span>' : '') +
      '<span class="chip ' + (sv.퇴직금대상 ? 'ok' : '') + '" style="margin-left:auto">' + (sv.퇴직금대상 ? '퇴직금 대상' : '법정 퇴직금 미대상') + '</span></div>' +
      '<div class="kv">' + kv('계약형태', esc(ct.계약형태)) + kv('주 소정근로시간', esc(ct.주소정근로시간) + '시간') +
      kv('급여형태', esc(ct.급여형태)) + kv('기준급여', money(ct.기준급여) + '원') +
      kv('최초근무시작일', esc(d.staff.최초근무시작일 || '-')) + kv('중간 퇴직금 정산', esc(d.staff.중간퇴직금정산여부 === 'Y' ? 'Y (단절)' : 'N')) +
      kv('기산일', esc(sv.기산일 || sv.입사일 || '-')) + kv('재직일수', esc(sv.재직일수) + '일') + '</div>' +
      '<div class="dotline"></div>' +
      '<div class="grid g3">' + stat('예상 퇴직금', money(sv.예상퇴직금) + '원') + stat('연차수당 제안', money(sv.연차수당제안) + '원') +
      stat('일할급여 제안', money(sv.일할급여제안) + '원') + '</div>' +
      (sv.퇴직금대상 ? '<div class="muted small" style="margin-top:6px">' + esc(sv.산식) + '</div>' : '') +
      '<div class="small" style="margin-top:4px;color:' + (sv.퇴직금대상 ? '#0E7C66' : '#8A6100') + '">' + esc(sv.사유) + '</div>' +
      ((sv.주의 || []).length ? (sv.주의 || []).map(function (w) {
        return '<div class="chip warn" style="margin-top:6px;display:block;white-space:normal;text-align:left">⚠ ' + esc(w) + '</div>';
      }).join('') : '') +
      '<div class="muted small" style="margin-top:6px">' + esc(sv.안전문구 || '') + '</div>' +
      (d.canEdit ? '<button class="btn sm ghost" id="scContract" style="margin-top:8px">계약·급여 정보 수정</button>' : '') + '</div>';
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>온보딩 OJT 이력</div>';
    h += (d.ojt.length ? d.ojt.map(function (x) {
      return '<div class="list-item"><div style="flex:1"><b>' + esc(x.주차) + '</b> <span class="muted small">' + esc(x.작성시각) + '</span>' +
        (x.팀장코멘트 ? '<div class="muted small">팀장: ' + esc(x.팀장코멘트) + '</div>' : '') + '</div>' + ojtStatusChip(x.상태) + '</div>';
    }).join('') : '<div class="empty">OJT 기록 없음</div>') + '</div>';
    var t50 = d.총점 || { 상호50: 0, 회사50: 0, 총점: 0 };
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>인사평가 총점 (100점)</div><div class="grid g3">' +
      stat('상호평가 (50)', t50.상호50) + stat('회사평가 (50)', t50.회사50) + stat('총점 (100)', t50.총점) + '</div>' +
      ((d.회사평가 && d.회사평가.기간) ? '<div class="muted small" style="margin-top:6px">회사평가 ' + esc(d.회사평가.기간) + ' · ' + esc(d.회사평가.사유 || '') + '</div>' : '<div class="muted small" style="margin-top:6px">회사평가 미확정 — 경영지원·센터장이 사안평가 화면에서 확정합니다.</div>') + '</div>';
    var mfb = d.미디어피드백 || [];
    h += '<div class="card" style="margin-top:12px;border-color:#F0D89A"><div class="card-t"><span class="dot" style="background:#C98A00"></span>미디어 코칭 피드백 ' +
      '<span class="muted small">촬영·영상 피드백 ' + (d.미디어피드백수 || 0) + '건 · 내부 전용</span></div>' +
      (mfb.length ? mfb.map(function (x) {
        return '<div class="fb-line"><div class="d">' + esc(String(x.날짜).substring(5)) + '</div><div style="flex:1">' +
          '<div><b>' + esc(x.dog || '개체') + '</b> <span class="muted small">' + esc(x.slotLabel) + '</span> ' +
          '<span class="who">' + esc(x.피드백작성자) + '</span></div>' +
          '<div class="small">' + esc(x.내부피드백) + '</div></div></div>';
      }).join('') : '<div class="empty">아직 피드백이 없습니다. 4슬롯 승인함·포토제닉 화면에서 남길 수 있습니다.</div>') + '</div>';
    var pe = d.상호평가 || {};
    var itemAvg = pe.항목평균 || {};
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>상호평가 (다면평가 · 50점 환산)</div><div class="grid g3">' +
      stat('응답', (pe.건수 || 0) + '건') + stat('환산 50', pe.환산50 || 0) + stat('회사평가 50', (d.회사평가 && d.회사평가.점수) || 0) + '</div>' +
      (Object.keys(itemAvg).length ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">' + Object.keys(itemAvg).map(function (k) {
        return '<span class="chip">' + esc(k) + ' ' + itemAvg[k] + '</span>';
      }).join('') + '</div>' : '') +
      ((pe.코멘트 || []).length ? (pe.코멘트 || []).map(function (c) { return '<div class="list-item"><span class="chip">' + esc(c.관계) + '</span><div style="flex:1">' + esc(c.코멘트) + '</div><span class="muted small">' + esc(c.기간) + '</span></div>'; }).join('') : '<div class="empty">상호평가 없음</div>') + '</div>';
    var notes = d.서술평가 || [];
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>대표이사 · 대표원장 서술평가</div>' +
      (notes.length ? notes.map(function (n) {
        return '<div class="list-item" style="display:block"><div class="row"><span class="chip pink">' + esc(n.역할) + '</span><span class="muted small">' + esc(n.기간) + ' · ' + esc(n.작성시각) + '</span></div><div class="small">' + esc(n.본문) + '</div></div>';
      }).join('') : '<div class="empty">등록된 서술평가가 없습니다.</div>') +
      ((state.user && (state.user.역할 === '대표' || state.user.역할 === '대표원장' || state.user.canAdmin))
        ? '<div class="grid g2" style="margin-top:8px"><label class="f"><span class="l">기간</span><input id="ntPeriod" type="text" value="' + esc((new Date()).getFullYear() + '-' + ('0' + ((new Date()).getMonth() + 1)).slice(-2)) + '"></label>' +
          '<label class="f"><span class="l">유형</span><span class="chip">' + esc(state.user.역할 === '대표' ? '대표이사' : (state.user.역할 === '대표원장' ? '대표원장' : '원장')) + '</span></label></div>' +
          '<label class="f"><span class="l">서술평가</span><textarea id="ntBody" rows="3" placeholder="성과·기여·개선점"></textarea></label>' +
          '<button class="btn primary block" id="ntGo">서술평가 저장</button>'
        : '') + '</div>';
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>사안·인사평가</div>';
    h += (d.사안.length ? d.사안.map(function (c) {
      return '<div class="list-item"><div style="flex:1"><div><span class="chip bad">' + esc(c.구분) + '</span> <span class="muted small">' + esc(c.날짜) + ' · ' + esc(c.경중) + '</span></div>' +
        '<div class="small">' + esc(c.내용) + '</div></div>' + (c.평가 ? '<span class="chip ' + (c.평가 === '감점' ? 'bad' : c.평가 === '가점' ? 'ok' : 'warn') + '">' + esc(c.평가) + '</span>' : '<span class="chip">미확정</span>') + '</div>';
    }).join('') : '<div class="empty">사안 없음</div>') + '</div>';
    $('#scBody').outerHTML = '<div id="scBody">' + h + '</div>';
    var ntGo = $('#ntGo');
    if (ntGo) ntGo.onclick = function () {
      api('narrative_save', { staff_id: sid, period: $('#ntPeriod').value, body: $('#ntBody').value })
        .then(function (r) { if (r) { toast('서술평가 저장 · ' + r.역할); viewStaffCard(sid); } })
        .catch(function (e) { toast(e.message || '실패'); });
    };
    var ctBtn = $('#scContract');
    if (ctBtn) ctBtn.onclick = function () { staffModal(d.staff); };
    var ed = $('#scEdit');
    if (ed) ed.onclick = function () {
      var list = window._orgList || [];
      var st = list.filter(function (x) { return x.staff_id === sid; })[0] || { staff_id: sid, 이름: s.이름, 역할: s.역할 };
      staffModal(st);
    };
  }).catch(function () {});
}

/* 5-9. 인사평가 — 전 직원 카드형 평가 · 회차(오픈/마감) · 진행률 */
function viewEval() {
  var v = $('#view');
  v.innerHTML = pageHead('인사평가', '상호평가 50 + 회사평가 50 = 100점 · 평가 기간에만 제출',
    '<a class="btn sm" href="#/org">조직도</a>') + '<div id="evBody" class="empty">불러오는 중…</div>';
  Promise.all([api('eval_period', {}), api('peer_eval', {})]).then(function (res) {
    var d = res[0], pe = res[1];
    if (!d) return;
    var p = d.기간, open = p.열림, mine = {};
    ((pe && pe.mine) || []).forEach(function (m) { mine[m.피평가자_id] = m; });
    var dday = '';
    if (p.남은일 !== null && p.남은일 !== undefined) dday = p.남은일 >= 0 ? 'D-' + p.남은일 : 'D+' + Math.abs(p.남은일);
    var html = '<div class="card eval-hero' + (open ? ' open' : ' closed') + '">' +
      '<div class="row" style="align-items:center;gap:10px;flex-wrap:nowrap">' +
        '<div style="min-width:0"><div class="ev-period">' + esc(p.기간명) + '</div>' +
          '<div class="muted">' + esc(p.시작일 || '시작일 미정') + ' ~ ' + esc(p.종료일 || '종료일 미정') +
          (dday ? ' · ' + esc(dday) : '') + '</div></div>' +
        '<span class="chip ' + (open ? 'ok' : 'bad') + '" style="margin-left:auto">' + (open ? '평가 진행 중' : '마감') + '</span>' +
      '</div>' +
      (open ? '' : '<div class="ev-lock">🔒 ' + esc(p.마감사유 || '평가 기간이 마감되었습니다.') +
        ' 새 제출·수정은 잠기고 <b>결과 열람</b>만 가능합니다.</div>') +
      (d.canManage ? '<div class="ev-admin">' +
        '<div class="small muted" style="margin:8px 0 6px">평가 슬롯 제어 — 경영지원·센터장</div>' +
        '<div class="row" style="align-items:flex-end">' +
          '<label class="f" style="margin:0;flex:1 1 120px"><span class="l">기간명</span><input id="evName" type="text" value="' + esc(p.기간명) + '" placeholder="2026-Q4"></label>' +
          '<label class="f" style="margin:0;flex:1 1 130px"><span class="l">시작일</span><input id="evStart" type="date" value="' + esc(p.시작일) + '"></label>' +
          '<label class="f" style="margin:0;flex:1 1 130px"><span class="l">종료일</span><input id="evEnd" type="date" value="' + esc(p.종료일) + '"></label>' +
        '</div>' +
        '<div class="row" style="margin-top:6px">' +
          (open ? '<button class="btn sm" id="evClose">🔒 평가 마감하기</button>'
                : '<button class="btn sm primary" id="evOpen">🔓 평가 슬롯 열기</button>') +
          '<button class="btn sm ghost" id="evSave">기간만 저장</button>' +
          '<span class="muted small">마감하면 전 직원 제출이 잠깁니다</span></div>' +
      '</div>' : '') +
      '</div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>내 평가 진행률' +
      '<span class="muted small">' + d.내진행.완료 + '/' + d.내진행.전체 + '명 · 남은 ' + d.내진행.남음 + '명</span>' +
      ((state.user && state.user.canAdmin) ? '<a class="btn sm ghost" style="margin-left:auto" href="#/eval/analysis">분석·산출</a>' : '') +
      (state.user ? '<a class="btn sm ghost"' + ((state.user && state.user.canAdmin) ? '' : ' style="margin-left:auto"') + ' href="#/staff/' + esc(state.user.staff_id) + '">내 인사카드</a>' : '') +
      '</div><div class="prog"><div class="prog-fill' + (d.내진행.율 >= 100 ? ' done' : '') + '" style="width:' + d.내진행.율 + '%"></div></div>' +
      '<div class="grid g4" style="margin-top:10px">' + stat('완료', d.내진행.완료) + stat('남음', d.내진행.남음, d.내진행.남음 > 0) +
      stat('받은 평가', d.내가받은 + '건') + stat('진행률', d.내진행.율 + '%') + '</div>' +
      '<div class="muted small" style="margin-top:6px">' + (open ? '카드를 눌러 항목별 1~5점을 매기면 카드가 바로 완료로 바뀝니다.' : '마감 기간에는 카드가 잠깁니다.') + '</div></div>';

    var r = d.내결과 || {};
    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>내 평가 결과 (열람)</div>' +
      '<div class="grid g3">' + stat('상호평가 (50)', r.상호50) + stat('회사평가 (50)', r.회사50) + stat('총점 (100)', r.총점) + '</div>' +
      '<div class="muted small" style="margin-top:6px">받은 상호평가 ' + (r.상호건수 || 0) + '건 · 회사평가 기준 ' + esc(r.회사기간 || '미확정') + '</div></div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>평가 대상 ' + d.targets.length + '명' +
      '<span class="muted small">' + (open ? '항목별 점수 · 비우면 해당없음' : '마감') + '</span></div>' +
      (d.targets.length ? '<div class="ev-grid">' + d.targets.map(function (t) {
        var done = !!(mine[t.staff_id] && mine[t.staff_id].환산50) || t.완료;
        return '<button class="ev-card' + (done ? ' done' : '') + (open ? '' : ' lock') + '" data-ev="' + esc(t.staff_id) + '">' +
          '<div class="ev-av">' + esc(initial(t.이름)) + '</div>' +
          '<div class="ev-t"><div><b>' + esc(t.이름) + '</b> <span class="chip" style="font-size:10px;padding:1px 6px">' + esc(t.호칭 || t.직급군) + '</span></div>' +
          '<div class="muted">' + esc(t.팀 || '-') + ' · ' + esc(t.파트 || '-') + ' · ' + esc(t.항목.length) + '항목</div></div>' +
          '<span class="chip ' + (done ? 'ok' : (open ? 'warn' : '')) + '" style="font-size:10px">' +
            (done ? '완료' : (open ? '미평가' : '마감')) + '</span></button>';
      }).join('') + '</div>' : '<div class="empty">평가할 대상이 없습니다.</div>') + '</div>';

    $('#evBody').outerHTML = html;
    var go = function (params, msg) {
      api('eval_period_set', params).then(function (x) {
        if (x) { toast(msg); viewEval(); }
      }).catch(function () {});
    };
    if ($('#evOpen')) $('#evOpen').onclick = function () {
      go({ op: 'open', 기간명: $('#evName').value, 시작일: $('#evStart').value, 종료일: $('#evEnd').value }, '평가 슬롯을 열었습니다');
    };
    if ($('#evClose')) $('#evClose').onclick = function () {
      if (!confirm('평가를 마감하면 전 직원의 신규 제출·수정이 잠깁니다. 마감할까요?')) return;
      go({ op: 'close' }, '평가를 마감했습니다');
    };
    if ($('#evSave')) $('#evSave').onclick = function () {
      go({ op: 'save', 기간명: $('#evName').value, 시작일: $('#evStart').value, 종료일: $('#evEnd').value }, '기간을 저장했습니다');
    };
    $('#view').addEventListener('click', function (e) {
      var card = e.target.closest('[data-ev]');
      if (!card) return;
      if (!open) { toast('평가 기간이 마감되었습니다.'); return; }
      var tid = card.getAttribute('data-ev');
      var t = d.targets.filter(function (x) { return x.staff_id === tid; })[0];
      if (t) openEvalModal(t, mine[tid]);
    }, { once: true });
  });
}

function openEvalModal(t, ex) {
  var items = t.항목 || [];
  var cur = (ex && ex.항목) || {};
  var rel = (ex && ex.관계) || (t.직급군 === '팀장급' ? '상향' : '동료');
  var html = '<h3>' + esc(t.이름) + ' 평가 <span class="chip">' + esc(t.팀 || '') + ' · ' + esc(t.직급군) + ' · ' + items.length + '항목</span></h3>' +
    '<label class="f"><span class="l">관계</span><select id="evRel">' +
      ['동료', '상향', '하향'].map(function (x) { return '<option' + (x === rel ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></label>' +
    '<div class="ev-items">' + items.map(function (it) {
      var vv = cur[it] === undefined || cur[it] === null ? '' : String(cur[it]);
      return '<div class="ev-item"><span title="' + esc(it) + '">' + esc(it) + '</span><select data-it="' + esc(it) + '">' +
        ['', '1', '2', '3', '4', '5'].map(function (n) {
          return '<option value="' + n + '"' + (vv === n ? ' selected' : '') + '>' + (n === '' ? '-' : n) + '</option>';
        }).join('') + '</select></div>';
    }).join('') + '</div>' +
    '<div class="muted small" style="margin-top:6px">1~5점 · 비운 항목은 해당없음으로 제외됩니다.</div>' +
    '<label class="f" style="margin-top:8px"><span class="l">코멘트 (익명 공개)</span><textarea id="evCm" rows="2" placeholder="협업 시 인상·개선점">' +
      esc((ex && ex.코멘트) || '') + '</textarea></label>' +
    '<button class="btn primary block" id="evGo">' + (ex ? '수정 저장' : '평가 저장') + '</button>' +
    '<button class="btn ghost block" data-close="1" style="margin-top:8px">닫기</button>';
  var m = modal(html);
  m.querySelector('#evGo').onclick = function () {
    var sc = {};
    $$('[data-it]', m).forEach(function (s) { if (s.value) sc[s.getAttribute('data-it')] = +s.value; });
    if (!Object.keys(sc).length) { toast('항목 점수를 하나 이상 선택해 주세요.'); return; }
    api('peer_save', { target_id: t.staff_id, relation: m.querySelector('#evRel').value,
                       scores: sc, comment: m.querySelector('#evCm').value })
      .then(function (r) { if (r) { toast('저장 · ' + r.환산50 + '/50'); closeModal(); viewEval(); } })
      .catch(function (e) { toast(e.message || '저장하지 못했습니다.'); });
  };
  m.querySelector('[data-close]').onclick = closeModal;
}

/* 5-11. 인사평가 분석 · 순위 · 연봉/상여/견책 산출 (경영지원·대표·원장·센터장) */
function viewEvalAnalysis() {
  var v = $('#view');
  if (!(state.user && state.user.canAdmin)) {
    v.innerHTML = pageHead('인사평가 분석', '경영지원·대표·원장·센터장 전용', '<a class="btn sm" href="#/eval">내 평가</a>') +
      '<div class="empty">열람 권한이 없습니다.</div>';
    return;
  }
  v.innerHTML = pageHead('인사평가 분석 · 연봉/상여/견책', '상호 50 + 회사 50 = 100점 · 순위·백분위·자동 분석',
    '<a class="btn sm" href="#/eval">내 평가</a><a class="btn sm" href="#/hrcase">사안평가</a>') +
    '<div id="eaBody" class="empty">불러오는 중…</div>';
  api('eval_analysis', {}).then(function (d) {
    if (!d) return;
    var p = d.정책;
    var idx = {};
    d.rows.forEach(function (r) { idx[r.staff_id] = r; });
    var html = '<div class="card eval-hero">' +
      '<div class="row" style="align-items:center;gap:10px;flex-wrap:nowrap">' +
        '<div style="min-width:0"><div class="ev-period">' + esc(d.기간) + '</div>' +
        '<div class="muted">' + esc(d.안내.기준) + '</div></div>' +
        '<span class="chip ' + (d.회차.열림 ? 'ok' : 'bad') + '" style="margin-left:auto">' + esc(d.회차.상태) + '</span>' +
      '</div>' +
      '<div class="grid g4" style="margin-top:10px">' + stat('대상', d.인원 + '명') + stat('평균', d.평균) +
        stat('최고 / 최저', d.최고 + ' / ' + d.최저) + stat('미달(≤' + p['미달기준점수'] + ')', d.미달자, d.미달자 > 0) + '</div>' +
      '<div class="row" style="margin-top:8px">' +
        '<span class="chip ok">상위 33% ' + d.밴드분포['상위 33%'] + '</span>' +
        '<span class="chip">중위 33% ' + d.밴드분포['중위 33%'] + '</span>' +
        '<span class="chip bad">하위 33% ' + d.밴드분포['하위 33%'] + '</span>' +
        '<span class="chip warn">견책 대상 ' + d.견책대상 + '</span>' +
        '<span class="chip">상여 합계 ' + String(d.상여합계).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원</span>' +
        '<button class="btn sm ghost" style="margin-left:auto" id="eaCopy">표 복사</button></div>' +
      '<div class="muted small" style="margin-top:8px">' + esc(d.안내.상여) + '</div>' +
      '<div class="muted small">' + esc(d.안내.인상) + '</div>' +
      '<div class="muted small">' + esc(d.안내.미달) + '</div>' +
      '<div class="muted small">' + esc(d.안내.견책) + '</div>' +
      '</div>';

    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>산출 기준 (설정 값)</div>' +
      '<div class="row" style="align-items:flex-end">' +
        '<label class="f" style="margin:0;flex:1 1 104px"><span class="l">기본인상률 %</span><input id="eaBase" type="number" step="0.5" value="' + p['기본인상률'] + '"></label>' +
        '<label class="f" style="margin:0;flex:1 1 104px"><span class="l">상위인상률 %</span><input id="eaTop" type="number" step="0.5" value="' + p['상위인상률'] + '"></label>' +
        '<label class="f" style="margin:0;flex:1 1 104px"><span class="l">미달 기준점수</span><input id="eaCut" type="number" value="' + p['미달기준점수'] + '"></label>' +
        '<label class="f" style="margin:0;flex:1 1 104px"><span class="l">1등 상여(원)</span><input id="eaB1" type="number" value="' + p['1등상여'] + '"></label>' +
        '<label class="f" style="margin:0;flex:1 1 104px"><span class="l">2등 상여(원)</span><input id="eaB2" type="number" value="' + p['2등상여'] + '"></label>' +
        '<button class="btn sm primary" id="eaSave">저장</button></div>' +
      '<div class="muted small" style="margin-top:6px">저장 후 순위·인상률·상여가 새 기준으로 다시 계산됩니다.</div></div>';

    html += '<div class="card" style="margin-top:12px;padding:8px;overflow:auto"><table class="mx ea-t"><thead><tr>' +
      '<th>순위</th><th style="text-align:left">직원</th><th>상호50</th><th>회사50</th><th>총점</th>' +
      '<th>백분위</th><th>인상률</th><th>상여</th><th>판정</th><th></th></tr></thead><tbody>';
    d.rows.forEach(function (r) {
      html += '<tr><td><b>' + r.순위 + '</b></td>' +
        '<td class="dog"><b>' + esc(r.이름) + '</b><div class="muted">' + esc(r.직급군) + ' · ' + esc(r.팀 || '-') +
          ' · ' + esc(r.역할) + (r.호칭 && r.호칭 !== '없음' ? ' (' + esc(r.호칭) + ')' : '') + '</div></td>' +
        '<td>' + r.상호50 + '</td><td>' + r.회사50 + '</td><td><b>' + r.총점 + '</b></td>' +
        '<td><span class="chip ' + (r.밴드 === '상위 33%' ? 'ok' : r.밴드 === '하위 33%' ? 'bad' : '') + '">' + esc(r.밴드) + '</span></td>' +
        '<td>' + (r.인상률 ? '+' + r.인상률 + '%' : '<span style="color:#9B9B9B">0% 동결</span>') +
          (r.인상조정 ? '<div class="chip warn" style="font-size:9.5px;margin-top:2px">' + esc(String(p['미달기준점수'])) + '점 이하</div>' : '') + '</td>' +
        '<td>' + (r.상여 ? String(r.상여).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '-') + '</td>' +
        '<td>' + (r.견책 ? '<span class="chip bad">견책</span>' : (r.미달 ? '<span class="chip warn">미달</span>' : '')) + '</td>' +
        '<td style="white-space:nowrap"><button class="btn sm ghost" data-an="' + esc(r.staff_id) + '">분석</button>' +
          (r.견책 ? '<button class="btn sm ghost" data-dc="' + esc(r.staff_id) + '">견책</button>' : '') + '</td></tr>';
    });
    html += '</tbody></table></div>';
    $('#eaBody').outerHTML = html;

    $('#eaSave').onclick = function () {
      api('settings_save', { items: [
        { 키: '기본인상률', 값: $('#eaBase').value }, { 키: '상위인상률', 값: $('#eaTop').value },
        { 키: '미달기준점수', 값: $('#eaCut').value }, { 키: '1등상여', 값: $('#eaB1').value },
        { 키: '2등상여', 값: $('#eaB2').value }] })
        .then(function (r) { if (r) { toast('산출 기준 저장'); viewEvalAnalysis(); } }).catch(function () {});
    };
    $('#eaCopy').onclick = function () {
      var lines = ['순위\t이름\t직급군\t상호50\t회사50\t총점\t백분위\t인상률\t상여\t판정'];
      d.rows.forEach(function (r) {
        lines.push([r.순위, r.이름, r.직급군, r.상호50, r.회사50, r.총점, r.밴드, r.인상률 + '%', r.상여,
          (r.견책 ? '견책' : (r.미달 ? '미달' : ''))].join('\t'));
      });
      copyText(lines.join('\n')).then(function () { toast('표를 복사했습니다 (엑셀에 붙여넣기)'); })
        .catch(function () { toast('복사 실패'); });
    };
    $('#view').addEventListener('click', function (e) {
      var an = e.target.closest('[data-an]');
      if (an) { analysisModal(idx[an.getAttribute('data-an')]); return; }
      var dc = e.target.closest('[data-dc]');
      if (dc) {
        var r = idx[dc.getAttribute('data-dc')];
        if (!confirm(r.이름 + ' — 견책으로 사안평가에 기록할까요? (인사카드 평정 감점 반영)')) return;
        api('eval_discipline', { staff_id: r.staff_id, period: d.기간, score: r.총점 })
          .then(function (x) { if (x) { toast('견책 기록 · ' + x.case_id); viewEvalAnalysis(); } }).catch(function () {});
      }
    }, { once: true });
  });
}

function analysisModal(r) {
  if (!r) return;
  var a = r.분석 || { 강점: [], 개선: [], 추천조치: [], 요약: '' };
  var hl = r.항목고저 || { 상위: [], 하위: [] };
  var html = '<h3>' + esc(r.이름) + ' 분석 <span class="chip">' + r.순위 + '위/' + r.인원 + '명</span></h3>' +
    '<div class="row" style="margin-bottom:8px"><span class="chip ' + (r.밴드 === '상위 33%' ? 'ok' : r.밴드 === '하위 33%' ? 'bad' : '') + '">' + esc(r.밴드) + '</span>' +
    '<span class="chip">총점 ' + r.총점 + '</span>' +
    '<span class="chip">인상 ' + (r.인상률 ? '+' + r.인상률 + '%' : '0% 동결') + '</span>' +
    '<span class="chip">상여 ' + r.상여 + '원</span>' +
    (r.견책 ? '<span class="chip bad">견책</span>' : '') + '</div>' +
    '<div class="small" style="margin-bottom:8px">' + esc(a.요약) + '</div>' +
    '<div class="grid g3" style="margin-bottom:10px">' + stat('상호평가', r.상호50) + stat('회사평가', r.회사50) + stat('응답', r.상호건수 + '건') + '</div>' +
    '<div class="card-t" style="margin-top:4px"><span class="dot" style="background:#0E7C66"></span>강점</div>' +
    '<div class="small">' + (a.강점.length ? a.강점.map(function (x) { return '· ' + esc(x); }).join('<br>') : '· 데이터 없음') + '</div>' +
    '<div class="card-t" style="margin-top:10px"><span class="dot" style="background:#C98A00"></span>개선점</div>' +
    '<div class="small">' + (a.개선.length ? a.개선.map(function (x) { return '· ' + esc(x); }).join('<br>') : '· 특이사항 없음') + '</div>' +
    '<div class="card-t" style="margin-top:10px"><span class="dot"></span>추천 조치</div>' +
    '<div class="small">' + (a.추천조치.length ? a.추천조치.map(function (x) { return '· ' + esc(x); }).join('<br>') : '· 없음') + '</div>' +
    '<div class="dotline"></div>' +
    '<div class="muted small">항목 상위: ' + (hl.상위.length ? esc(hl.상위.map(function (x) { return x.항목 + ' ' + x.점수; }).join(', ')) : '-') + '<br>' +
    '항목 하위: ' + (hl.하위.length ? esc(hl.하위.map(function (x) { return x.항목 + ' ' + x.점수; }).join(', ')) : '-') + '<br>' +
    '근태: 지각 ' + r.근태지각 + '회 · 출근 ' + r.출근일 + '일 · 연차 ' + r.연차사용 + '일 / 사안 감점 ' + r.사안감점 + '건 · VOC 칭찬 ' + r.VOC칭찬 + '건 / 촬영 피드백 ' + r.미디어피드백 + '건</div>' +
    '<div class="fb" style="margin-top:8px"><div class="fb-av">₩</div><div class="fb-main"><div class="fb-h">최저임금 안전</div>' + esc(r.안전.문구) + '</div></div>' +
    ((r.상호코멘트 || []).length ? '<div class="muted small" style="margin-top:8px">상호평가 코멘트: ' +
      r.상호코멘트.map(function (c) { return esc(c.관계) + ' · ' + esc(c.코멘트); }).join(' / ') + '</div>' : '') +
    '<div class="foot"><button class="btn ghost block" data-close="1">닫기</button></div>';
  var m = modal(html);
  m.querySelector('[data-close]').onclick = closeModal;
}

/* 6-11. 퇴직원 */
function viewResign() {
  var v = $('#view');
  v.innerHTML = pageHead('퇴직원', '사직 의사 표시 · 팀장 확인 · 경영지원 승인(즉시 접근 차단)', '') + '<div id="rsBody" class="empty">불러오는 중…</div>';
  api('resign', {}).then(function (d) {
    if (!d) return;
    var cur = d.mine.filter(function (x) { return ['신청', '팀장확인', '반려'].indexOf(x.상태) >= 0; })[0];
    var h = '<div class="card"><div class="card-t"><span class="dot"></span>내 퇴직원</div>';
    if (cur) h += '<div class="row" style="margin-bottom:8px"><span class="chip ' + (cur.상태 === '반려' ? 'bad' : 'warn') + '">' + esc(cur.상태) + '</span><span class="muted small">' + esc(cur.희망퇴직일) + ' · ' + esc(cur.사유) + '</span></div>';
    if (cur && cur.정산) {
      h += '<div class="small" style="margin:6px 0 10px;padding:8px 10px;border:1px solid ' + (cur.정산.퇴직금대상 ? '#B9E2D5' : '#F0D89A') + ';border-radius:10px;background:' + (cur.정산.퇴직금대상 ? '#F7FDFB' : '#FFFDF7') + '">' +
        '<b>법정 퇴직금</b> ' + (cur.정산.퇴직금대상 ? '<span class="chip ok" style="font-size:10px">대상 · ' + money(cur.정산.예상퇴직금) + '원</span>' : '<span class="chip warn" style="font-size:10px">미대상</span>') +
        '<div class="muted">재직 ' + esc(cur.정산.재직일수) + '일 · ' + esc(cur.정산.사유) + '</div>' +
        (cur.정산.통산적용 ? '<div class="muted" style="color:#8A6100">⚠ ' + esc((cur.정산.주의 || []).join(' ')) + '</div>' : '') +
        '</div>';
    }
    h += '<div class="grid g2"><label class="f"><span class="l">희망 퇴직일</span><input id="rsDate" type="date" value="' + esc(cur ? cur.희망퇴직일 : '') + '"></label>' +
      '<label class="f"><span class="l">인수인계 대상</span><select id="rsHand">' + optHtml([''].concat((d.직원목록 || []).filter(function (x) { return x.staff_id !== d.me.staff_id; }).map(function (x) { return x.이름; })), '') + '</select></label></div>' +
      '<label class="f"><span class="l">사유</span><input id="rsReason" type="text" value="' + esc(cur ? cur.사유 : '') + '" placeholder="예: 개인 사정"></label>' +
      '<div class="small muted" style="margin:6px 0 2px">반납 체크</div>' +
      ['유니폼', '사물함 키', '차량 키', '태블릿·장비'].map(function (k2) {
        return '<label class="list-item" style="cursor:pointer"><input type="checkbox" data-rs="' + esc(k2) + '" style="width:auto"> <span>' + esc(k2) + '</span></label>';
      }).join('') +
      '<button class="btn primary block" id="rsGo" style="margin-top:8px">퇴직원 제출</button></div>';
    if (d.canLead || d.canAdmin) {
      var list = d.canAdmin ? d.all : d.team;
      h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>팀·경영지원 처리함 ' + list.length + '건</div>';
      if (!list.length) h += '<div class="empty">처리할 퇴직원이 없습니다.</div>';
      list.forEach(function (x) {
        h += '<div class="list-item" style="display:block"><div class="row"><b>' + esc(x.이름) + '</b> <span class="muted small">' + esc(x.팀) + ' · ' + esc(x.희망퇴직일) + '</span><span class="chip ' + (x.상태 === '승인완료' ? 'ok' : x.상태 === '반려' ? 'bad' : 'warn') + '" style="margin-left:auto">' + esc(x.상태) + '</span></div>' +
          '<div class="muted small">' + esc(x.사유) + ' · 인수인계 ' + esc(x.인수인계대상 || '-') + '</div>' +
          (d.canAdmin && x.정산 ? (function (sv, save) {
            return '<div style="margin-top:8px;border:1px dashed #F0D89A;background:#FFFDF7;border-radius:10px;padding:8px">' +
              '<div class="row"><b class="small">법정 퇴직금</b>' +
              '<span class="chip ' + (sv.퇴직금대상 ? 'ok' : '') + '" style="font-size:10px">' + (sv.퇴직금대상 ? '대상' : '미대상') + '</span>' +
              (sv.통산적용 ? '<span class="chip warn" style="font-size:10px">통산 ' + sv.통산기간일수 + '일</span>' : '') +
              '<span class="muted small">재직 ' + sv.재직일수 + '일 · ' + esc(sv.사유) + '</span>' +
              (save && save.정산확인 === 'Y' ? '<span class="chip ok" style="font-size:10px;margin-left:auto">정산완료</span>' : '') + '</div>' +
              '<div class="small" style="margin-top:4px">예상 퇴직금 <b>' + money(sv.예상퇴직금) + '원</b> <span class="muted">' + esc(sv.산식) + '</span></div>' +
              ((sv.주의 || []).length ? '<div class="small" style="color:#8A6100">⚠ ' + esc((sv.주의 || []).join(' ')) + '</div>' : '') +
              '<div class="row" style="margin-top:6px">' +
                '<label class="f" style="margin:0;flex:1 1 110px"><span class="l">미사용 연차수당</span><input type="number" data-rs-an="' + esc(x.resign_id) + '" value="' + (save ? save.연차수당 : sv.연차수당제안) + '"></label>' +
                '<label class="f" style="margin:0;flex:1 1 110px"><span class="l">일할급여</span><input type="number" data-rs-pr="' + esc(x.resign_id) + '" value="' + (save ? save.일할급여 : sv.일할급여제안) + '"></label>' +
                '<button class="btn sm primary" data-rs-sv="' + esc(x.resign_id) + '">정산 저장</button></div>' +
              '<div class="muted small">합계 = 퇴직금 + 연차수당 + 일할급여 · 감봉·공제 없음(최저임금 하한 유지)</div></div>';
          })(x.정산, x.정산저장) : '') +
          (['신청', '팀장확인'].indexOf(x.상태) >= 0 ? '<div class="row" style="gap:6px;margin-top:6px">' +
            (x.상태 === '신청' ? '<button class="btn sm" data-rs-t="' + esc(x.resign_id) + '">팀장 확인</button>' : '') +
            (d.canAdmin ? '<button class="btn sm primary" data-rs-a="' + esc(x.resign_id) + '">승인완료(퇴사 처리)</button>' : '') +
            '<button class="btn sm" data-rs-r="' + esc(x.resign_id) + '">반려</button></div>' : '') + '</div>';
      });
      h += '</div>';
    }
    $('#rsBody').outerHTML = '<div id="rsBody">' + h + '</div>';
    $('#rsGo').onclick = function () {
      var items = {};
      $$('[data-rs]').forEach(function (c) { items[c.getAttribute('data-rs')] = c.checked; });
      api('resign_save', { hope_date: $('#rsDate').value, reason: $('#rsReason').value, items: items, sign: d.me.이름 })
        .then(function (r) { if (r) { toast('퇴직원 제출'); viewResign(); } }).catch(function (e) { toast(e.message || '실패'); });
    };
    $$('[data-rs-t]').forEach(function (b) { b.onclick = function () { act(b.getAttribute('data-rs-t'), 'team'); }; });
    $$('[data-rs-a]').forEach(function (b) { b.onclick = function () { act(b.getAttribute('data-rs-a'), 'approve'); }; });
    $$('[data-rs-r]').forEach(function (b) { b.onclick = function () { act(b.getAttribute('data-rs-r'), 'reject'); }; });
    $$('[data-rs-sv]').forEach(function (b) {
      b.onclick = function () {
        var id = b.getAttribute('data-rs-sv');
        var an = document.querySelector('[data-rs-an="' + id + '"]'), pr = document.querySelector('[data-rs-pr="' + id + '"]');
        api('severance_save', { resign_id: id, 연차수당: an ? an.value : '', 일할급여: pr ? pr.value : '' })
          .then(function (r) { if (r) { toast('정산 저장 · 합계 ' + money(r.합계) + '원'); viewResign(); } })
          .catch(function (e) { toast(e.message || '정산 저장 실패'); });
      };
    });
    function act(id, dec) {
      api('resign_review', { resign_id: id, decision: dec, memo: dec === 'reject' ? '사유 확인 후 재논의' : '' })
        .then(function (r) { if (r) { toast(r.상태); viewResign(); } }).catch(function (e) { toast(e.message || '실패'); });
    }
  }).catch(function () {});
}

/* 6-12. 소모품 구매신청 */
function viewSupplies() {
  var v = $('#view');
  v.innerHTML = pageHead('소모품 구매', '팀장급 이상 신청 · 경영지원 결재', '') + '<div id="spBody" class="empty">불러오는 중…</div>';
  api('supplies', {}).then(function (d) {
    if (!d) return;
    var h = '';
    if (d.canWrite) {
      h += '<div class="card"><div class="card-t"><span class="dot"></span>구매신청 작성</div><div class="grid g2">' +
        '<label class="f"><span class="l">품목명</span><input id="spItem" type="text" placeholder="예: 배변패드 100매"></label>' +
        '<label class="f"><span class="l">구매링크</span><input id="spLink" type="text" placeholder="https://"></label>' +
        '<label class="f"><span class="l">제품단가</span><input id="spPrice" type="number" value="0"></label>' +
        '<label class="f"><span class="l">수량</span><input id="spQty" type="number" value="1"></label>' +
        '<label class="f"><span class="l">구매시기</span><input id="spWhen" type="text" placeholder="예: 12/10까지"></label>' +
        '<label class="f"><span class="l">납기방법</span><select id="spDeliver">' + optHtml(['배송', '직접운송', '직접수령'], '배송') + '</select></label></div>' +
        '<label class="f"><span class="l">구매사유</span><input id="spReason" type="text"></label>' +
        '<div class="row" style="margin-top:8px"><b id="spTotal">총금액 0원</b><span style="flex:1"></span>' +
        '<button class="btn" id="spDraft">임시저장</button><button class="btn primary" id="spSubmit">결제상신</button></div></div>';
    }
    h += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>신청 목록 ' + d.all.length + '건</div>';
    if (!d.all.length) h += '<div class="empty">신청이 없습니다.</div>';
    d.all.forEach(function (x) {
      var chip = x.상태 === '승인' ? 'ok' : x.상태 === '반려' ? 'bad' : x.상태 === '구매완료' ? 'ok' : 'warn';
      h += '<div class="list-item" style="display:block"><div class="row"><b>' + esc(x.품목명) + '</b> <span class="muted small">' + esc(x.신청자) + ' · ' + esc(x.신청일) + '</span>' +
        '<span class="chip ' + chip + '" style="margin-left:auto">' + esc(x.상태) + '</span></div>' +
        '<div class="muted small">' + won(x.총금액) + ' (' + won(x.제품단가) + ' × ' + x.구매수량 + ') · ' + esc(x.납기방법) + ' · ' + esc(x.구매사유 || '') + '</div>' +
        (x.반려사유 ? '<div class="small" style="color:#C80808">반려: ' + esc(x.반려사유) + '</div>' : '') +
        (d.canAdmin && ['결제상신', '승인'].indexOf(x.상태) >= 0 ? '<div class="row" style="gap:6px;margin-top:6px">' +
          (x.상태 === '결제상신' ? '<button class="btn sm primary" data-sp-a="' + esc(x.req_id) + '">승인</button><button class="btn sm" data-sp-r="' + esc(x.req_id) + '">반려</button>' : '') +
          (x.상태 === '승인' ? '<button class="btn sm" data-sp-c="' + esc(x.req_id) + '">구매완료</button>' : '') + '</div>' : '') + '</div>';
    });
    h += '</div>';
    $('#spBody').outerHTML = '<div id="spBody">' + h + '</div>';
    function total() {
      var t = (+$('#spPrice').value || 0) * (+$('#spQty').value || 0);
      $('#spTotal').textContent = '총금액 ' + won(t);
    }
    if (d.canWrite) {
      $('#spPrice').oninput = total; $('#spQty').oninput = total; total();
      var send = function (status) {
        api('supply_save', { item: $('#spItem').value, link: $('#spLink').value, price: $('#spPrice').value, qty: $('#spQty').value,
          when: $('#spWhen').value, delivery: $('#spDeliver').value, reason: $('#spReason').value, status: status })
          .then(function (r) { if (r) { toast(status + ' · ' + won(r.총금액)); viewSupplies(); } }).catch(function (e) { toast(e.message || '실패'); });
      };
      $('#spDraft').onclick = function () { send('임시저장'); };
      $('#spSubmit').onclick = function () { send('결제상신'); };
    }
    $$('[data-sp-a]').forEach(function (b) { b.onclick = function () { rev(b.getAttribute('data-sp-a'), 'approve'); }; });
    $$('[data-sp-r]').forEach(function (b) { b.onclick = function () { rev(b.getAttribute('data-sp-r'), 'reject'); }; });
    $$('[data-sp-c]').forEach(function (b) { b.onclick = function () { rev(b.getAttribute('data-sp-c'), 'complete'); }; });
    function rev(id, dec) {
      api('supply_review', { req_id: id, decision: dec, reason: dec === 'reject' ? '예산·중복 구매 확인 필요' : '' })
        .then(function (r) { if (r) { toast(r.상태); viewSupplies(); } }).catch(function (e) { toast(e.message || '실패'); });
    }
  }).catch(function () {});
}

/* 7. 멍바디 대상 */
function viewBodyList() {
  var v = $('#view');
  v.innerHTML = pageHead('멍바디', '요일 고정 · 주 1회 6항목', dateNav('bcDate', state.date)) + '<div id="bclBody" class="empty">불러오는 중…</div>';
  bindDateNav('bcDate', viewBodyList);
  api('body_targets', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="grid g3" style="margin-bottom:12px">' + stat('대상', d.targets_n) +
      stat('완료', d.done_n) + stat('미완료', d.targets_n - d.done_n, d.targets_n - d.done_n > 0) + '</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(dateKo(d.date)) + ' 대상</div>';
    if (!d.targets.length) html += '<div class="empty">오늘 멍바디 대상이 없습니다.</div>';
    d.targets.forEach(function (t) {
      html += '<div class="list-item"><div class="avatar">' + esc(initial(t.이름)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(t.이름) + '</b> <span class="muted">' + esc(t.견종) + ' · ' + esc(t.체중구간) + '</span></div>' +
        '<div class="muted">' + (t.완료 ? '체온 ' + esc(t.체온) + ' · 체중 ' + esc(t.체중kg || '-') : (t.등원 ? '등원함 · 미입력' : '미등원')) + '</div></div>' +
        (t.완료 ? '<span class="chip ' + (t.판정 === '정상' ? 'ok' : t.판정 === '주의' ? 'warn' : 'bad') + '">' + esc(t.판정) + '</span>' : '') +
        '<a class="btn sm ' + (t.완료 ? '' : 'primary') + '" href="#/bodycheck/' + esc(t.dog_id) + '">' + (t.완료 ? '수정' : '입력') + '</a></div>';
    });
    html += '</div>';
    $('#bclBody').outerHTML = html;
  });
}

/* 8. 멍바디 입력 */
function viewBodyForm(dogId) {
  var v = $('#view');
  v.innerHTML = '<div class="empty">불러오는 중…</div>';
  api('body_get', { dog_id: dogId, date: state.date }).then(function (d) {
    if (!d) return;
    var r = d.ranges, t = d.today || {};
    var fields = [
      ['체중kg', '체중(kg)', t.체중kg, null, 'step="0.1"'],
      ['체온', '체온(℃)', t.체온, r.temp, 'step="0.1"'],
      ['심박', '심박(회/분)', t.심박, r.hr, ''],
      ['호흡', '호흡(회/분)', t.호흡, r.rr, ''],
      ['맥박', '맥박(회/분)', t.맥박, r.pulse, ''],
      ['CRT', 'CRT(초)', t.CRT, r.crt, 'step="0.5"']
    ];
    var html = pageHead(d.dog.이름 + ' 멍바디', dateKo(d.date) + ' · 6항목', '<a class="btn sm" href="#/bodycheck">대상 목록</a>');
    html += '<div class="range-note" style="margin-bottom:12px">정상범위 — 체온 ' + r.temp[0] + '~' + r.temp[1] + '℃ · 심박 ' + r.hr[0] + '~' + r.hr[1] +
      ' · 호흡 ' + r.rr[0] + '~' + r.rr[1] + ' · 맥박 ' + r.pulse[0] + '~' + r.pulse[1] + ' · CRT ' + r.crt[0] + '~' + r.crt[1] + '초(3초↑ 경고)</div>';
    html += '<div class="bc-grid" id="bcF">';
    fields.forEach(function (f) {
      var prev = d.prev ? d.prev[f[0]] : '';
      html += '<div class="bc-item"><div class="lbl">' + f[1] + '</div>' +
        '<input type="number" ' + f[4] + ' data-k="' + f[0] + '" value="' + esc(f[2] || '') + '" placeholder="' + (prev || '') + '">' +
        '<div class="rng" data-rng="' + f[0] + '">' + (prev ? '이전 ' + prev : '이전 기록 없음') + '</div>' +
        '<div class="bar"><div class="fill" style="width:0"></div></div></div>';
    });
    html += '</div>';
    html += '<div id="bcVerdict" style="margin:12px 0"></div>' +
      '<label class="f"><span class="l">메모 (월말 특이사항·보정 사유)</span><textarea id="bcMemo">' + esc(t.메모 || '') + '</textarea></label>' +
      '<div class="row"><button class="btn primary" id="bcSave">저장</button>' +
      '<button class="btn ghost" id="bcSaveGo">저장 → 리포트</button></div>';
    $('#view').innerHTML = html;

    function judge() {
      var v2 = read();
      var notes = [], level = 0;
      function chk(lbl, val, rg, warnOnly) {
        if (val === '' || isNaN(val)) return;
        val = +val;
        if (val < rg[0]) { notes.push(lbl + ' ' + val + ' 낮음'); level = Math.max(level, warnOnly ? 1 : 2); }
        if (val > rg[1]) { notes.push(lbl + ' ' + val + ' 높음'); level = Math.max(level, warnOnly ? 1 : 2); }
      }
      chk('체온', v2.체온, r.temp, false); chk('심박', v2.심박, r.hr, true);
      chk('호흡', v2.호흡, r.rr, true); chk('맥박', v2.맥박, r.pulse, true);
      if (v2.CRT !== '' && !isNaN(v2.CRT)) {
        if (+v2.CRT >= 3) { notes.push('CRT 3초 이상'); level = 2; }
        else if (+v2.CRT > r.crt[1]) { notes.push('CRT 높음'); level = Math.max(level, 1); }
      }
      if (v2.호흡 !== '' && +v2.호흡 > 40) level = 2;
      var verdict = level === 0 ? '정상' : level === 1 ? '주의' : '병원상담';
      var el = $('#bcVerdict');
      el.innerHTML = '<div class="verdict ' + verdict + '">' + verdict + '<span style="font-weight:400;font-size:12px">' +
        (notes.length ? notes.join(' · ') : '정상 범위 안에 있습니다.') + '</span></div>';
      $$('.bc-item').forEach(function (item) {
        var k = item.querySelector('input').getAttribute('data-k');
        var rg = { '체온': r.temp, '심박': r.hr, '호흡': r.rr, '맥박': r.pulse, 'CRT': r.crt }[k];
        var fill = item.querySelector('.fill');
        if (!rg) { fill.style.width = '0'; return; }
        var val = item.querySelector('input').value;
        if (val === '') { fill.style.width = '0'; return; }
        var p = Math.max(0, Math.min(1, (val - rg[0] * 0.85) / (rg[1] * 1.15 - rg[0] * 0.85)));
        fill.style.width = (p * 100) + '%';
        fill.className = 'fill' + (+val < rg[0] || +val > rg[1] ? ' bad' : '');
        var dd = item.querySelector('.rng');
        var prev = d.prev ? d.prev[k] : '';
        if (prev !== '' && prev !== undefined && val !== '') {
          var delta = (+val - +prev).toFixed(1);
          dd.innerHTML = '이전 ' + prev + ' · <b style="color:' + (Math.abs(delta) > 0 ? '#C80808' : '#4F4F4F') + '">' + (delta > 0 ? '+' : '') + delta + '</b>';
        }
      });
    }
    function read() {
      var o = {};
      $$('#bcF input').forEach(function (i) { o[i.getAttribute('data-k')] = i.value; });
      return o;
    }
    $('#bcF').addEventListener('input', judge);
    judge();
    var save = function (goReport) {
      var vals = read();
      if (!vals.체온) { toast('체온은 필수입니다.'); return; }
      var payload = { dog_id: dogId, date: d.date, 메모: $('#bcMemo').value };
      Object.keys(vals).forEach(function (k) { payload[k] = vals[k]; });
      api('body_save', payload).then(function (res) {
        if (!res) return;
        toast('저장됨 · 판정 ' + res.판정);
        if (goReport) location.hash = '#/report/' + res.report_id;
        else viewBodyForm(dogId);
      }).catch(function () {});
    };
    $('#bcSave').onclick = function () { save(false); };
    $('#bcSaveGo').onclick = function () { save(true); };
  });
}

/* 9. 리포트 */
function viewReport(logId) {
  var v = $('#view');
  v.innerHTML = '<div class="empty">불러오는 중…</div>';
  api('report', { id: logId }).then(function (d) {
    if (!d) return;
    var r = d.report;
    var html = pageHead(r.dog + ' 리포트', dateKo(r.날짜) + ' · ' + r.템플릿,
      '<a class="btn sm" href="#/media/board">상황판</a>');
    html += '<div class="card"><div class="card-t"><span class="dot"></span>승인 상태</div>' +
      '<div class="row"><span class="chip ' + (r.승인상태 === 'approved' || r.승인상태 === 'sent' ? 'ok' : r.승인상태 === 'rejected' ? 'bad' : 'warn') + '">' +
      esc(r.승인상태) + '</span>' + (r.승인자 ? '<span class="muted">승인 ' + esc(r.승인자) + '</span>' : '') +
      (r.발송시각 ? '<span class="muted">발송 ' + esc(r.발송시각) + '</span>' : '') + '</div>' +
      '<div class="muted" style="margin-top:8px">승인 전에는 발송 버튼이 잠깁니다 (M9-6)</div></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>본문</div>' +
      '<textarea id="rpBody" style="min-height:140px">' + esc(r.본문) + '</textarea>' +
      '<div class="grid g3" style="margin-top:10px">' +
      ['사진1', '사진2', '사진3'].map(function (k) {
        return '<label class="f"><span class="l">' + k + ' (URL 또는 파일)</span>' +
          '<input type="text" id="rp_' + k + '" value="' + esc(r[k]) + '" placeholder="업로드하면 자동 크롭·밝기 보정">' +
          '<input type="file" accept="image/*" data-photo="' + k + '" style="margin-top:6px;font-size:12px"></label>';
      }).join('') + '</div>' +
      '<div class="muted small">사진은 업로드 시 <b>자동 크롭(4:5) + 자동 밝기 보정</b>이 적용됩니다.</div>' +
      '<label class="f"><span class="l">발송 채널</span><select id="rpCh">' +
      ['링크복사', '문자', '알림톡', '대면', '포털'].map(function (c) {
        return '<option' + (r.채널 === c ? ' selected' : '') + '>' + c + '</option>';
      }).join('') + '</select></label>' +
      '<div class="row"><button class="btn" id="rpSave">저장</button>' +
      (d.canApprove ? '<button class="btn magenta" id="rpApprove">승인</button>' : '') +
      '<button class="btn primary" id="rpSend" ' + (r.승인상태 === 'approved' ? '' : 'disabled') + '>발송</button></div></div>';
    $('#view').innerHTML = html;
    $$('[data-photo]').forEach(function (inp) {
      inp.onchange = function () {
        var f = inp.files[0]; if (!f) return;
        var key = inp.getAttribute('data-photo');
        toast('자동 크롭·밝기 보정 중…');
        processImage(f, { ratio: '4:5', max: 420, quality: 0.6 }).then(function (res) {
          $('#rp_' + key).value = res.dataUrl;
          toast(key + ' 보정 완료 (' + res.brightness + ')');
        }).catch(function (e) { toast(e.message); });
      };
    });
    $('#rpSave').onclick = function () {
      api('report_save', {
        report_id: r.report_id, 본문: $('#rpBody').value, 사진1: $('#rp_사진1').value,
        사진2: $('#rp_사진2').value, 사진3: $('#rp_사진3').value, 채널: $('#rpCh').value
      }).then(function (x) { if (x) toast('저장됨'); }).catch(function () {});
    };
    var ap = $('#rpApprove');
    if (ap) ap.onclick = function () {
      api('report_approve', { report_id: r.report_id, decision: 'approved' })
        .then(function () { toast('승인됨'); viewReport(logId); }).catch(function () {});
    };
    $('#rpSend').onclick = function () {
      api('report_send', { report_id: r.report_id, channel: $('#rpCh').value })
        .then(function (x) { if (x) { toast('발송 완료'); viewReport(logId); } }).catch(function () {});
    };
  });
}

/* 10. 영상 승인함 */
function viewMediaReview() {
  var v = $('#view');
  v.innerHTML = pageHead('영상·자료 승인함', '업무폰 메일로 온 검수 요청 · 선생님 한마디·⭐ 포토제닉까지 검수',
    '<a class="btn sm" href="#/media/board">상황판</a>') + '<div id="rvBody" class="empty">불러오는 중…</div>';
  api('media_review', {}).then(function (d) {
    if (!d) return;
    var canFb = !!(state.user && state.user.canLead);
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>승인 대기 ' + d.total + '건</div>';
    if (!d.pending.length) html += '<div class="empty">승인할 항목이 없습니다.</div>';
    d.pending.forEach(function (p) {
      var tb = p.코멘트 ? bubble({ 이름: p.촬영자정보.이름, 배지: p.촬영자정보.배지, 코멘트: p.코멘트, slotLabel: p.slotLabel, small: true, pink: true }) : '';
      html += '<div class="list-item" style="display:block">' +
        '<div class="row" style="gap:10px;align-items:flex-start;flex-wrap:nowrap">' +
          '<div class="avatar" style="background:#0E7C66;color:#fff">' + esc(initial(p.dog)) + '</div>' +
          '<div style="flex:1;min-width:0"><div><b>' + esc(p.dog) + '</b> <span class="muted">' + esc(p.사업부) + ' · ' + esc(p.slotLabel) + ' · ' + esc(p.media_type) + '</span></div>' +
            '<div class="muted">촬영 ' + esc(p.촬영자정보.이름) + (p.촬영자정보.배지 ? '(' + esc(p.촬영자정보.배지) + ')' : '') +
            ' · 업로드 ' + esc(p.업로드시각) + (p.대기분 > 120 ? ' <b style="color:#C80808">(' + p.대기분 + '분 대기)</b>' : '') + '</div>' +
            (p.원본URL ? '<a class="small" href="' + esc(p.원본URL) + '" target="_blank" rel="noopener">원본 열기 ↗</a>' : '') + '</div>' +
          '<div class="row" style="gap:4px"><button class="btn sm primary" data-ap="' + esc(p.media_id) + '" data-dog="' + esc(p.dog_id) +
            '" data-date="' + esc(p.날짜) + '" data-slot="' + esc(p.slot) + '" data-star="' + esc(p.포토제닉) + '">승인</button>' +
          '<button class="btn sm" data-rj="' + esc(p.media_id) + '" data-dog="' + esc(p.dog_id) +
            '" data-date="' + esc(p.날짜) + '" data-slot="' + esc(p.slot) + '">반려</button></div>' +
        '</div>' +
        '<div style="margin-top:8px;padding-left:44px">' +
          '<label class="f" style="margin-bottom:6px"><span class="l">담당 선생님 한마디 (보호자에게 함께 발송)</span>' +
            '<textarea id="cm_' + esc(p.media_id) + '" rows="2" maxlength="90" placeholder="예: 오늘 처음으로 미끄럼틀 혼자 탔어요!">' + esc(p.코멘트) + '</textarea></label>' +
          starToggle('st_' + esc(p.media_id), p.포토제닉 === 'Y', p.canPhotogenic) +
          tb +
          feedbackBox(p) +
          (canFb ? '<button class="btn sm ghost" data-fb="' + esc(p.media_id) + '" data-dog="' + esc(p.dog) +
            '" data-cur="' + esc(p.내부피드백 || '') + '" style="margin-top:6px">✍️ 선생님 피드백 (내부)</button>' : '') +
        '</div></div>';
    });
    html += '</div>';
    $('#rvBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var a = e.target.closest('[data-ap]'), r = e.target.closest('[data-rj]'), f = e.target.closest('[data-fb]');
      if (f) { feedbackModal(f.getAttribute('data-fb'), f.getAttribute('data-cur'), f.getAttribute('data-dog'), viewMediaReview); return; }
      if (!a && !r) return;
      var t = a || r, dog = t.getAttribute('data-dog'), dt = t.getAttribute('data-date'), slot = t.getAttribute('data-slot');
      if (a) {
        var id = a.getAttribute('data-ap');
        var cm = $('#cm_' + id) ? $('#cm_' + id).value : '';
        var star = readStar('st_' + id, a.getAttribute('data-star'));
        api('media_save', { dog_id: dog, date: dt, slot: slot, op: 'approve', 코멘트: cm, 포토제닉: star })
          .then(function () { toast('승인됨'); viewMediaReview(); }).catch(function () {});
      } else {
        var m = modal('<h3>반려 사유</h3><label class="f"><select id="rjR">' +
          ['흔들림', '견미검출', '사람노출', '길이초과', '동의없음', '기타'].map(function (x) { return '<option>' + x + '</option>'; }).join('') +
          '</select></label><button class="btn primary block" id="rjGo">반려</button><button class="btn ghost block" data-close="1" style="margin-top:8px">닫기</button>');
        m.querySelector('#rjGo').onclick = function () {
          api('media_save', { dog_id: dog, date: dt, slot: slot, op: 'reject', reason: m.querySelector('#rjR').value })
            .then(function () { toast('반려됨'); closeModal(); viewMediaReview(); }).catch(function () {});
        };
        m.querySelector('[data-close]').onclick = closeModal;
      }
    }, { once: true });
  });
}

/* 11. 4슬롯 상황판 */
function viewMediaBoard() {
  var dept = localStorage.getItem('petko_dept') || '유치원';
  var v = $('#view');
  v.innerHTML = pageHead('훈련영상 상황판', '견 × 필수 4슬롯 · 미촬영이 바로 보입니다',
    (state.user && state.user.canPhoto ? '<a class="btn sm" href="#/photogenic">⭐ 포토제닉</a>' : '') +
    dateNav('mbDate', state.date)) + '<div id="mbBody" class="empty">불러오는 중…</div>';
  bindDateNav('mbDate', viewMediaBoard);
  var inboxP = api('media_feedback_inbox', {}).catch(function () { return null; });
  Promise.all([api('media_board', { date: state.date, dept: dept }), inboxP]).then(function (res) {
    var d = res[0], inbox = res[1];
    if (!d) return;
    var html = '<div class="row" style="margin-bottom:10px">' +
      d.depts.map(function (x) {
        return '<button class="chip' + (x === d.dept ? ' on' : '') + '" data-dept="' + esc(x) + '">' + esc(x) + '</button>';
      }).join('') + '</div>';
    html += '<div class="grid g4" style="margin-bottom:12px">' +
      stat('목표', d.target) + stat('미촬영', d.cards.미촬영, d.cards.미촬영 > 0) +
      stat('승인대기', d.cards.승인대기, d.cards.승인대기 > 0) + stat('완료율', d.완료율 + '%') + '</div>';
    if (inbox && inbox.items && inbox.items.length) {
      html += '<div class="card" style="margin-bottom:12px;border-color:#F0D89A;background:#FFFDF7">' +
        '<div class="card-t"><span class="dot" style="background:#C98A00"></span>내가 받은 선생님 피드백 ' +
        '<span class="fb-tag">내부 전용 · 보호자 비노출</span>' +
        '<a class="btn sm ghost" style="margin-left:auto" href="#/tasks">내 업무</a></div>';
      inbox.items.slice(0, 3).forEach(function (it) {
        html += '<div class="fb-line"><div class="d">' + esc(String(it.날짜).substring(5)) + '</div><div style="flex:1">' +
          '<div><b>' + esc(it.dog || '개체') + '</b> <span class="muted small">' + esc(it.slotLabel) + '</span> ' +
          '<span class="who">' + esc(it.피드백작성자) + '</span></div>' +
          '<div class="small">' + esc(it.내부피드백) + '</div></div></div>';
      });
      if (inbox.items.length > 3) html += '<div class="muted small" style="margin-top:6px">외 ' + (inbox.items.length - 3) + '건 · 내 업무에서 전체 보기</div>';
      html += '</div>';
    }
    html += '<div class="card" style="padding:8px;overflow:auto"><table class="mx"><thead><tr><th style="text-align:left">견 / 담당</th>' +
      d.slotLabels.map(function (l) { return '<th>' + esc(l) + '</th>'; }).join('') + '<th>완료</th><th>다음 조치</th></tr></thead><tbody>';
    d.subjects.forEach(function (s) {
      html += '<tr><td class="dog"><b>' + esc(s.이름) + '</b><div class="muted">' + esc(s.담당 || '-') + ' · ' + esc(s.사업부) +
        (s.canPhotogenic ? ' <span class="st" style="color:#C98A00">⭐가능</span>' : '') + '</div></td>';
      s.cells.forEach(function (c) {
        html += '<td><div class="slot ' + c.status + '" data-dog="' + esc(s.dog_id) + '" data-slot="' + esc(c.slot) + '" data-status="' + esc(c.status) + '">' +
          '<span class="s">' + esc(c.statusLabel) + '</span>' + (c.time ? '<span>' + esc(c.time) + '</span>' : '') +
          (c.na사유 ? '<span>' + esc(c.na사유) + '</span>' : '') +
          (c.코멘트 ? '<span class="cm">💬 한마디</span>' : '') +
          (c.포토제닉 === 'Y' ? '<span class="st">⭐ ' + esc(c.게시상태 || '후보') + '</span>' : '') +
          (c.내부피드백 ? '<span class="st" style="color:#8A6100">✍️ 피드백</span>' : '') + '</div></td>';
      });
      html += '<td><b>' + s.완료 + '/' + s.전체 + '</b></td><td class="muted" style="text-align:left">' + esc(s.다음조치) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    $('#mbBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var dp = e.target.closest('[data-dept]');
      if (dp) { localStorage.setItem('petko_dept', dp.getAttribute('data-dept')); viewMediaBoard(); return; }
      var cell = e.target.closest('.slot');
      if (!cell) return;
      var did = cell.getAttribute('data-dog'), slot = cell.getAttribute('data-slot');
      var s = d.subjects.filter(function (x) { return x.dog_id === did; })[0];
      var c = s ? s.cells.filter(function (x) { return x.slot === slot; })[0] : null;
      if (s && c) slotModal(s, c, d.dept);
    }, { once: true });
  });
}

function slotModal(s, c, dept) {
  var dogId = s.dog_id, slot = c.slot, status = c.status;
  var head = '<h3>' + esc(s.이름) + ' · ' + esc(SLOT_LABEL(slot)) + ' <span class="chip">' + esc(statusLabel(status)) + '</span></h3>';
  var html = head;
  // 보호자 타임라인 미리보기 — 담당 선생님 말풍선(내부피드백은 여기 나오지 않는다)
  if (c.코멘트) {
    html += '<div class="tb-preview">보호자 타임라인에는 이렇게 보입니다</div>' +
      bubble({ 이름: (c.촬영자 && c.촬영자.이름) || c.코멘트작성자, 배지: c.촬영자 && c.촬영자.배지, 코멘트: c.코멘트, slotLabel: c.label });
  }
  if (c.내부피드백) html += feedbackBox(c);

  if (status === 'none' || status === 'rejected' || status === 'na') {
    html += '<div class="range-note" style="margin:10px 0">업로드하면 <b>자동 크롭 · 자동 음소거 · 밝기 보정</b>이 기본 적용됩니다.</div>' +
      '<label class="f"><span class="l">자료 종류</span><select id="msType"><option value="photo">사진 (자동 크롭·밝기 보정)</option><option value="video">영상 (자동 크롭·음소거·밝기 보정)</option></select></label>' +
      '<label class="f"><span class="l">자동 크롭 비율</span><select id="msRatio"><option value="4:5">4:5 (기본)</option><option value="1:1">1:1 정방</option><option value="원본">원본 비율</option></select></label>' +
      '<label class="f"><span class="l">파일 선택 (사진/영상)</span><input id="msFile" type="file" accept="image/*,video/*"></label>' +
      '<div id="msPrev"></div>' +
      '<label class="f" style="margin-top:8px"><span class="l">담당 선생님 한마디 (보호자에게 함께 발송)</span>' +
        '<textarea id="msCm" rows="2" maxlength="90" placeholder="예: 오늘 처음으로 미끄럼틀 혼자 탔어요!">' + esc(c.코멘트 || '') + '</textarea></label>' +
      '<div class="cm-count" id="msCmCnt">0/90</div>' +
      starToggle('st_' + esc(c.media_id || 'new'), c.포토제닉 === 'Y', s.canPhotogenic) +
      '<button class="btn primary block" id="msUp">업로드 · 자동 보정 · 승인요청</button>';
  }
  if (status === 'processing') {
    html += '<div class="muted" style="margin:10px 0 8px">자동 보정(크롭·음소거·밝기)이 진행 중입니다.</div>' +
      '<button class="btn primary block" id="msDone">보정 완료 → 승인 요청</button>';
  }
  if (status === 'pending') {
    html += '<label class="f" style="margin-top:10px"><span class="l">담당 선생님 한마디 (검수·수정 가능)</span>' +
        '<textarea id="msCm" rows="2" maxlength="90">' + esc(c.코멘트 || '') + '</textarea></label>' +
      '<div class="cm-count" id="msCmCnt">0/90</div>' +
      starToggle('st_' + esc(c.media_id || 'new'), c.포토제닉 === 'Y', s.canPhotogenic) +
      '<button class="btn primary block" id="msAp">승인</button><div style="height:8px"></div>' +
      '<button class="btn block" id="msRj">반려</button>';
  }
  if (status === 'approved') {
    html += '<label class="f" style="margin-top:10px"><span class="l">담당 선생님 한마디</span>' +
        '<textarea id="msCm" rows="2" maxlength="90">' + esc(c.코멘트 || '') + '</textarea></label>' +
      '<div class="cm-count" id="msCmCnt">0/90</div>' +
      starToggle('st_' + esc(c.media_id || 'new'), c.포토제닉 === 'Y', s.canPhotogenic) +
      '<button class="btn primary block" id="msSend">보호자 발송</button><div style="height:8px"></div>' +
      '<button class="btn block" id="msCmSave">한마디·⭐ 저장</button>';
  }
  if (status === 'sent' && (state.user && (state.user.canLead || c.촬영자 && c.촬영자.이름 === state.user.이름))) {
    html += '<label class="f" style="margin-top:10px"><span class="l">담당 선생님 한마디</span>' +
        '<textarea id="msCm" rows="2" maxlength="90">' + esc(c.코멘트 || '') + '</textarea></label>' +
      '<div class="cm-count" id="msCmCnt">0/90</div>' +
      '<button class="btn block" id="msCmSave">한마디 저장</button>';
  }
  if ((state.user && state.user.canLead) && c.media_id) {
    html += '<div style="height:8px"></div><button class="btn block" id="msFb" style="border-color:#F0D89A;background:#FFFAEF;color:#8A6100">✍️ 선생님 피드백 (내부 전용)</button>';
  }
  html += '<div style="height:8px"></div><button class="btn ghost block" id="msNa">해당없음(사유)</button>' +
    '<div class="foot"><button class="btn ghost block" data-close="1">닫기</button></div>';
  var m = modal(html);
  var done = function (msg) { toast(msg); closeModal(); viewMediaBoard(); };
  var bind = function (id, fn) { var b = m.querySelector('#' + id); if (b) b.onclick = fn; };
  var picked = null, processed = null;
  var cmIn = m.querySelector('#msCm'), cmCnt = m.querySelector('#msCmCnt');
  var readCm = function () { return cmIn ? cmIn.value.trim() : ''; };
  if (cmIn && cmCnt) {
    var sync = function () { cmCnt.textContent = cmIn.value.length + '/90'; cmCnt.className = 'cm-count' + (cmIn.value.length > 90 ? ' over' : ''); };
    cmIn.addEventListener('input', sync); sync();
  }
  var starEl = m.querySelector('#st_' + (c.media_id || 'new'));
  var starVal = function () { if (!starEl) return ''; return starEl.checked ? 'Y' : (c.포토제닉 === 'Y' ? 'N' : ''); };

  var fileIn = m.querySelector('#msFile');
  if (fileIn) fileIn.onchange = function () {
    var f = fileIn.files[0];
    if (!f) return;
    picked = f;
    processed = null;
    var type = f.type.indexOf('video') >= 0 ? 'video' : 'photo';
    m.querySelector('#msType').value = type;
    var prev = m.querySelector('#msPrev');
    if (type === 'photo') {
      prev.innerHTML = '<div class="muted">자동 크롭·밝기 보정 중…</div>';
      processImage(f, { ratio: m.querySelector('#msRatio').value }).then(function (r) {
        processed = r;
        prev.innerHTML = '<img src="' + r.dataUrl + '" style="width:100%;border-radius:10px;border:1px solid #E7E7E7">' +
          '<div class="row" style="gap:6px;margin-top:6px"><span class="chip ok">자동 크롭 ' + esc(r.ratio) + '</span>' +
          '<span class="chip ok">밝기 ' + esc(r.brightness) + '</span><span class="chip">' + r.w + '×' + r.h + '</span></div>';
      }).catch(function (e) { prev.innerHTML = '<div class="chip bad">' + esc(e.message) + '</div>'; });
    } else {
      var vp = videoPipeline(f);
      prev.innerHTML = '<div class="small">' + esc(vp.name) + ' · ' + Math.round(vp.bytes / 1024) + 'KB</div>' + pipelineChips(vp.steps);
    }
  };

  bind('msUp', function () {
    var type = m.querySelector('#msType').value;
    var ratio = m.querySelector('#msRatio') ? m.querySelector('#msRatio').value : '4:5';
    if (!picked && !processed) { toast('파일을 먼저 선택해 주세요.'); return; }
    if (type === 'photo' && !processed) { toast('사진 보정이 끝날 때까지 잠시만 기다려 주세요.'); return; }
    var cm = readCm(), star = starVal();
    var payload = { dog_id: dogId, date: state.date, slot: slot, op: 'upload', dept: dept, media_type: type,
                    url: picked ? picked.name : '', 자동크롭: true, 자동음소거: true, 밝기보정: true, 비율: ratio,
                    코멘트: cm, 포토제닉: star };
    api('media_save', payload).then(function (r) {
      if (!r) return;
      toast('업로드 완료 · 자동 보정 중');
      setTimeout(function () {
        api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'done', media_type: type,
          url: picked ? picked.name : '', result_url: processed ? processed.dataUrl : '', 비율: ratio,
          밝기값: processed ? processed.brightness : '자동', 코멘트: cm, 포토제닉: star })
          .then(function (r2) { if (r2) done('자동 보정 완료 · 승인요청 메일 발송'); }).catch(function () {});
      }, type === 'photo' ? 500 : 1400);
    }).catch(function () {});
  });
  bind('msDone', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'done' })
      .then(function (r) { if (r) done('보정 완료 · 승인요청 메일 발송'); }).catch(function () {});
  });
  bind('msAp', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'approve', 코멘트: readCm(), 포토제닉: starVal() })
      .then(function (r) { if (r) done('승인됨'); }).catch(function () {});
  });
  bind('msCmSave', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'comment', 코멘트: readCm() })
      .then(function (r) { if (r) done('한마디 저장'); }).catch(function () {});
  });
  bind('msRj', function () {
    var r = prompt('반려 사유 (흔들림/견미검출/사람노출/길이초과/동의없음/기타)', '흔들림');
    if (!r) return;
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'reject', reason: r })
      .then(function (x) { if (x) done('반려됨'); }).catch(function () {});
  });
  bind('msSend', function () {
    var cm = readCm();
    var saveCm = (c.코멘트 !== cm) ? api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'comment', 코멘트: cm }) : Promise.resolve();
    saveCm.then(function () {
      api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'send' })
        .then(function (r) { if (r) done('보호자 발송 완료'); }).catch(function () {});
    }).catch(function () {});
  });
  bind('msFb', function () {
    feedbackModal(c.media_id, c.내부피드백, s.이름, viewMediaBoard);
  });
  bind('msNa', function () {
    var r = prompt('해당없음 사유 (예: 훈련 미실시, 휴원)', '');
    if (!r) return;
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'na', na사유: r })
      .then(function (x) { if (x) done('해당없음 처리'); }).catch(function () {});
  });
  m.querySelector('[data-close]').onclick = closeModal;
}
function SLOT_LABEL(s) { return ({ V1: '1차영상', V2: '2차영상·사진', TR: '훈련영상', MEAL: '밥영상', CLOSE: '마감영상' })[s] || s; }
function statusLabel(s) { return ({ none: '미촬영', processing: '보정중', pending: '승인대기', approved: '승인', rejected: '반려', sent: '발송완료', na: '해당없음' })[s] || s; }

/* 11-2. ⭐ 포토제닉 후보함 (마케팅·경영지원·팀장) */
function viewPhotogenic() {
  var cur = state.pgStatus || '전체';
  var v = $('#view');
  v.innerHTML = pageHead('⭐ 포토제닉 후보함', '게시 후보 · 촬영동의·SNS동의가 확인된 자료만 모입니다',
    '<a class="btn sm" href="#/media/board">4슬롯 상황판</a><a class="btn sm" href="#/media/review">승인함</a>') +
    '<div id="pgBody" class="empty">불러오는 중…</div>';
  api('photogenic', { 게시상태: cur }).then(function (d) {
    if (!d) return;
    var c = d.counts, idx = {};
    d.items.forEach(function (it) { idx[it.media_id] = it; });
    var html = '<div class="grid g4" style="margin-bottom:12px">' +
      stat('후보', c.후보) + stat('게시완료', c.게시완료) + stat('보류', c.보류) + stat('동의 철회 제외', c.제외, c.제외 > 0) + '</div>';
    html += '<div class="row" style="margin-bottom:12px">' +
      ['전체', '후보', '게시완료', '보류'].map(function (x) {
        var n = x === '전체' ? c.전체 : c[x];
        return '<button class="chip' + (x === d.게시상태 ? ' on' : '') + '" data-st="' + esc(x) + '">' + esc(x) + ' ' + n + '</button>';
      }).join('') +
      '<input id="pgQ" type="search" placeholder="개체 이름 검색" style="flex:1;min-width:130px;max-width:220px">' +
      '<a class="btn sm ghost" style="margin-left:auto" href="https://www.instagram.com/" target="_blank" rel="noopener">인스타 열기 ↗</a></div>';
    if (!d.items.length) {
      html += '<div class="card empty">아직 ⭐ 포토제닉으로 올린 자료가 없습니다.<br>' +
        '4슬롯 업로드·승인 화면에서 <b>⭐ 포토제닉 추천</b>을 체크하면 여기로 모입니다.</div>';
    } else {
      html += '<div class="pg-grid">';
      d.items.forEach(function (it) {
        var thumb = (it.결과URL && /^(https?:|data:image)/.test(it.결과URL))
          ? '<img src="' + esc(it.결과URL) + '" alt="' + esc(it.dog) + '">'
          : '<div class="ph"><span class="big">' + (it.media_type === 'photo' ? '📷' : '🎬') + '</span>' +
            esc(it.slotLabel) + '<br><span style="opacity:.65">' + esc(it.날짜) + '</span></div>';
        html += '<div class="pg-card" data-name="' + esc(it.dog + ' ' + it.견종 + ' ' + it.slotLabel) + '">' +
          '<div class="pg-thumb">' + thumb +
            '<span class="pg-slot">' + esc(it.slotLabel) + '</span>' +
            '<span class="pg-star">⭐ ' + esc(it.게시상태 || '후보') + '</span></div>' +
          '<div class="pg-body">' +
            '<div class="pg-name">' + esc(it.dog) + ' <span>' + esc(it.견종) + ' · ' + esc(it.사업부) + '</span></div>' +
            '<div class="pg-meta">' + esc(it.날짜) + ' · 보호자 ' + esc(it.보호자 || '-') + '<br>촬영 ' + esc(it.촬영자.이름) +
              (it.촬영자.배지 ? '(' + esc(it.촬영자.배지) + ')' : '') +
              (it.게시일시 ? ' · 게시 ' + esc(String(it.게시일시).substring(0, 10)) : '') + '</div>' +
            '<div class="pg-tags"><span class="chip ok" style="font-size:10.5px;padding:2px 7px">촬영동의 Y</span>' +
              '<span class="chip ok" style="font-size:10.5px;padding:2px 7px">SNS동의 Y</span>' +
              (it.media_type ? '<span class="chip" style="font-size:10.5px;padding:2px 7px">' + (it.media_type === 'photo' ? '사진' : '영상') + '</span>' : '') + '</div>' +
            (it.코멘트
              ? bubble({ 이름: it.코멘트작성자 || it.촬영자.이름, 배지: it.촬영자.배지, 코멘트: it.코멘트, small: true })
              : '<div class="muted small">선생님 한마디가 없습니다</div>') +
            (d.canFeedback ? '<div class="pg-fb">' + feedbackBox(it) + '</div>' : '') +
            '<div class="pg-acts">' +
              ['후보', '게시완료', '보류'].map(function (s2) {
                return '<button class="btn sm' + (it.게시상태 === s2 ? ' on' : '') + '" data-set="' + esc(it.media_id) + '" data-to="' + esc(s2) + '">' + esc(s2) + '</button>';
              }).join('') +
              '<button class="btn sm ghost" data-copy="' + esc(it.media_id) + '">문구 복사</button>' +
              (d.canFeedback ? '<button class="btn sm ghost" data-fb="' + esc(it.media_id) + '" data-dog="' + esc(it.dog) + '" data-cur="' + esc(it.내부피드백 || '') + '">✍️ 피드백</button>' : '') +
              '<button class="btn sm ghost" data-unstar="' + esc(it.media_id) + '">⭐ 해제</button>' +
            '</div></div></div>';
      });
      html += '</div>';
    }
    $('#pgBody').outerHTML = html;
    var q = $('#pgQ');
    if (q) q.addEventListener('input', function () {
      var kw = q.value.trim();
      $$('.pg-card').forEach(function (card) {
        card.style.display = (!kw || card.getAttribute('data-name').indexOf(kw) >= 0) ? '' : 'none';
      });
    });
    $('#view').addEventListener('click', function (e) {
      var st = e.target.closest('[data-st]');
      if (st) { state.pgStatus = st.getAttribute('data-st'); viewPhotogenic(); return; }
      var set = e.target.closest('[data-set]');
      if (set) {
        var to = set.getAttribute('data-to');
        api('photogenic_set', { media_id: set.getAttribute('data-set'), 게시상태: to })
          .then(function (r) { if (r) { toast('게시 상태 → ' + to); viewPhotogenic(); } }).catch(function () {});
        return;
      }
      var un = e.target.closest('[data-unstar]');
      if (un) {
        api('photogenic_set', { media_id: un.getAttribute('data-unstar'), 포토제닉: 'N' })
          .then(function (r) { if (r) { toast('⭐ 포토제닉 해제'); viewPhotogenic(); } }).catch(function () {});
        return;
      }
      var cp = e.target.closest('[data-copy]');
      if (cp) {
        var it = idx[cp.getAttribute('data-copy')];
        if (!it) return;
        copyText(pgCaption(it)).then(function () { toast('게시 문구를 복사했습니다'); })
          .catch(function () { toast('복사 실패 — 길게 눌러 복사해 주세요'); });
        return;
      }
      var fb = e.target.closest('[data-fb]');
      if (fb) feedbackModal(fb.getAttribute('data-fb'), fb.getAttribute('data-cur'), fb.getAttribute('data-dog'), viewPhotogenic);
    }, { once: true });
  });
}

function pgCaption(it) {
  var tags = ['#펫코도니아', '#' + String(it.dog || '').replace(/\s/g, ''), '#' + String(it.사업부 || '유치원')];
  return '🐾 ' + (it.dog || '') + (it.코멘트 ? '\n' + it.코멘트 : '') + '\n\n' + tags.join(' ');
}
function copyText(t) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
  return new Promise(function (resolve, reject) {
    try {
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta); resolve();
    } catch (e) { reject(e); }
  });
}

/* 12. 근무표 */
function viewShift() {
  var month = state.shiftMonth || monthOf(state.date);
  var v = $('#view');
  v.innerHTML = pageHead('근무표', month + ' · 케어 주3일(08:00~21:30 / 격주 12:00~21:30)', '<button class="btn sm" data-mv="-1">◀</button><button class="btn sm" data-mv="1">▶</button>' +
    (state.user && state.user.canLead ? '<button class="btn sm" id="shGen">기본설정 배치</button><a class="btn sm primary" href="#/shift/edit">설정</a>' : '')) + '<div id="shBody" class="empty">불러오는 중…</div>';
  var genBtn = $('#shGen');
  if (genBtn) genBtn.onclick = function () { shiftGenModal(month); };
  $('#view').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mv]');
    if (!b) return;
    state.shiftMonth = shiftMonth(month, +b.getAttribute('data-mv'));
    viewShift();
  }, { once: true });
  api('shift_board', { month: month }).then(function (d) {
    if (!d) return;
    var cyc = d.순환 || {};
    var banner = '<div class="card" style="margin-bottom:10px"><div class="card-t"><span class="dot" style="background:#1F1F1F"></span>화·수·목 밀어내기 순환' +
      (cyc.기준순환 ? '<span class="chip">' + esc(cyc.기준순환) + '</span><span class="muted small">기준주 ' + esc(cyc.기준주) + ' · ' + esc(cyc.단위) + ' 단위</span>' : '') +
      (state.user && state.user.canAdmin ? '<button class="btn sm" id="shCycleNext" style="margin-left:auto">다음 순환 →</button>' : '') + '</div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' + (d.주차 || []).map(function (w) {
        return '<span class="chip' + (w.경고 ? ' warn' : '') + '"' + (w.경고 ? ' title="' + esc(w.경고) + '"' : '') + '>' +
          esc(String(w.주시작).substring(5)) + '~ <b>' + esc(w.순환) + '</b> 앞 ' + esc(w.앞팀) + ' / 뒤 ' + esc(w.뒤팀) + ' · 제외 ' + esc(w.제외팀) + (w.경고 ? ' ⚠' : '') + '</span>';
      }).join('') + '</div></div>';
    var html = banner + '<div class="shift-wrap"><table class="shift"><thead><tr><th class="name">직원</th>';
    d.days.forEach(function (day) {
      html += '<th class="' + (day === todayStr() ? 'today' : '') + '">' + (+day.substring(8, 10)) + '<div>' + weekdayKo(day) + '</div></th>';
    });
    html += '</tr></thead><tbody>';
    d.people.forEach(function (p) {
      html += '<tr><td class="name"><b>' + esc(p.이름) + '</b><div class="muted">' + esc(p.팀 || p.파트) + '</div></td>';
      d.days.forEach(function (day) {
        var cell = d.grid[p.staff_id + '|' + day];
        var cls = !cell ? 'empty' : (['휴', '연차', '병가', '공가', '동원', '교육'].indexOf(cell.code) >= 0 ? 'off' : '');
        var style = cell && cls !== 'off' ? 'background:' + cell.색상 : '';
        html += '<td class="' + (day === todayStr() ? 'today' : '') + '"><span class="cell ' + cls + '"' + (cell && cell.순환 ? ' title="' + esc('밀어내기 ' + cell.순환 + ' ' + (cell.위치 === '앞' ? '앞조' : '뒷조')) + '"' : '') + ' style="' + style + '">' +
          (cell ? esc(cell.code) : '·') + '</span></td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div><div class="legend" style="margin-top:10px">' +
      d.codes.slice(0, 11).map(function (c) {
        return '<span><i style="background:' + c.색상 + '"></i>' + esc(c.code) + ' ' + esc(c.명칭) + '</span>';
      }).join('') + '</div>';
    $('#shBody').outerHTML = html;
    var nxt = $('#shCycleNext');
    if (nxt) nxt.onclick = function () {
      if (!confirm('화·수·목 밀어내기 순환을 다음으로 옮길까요? (AB→BC→CA) 이번 주 월요일이 기준주로 저장됩니다.')) return;
      api('shift_cycle', { op: 'next', date: state.date }).then(function (r) {
        if (!r) return;
        toast('순환 변경 → ' + (r.변경 || (r.순환 || {}).기준순환 || ''));
        viewShift();
      }).catch(function (e) { toast(e.message || '순환 변경 실패'); });
    };
  });
}

function shiftGenModal(month) {
  api('shift_defaults', { month: month }).then(function (d) {
    if (!d) return;
    var set = d.설정 || {};
    var head = '<div class="range-note" style="margin-bottom:8px">화·수·목은 <b>밀어내기 순환 ' + esc(set.현재순환 || 'AB') + '</b>(기준주 ' + esc(set.기준주 || '') + ' · ' + esc(set.단위 || '주') + ' 단위)' +
      ' — 앞조 풀타임 <b>케F/책O</b>, 뒷조 오후 <b>케M/책M</b>. 금·토·일·월은 <b>고정파트</b>(근무요일 기반' + (set.팀장포함 ? '' : ' · 팀장급 제외') + ').</div>';
    var weeks = '<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">' + (d.주차 || []).map(function (w) {
      return '<span class="chip' + (w.경고 ? ' warn' : '') + '"' + (w.경고 ? ' title="' + esc(w.경고) + '"' : '') + '>' +
        esc(String(w.주시작).substring(5)) + ' <b>' + esc(w.순환) + '</b> 앞 ' + esc(w.앞팀) + ' / 뒤 ' + esc(w.뒤팀) + ' · 제외 ' + esc(w.제외팀) + (w.경고 ? ' ⚠' : '') + '</span>';
    }).join('') + '</div>';
    var preview = (d.rows || []).slice(0, 40).map(function (r) {
      var badge = r.구분 === '순환' ? ('순환 ' + r.순환 + ' ' + (r.위치 === '앞' ? '앞' : '뒤')) : (r.구분 === '고정' ? '고정' : '기본');
      return '<div class="list-item"><b>' + esc(r.이름) + (r.경고 ? ' ⚠' : '') + '</b><span class="muted small">' + esc(r.팀 || '') + ' · ' + esc(badge) + '</span>' +
        '<span class="chip" style="margin-left:auto">' + esc(r.날짜.substring(5)) + '(' + esc(r.요일) + ') ' + esc(r.코드) + '</span></div>';
    }).join('');
    var short = (d.부족 || []).slice(0, 12).map(function (s) {
      return '<div class="list-item"><b>' + esc(s.날짜.substring(5)) + '(' + esc(s.요일) + ')</b>' +
        '<span class="muted small">' + esc(s.사유) + ' · ' + s.인원 + '/' + s.최소 + '</span>' +
        '<span class="chip warn" style="margin-left:auto">' + ((s.후보 || []).length ? '로트 후보 ' + esc(s.후보.map(function (x) { return x.이름; }).join('·')) : '후보 없음') + '</span></div>';
    }).join('');
    var m = modal('<h3>기본 근무표 배치 · ' + esc(month) + '</h3>' + head + weeks +
      '<div class="muted" style="margin-bottom:8px">이번 달 <b>' + (d.rows || []).length + '건</b>을 계산했고, 빈 날짜 <b>' + (d.신규건수 || 0) + '건</b>만 채번합니다(기존 근무표는 유지).</div>' +
      preview + ((d.rows || []).length > 40 ? '<div class="muted small">외 ' + (d.rows.length - 40) + '건</div>' : '') +
      (short ? '<div class="card-t" style="margin-top:10px">인원 부족·로트 제안</div>' + short : '<div class="muted small" style="margin-top:10px">인원 부족 없음</div>') +
      '<button class="btn primary block" id="genGo" style="margin-top:10px">빈 날짜에 반영</button>');
    m.querySelector('#genGo').onclick = function () {
      api('shift_gen', { month: month, apply: '1' }).then(function (r) {
        if (!r) return;
        toast('기본 근무표 ' + r.written + '건 반영');
        closeModal(); viewShift();
      }).catch(function (e) { toast(e.message || '실패'); });
    };
  }).catch(function (e) { toast(e.message || '불러오기 실패'); });
}

function shiftMonth(month, delta) {
  var p = month.split('-'), d = new Date(+p[0], +p[1] - 1 + delta, 1);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
}

/* 13. 근무표 설정 */
function viewShiftEdit() {
  var month = state.shiftMonth || monthOf(state.date);
  var v = $('#view');
  v.innerHTML = pageHead('근무표 설정', month + ' · 셀을 눌러 슬롯 변경',
    '<a class="btn sm" href="#/shift">보드</a>') + '<div id="seBody" class="empty">불러오는 중…</div>';
  api('shift_board', { month: month }).then(function (d) {
    if (!d) return;
    var html = '<div class="shift-wrap"><table class="shift"><thead><tr><th class="name">직원</th>';
    d.days.forEach(function (day) { html += '<th class="' + (day === todayStr() ? 'today' : '') + '">' + (+day.substring(8, 10)) + '</th>'; });
    html += '</tr></thead><tbody>';
    d.people.forEach(function (p) {
      html += '<tr><td class="name"><b>' + esc(p.이름) + '</b><div class="muted">' + esc(p.등급) + '</div></td>';
      d.days.forEach(function (day) {
        var cell = d.grid[p.staff_id + '|' + day];
        html += '<td><span class="cell ' + (!cell ? 'empty' : '') + '" style="' + (cell ? 'background:' + cell.색상 : '') + '" ' +
          'data-cell="' + esc(p.staff_id) + '|' + esc(day) + '">' + (cell ? esc(cell.code) : '+') + '</span></td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    $('#seBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var c = e.target.closest('[data-cell]');
      if (!c) return;
      var parts = c.getAttribute('data-cell').split('|');
      var m = modal('<h3>' + esc(parts[1]) + ' 근무코드</h3><div class="grid g3" id="cdPick">' +
        d.codes.map(function (x) {
          return '<button class="chip" data-code="' + esc(x.code) + '" style="justify-content:center">' + esc(x.code) + '</button>';
        }).join('') + '</div><div class="muted" style="margin-top:10px">G0는 케O·케M 배정이 차단되고, 승인 없는 운전·책임 슬롯도 차단됩니다.</div>');
      m.querySelector('#cdPick').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-code]');
        if (!b) return;
        api('shift_save', { date: parts[1], staff_id: parts[0], code: b.getAttribute('data-code') })
          .then(function (r) { if (r) { toast('저장 · ' + r.승인검증); closeModal(); viewShiftEdit(); } }).catch(function () {});
      });
    }, { once: true });
  });
}

/* 14. 내 근무 */
function viewShiftMe() {
  var v = $('#view');
  v.innerHTML = pageHead('내 근무', '이번 주·다음 주 · 연차 잔여') + '<div id="smBody" class="empty">불러오는 중…</div>';
  api('shift_me', {}).then(function (d) {
    if (!d) return;
    var html = '<div class="grid g3" style="margin-bottom:12px">' +
      stat('연차 부여', d.leave.부여) + stat('사용', d.leave.사용) + stat('잔여', d.leave.잔여, d.leave.잔여 <= 2) + '</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>근무 (주 시작 ' + esc(d.weekStart) + ')</div>';
    if (!d.shifts.length) html += '<div class="empty">배정된 근무가 없습니다.</div>';
    d.shifts.forEach(function (s) {
      html += '<div class="list-item"><div class="muted" style="width:96px">' + esc(s.날짜.substring(5)) + '(' + esc(s.요일) + ')</div>' +
        '<div style="flex:1"><b>' + esc(s.코드) + '</b> <span class="muted">' + esc(s.시작 || '') + (s.시작 ? '~' + esc(s.종료) : '') + '</span></div></div>';
    });
    html += '</div><div class="card"><div class="card-t"><span class="dot"></span>승인된 슬롯</div>' +
      '<div class="row">' + String(d.slots || '').split(',').filter(Boolean).map(function (s) {
        return '<span class="chip">' + esc(s.trim()) + '</span>';
      }).join('') + '</div><div class="muted" style="margin-top:8px">운용등급 ' + esc(d.등급) + '</div></div>';
    $('#smBody').outerHTML = html;
  });
}

/* 15. 연차 신청 */
function viewLeaveNew() {
  var v = $('#view');
  v.innerHTML = pageHead('연차 신청', '취업규칙 별지 제1호서식 · 27일 이후에도 신청 가능') +
    '<div class="card"><div class="grid g2">' +
    '<label class="f"><span class="l">유형</span><select id="lvType"><option>연차</option><option>반차</option><option>병가</option><option>공가</option><option>동원(무차감)</option></select></label>' +
    '<label class="f"><span class="l">사용일수</span><input id="lvDays" type="number" step="0.5" value="1"></label>' +
    '<label class="f"><span class="l">시작일</span><input id="lvStart" type="date" value="' + state.date + '"></label>' +
    '<label class="f"><span class="l">종료일</span><input id="lvEnd" type="date" value="' + state.date + '"></label>' +
    '</div>' +
    '<label class="f"><span class="l">사유</span><input id="lvReason" type="text" placeholder="예: 가족 행사"></label>' +
    '<div class="dotline"></div>' +
    '<div class="card-t"><span class="dot"></span>대체근무자 후보</div><div id="lvCand" class="empty">기간을 고르면 후보를 찾습니다.</div>' +
    '<label class="f" style="margin-top:10px"><input type="checkbox" id="lvNoSub"> <span class="small">대체자 미확보 — 회사 배치 조정 요청</span></label>' +
    '<div id="lvOut" class="muted"></div>' +
    '<button class="btn primary block" id="lvGo" style="margin-top:10px">신청</button>' +
    '<button class="btn ghost block" id="lvPrint" style="margin-top:8px">신청서 미리보기(인쇄)</button>' +
    '</div>';
  var chosen = '';
  var loadCand = function () {
    var start = $('#lvStart').value, end = $('#lvEnd').value || start;
    api('leave_candidates', { start: start, end: end }).then(function (d) {
      if (!d) return;
      var html = '<div class="small muted" style="margin-bottom:8px">잔여 연차 ' + d.myBalance.잔여 + '일</div>';
      d.candidates.slice(0, 3).forEach(function (c) {
        html += '<label class="list-item" style="cursor:pointer"><input type="radio" name="sub" value="' + esc(c.staff_id) + '" style="width:auto"> ' +
          '<div style="flex:1"><b>' + esc(c.이름) + '</b> <span class="muted">' + esc(c.파트) + ' · ' + esc(c.등급) +
          (c.근무중 ? ' · 당일 근무' : ' · 당일 휴무') + '</span></div>' +
          '<span class="chip ' + (c.추천 ? 'pink' : '') + '">대체 ' + c.대체횟수 + '회</span></label>';
      });
      $('#lvCand').outerHTML = '<div id="lvCand">' + html + '</div>';
      $('#lvCand').addEventListener('change', function (e) {
        chosen = e.target.value; $('#lvNoSub').checked = false;
      });
    });
  };
  $('#lvStart').onchange = loadCand; $('#lvEnd').onchange = loadCand;
  loadCand();
  $('#lvNoSub').onchange = function () { if (this.checked) { chosen = ''; $$('input[name=sub]').forEach(function (r) { r.checked = false; }); } };
  $('#lvGo').onclick = function () {
    var p = {
      type: $('#lvType').value, start: $('#lvStart').value, end: $('#lvEnd').value,
      days: $('#lvDays').value, reason: $('#lvReason').value, substitute_id: chosen,
      sub_date: $('#lvEnd').value, sub_start: '08:00', sub_end: '20:00'
    };
    api('leave_new', p).then(function (r) {
      if (!r) return;
      $('#lvOut').innerHTML = '<div class="chip ' + (r.기한경과 ? 'warn' : 'ok') + '">' + esc(r.상태) + '</div> ' + esc(r.안내);
      toast('신청 접수 · ' + r.상태);
    }).catch(function () {});
  };
  $('#lvPrint').onclick = function () { printLeave({ type: $('#lvType').value, start: $('#lvStart').value, end: $('#lvEnd').value, days: $('#lvDays').value, reason: $('#lvReason').value, sub: chosen }); };
}

function printLeave(o) {
  var user = state.user || {};
  var win = window.open('', '_blank');
  win.document.write('<html><head><meta charset="utf-8"><title>연차사용신청서</title>' +
    '<style>body{font-family:"Noto Sans KR",sans-serif;padding:28px;color:#222}h1{font-size:20px;text-align:center;letter-spacing:.3em}' +
    'table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}td,th{border:1px solid #555;padding:8px}' +
    'th{background:#f4d5df;width:120px;text-align:left}.sign{height:56px}</style></head><body>' +
    '<h1>연차 사용 신청서</h1>' +
    '<table><tr><th>소속/직무</th><td>' + esc(user.파트 || '') + ' / ' + esc(user.호칭 || '') + '</td><th>신청인</th><td>' + esc(user.이름 || '') + '</td></tr>' +
    '<tr><th>신청일</th><td>' + todayStr() + '</td><th>사용일수</th><td>' + esc(o.days) + '일</td></tr>' +
    '<tr><th>연차 사용기간</th><td colspan="3">' + esc(o.start) + ' ~ ' + esc(o.end) + ' (' + esc(o.type) + ')</td></tr>' +
    '<tr><th>사유</th><td colspan="3">' + esc(o.reason || '') + '</td></tr>' +
    '<tr><th>대체근무자 합의</th><td colspan="3">' + (o.sub ? '☑ 사전 합의 완료 (대체자 ' + esc(o.sub) + ')' : '☐ 사전 합의 완료 &nbsp; ☑ 대체근무자 미확보로 회사 배치 조정 요청') + '</td></tr>' +
    '<tr><th>신청인 서명</th><td class="sign"></td><th>근무팀장 확인</th><td class="sign"></td></tr>' +
    '<tr><th>경영지원 접수</th><td class="sign"></td><th>근무표 반영</th><td class="sign"></td></tr></table>' +
    '<p style="font-size:11px;color:#666;margin-top:14px">정기 연차 사용 희망일은 전월 27일까지 경영지원 담당자에게 제출합니다. 취합 기한 이후에도 신청할 수 있으며, 대체근무자 미확보 시 회사가 인력 배치를 조정합니다.</p>' +
    '<p style="font-size:11px;color:#C80808;text-align:right">펫코도니아 · ISLAND FOR ALL PET.</p>' +
    '</body></html>');
  win.document.close();
  setTimeout(function () { win.print(); }, 400);
}

/* 16. 대체자 수락 */
function viewLeaveSub() {
  var v = $('#view');
  v.innerHTML = pageHead('대체자 수락', '요청받은 대체근무를 확인하고 서명') + '<div id="lsBody" class="empty">불러오는 중…</div>';
  api('leave_substitute', {}).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>요청 ' + d.requests.length + '건</div>';
    if (!d.requests.length) html += '<div class="empty">대체 요청이 없습니다.</div>';
    d.requests.forEach(function (r) {
      var pending = ['대체자대기', '신청'].indexOf(r.상태) >= 0;
      html += '<div class="list-item"><div style="flex:1"><div><b>' + esc(r.이름) + '</b> ' + esc(r.유형) + ' · ' + esc(r.시작일) + (r.종료일 !== r.시작일 ? '~' + esc(r.종료일) : '') + '</div>' +
        '<div class="muted">대체근무 ' + esc(r.대체근무일) + ' ' + esc(r.근무시작 + '~' + r.근무종료) + ' · 사유 ' + esc(r.사유 || '-') + '</div>' +
        (r.서명시각 ? '<div class="small" style="color:#0E7C66">서명 ' + esc(r.서명시각) + '</div>' : '') + '</div>' +
        (pending ? '<div class="row" style="gap:4px"><button class="btn sm primary" data-sv="' + esc(r.leave_id) + '" data-ok="1">수락·서명</button>' +
          '<button class="btn sm" data-sv="' + esc(r.leave_id) + '" data-ok="0">거절</button></div>' :
          '<span class="chip ok">' + esc(r.상태) + '</span>') + '</div>';
    });
    html += '</div>';
    $('#lsBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var b = e.target.closest('[data-sv]');
      if (!b) return;
      api('leave_substitute_answer', { leave_id: b.getAttribute('data-sv'), accept: b.getAttribute('data-ok') === '1' })
        .then(function (r) { if (r) { toast(r.상태); viewLeaveSub(); } }).catch(function () {});
    }, { once: true });
  });
}

/* 17. 연차 확인(팀장) */
function viewLeaveCheck() {
  var v = $('#view');
  v.innerHTML = pageHead('연차 확인', '최소인원 경고 · 근무표 반영') + '<div id="lcBody" class="empty">불러오는 중…</div>';
  api('leave_check', {}).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>확인 대기 ' + d.queue.length + '건</div>';
    if (!d.queue.length) html += '<div class="empty">확인할 신청이 없습니다.</div>';
    d.queue.forEach(function (q) {
      html += '<div class="list-item"><div style="flex:1"><div><b>' + esc(q.이름) + '</b> <span class="muted">' + esc(q.팀) + '</span> · ' + esc(q.유형) +
        ' ' + esc(q.시작일) + (q.종료일 !== q.시작일 ? '~' + esc(q.종료일) : '') + '</div>' +
        '<div class="muted">대체자 ' + esc(q.대체자 || '미확보') + ' · 당일 케어 ' + q.당일케어인원 + '명(최소 ' + q.최소인원 + ')</div>' +
        (q.인원경고 ? '<div class="chip warn" style="margin-top:4px">인원 경고 · ' + esc(q.대안) + '</div>' : '') +
        '<div class="muted">사유 ' + esc(q.사유 || '-') + '</div></div>' +
        '<div class="row" style="gap:4px;flex-wrap:wrap">' +
        (!q.대체자 ? '<button class="btn sm" data-la="' + esc(q.leave_id) + '">대체자 자동 배정</button>' : '') +
        '<button class="btn sm primary" data-lc="' + esc(q.leave_id) + '" data-dec="confirm">확인</button>' +
        '<button class="btn sm" data-lc="' + esc(q.leave_id) + '" data-dec="reject">반려</button></div></div>';
    });
    html += '</div>';
    $('#lcBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var la = e.target.closest('[data-la]');
      if (la) { leaveAutoAssign(la.getAttribute('data-la')); return; }
      var b = e.target.closest('[data-lc]');
      if (!b) return;
      var id = b.getAttribute('data-lc'), dec = b.getAttribute('data-dec');
      var reason = '';
      if (dec === 'reject') { reason = prompt('반려 사유', ''); if (!reason) return; }
      api('leave_confirm', { leave_id: id, decision: dec, reason: reason })
        .then(function (r) { if (r) { toast(r.상태 + (r.근무표반영 ? ' · 근무표 반영' : '')); viewLeaveCheck(); } })
        .catch(function (e2) {
          if (e2 && e2.code === 'need_reason') {
            var r2 = prompt('최소인원 미달입니다. 대안을 적어 주세요.', '대체자 지정 후 확인');
            if (!r2) return;
            api('leave_confirm', { leave_id: id, decision: 'confirm', reason: r2 })
              .then(function (x) { if (x) { toast('확인 · 근무표 반영'); viewLeaveCheck(); } }).catch(function () {});
          }
        });
    }, { once: true });
  });
}

/* 18. 근태 */
function viewAttendance() {
  var v = $('#view');
  v.innerHTML = pageHead('근태', '출근·퇴근 · 지각 사유 · 월 연차 사용') +
    '<div class="row" style="margin-bottom:12px"><button class="btn primary" id="atIn">출근</button>' +
    '<button class="btn" id="atOut">퇴근</button></div><div id="atBody" class="empty">불러오는 중…</div>';
  $('#atIn').onclick = function () { markAtt('in'); };
  $('#atOut').onclick = function () { markAtt('out'); };
  function markAtt(kind) {
    var reason = '';
    if (kind === 'in') { reason = prompt('지각 사유 (정시면 비워두세요)', '') || ''; }
    api('attendance_mark', { kind: kind, reason: reason }).then(function (r) {
      if (!r) return;
      toast((kind === 'in' ? '출근 ' : '퇴근 ') + r.시각 + (r.지각분 ? ' · 지각 ' + r.지각분 + '분' : ''));
      viewAttendance();
    }).catch(function () {});
  }
  api('attendance', { month: monthOf(state.date) }).then(function (d) {
    if (!d) return;
    var html = '<div class="grid g4" style="margin-bottom:12px">' + stat('이번 달 연차', d.연차사용 + '일') +
      stat('기록 일수', d.rows.length) + stat('지각', (d.지각횟수 || 0) + '회', (d.지각횟수 || 0) > 0) +
      stat('오늘 출근', (d.오늘.기록 && d.오늘.기록.출근) || '-') + '</div>' +
      '<div class="muted small" style="margin-bottom:8px">출근 기준: ' +
      esc((d.오늘.예정 && d.오늘.예정.기준) || '-') +
      (d.기본근무 ? ' · 기본근무 ' + esc(d.기본근무) + (d.근무요일 ? ' (' + esc(d.근무요일) + ')' : '') : '') +
      ' · 팀장급은 20분 조기 출근 기준</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.month) + ' 기록</div>';
    if (!d.rows.length) html += '<div class="empty">기록이 없습니다. 출근 버튼으로 시작하세요.</div>';
    else {
      html += '<table><thead><tr><th>날짜</th><th>코드</th><th>근무</th><th>기준</th><th>출근</th><th>퇴근</th><th>지각</th></tr></thead><tbody>';
      d.rows.forEach(function (r) {
        html += '<tr><td>' + esc(r.날짜.substring(5)) + '(' + esc(r.요일) + ')</td><td>' + esc(r.코드) + '</td>' +
          '<td>' + esc(r.예정) + (r.종료 ? '~' + esc(r.종료) : '') + '</td><td>' + esc(r.기준 || '') + '</td>' +
          '<td>' + esc(r.출근) + '</td><td>' + esc(r.퇴근) + '</td>' +
          '<td>' + (r.지각분 ? '<span class="chip bad">' + r.지각분 + '분</span>' : '-') + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
    $('#atBody').outerHTML = html;
  });
}

/* 19. 훈련 배정 */
function viewAssign() {
  var v = $('#view');
  v.innerHTML = pageHead('훈련 배정', '훈련사 용량 4~6 · 미배정 견', dateNav('asDate', state.date)) + '<div id="asBody" class="empty">불러오는 중…</div>';
  bindDateNav('asDate', viewAssign);
  api('assign_board', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="grid g2">';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>미배정 ' + d.unassigned.length + ' / 전체 ' + d.total + '</div>';
    if (!d.unassigned.length) html += '<div class="empty">모두 배정되었습니다.</div>';
    d.unassigned.forEach(function (x) {
      html += '<div class="list-item"><div class="avatar">' + esc(initial(x.이름)) + '</div>' +
        '<div style="flex:1"><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.견종) + ' · ' + esc(x.사업부) + '</span></div></div>';
    });
    html += '</div><div class="card"><div class="card-t"><span class="dot"></span>훈련사 부하</div>';
    d.trainers.forEach(function (t) {
      html += '<div class="list-item"><div style="flex:1"><b>' + esc(t.이름) + '</b> <span class="muted">' + esc(t.팀) + ' · ' + esc(t.등급) + '</span>' +
        '<div class="bar"><div class="fill" style="width:' + Math.min(100, t.부하 / t.용량 * 100) + '%"></div></div></div>' +
        '<span class="chip ' + (t.부하 >= t.용량 ? 'bad' : '') + '">' + t.부하 + '/' + t.용량 + '</span></div>';
    });
    html += '</div></div>';
    if (d.unassigned.length) {
      html += '<div class="card"><div class="card-t"><span class="dot"></span>배정하기</div>' +
        '<div class="grid g2"><label class="f"><span class="l">견</span><select id="asDog">' +
        d.unassigned.map(function (x) { return '<option value="' + esc(x.dog_id) + '">' + esc(x.이름) + '</option>'; }).join('') +
        '</select></label><label class="f"><span class="l">훈련사</span><select id="asStaff">' +
        d.trainers.map(function (t) { return '<option value="' + esc(t.staff_id) + '">' + esc(t.이름) + ' (' + t.부하 + '/' + t.용량 + ')</option>'; }).join('') +
        '</select></label></div><button class="btn primary block" id="asGo">배정</button></div>';
    }
    $('#asBody').outerHTML = html;
    var go = $('#asGo');
    if (go) go.onclick = function () {
      api('assign_save', { date: state.date, dog_id: $('#asDog').value, staff_id: $('#asStaff').value })
        .then(function (r) { if (r) { toast(r.이름 + ' 배정'); viewAssign(); } }).catch(function () {});
    };
  });
}

/* 20. 내 배정 */
function viewAssignMe() {
  var v = $('#view');
  v.innerHTML = pageHead('내 배정', '오늘 내가 맡은 아이들', dateNav('amDate', state.date)) + '<div id="amBody" class="empty">불러오는 중…</div>';
  bindDateNav('amDate', viewAssignMe);
  api('assign_me', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>블록 ' + d.blocks.length + '건</div>';
    if (!d.blocks.length) html += '<div class="empty">배정된 블록이 없습니다.</div>';
    d.blocks.forEach(function (b) {
      html += '<div class="list-item"><div class="avatar" style="background:' + typeColor(b.유형) + ';color:#fff">' + esc(initial(b.이름 || b.유형)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(b.이름 || b.유형) + '</b> <span class="muted">' + esc(b.유형) + ' ' + esc(b.start) + '~' + esc(b.end) + '</span></div>' +
        '<div class="muted">' + esc(b.note || '') + '</div></div>' +
        (b.dog_id ? '<a class="btn sm" href="#/training/' + esc(b.dog_id) + '">기록</a>' : '') + '</div>';
    });
    html += '</div>';
    $('#amBody').outerHTML = html;
  });
}

/* 21. 훈련 기록 */
function viewTraining(id) {
  var v = $('#view');
  v.innerHTML = '<div class="empty">불러오는 중…</div>';
  api('training', { id: id, date: state.date }).then(function (d) {
    if (!d) return;
    var html = pageHead(d.dog.이름 + ' 훈련 기록', dateKo(d.date) + ' · 목표 → 결과');
    html += '<div class="card"><div class="grid g2">' +
      '<label class="f"><span class="l">오늘 목표</span><input id="trGoal" type="text" value="' + esc(d.block ? d.block.note : '') + '" placeholder="예: 앉아 3초 유지"></label>' +
      '<label class="f"><span class="l">결과</span><select id="trRes"><option>달성</option><option>부분</option><option>미달</option></select></label></div>' +
      '<label class="f"><span class="l">메모</span><textarea id="trMemo"></textarea></label>' +
      '<button class="btn primary block" id="trGo">훈련 기록 저장 · 영상 승인요청</button>' +
      '<div class="dotline"></div>' +
      '<label class="f"><span class="l">훈련영상 업로드 (자동 크롭·음소거·밝기보정)</span>' +
      '<input id="trFile" type="file" accept="video/*,image/*"></label>' +
      '<div id="trPrev"></div>' +
      '<button class="btn magenta block" id="trUp">영상 업로드 · 보정 · 승인요청</button></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>최근 기록</div>';
    if (!d.records.length) html += '<div class="empty">기록 없음</div>';
    d.records.forEach(function (r) {
      html += '<div class="list-item"><div class="muted" style="width:74px">' + esc(r.날짜.substring(5)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(r.목표) + '</b> <span class="chip ' + (r.결과 === '달성' ? 'ok' : '') + '">' + esc(r.결과) + '</span></div>' +
        '<div class="muted">' + esc(r.메모 || '') + '</div></div></div>';
    });
    html += '</div>';
    $('#view').innerHTML = html;
    var trFile = null;
    $('#trFile').onchange = function () {
      trFile = this.files[0];
      if (trFile) $('#trPrev').innerHTML = '<div class="small">' + esc(trFile.name) + ' · ' + Math.round(trFile.size / 1024) + 'KB</div>' + pipelineChips(['자동 크롭', '자동 음소거', '밝기 보정']);
    };
    $('#trUp').onclick = function () {
      if (!trFile) { toast('영상을 먼저 선택해 주세요.'); return; }
      var type = trFile.type.indexOf('video') >= 0 ? 'video' : 'photo';
      api('media_save', { dog_id: id, date: d.date, slot: 'TR', op: 'upload', media_type: type,
        url: trFile.name, 자동크롭: true, 자동음소거: true, 밝기보정: true, 비율: '9:16' })
        .then(function (r) {
          if (!r) return;
          toast('업로드 완료 · 자동 보정 중');
          setTimeout(function () {
            api('media_save', { dog_id: id, date: d.date, slot: 'TR', op: 'done', media_type: type, url: trFile.name, 밝기값: '자동' })
              .then(function (x) { if (x) toast('보정 완료 · 승인요청 메일 발송'); }).catch(function () {});
          }, 1200);
        }).catch(function () {});
    };
    $('#trGo').onclick = function () {
      api('training_save', { dog_id: id, date: d.date, goal: $('#trGoal').value, result: $('#trRes').value, memo: $('#trMemo').value })
        .then(function (r) { if (r) { toast('기록 저장'); viewTraining(id); } }).catch(function () {});
    };
  });
}

/* 22. 업무보고서 */
function viewForm() {
  var v = $('#view');
  v.innerHTML = pageHead('업무보고서', '정본 11섹션 · 자동 채움', '<a class="btn sm" href="#/report-form/status">제출 현황</a>') +
    '<div id="fmBody" class="empty">불러오는 중…</div>';
  Promise.all([api('form_get', { date: state.date }), api('staffs', {}).catch(function () { return { staff: [] }; })]).then(function (res) {
    var d = res[0], staffList = (res[1] && res[1].staff) || [];
    if (!d) return;
    var html = '<div class="row" style="margin-bottom:10px"><span class="chip pink">' + esc(d.form_version) + '</span>' +
      '<span class="chip">' + esc(dateKo(d.date)) + '</span><span class="chip ' + (d.status === '제출' ? 'ok' : d.status === '반려' ? 'bad' : 'warn') + '">' + esc(d.status) + '</span>' +
      (d.reject_reason ? '<span class="chip bad">반려: ' + esc(d.reject_reason) + '</span>' : '') + '</div>';
    d.sections.forEach(function (s, i) {
      html += '<div class="sec' + (i === 0 ? ' open' : '') + '" data-sec="' + s.key + '">' +
        '<div class="sec-h"><span class="n">' + s.key + '</span><b>' + esc(s.title) + '</b><span class="spacer"></span><span class="muted">' + esc(s.hint) + '</span></div>' +
        '<div class="sec-b"><div class="auto">' + autoHtml(s.auto) + '</div>' +
        '<textarea data-sec-in="' + s.key + '" placeholder="' + esc(s.hint) + '">' + esc(s.value) + '</textarea></div></div>';
    });
    // 섹션4 구조화 입력 — 사건·사고·문제점 → 인사평가(사안평가) 연계
    html += '<div class="card" style="margin-top:4px"><div class="card-t"><span class="dot"></span>섹션4 · 사건·사고·문제점 (사안평가 연계)</div>' +
      '<div class="grid g2"><label class="f"><span class="l">구분</span><select id="hrKind">' + optHtml(['없음', '사고', '아차사고', '건강이상', '분쟁·민원'], '없음') + '</select></label>' +
      '<label class="f"><span class="l">경중</span><select id="hrSeverity">' + optHtml(['경미', '보통', '중대'], '보통') + '</select></label></div>' +
      '<div class="small muted" style="margin:6px 0 2px">관련 직원 (다중 선택)</div><div id="hrStaffList" style="max-height:150px;overflow:auto">' +
      staffList.map(function (st) {
        return '<label class="list-item" style="cursor:pointer"><input type="checkbox" data-hrs="' + esc(st.staff_id) + '" style="width:auto"> ' +
          '<span>' + esc(st.이름) + ' <span class="muted small">' + esc(st.팀 || '') + ' · ' + esc(st.파트 || '') + '</span></span></label>';
      }).join('') + '</div>' +
      '<label class="f"><span class="l">발생 내용</span><textarea id="hrBody" rows="2" placeholder="무엇이 언제 어떻게 발생했는지"></textarea></label>' +
      '<label class="f"><span class="l">즉시조치</span><input id="hrAction" type="text" placeholder="현장에서 취한 조치"></label>' +
      '<label class="f"><span class="l">재발방지</span><input id="hrPrevent" type="text" placeholder="재발 방지 대책"></label>' +
      '<div class="muted small">제출 시 구분이 ‘없음’이 아니고 관련 직원을 선택하면 경영지원 사안평가에 자동 접수됩니다.</div></div>';
    html += '<div class="sig"><div class="box">작성자<div><b>' + esc(d.sign.작성자) + '</b></div></div>' +
      '<div class="box">책임근무자<div><input id="fmResp" type="text" value="' + esc(d.sign.책임근무자) + '" placeholder="이름"></div></div>' +
      '<div class="box">부문담당자<div><input id="fmDept" type="text" value="" placeholder="이름"></div></div></div>';
    html += '<div class="row" style="margin-top:12px"><button class="btn" id="fmSave">임시저장</button>' +
      '<button class="btn primary" id="fmSubmit">제출</button></div>';
    html += '<div class="muted" style="margin-top:10px">검토 4원칙 — ' + d.principles.join(' · ') + '</div>';
    $('#fmBody').outerHTML = '<div id="fmBody">' + html + '</div>';

    $('#fmBody').addEventListener('click', function (e) {
      var h = e.target.closest('.sec-h');
      if (h) h.parentElement.classList.toggle('open');
    });
    var collect = function () {
      var o = {};
      $$('[data-sec-in]').forEach(function (t) { o[t.getAttribute('data-sec-in')] = t.value; });
      return o;
    };
    var collectHr = function () {
      var ids = [];
      $$('[data-hrs]').forEach(function (c) { if (c.checked) ids.push(c.getAttribute('data-hrs')); });
      return { '구분': $('#hrKind').value, '경중': $('#hrSeverity').value, staff_ids: ids,
               '내용': $('#hrBody').value, '즉시조치': $('#hrAction').value, '재발방지': $('#hrPrevent').value };
    };
    $('#fmSave').onclick = function () {
      api('form_save', { date: d.date, sections: collect(), dept: d.dept, 책임: $('#fmResp').value, 부문담당: $('#fmDept').value })
        .then(function (r) { if (r) toast('임시저장'); }).catch(function () {});
    };
    $('#fmSubmit').onclick = function () {
      api('form_save', { date: d.date, sections: collect(), dept: d.dept, 책임: $('#fmResp').value, 부문담당: $('#fmDept').value, submit: true, hr: collectHr() })
        .then(function (r) { if (r) { toast('제출 완료' + (r.사안건 ? ' · 사안 ' + r.사안건 + '건 접수' : '')); viewForm(); } }).catch(function () {});
    };
  });
}
function autoHtml(auto) {
  var out = [];
  Object.keys(auto || {}).forEach(function (k) {
    var v = auto[k];
    if (Array.isArray(v)) { out.push('<span>· ' + esc(k) + ': ' + (v.length ? esc(v.join(', ')) : '없음') + '</span>'); }
    else out.push('<span>· ' + esc(k) + ': <b>' + esc(v) + '</b></span>');
  });
  return out.join('') || '<span class="muted">자동 값 없음</span>';
}

/* 23. 제출 현황 */
function viewFormStatus() {
  var v = $('#view');
  v.innerHTML = pageHead('제출 현황 · 검토', dateKo(state.date), '<a class="btn sm" href="#/report-form">작성</a>') + '<div id="fsBody" class="empty">불러오는 중…</div>';
  api('form_status', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="grid g4" style="margin-bottom:12px">' + stat('대상', d.rows.length) + stat('제출', d.counts.제출) +
      stat('미제출', d.counts.미제출, d.counts.미제출 > 0) + stat('반려', d.counts.반려, d.counts.반려 > 0) + '</div>';
    html += '<div class="card" style="overflow:auto"><table><thead><tr><th>이름</th><th>파트</th><th>코드</th><th>상태</th><th>제출</th><th>검토</th></tr></thead><tbody>';
    d.rows.forEach(function (r) {
      var chip = r.상태 === '제출' || r.상태 === '승인' ? 'ok' : r.상태 === '반려' ? 'bad' : r.상태 === '초안' ? 'warn' : '';
      html += '<tr><td><b>' + esc(r.이름) + '</b></td><td>' + esc(r.파트) + '</td><td>' + esc(r.코드) + '</td>' +
        '<td><span class="chip ' + chip + '">' + esc(r.상태) + '</span></td><td class="muted">' + esc(r.제출시각 || '-') + '</td>' +
        '<td>' + (r.report_id ? '<button class="btn sm" data-rv="' + esc(r.report_id) + '" data-dec="approve">승인</button> ' +
          '<button class="btn sm" data-rv="' + esc(r.report_id) + '" data-dec="reject">반려</button>' : '-') + '</td></tr>';
    });
    html += '</tbody></table></div><div class="muted" style="margin-top:10px">검토 4원칙 — ' + d.principles.join(' · ') + '</div>';
    $('#fsBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var b = e.target.closest('[data-rv]');
      if (!b) return;
      var dec = b.getAttribute('data-dec'), reason = '';
      if (dec === 'reject') { reason = prompt('반려 사유 (4원칙 중 빠진 항목)', '미처리 업무 계획 누락'); if (!reason) return; }
      api('form_review', { report_id: b.getAttribute('data-rv'), decision: dec, reason: reason })
        .then(function (r) { if (r) { toast(r.상태); viewFormStatus(); } }).catch(function () {});
    }, { once: true });
  });
}

/* 24. 마감 Checklist */
function viewFormClose() {
  var v = $('#view');
  v.innerHTML = pageHead('마감 Checklist', '2~6층 · 책임근무자 서명') + '<div id="clBody" class="empty">불러오는 중…</div>';
  api('close_checklist', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '';
    d.floors.forEach(function (f) {
      html += '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(f.floor) + '</div>';
      f.items.forEach(function (it, i) {
        var key = f.floor + '|' + i;
        var on = d.saved[key];
        html += '<label class="list-item" style="cursor:pointer"><input type="checkbox" data-ck="' + esc(key) + '" style="width:auto"' + (on ? ' checked' : '') + '>' +
          '<span style="flex:1">' + esc(it) + '</span></label>';
      });
      html += '</div>';
    });
    html += '<button class="btn primary block" id="clGo" style="margin-top:12px">마감 저장 · 서명(' + esc(d.sign.마감책임자) + ')</button>';
    $('#clBody').outerHTML = html;
    $('#clGo').onclick = function () {
      var o = {};
      $$('[data-ck]').forEach(function (c) { o[c.getAttribute('data-ck')] = c.checked; });
      api('close_save', { date: d.date, checklist: o })
        .then(function (r) { if (r) toast('마감 저장 · 서명 완료'); }).catch(function () {});
    };
  });
}

/* 25. 내 업무 */
function viewTasks() {
  var v = $('#view');
  v.innerHTML = pageHead('내 업무', dateKo(state.date), dateNav('tkDate', state.date)) + '<div id="tkBody" class="empty">불러오는 중…</div>';
  bindDateNav('tkDate', viewTasks);
  api('tasks', { date: state.date }).then(function (d) {
    if (!d) return;
    api('media_feedback_inbox', {}).then(function (fb) {
      if (fb && fb.items && fb.items.length) {
        var box = '<div class="card" style="margin-bottom:12px;border-color:#F0D89A;background:#FFFDF7"><div class="card-t"><span class="dot" style="background:#C98A00"></span>' +
          '선생님 피드백 ' + fb.total + '건 <span class="fb-tag">내부 전용</span>' +
          '<a class="btn sm ghost" style="margin-left:auto" href="#/media/board">4슬롯 상황판</a></div>' +
          fb.items.map(function (it) {
            return '<div class="fb-line"><div class="d">' + esc(String(it.날짜).substring(5)) + '</div><div style="flex:1">' +
              '<div><b>' + esc(it.dog || '개체') + '</b> <span class="muted small">' + esc(it.slotLabel) + '</span> ' +
              '<span class="who">' + esc(it.피드백작성자) + '</span></div>' +
              '<div class="small">' + esc(it.내부피드백) + '</div></div></div>';
          }).join('') + '</div>';
        $('#tkBody').insertAdjacentHTML('beforebegin', box);
      }
    }).catch(function () {});
    var html = '<div class="grid g3" style="margin-bottom:12px">' + stat('전체', d.total) + stat('완료', d.done) +
      stat('남음', d.total - d.done, d.total - d.done > 0) + '</div><div class="card">';
    if (!d.tasks.length) html += '<div class="empty">오늘 배정된 업무가 없습니다.</div>';
    d.tasks.forEach(function (t) {
      var done = t.상태 === 'done';
      html += '<div class="list-item"><input type="checkbox" data-task="' + esc(t.task_id) + '" style="width:auto"' + (done ? ' checked' : '') + '>' +
        '<div style="flex:1"><div style="' + (done ? 'text-decoration:line-through;color:#9b9b9b' : '') + '"><b>' + esc(t.제목) + '</b></div>' +
        '<div class="muted">' + esc(t.방식 === 'auto' ? '자동 체크' : '수동') + (t.완료시각 ? ' · ' + esc(t.완료시각) : '') + '</div></div>' +
        '<span class="chip ' + (done ? 'ok' : 'warn') + '">' + esc(t.상태) + '</span></div>';
    });
    html += '</div>';
    $('#tkBody').outerHTML = html;
    $('#view').addEventListener('change', function (e) {
      var c = e.target.closest('[data-task]');
      if (!c) return;
      api('task_toggle', { task_id: c.getAttribute('data-task'), status: c.checked ? 'done' : 'todo' })
        .then(function () { viewTasks(); }).catch(function () {});
    }, { once: true });
  });
}

/* 26. 경영지원 홈 */
function viewAdmin() {
  var v = $('#view');
  v.innerHTML = pageHead('경영지원 홈', '오늘 운영 요약', dateNav('adDate', state.date)) + '<div id="adBody" class="empty">불러오는 중…</div>';
  bindDateNav('adDate', viewAdmin);
  api('admin', { date: state.date }).then(function (d) {
    if (!d) return;
    var s = d.summary;
    var html = '<div class="grid g4">' + stat('세션', s.입실 + '/' + s.등원예정) + stat('미배정', s.미배정블록, s.미배정블록 > 0) +
      stat('영상 발송률', d.media.발송률 + '%') + stat('리포트 발송률', d.report.발송률 + '%') + '</div>';
    html += '<div class="grid g2" style="margin-top:12px">' +
      '<div class="card"><div class="card-t"><span class="dot"></span>영상·자료</div><div class="kv">' +
      '<div class="k">전체</div><div>' + d.media.전체 + '</div><div class="k">발송완료</div><div>' + d.media.발송완료 + '</div>' +
      '<div class="k">승인대기</div><div>' + d.media.승인대기 + '</div><div class="k">미촬영</div><div>' + d.media.미촬영 + '</div></div></div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>업무·승인</div><div class="kv">' +
      '<div class="k">보고 미제출</div><div>' + s.보고미제출 + '명</div><div class="k">멍바디 미체크</div><div>' + s.멍바디미체크 + '건</div>' +
      '<div class="k">승인 대기</div><div>' + d.approvals.대기 + '건</div><div class="k">지각</div><div>' + d.지각 + '명</div></div></div></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>설정 요약</div><div class="kv">' +
      '<div class="k">업무폰 메일</div><div>' + esc(d.업무폰메일) + '</div>' +
      '<div class="k">유상운송</div><div>' + esc(d.유상운송) + ' <span class="muted">(M7 픽드랍 자리 유지)</span></div>' +
      '<div class="k">차량</div><div>' + esc(d.vehicle.만료예정) + '</div></div>' +
      '<a class="btn sm" href="#/shift/edit">근무표 설정</a></div>';
    html += '<div class="card" style="margin-top:12px"><div class="card-t"><span class="dot"></span>결산 · 대표이사 보고</div>' +
      '<div class="row" style="gap:6px;margin-bottom:8px"><button class="btn sm primary" id="clDay">일일</button>' +
      '<button class="btn sm" id="clWeek">주간</button><button class="btn sm" id="clMonth">월간</button>' +
      '<span style="flex:1"></span><a class="btn sm ghost" href="#/hrcase">사안평가</a><a class="btn sm ghost" href="#/billing">견적·결제</a></div>' +
      '<div id="clPanel" class="empty">불러오는 중…</div></div>';
    $('#adBody').outerHTML = html;
    closeRender('day');
    $('#clDay').onclick = function () { closeRender('day'); };
    $('#clWeek').onclick = function () { closeRender('week'); };
    $('#clMonth').onclick = function () { closeRender('month'); };
  });
}

function closeRender(kind) {
  var box = $('#clPanel');
  if (!box) return;
  ['clDay', 'clWeek', 'clMonth'].forEach(function (id) {
    var b = $('#' + id); if (b) b.className = 'btn sm' + ((id === 'clDay' && kind === 'day') || (id === 'clWeek' && kind === 'week') || (id === 'clMonth' && kind === 'month') ? ' primary' : '');
  });
  if (kind === 'day') {
    api('close_get', { date: state.date }).then(function (d) {
      if (!d) return;
      var a = d.agg;
      var h = '<div class="grid g4" style="margin-bottom:10px">' + stat('등원', a.등원수) + stat('호텔', a.호텔수) +
        stat('견적매출', won(a.매출자동 || 0)) + stat('사고', a.사고건수, a.사고건수 > 0) + '</div>';
      if (d.close) h += '<div class="chip ok">결산 확인 ' + esc(d.close.확인시각) + ' · 카톡 ' + esc(d.close.카톡발송상태) + '</div>';
      h += '<div class="grid g2" style="margin-top:8px"><label class="f"><span class="l">매출 합계(원)</span><input id="clRev" type="number" value="' + esc(d.close ? d.close.매출합계 : (a.매출자동 || 0)) + '"></label>' +
        '<label class="f"><span class="l">현금·결제 확인</span><select id="clCash">' + optHtml(['확인', '미확인', '차이있음'], d.close ? d.close.현금입금확인 : '확인') + '</select></label></div>' +
        '<label class="f"><span class="l">비고</span><input id="clMemo" type="text" value="' + esc(d.close ? d.close.비고 : '') + '" placeholder="특이사항"></label>' +
        '<button class="btn primary block" id="clGo" style="margin-top:8px">결산 확인 및 대표이사 보고</button>' +
        '<div id="clOut"></div>';
      box.innerHTML = h;
      box.className = '';
      $('#clGo').onclick = function () {
        api('close_confirm', { date: state.date, revenue: $('#clRev').value, cash: $('#clCash').value, memo: $('#clMemo').value }).then(function (r) {
          if (!r) return;
          toast('결산 저장 · 대표보고 큐 생성');
          modal('<h3>대표이사 카카오톡 결산보고</h3><div class="muted small">복사하여 카카오톡으로 전달하거나, 카카오 비즈니스 연동 시 자동 발송됩니다.</div>' +
            '<textarea id="clBody" rows="9" style="width:100%;margin-top:8px">' + esc(r.대표보고본문) + '</textarea>' +
            '<div class="row" style="margin-top:8px"><button class="btn primary" id="clCopy">복사</button>' +
            '<a class="btn" id="clKakao" href="https://sharer.kakao.com/talk/friends/picker/link" target="_blank" rel="noopener">카톡으로 보내기</a></div>');
          $('#clCopy').onclick = function () { closeModal(); copyText($('#clBody').value); };
          api('close_queue', { close_id: r.close_id, method: '복사전달' }).catch(function () {});
          closeRender('day');
        }).catch(function (e) { toast(e && e.message ? e.message : '결산 실패'); });
      };
    }).catch(function () {});
    return;
  }
  api('close_report', { period: kind, date: state.date }).then(function (d) {
    if (!d) return;
    var t = d.totals;
    var h = '<div class="grid g4" style="margin-bottom:10px">' + stat('기간', d.from.substring(5) + '~' + d.to.substring(5)) +
      stat('일평균 등원', t.등원일평균) + stat('매출 합계', won(t.매출)) + stat('사고', t.사고) + '</div>' +
      '<textarea id="clRange" rows="7" style="width:100%">' + esc(d.대표보고본문) + '</textarea>' +
      '<div class="row" style="margin-top:8px"><button class="btn primary" id="clCopy2">보고 본문 복사</button>' +
      '<a class="btn" href="https://sharer.kakao.com/talk/friends/picker/link" target="_blank" rel="noopener">카톡으로 보내기</a></div>';
    box.innerHTML = h; box.className = '';
    $('#clCopy2').onclick = function () { copyText($('#clRange').value); };
  }).catch(function () {});
}

/* + 인수인계 */
function viewHandover() {
  var v = $('#view');
  v.innerHTML = pageHead('인수인계', '교대 카드 · 병원/케어 분리 · 미처리 이월', dateNav('hoDate', state.date)) +
    '<div id="hoBody" class="empty">불러오는 중…</div>';
  bindDateNav('hoDate', viewHandover);
  api('handover', { date: state.date }).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>병원</div>' + hoList(d.tabs.병원) + '</div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>케어</div>' + hoList(d.tabs.케어) + '</div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>이월</div>' + hoList(d.tabs.이월) + '</div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>카드 추가</div>' +
      '<div class="grid g2"><label class="f"><span class="l">구분</span><select id="hoTab"><option>케어</option><option>병원</option><option>이월</option></select></label>' +
      '<label class="f"><span class="l">개체 (선택)</span><input id="hoDog" type="text" placeholder="예: 말론"></label></div>' +
      '<label class="f"><span class="l">내용</span><textarea id="hoMemo" placeholder="예: 귀 상태 관찰, 15시 이후 재확인"></textarea></label>' +
      '<button class="btn primary block" id="hoGo">인수인계 저장</button></div>';
    $('#hoBody').outerHTML = html;
    $('#hoGo').onclick = function () {
      api('handover_save', { date: d.date, tab: $('#hoTab').value, memo: $('#hoMemo').value })
        .then(function (r) { if (r) { toast('저장'); viewHandover(); } }).catch(function () {});
    };
  });
}
function hoList(arr) {
  if (!arr || !arr.length) return '<div class="empty">없음</div>';
  return arr.map(function (x) {
    return '<div class="list-item"><div class="muted" style="width:74px">' + esc((x.시각 || '').substring(5, 16)) + '</div>' +
      '<div style="flex:1">' + (x.dog ? '<b>' + esc(x.dog) + '</b> ' : '') + esc(x.메모) + '</div>' +
      '<span class="chip">' + esc(x.작성) + '</span></div>';
  }).join('');
}

/* 더보기 */
function viewMore() {
  var v = $('#view');
  var u = state.user || {};
  var links = [
    ['#/board', '타임라인 보드'], ['#/pickdrop', '🚐 픽드랍 라이브맵'], ['#/today/checkin', '등원·퇴원 체크'], ['#/dogs', '아이들'],
    ['#/bodycheck', '멍바디'], ['#/media/board', '4슬롯 상황판'], ['#/media/review', '영상 승인함'],
    ['#/photogenic', '⭐ 포토제닉 후보함'],
    ['#/assign', '훈련 배정'], ['#/assign/me', '내 배정'], ['#/shift', '근무표'],
    ['#/shift/me', '내 근무'], ['#/leave/new', '연차 신청'], ['#/leave/substitute', '대체자 수락'],
    ['#/leave/check', '연차 확인'], ['#/attendance', '근태'], ['#/report-form', '업무보고서'],
    ['#/report-form/status', '제출 현황'], ['#/report-form/close', '마감 Checklist'],
    ['#/tasks', '내 업무'], ['#/handover', '인수인계'], ['#/eval', '인사평가'], ['#/admin', '경영지원 홈'], ['#/shift/edit', '근무표 설정']
  ];
  var html = pageHead('더보기', (u.이름 || '') + ' · ' + (u.역할 || ''));
  html += '<div class="card"><div class="grid g2">' + links.map(function (l) {
    return '<a class="btn" href="' + l[0] + '">' + esc(l[1]) + '</a>';
  }).join('') + '</div></div>';
  html += '<div class="card"><div class="row"><button class="btn" id="moreApi">웹앱 주소 설정</button>' +
    '<button class="btn" id="moreOut">로그아웃</button></div></div>';
  html += '<div class="muted" style="text-align:center;margin-top:18px">펫코도니아 그룹웨어 v' + (window.PETKO_VERSION || '1.0.0') +
    ' · ISLAND FOR ALL PET.</div>';
  v.innerHTML = html;
  $('#moreApi').onclick = renderSetup;
  $('#moreOut').onclick = function () { signOut(); };
}

/* ------------------------------ boot ------------------------------ */
window.addEventListener('hashchange', route);
document.addEventListener('DOMContentLoaded', function () {
  $('#btnNav').onclick = function () { $('#side').classList.toggle('open'); };
  $('#btnMe').onclick = function () { location.hash = '#/more'; };
  boot();
});

/* =====================================================================
 * v1.5.0 화면 — 펫살롱 · 장바구니/통합결제 · 재고 · 마스터 설계 · 보호자 뷰
 * ===================================================================== */

var SV = { date: todayStr(), view: 'day', groomer: '' };

function svcChips(list) {
  if (!list || !list.length) return '';
  return list.map(function (s) { return '<span class="chip mini">' + esc(s) + '</span>'; }).join('');
}
function isMaster() { return !!(state.user && state.user.canMaster); }

/* ------------------------------ 펫살롱 ------------------------------ */
function viewSalon() {
  var v = $('#view');
  v.innerHTML = pageHead('펫살롱', '예약 타임라인 · 자동 가격 · 알림장',
    '<a class="btn sm" href="#/salon/stats" data-lead="1">매출·재방문</a>' +
    '<button class="btn sm primary" id="salonNew">+ 예약</button>') +
    '<div class="row" style="gap:6px;margin-bottom:10px">' +
    '<button class="btn sm" id="svPrev">←</button>' +
    '<input type="date" id="svDate" value="' + esc(SV.date) + '" style="width:150px">' +
    '<button class="btn sm" id="svNext">→</button>' +
    '<button class="btn sm" id="svToday">오늘</button>' +
    '<span class="spacer"></span>' +
    '<button class="btn sm" data-sv="day">일</button>' +
    '<button class="btn sm" data-sv="week">주</button>' +
    '<button class="btn sm" data-sv="month">월</button>' +
    '</div><div id="salonBody" class="empty">불러오는 중…</div>';
  var load = function () {
    swr('salon_board', { date: SV.date, view: SV.view }, function (d) {
      if (!d) return;
      salonRender(d);
    }).catch(function (e) { $('#salonBody').outerHTML = '<div class="empty">' + esc(e.message) + '</div>'; });
  };
  $('#svPrev').onclick = function () { SV.date = shiftSalonDate(SV.date, SV.view, -1); load(); $('#svDate').value = SV.date; };
  $('#svNext').onclick = function () { SV.date = shiftSalonDate(SV.date, SV.view, 1); load(); $('#svDate').value = SV.date; };
  $('#svToday').onclick = function () { SV.date = todayStr(); $('#svDate').value = SV.date; load(); };
  $('#svDate').onchange = function () { SV.date = this.value || todayStr(); load(); };
  $$('[data-sv]').forEach(function (b) {
    b.onclick = function () { SV.view = b.getAttribute('data-sv'); load(); };
  });
  $('#salonNew').onclick = function () { salonBookModal(null); };
  load();
}
function shiftSalonDate(d, view, n) {
  if (view === 'month') {
    var p = d.split('-'), y = +p[0], m = +p[1] + n;
    if (m < 1) { m = 12; y--; } if (m > 12) { m = 1; y++; }
    return y + '-' + pad2(m) + '-01';
  }
  return addDays(d, view === 'week' ? 7 * n : n);
}
var SALON_ST_CLASS = { '예약': '', '확정': 'ok', '도착': 'warn', '완료': 'done', '노쇼': 'bad', '취소': 'off' };

function salonRender(d) {
  var html = '';
  // 요약
  html += '<div class="grid g4" style="margin-bottom:10px">' +
    stat('예약', nf(d.stats.건수)) + stat('완료', nf(d.stats.완료)) +
    stat('노쇼', nf(d.stats.노쇼), d.stats.노쇼 > 0) + stat('매출', money(d.stats.매출) + '원') + '</div>';

  // 등원견 원클릭 연계
  if (d.등원견 && d.등원견.length) {
    html += '<div class="card" style="padding:10px"><div class="card-t" style="margin-bottom:6px"><span class="dot"></span>등원견 미용 연계</div><div class="row">';
    d.등원견.forEach(function (x) {
      html += '<span class="chip ' + (x.예약여부 ? 'ok' : '') + '">' + esc(x.개체) + ' · ' + esc(x.사업부) +
        (x.예약여부 ? ' ✓' : ' <button class="btn sm" data-link="' + esc(x.session_id || x.dog_id) + '" data-dog="' + esc(x.dog_id) + '">+ 미용</button>') + '</span>';
    });
    html += '</div></div>';
  }

  if (SV.view === 'day') html += salonDayHtml(d);
  else if (SV.view === 'week') html += salonWeekHtml(d);
  else html += salonMonthHtml(d);

  $('#salonBody').outerHTML = '<div id="salonBody">' + html + '</div>';
  $$('[data-link]').forEach(function (b) {
    b.onclick = function () {
      var sid = b.getAttribute('data-link'), did = b.getAttribute('data-dog');
      guard(api('salon_link', { session_id: sid.indexOf('SE') === 0 ? sid : '', dog_id: did, date: SV.date })).then(function (r) {
        toast('미용 예약을 만들었습니다 (' + (r.start || '') + ')'); viewSalon();
      });
    };
  });
  $$('[data-book]').forEach(function (el) {
    el.onclick = function () { salonBookModal(el.getAttribute('data-book')); };
  });
}

function salonDayHtml(d) {
  if (!d.groomers.length) return '<div class="empty">미용사 설정이 없습니다. 마스터 설계에서 미용사를 추가해 주세요.</div>';
  var html = '<div class="salon-grid">';
  d.groomers.forEach(function (g) {
    var slots = (d.slots || {})[g.staff_id] || [];
    html += '<div class="salon-col' + (g.근무일 ? '' : ' off') + '">' +
      '<div class="salon-col-h"><b>' + esc(g.이름) + '</b>' +
      '<span class="muted">' + esc(g.시작) + '~' + esc(g.마감시각) + ' · ' + g.오늘예약 + '건</span>' +
      (g.근무일 ? '' : '<span class="chip bad mini">휴무</span>') + '</div>';
    slots.forEach(function (s) {
      html += '<div class="salon-slot"><span class="salon-t">' + esc(s.시각) + '</span><div class="salon-cell">';
      s.예약.forEach(function (b) { html += salonBookingCard(b); });
      html += '</div></div>';
    });
    html += '</div>';
  });
  html += '</div>';
  return html;
}
function salonWeekHtml(d) {
  var html = '<div class="salon-week">';
  d.days.forEach(function (day) {
    var list = d.bookings.filter(function (b) { return b.날짜 === day.날짜 && b.상태 !== '취소'; });
    html += '<div class="salon-wday' + (day.날짜 === todayStr() ? ' today' : '') + '">' +
      '<div class="salon-wday-h"><b>' + dateKo(day.날짜) + '</b><span class="muted">' + day.건수 + '건 · ' + money(day.매출) + '원</span></div>';
    list.sort(function (a, b) { return a.시작 < b.시작 ? -1 : 1; });
    if (!list.length) html += '<div class="muted" style="padding:6px">예약 없음</div>';
    list.forEach(function (b) {
      html += '<div class="salon-wbk ' + (SALON_ST_CLASS[b.상태] || '') + '" data-book="' + esc(b.book_id) + '">' +
        '<b>' + esc(b.시작) + '</b> ' + esc(b.개체) + '<div class="muted">' + esc(b.미용사) + ' · ' + esc(b.메뉴) + '</div></div>';
    });
    html += '</div>';
  });
  return html + '</div>';
}
function salonMonthHtml(d) {
  var first = d.from, startDow = new Date(first + 'T12:00:00').getDay();
  var html = '<div class="salon-month">';
  ['일', '월', '화', '수', '목', '금', '토'].forEach(function (w) { html += '<div class="salon-mh">' + w + '</div>'; });
  for (var i = 0; i < ((startDow + 6) % 7); i++) html += '<div class="salon-mcell empty-cell"></div>';
  d.days.forEach(function (day) {
    html += '<div class="salon-mcell' + (day.날짜 === todayStr() ? ' today' : '') + '" data-mday="' + day.날짜 + '">' +
      '<div class="salon-mday">' + (+day.날짜.substring(8, 10)) + '</div>' +
      (day.건수 ? '<div class="salon-mn">' + day.건수 + '건</div><div class="muted">' + money(day.매출) + '원</div>' : '') + '</div>';
  });
  html += '</div>';
  return html;
}
function salonBookingCard(b) {
  return '<div class="salon-bk ' + (SALON_ST_CLASS[b.상태] || '') + '" data-book="' + esc(b.book_id) + '">' +
    '<div class="salon-bk-t">' + esc(b.시작) + '~' + esc(b.종료) + ' ' + esc(b.상태) + '</div>' +
    '<div class="salon-bk-n">' + esc(b.개체) + ' <span class="muted">' + esc(b.견종) + '</span></div>' +
    '<div class="muted">' + esc(b.메뉴) + ' · ' + money(b.최종가) + '원' + (b.리마인드 === 'Y' ? ' · 🔔' : '') + '</div></div>';
}

/** 예약 등록/수정 + 가격 계산기 + 동의서·알림장. */
function salonBookModal(bookId) {
  var isEdit = !!bookId;
  var data = null;
  var open = function (d) {
    data = d;
    var cur = null;
    (d.bookings || []).forEach(function (x) { if (x.book_id === bookId) cur = x; });
    var dogOpts = (d.등원견 || []).map(function (x) { return x; });
    var html = '<h3>' + (isEdit ? '예약 수정' : '미용 예약') + '</h3>' +
      '<div class="grid g2" style="gap:8px">' +
      '<label class="f"><span class="l">개체</span><select id="bkDog"></select></label>' +
      '<label class="f"><span class="l">담당 미용사</span><select id="bkGr">' + d.groomers.map(function (g) {
        return '<option value="' + esc(g.staff_id) + '"' + (cur && cur.미용staff_id === g.staff_id ? ' selected' : '') + '>' + esc(g.이름) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="f"><span class="l">날짜</span><input type="date" id="bkDate" value="' + esc(cur ? cur.날짜 : SV.date) + '"></label>' +
      '<label class="f"><span class="l">시작</span><input type="time" id="bkStart" value="' + esc(cur ? cur.시작 : '10:00') + '"></label>' +
      '<label class="f"><span class="l">메뉴</span><select id="bkMenu">' + d.rules.menus.map(function (m) {
        return '<option' + (cur && cur.메뉴 === m ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="f"><span class="l">체중(kg)</span><input type="number" id="bkKg" step="0.1" value="' + (cur ? cur.체중kg : 6) + '"></label>' +
      '<label class="f"><span class="l">모질</span><select id="bkCoat">' + d.rules.coats.map(function (c) {
        return '<option' + (cur && cur.모질 === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></label>' +
      '<label class="f"><span class="l">엉킴</span><select id="bkTan">' + d.rules.tangles.map(function (c) {
        return '<option' + (cur && cur.엉킴 === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select></label>' +
      '</div>' +
      '<label class="f"><span class="l">옵션</span><div class="row" id="bkOpts">' + d.rules.options.map(function (o) {
        return '<label class="chip"><input type="checkbox" value="' + esc(o) + '"' + (cur && (cur.옵션 || []).indexOf(o) >= 0 ? ' checked' : '') + '> ' + esc(o) + '</label>';
      }).join('') + '</div></label>' +
      '<div class="grid g3" style="gap:8px">' +
      '<label class="f"><span class="l">할인율(%)</span><input type="number" id="bkRate" min="0" max="100" value="' + (cur ? cur.할인율 : 0) + '"></label>' +
      '<label class="f"><span class="l">지정가격(원)</span><input type="number" id="bkFixed" min="0" value="' + (cur ? cur.지정가격 : 0) + '"></label>' +
      '<label class="f"><span class="l">할인 사유</span><input type="text" id="bkReason" value="' + esc(cur ? cur.할인사유 : '') + '"></label>' +
      '</div>' +
      '<label class="f"><span class="l">메모</span><input type="text" id="bkMemo" value="' + esc(cur ? cur.메모 : '') + '"></label>' +
      '<div class="price-box" id="bkPrice">가격 계산 중…</div>' +
      '<div class="foot"><button class="btn" id="bkClose">닫기</button><button class="btn primary" id="bkSave">저장</button></div>';
    modal(html);
    var calc = function () {
      var opts = $$('#bkOpts input:checked').map(function (x) { return x.value; });
      guard(api('salon_calc', { menu: $('#bkMenu').value, 체중kg: $('#bkKg').value, 모질: $('#bkCoat').value,
                                 엉킴: $('#bkTan').value, 옵션: opts })).then(function (r) {
        var rate = +$('#bkRate').value || 0, fixed = +$('#bkFixed').value || 0;
        var unit = fixed > 0 ? fixed : Math.round(r.정가 * (100 - rate) / 100);
        $('#bkPrice').innerHTML = '<b>정가 ' + money(r.정가) + '원</b> · ' + r.소요분 + '분' +
          '<div class="muted">' + r.lines.map(function (x) { return esc(x.항목) + ' ' + money(x.금액); }).join(' · ') + '</div>' +
          '<div>최종 <b class="red">' + money(unit) + '원</b> · 예약금 ' + money(r.예약금) + '원</div>';
      });
    };
    // 개체 목록
    api('dogs', {}).then(function (dd) {
      var sel = $('#bkDog');
      sel.innerHTML = (dd.dogs || []).map(function (x) {
        return '<option value="' + esc(x.dog_id) + '"' + (cur && cur.dog_id === x.dog_id ? ' selected' : '') + '>' +
          esc(x.이름) + ' · ' + esc(x.견종) + (x.보호자 ? ' / ' + esc(x.보호자) : '') + '</option>';
      }).join('');
      calc();
    });
    ['#bkMenu', '#bkKg', '#bkCoat', '#bkTan', '#bkRate', '#bkFixed'].forEach(function (s) { $(s).onchange = calc; $(s).oninput = calc; });
    $$('#bkOpts input').forEach(function (x) { x.onchange = calc; });
    $('#bkClose').onclick = closeModal;
    $('#bkSave').onclick = function () {
      var opts = $$('#bkOpts input:checked').map(function (x) { return x.value; });
      var p = { date: $('#bkDate').value, dog_id: $('#bkDog').value, staff_id: $('#bkGr').value,
                menu: $('#bkMenu').value, 체중kg: $('#bkKg').value, 모질: $('#bkCoat').value,
                엉킴: $('#bkTan').value, 옵션: opts, 시작: $('#bkStart').value,
                할인율: $('#bkRate').value, 지정가격: $('#bkFixed').value, 할인사유: $('#bkReason').value,
                memo: $('#bkMemo').value };
      if (isEdit) p.book_id = bookId;
      guard(api('salon_book', p)).then(function () { closeModal(); toast('예약을 저장했습니다'); viewSalon(); });
    };
  };
  api('salon_board', { date: SV.date, view: 'day' }).then(open);
}

/** 예약 카드 → 상세(상태·리마인드·동의서·알림장) */
function salonBookDetail(bookId) {
  api('salon_board', { date: SV.date, view: 'day' }).then(function (d) {
    var b = null;
    (d.bookings || []).forEach(function (x) { if (x.book_id === bookId) b = x; });
    if (!b) { toast('예약을 찾을 수 없습니다'); return; }
    var html = '<h3>' + esc(b.개체) + ' · ' + esc(b.시작) + '~' + esc(b.종료) + '</h3>' +
      '<div class="muted">' + esc(b.날짜) + '(' + weekdayKo(b.날짜) + ') · ' + esc(b.미용사) + ' · ' + esc(b.메뉴) +
      (b.옵션.length ? ' + ' + esc(b.옵션.join(',')) : '') + '</div>' +
      '<div class="kv" style="margin-top:8px">' +
      kv('보호자', esc(b.보호자) + ' · ' + esc(b.연락처)) +
      kv('가격', money(b.정가) + '원' + (b.할인율 || b.지정가격 ? ' → ' + money(b.최종가) + '원(' + esc(b.할인사유 || '할인') + ')' : '')) +
      kv('예약금', money(b.예약금) + '원') +
      kv('상태', esc(b.상태)) + kv('출처', esc(b.출처)) + '</div>' +
      '<div class="row" style="margin-top:10px">' +
      ['확정', '도착', '완료', '노쇼', '취소'].filter(function (s) { return s !== b.상태; }).map(function (s) {
        return '<button class="btn sm" data-st="' + s + '">' + s + '</button>';
      }).join('') + '</div>' +
      '<div class="row" style="margin-top:10px">' +
      '<button class="btn sm" id="bkRemind">🔔 리마인드</button>' +
      '<button class="btn sm" id="bkRecord">📸 알림장</button>' +
      '<button class="btn sm" id="bkConsent">✍️ 동의서 링크</button>' +
      '<button class="btn sm" id="bkGuardian">보호자 뷰</button>' +
      '<button class="btn sm" id="bkEdit">수정</button></div>' +
      '<div class="foot"><button class="btn" id="bkX">닫기</button></div>';
    modal(html);
    $$('[data-st]').forEach(function (btn) {
      btn.onclick = function () {
        var st = btn.getAttribute('data-st');
        var reason = st === '노쇼' || st === '취소' ? prompt('사유를 입력해 주세요', '') : '';
        guard(api('salon_status', { book_id: bookId, status: st, reason: reason || '' })).then(function () {
          closeModal(); toast(st + ' 처리했습니다'); viewSalon();
        });
      };
    });
    $('#bkRemind').onclick = function () {
      guard(api('salon_remind', { book_id: bookId })).then(function (r) {
        var m = r.reminders[0];
        if (!m) return;
        modal('<h3>리마인드 문구</h3><textarea id="rmTxt" style="min-height:180px">' + esc(m.문구) + '</textarea>' +
          '<div class="muted">예약금 ' + money(m.예약금) + '원 안내 포함 · 알림톡/문자 모듈로 보낼 수 있습니다.</div>' +
          '<div class="foot"><button class="btn" id="rmCopy">복사</button><button class="btn primary" id="rmX">닫기</button></div>');
        $('#rmCopy').onclick = function () { copyText($('#rmTxt').value); toast('복사했습니다'); };
        $('#rmX').onclick = closeModal;
      });
    };
    $('#bkRecord').onclick = function () { salonRecordModal(bookId, b); };
    $('#bkConsent').onclick = function () {
      guard(api('salon_consent_link', { dog_id: b.dog_id })).then(function (r) {
        copyText(r.url); toast('동의서 링크를 복사했습니다'); window.open(r.url, '_blank');
      });
    };
    $('#bkGuardian').onclick = function () {
      guard(api('guardian_link', { owner_id: b.owner_id, dog_id: b.dog_id })).then(function (r) {
        copyText(r.url); toast('보호자 링크를 복사했습니다'); window.open(r.url, '_blank');
      });
    };
    $('#bkEdit').onclick = function () { closeModal(); salonBookModal(bookId); };
    $('#bkX').onclick = closeModal;
  });
}

/** 8부위 컨디션 + Before/After + 담당 미용사 한마디(승인 게이트) */
function salonRecordModal(bookId, b) {
  var rec = null;
  guard(api('salon_record_get', { book_id: bookId })).then(function (r) {
    if (r.records && r.records.length) rec = r.records[0];
    var parts = r.parts || ['피부', '귀', '눈', '발톱', '항문낭', '치아', '모질', '스트레스'];
    var levels = r.levels || ['양호', '보통', '주의', '조치'];
    var html = '<h3>미용 알림장 · ' + esc(b.개체) + '</h3>' +
      '<div class="muted">8부위 컨디션 체크 · Before/After · 담당 미용사 한마디</div>' +
      '<div class="grid g2" style="gap:6px;margin-top:10px">' + parts.map(function (p) {
        var cur = rec ? (rec.컨디션[p] || '') : '';
        return '<label class="f"><span class="l">' + esc(p) + '</span><select data-cond="' + esc(p) + '">' +
          '<option value=""></option>' + levels.map(function (lv) {
            return '<option' + (cur === lv ? ' selected' : '') + '>' + esc(lv) + '</option>';
          }).join('') + '</select></label>';
      }).join('') + '</div>' +
      '<label class="f"><span class="l">Before 사진</span><input type="file" accept="image/*" id="rcBefore"></label>' +
      '<label class="f"><span class="l">After 사진</span><input type="file" accept="image/*" id="rcAfter"></label>' +
      '<div class="row" id="rcPrev">' +
      (rec && rec.beforeURL ? '<img src="' + esc(rec.beforeURL) + '" style="width:46%;border-radius:10px">' : '') +
      (rec && rec.afterURL ? '<img src="' + esc(rec.afterURL) + '" style="width:46%;border-radius:10px">' : '') + '</div>' +
      '<label class="f"><span class="l">특이사항</span><input type="text" id="rcNote" value="' + esc(rec ? rec.특이사항 : '') + '"></label>' +
      '<label class="f"><span class="l">담당 미용사 한마디(보호자 노출)</span><textarea id="rcComment" maxlength="90">' + esc(rec ? rec.코멘트 : '') + '</textarea></label>' +
      '<div class="muted">담당 선생님 한마디는 팀장 승인 후 보호자 화면에 표시됩니다.' +
      (rec ? ' · 현재 <b>' + esc(rec.승인상태) + '</b>' : '') + '</div>' +
      '<div class="foot"><button class="btn" id="rcX">닫기</button>' +
      (rec && rec.승인상태 === '승인' ? '' : '<button class="btn primary" id="rcSave">저장</button>') +
      (rec ? '<button class="btn magenta" id="rcApprove">승인</button>' : '') + '</div>';
    modal(html);
    var before = rec ? rec.beforeURL : '', after = rec ? rec.afterURL : '';
    var pick = function (input, key) {
      input.onchange = function () {
        var f = input.files && input.files[0];
        if (!f) return;
        processImage(f, { crop: 'body', max: 520 }).then(function (url) {
          if (key === 'before') before = url; else after = url;
          toast('사진을 준비했습니다');
        });
      };
    };
    pick($('#rcBefore'), 'before'); pick($('#rcAfter'), 'after');
    $('#rcX').onclick = closeModal;
    if ($('#rcSave')) $('#rcSave').onclick = function () {
      var cond = {};
      $$('[data-cond]').forEach(function (s) { cond[s.getAttribute('data-cond')] = s.value; });
      guard(api('salon_record_save', { book_id: bookId, rec_id: rec ? rec.rec_id : '', 컨디션: cond,
        beforeURL: before, afterURL: after, note: $('#rcNote').value, comment: $('#rcComment').value }))
        .then(function () { closeModal(); toast('알림장을 저장했습니다(승인 대기)'); });
    };
    if ($('#rcApprove')) $('#rcApprove').onclick = function () {
      guard(api('salon_record_save', { op: 'approve', rec_id: rec.rec_id })).then(function () {
        closeModal(); toast('승인했습니다 — 보호자에게 표시됩니다');
      });
    };
  });
}

/* ------------------------------ 펫살롱 분석 ------------------------------ */
function viewSalonStats() {
  var v = $('#view');
  v.innerHTML = pageHead('펫살롱 분석', '미용사별·메뉴별 매출 · 미용 주기 재방문 대상',
    '<a class="btn sm" href="#/salon">예약 보드</a>') +
    '<div class="row" style="gap:6px;margin-bottom:10px">' +
    '<input type="date" id="stFrom" value="' + esc(addDays(todayStr(), -60)) + '">' +
    '<input type="date" id="stTo" value="' + esc(todayStr()) + '">' +
    '<select id="stCycle"><option value="">주기 전체</option><option value="15">15일</option><option value="30">30일</option><option value="60">60일</option><option value="90">90일</option></select>' +
    '<button class="btn sm" id="stGo">조회</button></div><div id="stBody" class="empty">불러오는 중…</div>';
  var load = function () {
    guard(api('salon_stats', { from: $('#stFrom').value, to: $('#stTo').value, cycle: $('#stCycle').value })).then(function (d) {
      var html = '<div class="grid g4" style="margin-bottom:10px">' + stat('건수', d.total.건수) + stat('완료', d.total.완료) +
        stat('매출', money(d.total.매출) + '원') + stat('할인', money(d.total.할인) + '원') + '</div>';
      html += '<div class="grid g2"><div class="card"><div class="card-t"><span class="dot"></span>미용사별</div><table><thead><tr><th>미용사</th><th>건</th><th>완료</th><th>노쇼</th><th>매출</th></tr></thead><tbody>' +
        d.groomers.map(function (g) { return '<tr><td>' + esc(g.이름) + '</td><td>' + g.건수 + '</td><td>' + g.완료 + '</td><td>' + g.노쇼 + '</td><td>' + money(g.매출) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' +
        '<div class="card"><div class="card-t"><span class="dot"></span>메뉴별</div><table><thead><tr><th>메뉴</th><th>건</th><th>매출</th></tr></thead><tbody>' +
        d.menus.map(function (m) { return '<tr><td>' + esc(m.메뉴) + '</td><td>' + m.건수 + '</td><td>' + money(m.매출) + '</td></tr>'; }).join('') +
        '</tbody></table></div></div>';
      html += '<div class="card"><div class="card-t"><span class="dot"></span>재방문 대상 (미용 주기)</div>' +
        (d.recall.length ? '<div class="taglist">' + d.recall.map(function (x) {
          return '<div class="recall ' + (x.지남 ? 'bad' : '') + '"><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.보호자) + '</span>' +
            '<div class="muted">마지막 ' + esc(x.마지막미용) + ' · ' + x.주기 + '일 주기 → ' + esc(x.예정일) +
            (x.지남 ? ' (' + Math.abs(x.남은일) + '일 지남)' : ' (' + x.남은일 + '일 남음)') + '</div>' +
            '<button class="btn sm" data-tel="' + esc(x.연락처) + '">문자</button></div>';
        }).join('') + '</div>' : '<div class="empty">조건에 맞는 재방문 대상이 없습니다.</div>') + '</div>';
      $('#stBody').outerHTML = '<div id="stBody">' + html + '</div>';
      $$('[data-tel]').forEach(function (b) { b.onclick = function () { location.href = 'sms:' + b.getAttribute('data-tel'); }; });
    });
  };
  $('#stGo').onclick = load; load();
}

/* ------------------------------ 장바구니 / 통합결제 ------------------------------ */
var CART_TAB = 'cart';
function viewCart() {
  var v = $('#view');
  v.innerHTML = pageHead('장바구니 · 통합결제', '미결제는 완납 전까지 유지 · 할인율/지정가격',
    '<button class="btn sm" id="cartNew">+ 서비스/용품 담기</button>') +
    '<div class="row" style="gap:6px;margin-bottom:10px">' +
    '<button class="btn sm" id="ctCart">미결제 장바구니</button><button class="btn sm" id="ctToday">당일 이용서비스</button></div>' +
    '<div id="cartBody" class="empty">불러오는 중…</div>';
  $('#ctCart').onclick = function () { CART_TAB = 'cart'; loadCart(); };
  $('#ctToday').onclick = function () { CART_TAB = 'today'; loadToday(); };
  $('#cartNew').onclick = function () { cartAddModal(); };
  var loadCart = function () {
    swr('cart_get', { status: '미결제' }, function (d) {
      var html = '<div class="grid g3" style="margin-bottom:10px">' + stat('미결제 건', d.total.건수) +
        stat('정가 합계', money(d.total.정가) + '원') + stat('받을 금액', money(d.total.합계) + '원') + '</div>';
      if (!d.groups.length) html += '<div class="empty">미결제 항목이 없습니다. 완납 전 항목은 날짜가 지나도 여기에 남습니다.</div>';
      d.groups.forEach(function (g) {
        html += '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(g.보호자) +
          ' <span class="muted">' + esc(g.연락처 || '') + ' · ' + g.건수 + '건</span>' +
          '<span class="spacer"></span><b>' + money(g.합계) + '원</b>' +
          '<button class="btn sm primary" data-pay="' + esc(g.owner_id) + '">통합결제</button></div>';
        g.dogs.forEach(function (dg) {
          html += '<div class="cart-dog"><div class="muted"><b>' + esc(dg.개체) + '</b> · 소계 ' + money(dg.합계) + '원</div>';
          dg.lines.forEach(function (l) {
            html += '<div class="cart-line"><span class="chip mini">' + esc(l.구분) + '</span> ' +
              '<b>' + esc(l.항목명) + '</b> <span class="muted">' + esc(l.날짜) + ' · ' + l.수량 + '개 · 정가 ' + money(l.정가) +
              (l.할인액 ? ' · 할인 ' + money(l.할인액) + '(' + esc(l.할인사유 || '') + ')' : '') + '</span>' +
              '<span class="spacer"></span><b>' + money(l.금액) + '원</b>' +
              '<button class="btn sm" data-edit="' + esc(l.cart_id) + '">수정</button>' +
              '<button class="btn sm" data-cancel="' + esc(l.cart_id) + '">취소</button></div>';
          });
          html += '</div>';
        });
        html += '</div>';
      });
      $('#cartBody').outerHTML = '<div id="cartBody">' + html + '</div>';
      $$('[data-pay]').forEach(function (b) { b.onclick = function () { cartPayModal(b.getAttribute('data-pay')); }; });
      $$('[data-edit]').forEach(function (b) { b.onclick = function () { cartEditModal(b.getAttribute('data-edit')); }; });
      $$('[data-cancel]').forEach(function (b) {
        b.onclick = function () {
          var why = prompt('취소 사유', '중복'); if (why === null) return;
          guard(api('cart_cancel', { cart_id: b.getAttribute('data-cancel'), reason: why })).then(function () { toast('취소했습니다'); loadCart(); });
        };
      });
    });
  };
  var loadToday = function () {
    guard(api('service_today', { date: state.date || todayStr(), sync: 'Y' })).then(function (d) {
      var html = '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.dateLabel) +
        ' 이용서비스 <span class="muted">자동 담김 ' + d.added + '건</span></div>' +
        '<div class="muted" style="margin-bottom:8px">당일 이용한 유치원·호텔·미용·재활·픽드랍을 장바구니에 모읍니다. 용품은 장바구니에서 추가하세요.</div>';
      if (!d.services.length) html += '<div class="empty">이 날 이용 서비스가 없습니다.</div>';
      d.services.forEach(function (s) {
        html += '<div class="cart-line"><span class="chip mini">' + esc(s.사업부) + '</span> <b>' + esc(s.개체) + '</b> ' +
          '<span class="muted">' + esc(s.보호자) + ' · ' + esc(s.항목) + '</span><span class="spacer"></span>' +
          '<b>' + money(s.단가) + '원</b> <span class="chip ' + (s.담김 ? '' : 'warn') + '">' + esc(s.상태) + '</span></div>';
      });
      html += '</div><div class="row" style="margin-top:10px"><button class="btn primary" id="toCart">장바구니 결제로</button></div>';
      $('#cartBody').outerHTML = '<div id="cartBody">' + html + '</div>';
      $('#toCart').onclick = loadCart;
    });
  };
  loadCart();
}

function cartAddModal() {
  guard(api('inventory', {})).then(function (inv) {
    api('dogs', {}).then(function (dd) {
      var html = '<h3>서비스 / 용품 담기</h3>' +
        '<label class="f"><span class="l">개체</span><select id="caDog">' + dd.dogs.map(function (x) {
          return '<option value="' + esc(x.dog_id) + '">' + esc(x.이름) + ' · ' + esc(x.보호자) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="row" style="gap:6px;margin-bottom:8px"><button class="btn sm" id="caSvc">서비스</button><button class="btn sm" id="caGoods">용품</button></div>' +
        '<div id="caForm"></div><div class="foot"><button class="btn" id="caX">닫기</button><button class="btn primary" id="caSave">담기</button></div>';
      modal(html);
      var kind = '서비스';
      var paint = function () {
        if (kind === '서비스') {
          $('#caForm').innerHTML = '<label class="f"><span class="l">항목명</span><input type="text" id="caName" placeholder="예: 유치원 종일반"></label>' +
            '<label class="f"><span class="l">정가(원)</span><input type="number" id="caPrice" value="0"></label>';
        } else {
          $('#caForm').innerHTML = '<label class="f"><span class="l">용품</span><select id="caSku">' + inv.items.map(function (x) {
            return '<option value="' + esc(x.sku) + '">' + esc(x.품목명) + ' · ' + money(x.판매가) + '원 (재고 ' + x.현재고 + ')</option>';
          }).join('') + '</select></label>';
        }
        $('#caForm').innerHTML += '<div class="grid g3" style="gap:6px">' +
          '<label class="f"><span class="l">수량</span><input type="number" id="caQty" value="1" min="1"></label>' +
          '<label class="f"><span class="l">할인율(%)</span><input type="number" id="caRate" value="0" min="0" max="100"></label>' +
          '<label class="f"><span class="l">지정가격(원)</span><input type="number" id="caFixed" value="0" min="0"></label></div>' +
          '<label class="f"><span class="l">할인 사유</span><input type="text" id="caReason" placeholder="할인 시 필수"></label>' +
          '<label class="f"><span class="l">메모</span><input type="text" id="caMemo"></label>';
      };
      paint();
      $('#caSvc').onclick = function () { kind = '서비스'; paint(); };
      $('#caGoods').onclick = function () { kind = '용품'; paint(); };
      $('#caX').onclick = closeModal;
      $('#caSave').onclick = function () {
        var p = { dog_id: $('#caDog').value, 구분: kind, 수량: $('#caQty').value,
                  할인율: $('#caRate').value, 지정가격: $('#caFixed').value, 할인사유: $('#caReason').value, memo: $('#caMemo').value };
        if (kind === '용품') p.sku = $('#caSku').value;
        else { p.항목명 = $('#caName').value; p.정가 = $('#caPrice').value; }
        guard(api('cart_add', p)).then(function () { closeModal(); toast('담았습니다'); viewCart(); });
      };
    });
  });
}

function cartEditModal(cartId) {
  swr('cart_get', { status: '미결제' }, function (d) {
    var line = null;
    d.groups.forEach(function (g) { g.dogs.forEach(function (dg) { dg.lines.forEach(function (l) { if (l.cart_id === cartId) line = l; }); }); });
    if (!line) return;
    modal('<h3>' + esc(line.항목명) + '</h3><div class="muted">정가 ' + money(line.정가) + '원 · ' + esc(line.구분) + '</div>' +
      '<label class="f"><span class="l">수량</span><input type="number" id="ceQty" value="' + line.수량 + '" min="1"></label>' +
      '<label class="f"><span class="l">할인율(%)</span><input type="number" id="ceRate" value="' + (line.할인율 || 0) + '" min="0" max="100"></label>' +
      '<label class="f"><span class="l">지정가격(원)</span><input type="number" id="ceFixed" value="' + (line.지정가격 || 0) + '" min="0"></label>' +
      '<label class="f"><span class="l">할인 사유</span><input type="text" id="ceReason" value="' + esc(line.할인사유 || '') + '"></label>' +
      '<div class="foot"><button class="btn" id="ceX">닫기</button><button class="btn primary" id="ceSave">저장</button></div>');
    $('#ceX').onclick = closeModal;
    $('#ceSave').onclick = function () {
      guard(api('cart_update', { cart_id: cartId, 수량: $('#ceQty').value, 할인율: $('#ceRate').value,
        지정가격: $('#ceFixed').value, 할인사유: $('#ceReason').value })).then(function () {
        closeModal(); toast('수정했습니다'); viewCart();
      });
    };
  });
}

function cartPayModal(ownerId) {
  swr('cart_get', { status: '미결제', owner_id: ownerId }, function (d) {
    if (!d.lines.length) { toast('결제할 항목이 없습니다'); return; }
    var html = '<h3>통합결제</h3><div class="muted">' + esc(d.lines[0].보호자) + ' · ' + d.lines.length + '건</div>' +
      '<div class="pay-lines">' + d.lines.map(function (l) {
        return '<div class="cart-line"><b>' + esc(l.항목명) + '</b><span class="muted">' + l.수량 + '개</span><span class="spacer"></span><b>' + money(l.금액) + '원</b></div>';
      }).join('') + '</div>' +
      '<div class="pay-sum"><div>정가 <b>' + money(d.total.정가) + '원</b></div><div>할인 <b>' + money(d.total.할인) + '원</b></div>' +
      '<div class="big">최종 ' + money(d.total.합계) + '원</div></div>' +
      '<label class="f"><span class="l">결제수단</span><select id="cpMethod">' + d.methods.map(function (m) {
        return '<option>' + esc(m) + '</option>';
      }).join('') + '</select></label>' +
      '<div id="cpTicketWrap" style="display:none"><label class="f"><span class="l">회차권 명</span><input type="text" id="cpTicket" placeholder="예: 재활 10회권"></label></div>' +
      '<label class="f"><span class="l">현금영수증(선택)</span><input type="text" id="cpReceipt" placeholder="휴대폰/사업자번호"></label>' +
      '<div class="foot"><button class="btn" id="cpX">닫기</button><button class="btn primary" id="cpPay">결제 완료</button></div>';
    modal(html);
    $('#cpMethod').onchange = function () { $('#cpTicketWrap').style.display = this.value === '회차권' ? '' : 'none'; };
    $('#cpX').onclick = closeModal;
    $('#cpPay').onclick = function () {
      guard(api('cart_pay', { owner_id: ownerId, method: $('#cpMethod').value, ticket: $('#cpTicket') ? $('#cpTicket').value : '',
        receipt_no: $('#cpReceipt').value })).then(function (r) {
        closeModal(); payReceiptModal(r); viewCart();
      });
    };
  });
}

function payReceiptModal(r) {
  modal('<h3>영수증 · ' + esc(r.영수증번호) + '</h3>' +
    '<div class="muted">' + esc(r.보호자) + ' · ' + esc(r.결제시각) + ' · ' + esc(r.결제수단) + (r.회차권 ? ' (' + esc(r.회차권) + ')' : '') + '</div>' +
    '<div class="pay-lines">' + r.items.map(function (l) {
      return '<div class="cart-line"><b>' + esc(l.항목명) + '</b><span class="spacer"></span>' + money(l.금액) + '원</div>';
    }).join('') + '</div>' +
    '<div class="pay-sum"><div>정가 ' + money(r.정가합계) + '원</div><div>할인 ' + money(r.할인액) + '원</div>' +
    '<div class="big">최종 ' + money(r.최종결제액) + '원</div></div>' +
    (r.재고차감 && r.재고차감.length ? '<div class="muted">재고 차감: ' + r.재고차감.map(function (x) { return esc(x.품목명) + ' ' + x.수량; }).join(', ') + '</div>' : '') +
    '<div class="foot"><button class="btn" id="rcClose">닫기</button><a class="btn primary" href="#/pay/' + esc(r.pay_id) + '">영수증 보기</a></div>');
  $('#rcClose').onclick = closeModal;
}

/* ------------------------------ 재고 ------------------------------ */
function viewInventory() {
  var v = $('#view');
  v.innerHTML = pageHead('용품 재고', '현재고·안전재고·입출고 이력 · 부족 경고',
    (isMaster() ? '<a class="btn sm" href="#/master?table=sku">재고 마스터</a>' : '')) +
    '<div id="invBody" class="empty">불러오는 중…</div>';
  swr('inventory', {}, function (d) {
    var html = '<div class="grid g4" style="margin-bottom:10px">' + stat('품목', d.summary.품목수) +
      stat('부족', d.summary.부족, d.summary.부족 > 0) + stat('위험', d.summary.위험, d.summary.위험 > 0) +
      stat('재고액', money(d.summary.총재고액) + '원') + '</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>품목별 현재고 / 안전재고</div><div class="chart">' +
      d.chart.labels.map(function (lb, i) {
        var cur = d.chart.현재고[i], safe = d.chart.안전재고[i];
        var max = Math.max.apply(null, d.chart.현재고.concat([1]));
        var h = Math.round(cur / max * 100), hs = Math.round(safe / max * 100);
        return '<div class="chart-col"><div class="chart-bars"><div class="bar safe" style="height:' + hs + '%"></div>' +
          '<div class="bar cur' + (cur <= safe ? ' low' : '') + '" style="height:' + h + '%"></div></div>' +
          '<div class="chart-lb">' + esc(lb.length > 7 ? lb.substring(0, 7) + '…' : lb) + '</div>' +
          '<div class="chart-v">' + cur + '</div></div>';
      }).join('') + '</div><div class="legend"><span><i style="background:#C80808"></i>현재고</span><span><i style="background:#E9C7CF"></i>안전재고</span></div></div>';
    if (d.low.length) html += '<div class="card"><div class="card-t"><span class="dot"></span>부족 품목</div><div class="row">' +
      d.low.map(function (x) { return '<span class="chip ' + (x.상태 === '위험' ? 'bad' : 'warn') + '">' + esc(x.품목명) + ' ' + x.현재고 + '/' + x.안전재고 + '</span>'; }).join('') + '</div></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>품목</div><table><thead><tr><th>품목</th><th>분류</th><th>현재고</th><th>안전</th><th>판매가</th><th>상태</th><th></th></tr></thead><tbody>' +
      d.items.map(function (x) {
        return '<tr><td><b>' + esc(x.품목명) + '</b><div class="muted">' + esc(x.sku) + ' · ' + esc(x.규격 || '') + '</div></td>' +
          '<td>' + esc(x.분류) + '</td><td>' + x.현재고 + esc(x.단위) + '</td><td>' + x.안전재고 + '</td><td>' + money(x.판매가) + '</td>' +
          '<td><span class="chip ' + (x.상태 === '위험' ? 'bad' : x.상태 === '부족' ? 'warn' : 'ok') + '">' + esc(x.상태) + '</span></td>' +
          '<td>' + (d.canMove ? '<button class="btn sm" data-move="' + esc(x.sku) + '">입출고</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>최근 입출고</div><table><thead><tr><th>날짜</th><th>품목</th><th>유형</th><th>수량</th><th>이동후</th><th>사유</th></tr></thead><tbody>' +
      (d.moves.length ? d.moves.slice(0, 15).map(function (m) {
        return '<tr><td>' + esc(m.날짜) + '</td><td>' + esc(m.품목명) + '</td><td>' + esc(m.유형) + '</td><td>' + m.수량 + '</td><td>' + m.이동후 + '</td><td class="muted">' + esc(m.사유) + '</td></tr>';
      }).join('') : '<tr><td colspan="6" class="muted">이력 없음</td></tr>') + '</tbody></table></div>';
    $('#invBody').outerHTML = '<div id="invBody">' + html + '</div>';
    $$('[data-move]').forEach(function (b) { b.onclick = function () { stockModal(b.getAttribute('data-move')); }; });
  });
}
function stockModal(sku) {
  modal('<h3>입출고 · ' + esc(sku) + '</h3>' +
    '<label class="f"><span class="l">유형</span><select id="smType"><option>입고</option><option>출고</option><option>보정</option><option>반품</option></select></label>' +
    '<label class="f"><span class="l">수량</span><input type="number" id="smQty" value="1" min="0"></label>' +
    '<label class="f"><span class="l">사유</span><input type="text" id="smReason" placeholder="예: 정기 입고"></label>' +
    '<div class="foot"><button class="btn" id="smX">닫기</button><button class="btn primary" id="smGo">저장</button></div>');
  $('#smX').onclick = closeModal;
  $('#smGo').onclick = function () {
    guard(api('stock_move', { sku: sku, 유형: $('#smType').value, 수량: $('#smQty').value, 사유: $('#smReason').value }))
      .then(function () { closeModal(); toast('반영했습니다'); viewInventory(); });
  };
}

/* ------------------------------ 백엔드 마스터 설계 ------------------------------ */
var MASTER_TABLE = 'price';
function viewMaster() {
  if (!isMaster()) {
    $('#view').innerHTML = pageHead('마스터 설계', '권한이 없습니다') +
      '<div class="empty">가격표·미용요금·재고·운영 설정 수정은 <b>경영지원 · 센터장 · 대표 · 대표원장</b> 전용입니다.</div>';
    return;
  }
  var v = $('#view');
  var q = (location.hash.split('?')[1] || '');
  if (q.indexOf('table=') >= 0) MASTER_TABLE = q.replace(/.*table=([^&]+).*/, '$1');
  v.innerHTML = pageHead('마스터 설계', '코드 수정 없이 가격·할인·미용요금·재고·운영 설정을 관리합니다',
    '<button class="btn sm primary" id="msAdd">+ 항목 추가</button>') +
    '<div class="row" id="msTabs" style="gap:6px;margin-bottom:10px"></div><div id="msBody" class="empty">불러오는 중…</div>';
  swr('master_schema', {}, function (d) {
    $('#msTabs').innerHTML = d.tables.map(function (t) {
      return '<button class="btn sm' + (t.key === MASTER_TABLE ? ' primary' : '') + '" data-tab="' + esc(t.key) + '">' + esc(t.label) + '</button>';
    }).join('');
    $$('[data-tab]').forEach(function (b) {
      b.onclick = function () { MASTER_TABLE = b.getAttribute('data-tab'); viewMaster(); };
    });
    loadMaster();
  });
  $('#msAdd').onclick = function () { masterEditModal(null, null); };
}
function loadMaster() {
  swr('master_list', { table: MASTER_TABLE }, function (d) {
    var cols = d.cols.slice(0, 8);
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.label) + ' <span class="muted">' + d.total + '행</span></div>' +
      '<div style="overflow:auto"><table><thead><tr>' + cols.map(function (c) { return '<th>' + esc(c.label) + '</th>'; }).join('') + '<th></th></tr></thead><tbody>';
    d.rows.forEach(function (r) {
      html += '<tr>' + cols.map(function (c) {
        var val = r[c.key];
        if (c.key === '활성') return '<td><span class="chip ' + (val === 'N' ? 'bad' : 'ok') + '">' + esc(val || 'Y') + '</span></td>';
        if (c.key === '색상' && val) return '<td><i class="swatch" style="background:' + esc(val) + '"></i></td>';
        return '<td>' + esc(val === null || val === undefined ? '' : String(val)) + '</td>';
      }).join('') + '<td class="row" style="gap:4px">' +
        '<button class="btn sm" data-me="' + esc(r[d.id]) + '">수정</button>' +
        '<button class="btn sm" data-md="' + esc(r[d.id]) + '">비활성</button></td></tr>';
    });
    html += '</tbody></table></div></div>';
    $('#msBody').outerHTML = '<div id="msBody">' + html + '</div>';
    var byId = {};
    d.rows.forEach(function (r) { byId[r[d.id]] = r; });
    $$('[data-me]').forEach(function (b) { b.onclick = function () { masterEditModal(d, byId[b.getAttribute('data-me')]); }; });
    $$('[data-md]').forEach(function (b) {
      b.onclick = function () {
        if (!confirm('비활성(삭제) 처리할까요? 과거 이력은 보존됩니다.')) return;
        guard(api('master_delete', { table: MASTER_TABLE, id: b.getAttribute('data-md') })).then(function () { toast('비활성 처리했습니다'); loadMaster(); });
      };
    });
  });
}
function masterEditModal(d, row) {
  if (!d) {
    guard(api('master_list', { table: MASTER_TABLE })).then(function (dd) { masterEditModal(dd, null); });
    return;
  }
  var html = '<h3>' + (row ? '수정' : '추가') + ' · ' + esc(d.label) + '</h3>';
  d.cols.forEach(function (c) {
    if (c.key === '색상') html += '<label class="f"><span class="l">' + esc(c.label) + '</span><input type="color" id="mf_' + esc(c.key) + '" value="' + esc(row && row[c.key] || '#C80808') + '"></label>';
    else html += '<label class="f"><span class="l">' + esc(c.label) + (c.num ? ' (숫자)' : '') + '</span><input type="' + (c.num ? 'number' : 'text') + '" id="mf_' + esc(c.key) + '" value="' + esc(row && row[c.key] !== undefined ? row[c.key] : '') + '"></label>';
  });
  html += '<div class="foot"><button class="btn" id="mfX">닫기</button><button class="btn primary" id="mfSave">저장</button></div>';
  modal(html);
  $('#mfX').onclick = closeModal;
  $('#mfSave').onclick = function () {
    var r = {};
    d.cols.forEach(function (c) {
      var el = $('#mf_' + c.key);
      if (el) r[c.key] = el.value;
    });
    guard(api('master_save', { table: MASTER_TABLE, row: r })).then(function () { closeModal(); toast('저장했습니다'); loadMaster(); });
  };
}

/* ------------------------------ 가격·견적(복구) ------------------------------ */
function viewBilling(kind) {
  var v = $('#view');
  if (kind === 'price') {
    v.innerHTML = pageHead('가격표', '서비스·용품 단가 마스터',
      (isMaster() ? '<a class="btn sm primary" href="#/master?table=price">가격 수정</a>' : '')) +
      '<div id="prBody" class="empty">불러오는 중…</div>';
    guard(api('prices', {})).then(function (d) {
      var html = '<div class="card"><table><thead><tr><th>사업부</th><th>항목</th><th>체급/옵션</th><th>단가</th><th>단위</th><th>활성</th></tr></thead><tbody>' +
        d.items.map(function (x) {
          return '<tr><td>' + esc(x.사업부) + '</td><td><b>' + esc(x.항목명) + '</b></td><td>' + esc(x['체급/옵션']) + '</td>' +
            '<td>' + money(x.단가) + '</td><td>' + esc(x.단위) + '</td><td>' + esc(x.활성) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      $('#prBody').outerHTML = '<div id="prBody">' + html + '</div>';
    });
    return;
  }
  v.innerHTML = pageHead('견적·결제', '견적서 발송 · 고객 결제 링크',
    '<button class="btn sm primary" id="qtNew">+ 견적 작성</button>') + '<div id="qtBody" class="empty">불러오는 중…</div>';
  var load = function () {
    guard(api('quotes', {})).then(function (d) {
      var html = '<div class="card"><table><thead><tr><th>날짜</th><th>보호자</th><th>개체</th><th>합계</th><th>상태</th><th></th></tr></thead><tbody>' +
        (d.quotes.length ? d.quotes.map(function (x) {
          return '<tr><td>' + esc(x.날짜) + '</td><td>' + esc(x.보호자) + '</td><td>' + esc(x.개체) + '</td><td>' + money(x.합계) + '</td>' +
            '<td><span class="chip">' + esc(x.상태) + '</span></td><td><a class="btn sm" href="#/quote/' + esc(x.quote_id) + '">열기</a></td></tr>';
        }).join('') : '<tr><td colspan="6" class="muted">견적이 없습니다</td></tr>') + '</tbody></table></div>';
      $('#qtBody').outerHTML = '<div id="qtBody">' + html + '</div>';
    });
  };
  $('#qtNew').onclick = function () { quoteNewModal(load); };
  load();
}

function quoteNewModal(after) {
  api('dogs', {}).then(function (dd) {
    api('prices', {}).then(function (pp) {
      modal('<h3>견적 작성</h3>' +
        '<label class="f"><span class="l">개체</span><select id="qnDog">' + dd.dogs.map(function (x) {
          return '<option value="' + esc(x.dog_id) + '" data-owner="' + esc(x.owner_id) + '">' + esc(x.이름) + ' · ' + esc(x.보호자) + '</option>';
        }).join('') + '</select></label>' +
        '<div class="muted">항목을 고르면 단가가 채워집니다.</div>' +
        '<div id="qnLines"></div><button class="btn sm" id="qnAddRow">+ 항목</button>' +
        '<label class="f" style="margin-top:8px"><span class="l">할인(원)</span><input type="number" id="qnDisc" value="0"></label>' +
        '<label class="f"><span class="l">메모</span><input type="text" id="qnMemo"></label>' +
        '<div class="foot"><button class="btn" id="qnX">닫기</button><button class="btn primary" id="qnSave">저장</button></div>');
      var rowHtml = function () {
        return '<div class="row qn-row" style="gap:4px;margin-bottom:4px"><select class="qnItem" style="flex:1">' +
          pp.items.map(function (p) { return '<option value="' + esc(p.item_id) + '" data-price="' + p.단가 + '" data-name="' + esc(p.항목명) + '">' + esc(p.사업부) + ' · ' + esc(p.항목명) + ' · ' + money(p.단가) + '</option>'; }).join('') +
          '</select><input type="number" class="qnQty" value="1" style="width:60px"></div>';
      };
      $('#qnAddRow').onclick = function () { $('#qnLines').insertAdjacentHTML('beforeend', rowHtml()); };
      $('#qnAddRow').click();
      $('#qnX').onclick = closeModal;
      $('#qnSave').onclick = function () {
        var items = [];
        $$('.qn-row').forEach(function (r) {
          var sel = r.querySelector('.qnItem'), opt = sel.options[sel.selectedIndex];
          items.push({ item_id: sel.value, 항목명: opt.getAttribute('data-name'), 단가: +opt.getAttribute('data-price'), 수량: +r.querySelector('.qnQty').value || 1 });
        });
        var dsel = $('#qnDog'), dopt = dsel.options[dsel.selectedIndex];
        guard(api('quote_save', { owner_id: dopt.getAttribute('data-owner'), dog_id: dsel.value, items: items,
          discount: $('#qnDisc').value, memo: $('#qnMemo').value })).then(function () { closeModal(); toast('견적을 만들었습니다'); after(); });
      };
    });
  });
}

function viewQuote(id) {
  guard(api('quote_view', { id: id })).then(function (d) {
    var html = '<div class="card" style="max-width:560px;margin:20px auto">' +
      '<div class="card-t"><span class="dot"></span>견적서 · ' + esc(d.날짜) + '</div>' +
      '<div class="muted">' + esc(d.보호자) + ' · ' + esc(d.개체) + '</div><div class="dotline"></div>' +
      d.items.map(function (x) {
        return '<div class="cart-line"><b>' + esc(x.항목명) + '</b><span class="muted">' + x.수량 + '개</span><span class="spacer"></span>' + money(x.금액) + '원</div>';
      }).join('') +
      '<div class="pay-sum"><div>소계 ' + money(d.소계) + '원</div><div>할인 ' + money(d.할인) + '원</div><div class="big">합계 ' + money(d.합계) + '원</div></div>' +
      '<div class="muted">상태: ' + esc(d.상태) + (d.입금계좌 ? ' · 입금계좌 ' + esc(d.입금계좌) : '') + '</div>' +
      (d.상태 !== '결제완료' && d.상태 !== '취소' ? '<button class="btn primary block" id="qPay" style="margin-top:10px">결제 완료로 표시</button>' : '') +
      '</div>';
    $('#view').innerHTML = html;
    $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
    if ($('#qPay')) $('#qPay').onclick = function () {
      guard(api('quote_pay', { quote_id: id, method: '방문결제' })).then(function () { toast('결제 완료로 표시했습니다'); viewQuote(id); });
    };
  });
}

function viewPay(id) {
  guard(api('pay_view', { pay_id: id })).then(function (r) {
    var html = '<div class="card" style="max-width:560px;margin:20px auto">' +
      '<div class="card-t"><span class="dot"></span>' + esc(r.회사) + ' 영수증</div>' +
      '<div class="muted">' + esc(r.영수증번호) + ' · ' + esc(r.결제시각) + '</div>' +
      '<div class="dotline"></div><div class="muted">' + esc(r.보호자) + ' · ' + esc(r.개체) + ' · ' + esc(r.결제수단) + (r.회차권 ? ' (' + esc(r.회차권) + ')' : '') + '</div>' +
      r.items.map(function (l) {
        return '<div class="cart-line"><b>' + esc(l.항목명) + '</b><span class="muted">' + l.수량 + '개 · ' + money(l.정가) + '원</span><span class="spacer"></span>' + money(l.금액) + '원</div>';
      }).join('') +
      '<div class="pay-sum"><div>정가 ' + money(r.정가합계) + '원</div><div>할인 ' + money(r.할인액) + '원</div><div class="big">최종 ' + money(r.최종결제액) + '원</div></div>' +
      '<a class="btn block" href="#/cart">장바구니로</a></div>';
    $('#view').innerHTML = html;
    $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
  });
}

/* ------------------------------ 보호자 뷰(고객용) ------------------------------ */
function viewGuardianPublic(tok) {
  $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
  var v = $('#view');
  v.innerHTML = '<div class="empty">불러오는 중…</div>';
  api('guardian', { g: tok }).then(function (d) {
    v.innerHTML = guardianHtml(d, true);
  }).catch(function (e) {
    v.innerHTML = '<div class="card" style="max-width:520px;margin:40px auto"><div class="card-t"><span class="dot"></span>보호자 화면</div>' +
      '<div class="empty">' + esc(e.message) + '</div></div>';
  });
}
function guardianHtml(d, isPublic) {
  var html = '<div class="guardian">' +
    '<div class="g-head"><div class="g-mark">PETKODONIA</div><div class="g-sub">' + esc(d.회사.이름) + ' · 보호자 알림장</div>' +
    '<div class="g-who">' + esc(d.보호자.이름) + ' 보호자님</div></div>';
  if (d.미결제합계 && (d.미결제합계.금액 > 0)) {
    html += '<div class="card" style="border-color:#F0D89A;background:#FFFDF5"><div class="card-t"><span class="dot"></span>미결제 안내</div>' +
      '<div class="row"><b>' + d.미결제합계.건수 + '건 · ' + money(d.미결제합계.금액) + '원</b><span class="muted">결제 전 항목은 계속 유지됩니다.</span></div></div>';
  }
  d.개체.forEach(function (dog) {
    html += '<div class="card"><div class="row"><div class="avatar">' + esc(initial(dog.이름)) + '</div>' +
      '<div><b>' + esc(dog.이름) + '</b> <span class="muted">' + esc(dog.견종) + ' · ' + esc(dog.체중구간) + '</span>' +
      '<div class="row" style="gap:4px;margin-top:4px">' + svcChips(dog.현이용서비스) + '</div></div></div>';
    if (dog.다음미용예약) {
      var nb = dog.다음미용예약;
      html += '<div class="g-next">다음 미용 · ' + esc(nb.날짜) + '(' + weekdayKo(nb.날짜) + ') ' + esc(nb.시작) + ' · ' + esc(nb.메뉴) + ' · ' + esc(nb.미용사) +
        (nb.예약금 ? ' <span class="muted">(예약금 ' + money(nb.예약금) + '원)</span>' : '') + '</div>';
    }
    if (dog.미결제 && dog.미결제.건수) {
      html += '<div class="dotline"></div><div class="muted"><b>미결제 ' + dog.미결제.건수 + '건 · ' + money(dog.미결제.금액) + '원</b></div>';
      dog.미결제.항목.forEach(function (l) {
        html += '<div class="cart-line"><span class="muted">' + esc(l.날짜) + '</span> ' + esc(l.항목명) +
          '<span class="spacer"></span>' + money(l.금액) + '원</div>';
      });
    }
    if (dog.미용기록 && dog.미용기록.length) {
      html += '<div class="dotline"></div><div class="card-t"><span class="dot"></span>미용 알림장</div>';
      dog.미용기록.forEach(function (r) {
        html += '<div class="g-rec"><div class="row" style="justify-content:space-between"><b>' + esc(r.날짜) + ' · ' + esc(r.메뉴) + '</b></div>' +
          (r.beforeURL || r.afterURL ? '<div class="ba">' +
            (r.beforeURL ? '<figure><img src="' + esc(r.beforeURL) + '" alt="before"><figcaption>Before</figcaption></figure>' : '') +
            (r.afterURL ? '<figure><img src="' + esc(r.afterURL) + '" alt="after"><figcaption>After</figcaption></figure>' : '') + '</div>' : '') +
          '<div class="cond">' + ['피부', '귀', '눈', '발톱', '항문낭', '치아', '모질', '스트레스'].map(function (k) {
            return r.컨디션[k] ? '<span class="chip mini ' + (r.컨디션[k] === '조치' ? 'bad' : r.컨디션[k] === '주의' ? 'warn' : 'ok') + '">' + esc(k) + ' ' + esc(r.컨디션[k]) + '</span>' : '';
          }).join('') + '</div>' +
          (r.코멘트 ? '<div class="tb"><div class="tb-av">' + esc(initial(r.코멘트작성자)) + '</div><div class="tb-main"><div class="tb-who"><b>' + esc(r.코멘트작성자) + '</b><span class="tb-slot">담당 미용사</span></div><div class="tb-bubble">' + esc(r.코멘트) + '</div></div></div>' : '') +
          '</div>';
      });
    }
    if (dog.타임라인 && dog.타임라인.length) {
      html += '<div class="dotline"></div><div class="card-t"><span class="dot"></span>선생님 알림</div>';
      dog.타임라인.forEach(function (m) {
        html += '<div class="tb"><div class="tb-av">' + esc(initial(m.선생님)) + '</div><div class="tb-main">' +
          '<div class="tb-who"><b>' + esc(m.선생님) + '</b><span class="tb-slot">' + esc(m.slotLabel) + ' · ' + esc(m.날짜) + '</span></div>' +
          '<div class="tb-bubble">' + esc(m.코멘트) + '</div></div></div>';
      });
    }
    html += '</div>';
  });
  html += '<div class="muted" style="text-align:center;padding:10px">' + esc(d.안내) + '</div></div>';
  return html;
}

/* ------------------------------ 미용 동의서(보호자 모바일) ------------------------------ */
function viewConsentPublic(tok) {
  $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
  var v = $('#view');
  v.innerHTML = '<div class="empty">불러오는 중…</div>';
  api('salon_consent', { token: tok }).then(function (d) {
    if (d.저장) {
      v.innerHTML = '<div class="card" style="max-width:520px;margin:30px auto"><div class="card-t"><span class="dot"></span>미용 동의서</div>' +
        '<div class="empty">이미 서명했습니다.<div class="muted">' + esc(d.저장.서명자명) + ' · ' + esc(d.저장.서명시각) + '</div></div></div>';
      return;
    }
    v.innerHTML = '<div class="card" style="max-width:520px;margin:16px auto">' +
      '<div class="card-t"><span class="dot"></span>미용 동의서 · ' + esc(d.개체) + '</div>' +
      '<div class="muted">' + esc(d.보호자) + ' 보호자님 · ' + esc(d.견종) + '</div><div class="dotline"></div>' +
      '<ol class="terms">' + d.약관.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol>' +
      '<label class="f"><span class="l">서명자 이름</span><input type="text" id="csName" value="' + esc(d.보호자) + '"></label>' +
      '<div class="sign"><canvas id="csPad" width="600" height="200"></canvas><div class="muted">손가락으로 서명해 주세요.</div></div>' +
      '<div class="row"><button class="btn sm" id="csClear">지우기</button><button class="btn primary" id="csSave">동의하고 서명</button></div></div>';
    var cv = $('#csPad'), ctx2 = cv.getContext('2d'), drawing = false, has = false;
    ctx2.lineWidth = 3; ctx2.strokeStyle = '#1b1b1b'; ctx2.lineCap = 'round';
    var pos = function (e) {
      var r = cv.getBoundingClientRect();
      var t = e.touches ? e.touches[0] : e;
      return { x: (t.clientX - r.left) * cv.width / r.width, y: (t.clientY - r.top) * cv.height / r.height };
    };
    var start = function (e) { drawing = true; has = true; var p = pos(e); ctx2.beginPath(); ctx2.moveTo(p.x, p.y); e.preventDefault(); };
    var move = function (e) { if (!drawing) return; var p = pos(e); ctx2.lineTo(p.x, p.y); ctx2.stroke(); e.preventDefault(); };
    var end = function () { drawing = false; };
    cv.addEventListener('mousedown', start); cv.addEventListener('mousemove', move); window.addEventListener('mouseup', end);
    cv.addEventListener('touchstart', start); cv.addEventListener('touchmove', move); cv.addEventListener('touchend', end);
    $('#csClear').onclick = function () { ctx2.clearRect(0, 0, cv.width, cv.height); has = false; };
    $('#csSave').onclick = function () {
      if (!has) { toast('서명을 먼저 해 주세요'); return; }
      guard(api('salon_consent_save', { token: tok, 서명: cv.toDataURL('image/png'), 서명자명: $('#csName').value }))
        .then(function () { toast('서명을 저장했습니다'); viewConsentPublic(tok); });
    };
  }).catch(function (e) {
    v.innerHTML = '<div class="card" style="max-width:520px;margin:40px auto"><div class="empty">' + esc(e.message) + '</div></div>';
  });
}

/** 이슈 원클릭 체크 (개체 카드 · 고객리스트 공용) */
function issueModal(dogId) {
  modal('<h3>이슈사항 체크</h3>' +
    '<div class="muted">팀장·원장·경영지원이 확인합니다. 내부 메모는 회사용 화면에만 보입니다.</div>' +
    '<div class="grid g2" style="gap:8px">' +
    '<label class="f"><span class="l">구분</span><select id="isKind"><option>건강</option><option>행동</option><option>사고</option><option>위생</option><option>결제</option><option>기타</option></select></label>' +
    '<label class="f"><span class="l">심각도</span><select id="isLevel"><option>낮음</option><option selected>보통</option><option>높음</option></select></label></div>' +
    '<label class="f"><span class="l">사유</span><input type="text" id="isReason" placeholder="예: 식욕 저하 · 발톱 파손"></label>' +
    '<label class="f"><span class="l">내부 메모(선택)</span><input type="text" id="isMemo"></label>' +
    '<div class="foot"><button class="btn" id="isX">닫기</button><button class="btn primary" id="isSave">체크</button></div>');
  $('#isX').onclick = closeModal;
  $('#isSave').onclick = function () {
    guard(api('issue_save', { dog_id: dogId, 구분: $('#isKind').value, 심각도: $('#isLevel').value,
      사유: $('#isReason').value, 내부메모: $('#isMemo').value })).then(function () {
      closeModal(); toast('이슈를 기록했습니다'); if (location.hash.indexOf('#/dogs/') === 0) route();
    });
  };
}

/* =====================================================================
 * v1.6.0 화면 — 픽드랍 라이브맵 · 1·2회차/1·2호차 최단거리·최단시간 배당
 *   · 보호자 집(목적지)을 Leaflet·OpenStreetMap 라이브맵에 표시
 *   · 집 핀 → 1호차/2호차 선택 → 운행 경로 설정으로 연결
 *   · 완료 체크 → 완료시각·지연율 기록, 특이사항은 팀장 즉시 알림, 다음 ETA 재계산
 *   · 오늘/내일/날짜 지정으로 익일 등원예정견도 전날 미리 배당
 * ===================================================================== */

var PD = {
  date: todayStr(), round: '1회차', mode: '최단거리', data: null,
  map: null, layer: null, routeLayer: null, poll: null, geoBusy: false,
  geoDone: {}, routes: {}, focus: '', pickFor: '', lastNotice: ''
};
var PD_MODES = ['최단거리', '최단시간'];
var PD_VEH_COLOR = { '1호차': '#C80808', '2호차': '#1F4FBF' };
var PD_TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
var PD_ATTRIB = '© OpenStreetMap contributors';
var PD_NOMINATIM = 'https://nominatim.openstreetmap.org/search';
var PD_OSRM = 'https://router.project-osrm.org';

function pdNum(v) { return (v === null || v === undefined || v === '') ? null : Number(v); }

/** 서버가 시간 셀을 분율(0.3333)이나 ISO 문자열로 줘도 'HH:MM' 으로 맞춘다. */
function pdTime(v) {
  if (v === null || v === undefined || v === '') return '';
  var s = String(v);
  var iso = s.match(/T(\d{2}):(\d{2})/);
  if (iso) return iso[1] + ':' + iso[2];
  var hm = s.match(/^(\d{1,2}):(\d{2})$/);
  if (hm) return (hm[1].length < 2 ? '0' : '') + hm[1] + ':' + hm[2];
  var n = Number(s);
  if (!isNaN(n) && n >= 0 && n < 1) {
    var mins = Math.round(n * 24 * 60);
    return pad2(Math.floor(mins / 60) % 24) + ':' + pad2(mins % 60);
  }
  return s;
}

/** 픽드랍 날짜 칩 — 오늘 / 내일 / 날짜 지정. */
function pdDateRow(d) {
  var today = d ? d.today : todayStr();
  var tmrw = d ? d.tomorrow : addDays(today, 1);
  return '<div class="row pd-datebar">' +
    '<button class="btn sm" id="pdPrev">◀</button>' +
    '<button class="btn sm' + (d && d.isToday ? ' primary' : '') + '" data-pd-date="' + esc(today) + '">오늘</button>' +
    '<button class="btn sm' + (d && d.isTomorrow ? ' primary' : '') + '" data-pd-date="' + esc(tmrw) + '">내일</button>' +
    '<input type="date" id="pdDate" value="' + esc(PD.date) + '" style="width:150px">' +
    '<button class="btn sm" id="pdNext">▶</button>' +
    '<span class="spacer"></span>' +
    '<span class="chip pink" id="pdDateLabel">' + esc(d ? d.dateLabel : dateKo(PD.date)) + '</span>' +
    '<button class="btn sm" id="pdRefresh">↻ 새로고침</button></div>';
}

/** 화면을 다시 그릴 때 Leaflet 인스턴스를 버린다 — DOM 이 새로 만들어져 지도가 유령이 되는 것을 막는다. */
function pdMapReset() {
  try { if (PD.map) PD.map.remove(); } catch (e) { }
  PD.map = null; PD.layer = null; PD.routeLayer = null;
  PD.mapSig = ''; PD.fitSig = ''; PD.drawn = false; PD.routes = {};
}

function viewPickdrop() {
  pdMapReset();
  var v = $('#view');
  v.innerHTML = pageHead('픽드랍 라이브맵', '보호자 집 · 1·2회차 추천경로 · 완료/지연 · 팀장 알림',
    '<a class="btn sm" href="#/cart">미결제 장바구니</a>') +
    pdDateRow(state.pdData || PD.data) +
    '<div class="grid g5" id="pdKpi" style="margin-bottom:10px"></div>' +
    '<div class="pd-wrap">' +
      '<div class="card pd-mapcard"><div id="pdMap" class="pd-map"><div class="pd-mapfallback">지도를 불러오는 중…</div></div>' +
        '<div class="pd-legend"><span class="pd-dot" style="background:#C80808"></span>1호차' +
        '<span class="pd-dot" style="background:#1F4FBF"></span>2호차' +
        '<span class="pd-dot" style="background:#9B9B9B"></span>미배정' +
        '<span class="spacer"></span><span class="muted" id="pdGeoNote"></span></div></div>' +
      '<div class="pd-side" id="pdSide"><div class="empty">불러오는 중…</div></div>' +
    '</div>' +
    '<div id="pdNotices"></div>';
  var prev = function () { pdShift(-1); };
  var next = function () { pdShift(1); };
  if ($('#pdPrev')) $('#pdPrev').onclick = prev;
  if ($('#pdNext')) $('#pdNext').onclick = next;
  if ($('#pdRefresh')) $('#pdRefresh').onclick = function () { pdLoad(false); };
  if ($('#pdDate')) $('#pdDate').onchange = function () { PD.date = this.value || todayStr(); pdLoad(false); };
  $$('[data-pd-date]').forEach(function (b) {
    b.onclick = function () { PD.date = b.getAttribute('data-pd-date'); pdLoad(false); };
  });
  pdLoad(true);
  pdPollStart();
}

function pdShift(n) {
  PD.date = addDays(PD.date, n);
  pdLoad(false);
}

function pdPollStart() {
  pdPollStop();
  PD.poll = setInterval(function () {
    if (!location.hash || location.hash.indexOf('#/pickdrop') !== 0) { pdPollStop(); return; }
    if (typeof document !== 'undefined' && document.hidden) return;
    pdLoad(true);
  }, 20000);
}
function pdPollStop() {
  if (PD.poll) { clearInterval(PD.poll); PD.poll = null; }
}

/** 지도를 그리고 데이터를 받는다. force=true 면 진행 중 요청 재사용(apiOnce) 없이 새로 받는다. */
function pdLoad(quiet, force) {
  /* 라우터가 같은 화면을 두 번 그릴 수 있다 — 진행 중 요청은 apiOnce 가 합치므로 막지 않는다. */
  PD.busy = true;
  if (force) {
    /* 쓰기 직후에는 폴링이 물고 있던 옛 응답을 재사용하지 않도록 직접 받아 온다. */
    api('pickdrop_map', { date: PD.date }).then(function (d) {
      if (!d) return;
      PD.data = d; state.pdData = d;
      try { localStorage.setItem('pd_cache_' + PD.date, JSON.stringify({ t: Date.now(), v: d })); } catch (e) { }
      pdRender(d, { cached: false });
      PD.busy = false;
    }).catch(function () { PD.busy = false; });
    return;
  }
  swr('pickdrop_map', { date: PD.date }, function (d, meta) {
    if (!d) return;
    PD.data = d;
    state.pdData = d;
    pdRender(d, meta);
  }).then(function () {
    PD.busy = false;
  }).catch(function () { PD.busy = false; });
}

function pdRender(d, meta) {
  if (!d) return;
  /* 화면이 새로 그려져 지도 DOM 이 바뀌었으면 Leaflet 인스턴스를 새로 만든다. */
  if (PD.map && (!PD.map._container || !document.body.contains(PD.map._container))) pdMapReset();
  var head = $('#pdDateLabel');
  if (head) head.textContent = d.dateLabel;
  /* 20초 폴링마다 목록을 통째로 다시 그리면 스크롤·포커스가 튀고 참조가 바뀐다 — 바뀐 게 없으면 그대로 둔다. */
  var sig = PD.round + '#' + (d.date || '') + '#' + JSON.stringify(d.stats || {}) + '#' +
    (d.stops || []).map(function (s2) {
      return [s2.stop_id, s2.호차, s2.순번, s2.상태, s2.도착예상, s2.특이사항, s2.완료시각, (s2.서비스 || {}).연결, (s2.서비스 || {}).금액].join(':');
    }).join('|') + '#' + (d.rounds || []).map(function (r) {
      return (r.차량 || []).map(function (v) { return (v.plan ? v.plan.plan_id + v.plan.모드 + v.plan.총거리km : '-'); }).join(',');
    }).join('/');
  var changed = PD.sideSig !== sig;
  if (changed) PD.sideSig = sig;
  var kpi = $('#pdKpi');
  if (kpi && changed) {
    var st = d.stats || {};
    kpi.innerHTML =
      stat('픽업', nf(st.픽업)) + stat('드랍', nf(st.드랍)) +
      stat('완료', (st.완료 || 0) + '/' + (st.전체 || 0)) +
      stat('지연', nf(st.지연), st.지연 > 0) +
      stat('특이사항', nf(st.특이), st.특이 > 0);
  }
  var side = $('#pdSide');
  if (side && changed) {
    side.innerHTML = pdSideHtml(d);
    pdBindSide(d);
  }
  pdMapInit(d);
  pdMapDraw(d);
  pdNoticeHtml(d);
  pdGeoRun(d);
  if (d.date) { var inp = $('#pdDate'); if (inp) inp.value = d.date; }
}

function pdRound(d, key) {
  var rounds = (d && d.rounds) || [];
  for (var i = 0; i < rounds.length; i++) if (rounds[i].회차 === key) return rounds[i];
  return rounds[0] || null;
}

function pdStopById(d, id) {
  var list = (d && d.stops) || [];
  for (var i = 0; i < list.length; i++) if (list[i].stop_id === id) return list[i];
  return null;
}

function pdStatusChip(s) {
  if (s.상태 === '완료') {
    if (Number(s.지연분) > 0) return '<span class="chip bad mini">완료 · ' + s.지연분 + '분 지연</span>';
    return '<span class="chip ok mini">완료' + (s.완료시각 ? ' ' + esc(String(s.완료시각).substring(11, 16)) : '') + '</span>';
  }
  if (s.상태 === '미도착') return '<span class="chip bad mini">미도착</span>';
  if (s.특이사항) return '<span class="chip warn mini">특이사항</span>';
  if (s.도착예상 && s.현재지연분 > 0) return '<span class="chip bad mini">' + s.현재지연분 + '분 지남</span>';
  if (s.도착예상) return '<span class="chip mini">예상 ' + esc(pdTime(s.도착예상)) + '</span>';
  if (!s.호차) return '<span class="chip mini">미배정</span>';
  return '<span class="chip mini">대기</span>';
}

function pdServiceChip(s) {
  var sv = s.서비스 || {};
  if (sv.연결) return '<span class="chip ok mini">이용 담김' + (sv.금액 ? ' ' + money(sv.금액) + '원' : '') + '</span>';
  return '<span class="chip mini">이용 미청구' + (sv.금액 ? ' ' + money(sv.금액) + '원' : '') + '</span>';
}

function pdStopRow(s, idx) {
  var late = Number(s.지연분) || 0;
  return '<div class="pd-stop' + (s.상태 === '완료' ? ' done' : '') + (s.특이사항 ? ' noted' : '') + '" data-pd-stop="' + esc(s.stop_id) + '">' +
    '<span class="pd-seq">' + (idx || s.순번 || '·') + '</span>' +
    '<div class="pd-stop-main">' +
      '<div class="pd-stop-t"><b>' + esc(s.개체) + '</b> <span class="muted">' + esc(s.견종 || '') + '</span> ' + pdStatusChip(s) + '</div>' +
      '<div class="pd-stop-s">' + esc(s.주소 || '주소 없음') + '</div>' +
      '<div class="pd-stop-m">예정 ' + esc(pdTime(s.예정시각) || '-') + ' · 예상 ' + esc(pdTime(s.도착예상) || '-') +
        (s.주행분 ? ' · ' + s.주행분 + '분 ' + (s.거리km ? s.거리km + 'km' : '') : '') + ' ' + pdServiceChip(s) + '</div>' +
      (s.특이사항 ? '<div class="pd-note">⚠ ' + esc(s.특이사항) + '</div>' : '') +
    '</div>' +
    '<div class="pd-stop-act">' +
      (s.상태 === '완료'
        ? '<button class="btn sm" data-pd-reopen="' + esc(s.stop_id) + '">되돌리기</button>'
        : '<button class="btn sm primary" data-pd-done="' + esc(s.stop_id) + '">완료</button>' +
          '<button class="btn sm" data-pd-note="' + esc(s.stop_id) + '">특이</button>') +
      '<button class="btn sm" data-pd-veh="' + esc(s.stop_id) + '">호차</button>' +
      (!(s.서비스 || {}).연결 && s.상태 !== '완료' ? '<button class="btn sm" data-pd-svc="' + esc(s.stop_id) + '">이용</button>' : '') +
      ((s.lat === null || s.lat === undefined) ? '<button class="btn sm" data-pd-pin="' + esc(s.주소 || '') + '">위치</button>' : '') +
    '</div></div>';
}

function pdSideHtml(d) {
  var html = '';
  var rounds = d.rounds || [];
  html += '<div class="row" style="gap:6px;margin-bottom:8px">';
  for (var i = 0; i < rounds.length; i++) {
    var r = rounds[i];
    html += '<button class="btn sm' + (PD.round === r.회차 ? ' primary' : '') + '" data-pd-round="' + esc(r.회차) + '">' +
      esc(r.회차) + ' ' + esc(r.이름) + ' <b>' + (r.완료 || 0) + '/' + (r.전체 || 0) + '</b></button>';
  }
  html += '</div>';
  var round = pdRound(d, PD.round);
  if (!round) return html + '<div class="empty">이 날짜에 픽드랍 대상이 없습니다.</div>';
  if (!round.전체) {
    html += '<div class="empty">' + esc(d.dateLabel) + ' 픽드랍 대상이 없습니다.<br><span class="muted">등록(요일·픽업여부)이나 그날 세션에 픽업이 있으면 자동으로 잡힙니다.</span></div>';
    return html;
  }
  var veh = round.차량 || [];
  for (var v = 0; v < veh.length; v++) {
    var x = veh[v], plan = x.plan;
    html += '<div class="card pd-veh" style="margin-bottom:8px">' +
      '<div class="pd-veh-h"><b style="color:' + (PD_VEH_COLOR[x.호차] || '#4F4F4F') + '">' + esc(x.호차) + '</b>' +
        (plan ? '<span class="chip mini">' + esc(plan.모드) + '</span><span class="muted">' + (plan.스톱수 || 0) + '곳 · ' + (plan.총거리km || 0) + 'km · 주행 ' + (plan.총시간분 || 0) + '분</span>'
              : '<span class="muted">경로 미배당</span>') +
        '<span class="spacer"></span>' +
        '<button class="btn sm' + (plan ? '' : ' primary') + '" data-pd-route="' + esc(round.회차 + '|' + x.호차) + '">' +
          (plan ? '경로 다시' : '경로 설정') + '</button></div>';
    if (plan) {
      html += '<div class="muted" style="margin:-2px 0 6px">출발 ' + esc(pdTime(plan.출발)) + ' · 계산 ' + esc((plan.계산출처 || ''));
      if (plan.계산시각) html += ' · ' + esc(String(plan.계산시각).substring(11, 16));
      html += '</div>';
    }
    if (!x.스톱.length) html += '<div class="empty" style="padding:14px">배정된 집이 없습니다.</div>';
    for (var k = 0; k < x.스톱.length; k++) html += pdStopRow(x.스톱[k], k + 1);
    html += '</div>';
  }
  var free = [];
  for (var s = 0; s < (round.스톱 || []).length; s++) if (!round.스톱[s].호차) free.push(round.스톱[s]);
  if (free.length) {
    html += '<div class="card pd-veh"><div class="pd-veh-h"><b>미배정</b><span class="muted">' + free.length + '곳</span></div>';
    for (var f = 0; f < free.length; f++) html += pdStopRow(free[f], 0);
    html += '</div>';
  }
  return html;
}

function pdBindSide(d) {
  $$('[data-pd-round]').forEach(function (b) {
    b.onclick = function () { PD.round = b.getAttribute('data-pd-round'); pdRender(PD.data); };
  });
  $$('[data-pd-done]').forEach(function (b) { b.onclick = function () { pdCompleteModal(b.getAttribute('data-pd-done')); }; });
  $$('[data-pd-note]').forEach(function (b) { b.onclick = function () { pdNoteModal(b.getAttribute('data-pd-note')); }; });
  $$('[data-pd-veh]').forEach(function (b) { b.onclick = function () { pdVehicleModal(b.getAttribute('data-pd-veh')); }; });
  $$('[data-pd-svc]').forEach(function (b) { b.onclick = function () { pdServiceLink(b.getAttribute('data-pd-svc')); }; });
  $$('[data-pd-reopen]').forEach(function (b) { b.onclick = function () { pdReopen(b.getAttribute('data-pd-reopen')); }; });
  $$('[data-pd-route]').forEach(function (b) {
    b.onclick = function () {
      var p = b.getAttribute('data-pd-route').split('|');
      pdRouteModal(p[0], p[1], '');
    };
  });
  $$('[data-pd-pin]').forEach(function (b) { b.onclick = function () { pdPickAddress(b.getAttribute('data-pd-pin')); }; });
}

/* ------------------------------ 지도 ------------------------------ */

function pdMapInit(d) {
  if (typeof L === 'undefined' || !L.map) return;
  if (PD.map && (!PD.map._container || !document.body.contains(PD.map._container))) pdMapReset();
  if (PD.map) return;
  var el = $('#pdMap');
  if (!el || !el.getBoundingClientRect) return;
  try {
    PD.map = L.map(el, { zoomControl: true, scrollWheelZoom: true })
      .setView([d.center.lat, d.center.lng], 13);
    L.tileLayer(d.settings && d.settings.tile ? d.settings.tile : PD_TILE, {
      maxZoom: 19, attribution: (d.settings && d.settings.attribution) || PD_ATTRIB
    }).addTo(PD.map);
    PD.layer = L.layerGroup().addTo(PD.map);
    PD.routeLayer = L.layerGroup().addTo(PD.map);
    PD.map.on('click', function (e) {
      if (!PD.pickFor) return;
      pdSaveCoord(PD.pickFor, e.latlng.lat, e.latlng.lng, '지도 클릭');
    });
    setTimeout(function () { try { PD.map.invalidateSize(); } catch (e2) { } }, 120);
  } catch (e) { PD.map = null; }
}

function pdPinHtml(text, cls, color) {
  return '<div class="pd-pin ' + cls + '" style="--pin:' + (color || '#C80808') + '">' + esc(text) + '</div>';
}

function pdMapDraw(d) {
  if (!PD.map) {
    var fb = $('#pdMap');
    if (fb && fb.innerHTML && fb.innerHTML.indexOf('pd-mapfallback') >= 0) {
      fb.innerHTML = '<div class="pd-mapfallback">지도 라이브러리를 불러오지 못했습니다. 아래 목록에서 경로를 배당할 수 있습니다.</div>';
    }
    return;
  }
  /* 지도에는 지금 보고 있는 회차(1회차 픽업 / 2회차 드랍)의 집만 그린다 — 같은 집이 두 번 찍히지 않게. */
  function pinLatLng(s) {
    var lat = pdNum(s.lat), lng = pdNum(s.lng);
    if (lat === null || lng === null) return null;
    return [lat, lng];
  }
  var visStops = (d.stops || []).filter(function (s) { return !s.회차 || s.회차 === PD.round; });
  /* 폴링(20초)마다 마커를 새로 만들면 팝업이 닫히고 깜빡인다 — 바뀐 게 없으면 그대로 둔다. */
  var sig = PD.round + '|' + visStops.map(function (s) {
    return [s.stop_id, s.상태, s.순번, s.호차, s.lat, s.lng, s.도착예상, s.특이사항].join(':');
  }).join('|') + '#' + (d.center ? d.center.lat : '');
  if (PD.mapSig === sig && PD.layer && PD.drawn) {
    try { PD.map.invalidateSize(); } catch (e) { }
    pdDrawRoutes(d);
    return;
  }
  PD.mapSig = sig;
  PD.drawn = true;
  var all = [];
  PD.layer.clearLayers();
  if (d.center && d.center.lat) {
    var cm = L.marker([d.center.lat, d.center.lng], {
      icon: L.divIcon({ className: 'pd-ic', html: pdPinHtml('🏠', 'pd-pin-center', '#1F1F1F'), iconSize: [34, 34], iconAnchor: [17, 17] })
    });
    cm.bindPopup('<b>펫코도니아 센터</b><br><span class="muted">' + esc(d.center.주소) + '</span>');
    PD.layer.addLayer(cm);
    all.push([d.center.lat, d.center.lng]);
  }
  visStops.forEach(function (s) {
    var ll = pinLatLng(s);
    if (!ll) return;
    var lat = ll[0], lng = ll[1];
    var color = PD_VEH_COLOR[s.호차] || '#9B9B9B';
    var label = s.순번 ? String(s.순번) : (s.구분 === '드랍' ? 'D' : 'P');
    var mk = L.marker([lat, lng], {
      icon: L.divIcon({ className: 'pd-ic', html: pdPinHtml(label, s.상태 === '완료' ? 'pd-pin-done' : '', color), iconSize: [30, 30], iconAnchor: [15, 15] })
    });
    mk.bindPopup(pdPopupHtml(s));
    PD.layer.addLayer(mk);
    all.push([lat, lng]);
  });
  pdDrawRoutes(d);
  /* 집 목록이 바뀐 첫 렌더에서만 화면을 맞춘다(운행자가 확대해 둔 화면을 되돌리지 않는다). */
  var fitKey = all.length + ':' + (all.length ? all[0].join(',') + ':' + all[all.length - 1].join(',') : '');
  if (PD.fitSig !== fitKey) {
    PD.fitSig = fitKey;
    try {
      if (all.length > 1) PD.map.fitBounds(all, { padding: [30, 30], maxZoom: 15 });
      else if (all.length === 1) PD.map.setView(all[0], 14);
    } catch (e) { }
  }
}

function pdPopupHtml(s) {
  var q = "'";
  return '<div class="pd-pop"><b>' + esc(s.개체) + '</b> <span class="muted">' + esc(s.회차) + ' ' + esc(s.구분) + '</span><br>' +
    '<span class="muted">' + esc(s.보호자 || '') + ' · ' + esc(s.연락처 || '') + '</span><br>' +
    esc(s.주소 || '주소 없음') + '<br>' +
    '예정 ' + esc(pdTime(s.예정시각) || '-') + ' · 예상 ' + esc(pdTime(s.도착예상) || '-') + ' ' + pdStatusChip(s) +
    '<div class="row" style="gap:4px;margin-top:6px">' +
      '<button class="btn sm primary" onclick="pdPickVehicle(' + q + s.stop_id + q + ',' + q + '1호차' + q + ')">1호차</button>' +
      '<button class="btn sm" onclick="pdPickVehicle(' + q + s.stop_id + q + ',' + q + '2호차' + q + ')">2호차</button>' +
      (s.상태 === '완료' ? '' : '<button class="btn sm" onclick="pdCompleteModal(' + q + s.stop_id + q + ')">완료 체크</button>') +
    '</div></div>';
}

/** 집 핀에서 차량을 고르면 그 회차·차량 경로 설정으로 바로 이어진다. */
function pdPickVehicle(stopId, vehicle) {
  var d = PD.data;
  var s = pdStopById(d, stopId);
  if (!s) return;
  PD.round = s.회차;
  pdRouteModal(s.회차, vehicle, s.dog_id);
}

function pdDrawRoutes(d) {
  if (!PD.map || !PD.routeLayer) return;
  (d.rounds || []).forEach(function (r) {
    (r.차량 || []).forEach(function (x) {
      var plan = x.plan;
      if (!plan || !x.스톱 || x.스톱.length < 1) return;
      var pts = [];
      if (d.center && d.center.lat) pts.push([d.center.lat, d.center.lng]);
      x.스톱.forEach(function (s) {
        var lat = pdNum(s.lat), lng = pdNum(s.lng);
        if (lat !== null && lng !== null) pts.push([lat, lng]);
      });
      if (pts.length < 2) return;
      var key = plan.plan_id + '|' + pts.map(function (p) { return p[0].toFixed(5) + ',' + p[1].toFixed(5); }).join(';');
      var color = PD_VEH_COLOR[x.호차] || '#4F4F4F';
      var draw = function (line) {
        try {
          PD.routeLayer.addLayer(L.polyline(line, { color: color, weight: 4, opacity: .78, dashArray: line._dash ? '6 6' : null }));
        } catch (e) { }
      };
      if (PD.routes[key]) { draw(PD.routes[key]); return; }
      draw(pts);
      pdOsrmRoute(pts).then(function (line) {
        if (line && line.length) { PD.routes[key] = line; }
      });
    });
  });
}

/* ------------------------------ OSRM / Nominatim ------------------------------ */

function pdFetchJson(url) {
  if (typeof fetch !== 'function') { PD.geoDbg = (PD.geoDbg || []).concat('no fetch'); return Promise.reject(new Error('no fetch')); }
  return fetch(url, { headers: { 'Accept': 'application/json' } }).then(function (r) {
    if (!r.ok) { PD.geoDbg = (PD.geoDbg || []).concat('HTTP ' + r.status + ' ' + url.slice(0, 60)); }
    return r.json();
  }).catch(function (e) {
    PD.geoDbg = (PD.geoDbg || []).concat('ERR ' + String(e) + ' ' + url.slice(0, 60));
    throw e;
  });
}

/** OSRM 거리/시간 행렬 — index 0 이 센터. 실패하면 null(서버 직선 추정으로 배당). */
function pdOsrmMatrix(center, stops) {
  var pts = [[center.lng, center.lat]];
  for (var i = 0; i < stops.length; i++) {
    var lat = pdNum(stops[i].lat), lng = pdNum(stops[i].lng);
    if (lat === null || lng === null) return Promise.resolve(null);
    pts.push([lng, lat]);
  }
  var url = PD_OSRM + '/table/v1/driving/' + pts.map(function (p) { return p[0] + ',' + p[1]; }).join(';') +
    '?annotations=duration,distance';
  return pdFetchJson(url).then(function (j) {
    if (!j || j.code !== 'Ok' || !j.durations || !j.distances) return null;
    var min = [], km = [];
    for (var r = 0; r < j.durations.length; r++) {
      var mr = [], kr = [];
      for (var c = 0; c < j.durations[r].length; c++) {
        mr.push(Math.round(Number(j.durations[r][c]) / 60));
        kr.push(Math.round(Number(j.distances[r][c]) / 100) / 10);
      }
      min.push(mr); km.push(kr);
    }
    return { min: min, km: km };
  }).catch(function () { return null; });
}

/** 실제 도로 폴리라인 — [[lat,lng], …] */
function pdOsrmRoute(ptsLatLng) {
  var q = ptsLatLng.map(function (p) { return p[1] + ',' + p[0]; }).join(';');
  return pdFetchJson(PD_OSRM + '/route/v1/driving/' + q + '?overview=full&geometries=geojson')
    .then(function (j) {
      if (!j || j.code !== 'Ok' || !j.routes || !j.routes[0]) return null;
      var co = (j.routes[0].geometry && j.routes[0].geometry.coordinates) || [];
      return co.map(function (c) { return [c[1], c[0]]; });
    }).catch(function () { return null; });
}

function pdGeoStore() {
  try { return JSON.parse(localStorage.getItem('pd_geo') || '{}') || {}; } catch (e) { return {}; }
}
function pdGeoRemember(addr, lat, lng) {
  try {
    var m = pdGeoStore(); m[addr] = { lat: lat, lng: lng, at: Date.now() };
    localStorage.setItem('pd_geo', JSON.stringify(m));
  } catch (e) { }
}

function pdNominatim(addr) {
  var variants = [addr];
  var noGil = addr.replace(/\s*\d+길\s*/g, ' ');
  if (noGil !== addr) variants.push(noGil);
  var noNum = addr.replace(/\s+\d+(-\d+)?\s*$/, '');
  if (noNum && noNum !== addr) variants.push(noNum);
  var i = 0;
  function one() {
    if (i >= variants.length) return Promise.resolve(null);
    var q = variants[i++];
    var url = PD_NOMINATIM + '?format=jsonv2&limit=1&accept-language=ko&q=' + encodeURIComponent(q);
    return pdFetchJson(url).then(function (arr) {
      if (arr && arr.length) {
        var lat = Number(arr[0].lat), lng = Number(arr[0].lon);
        if (!isNaN(lat) && !isNaN(lng)) return { lat: lat, lng: lng, 정확도: q === addr ? '주소' : '부분주소' };
      }
      return one();
    }).catch(function () { return one(); });
  }
  return one();
}

/** 좌표 없는 보호자 주소를 무료 지오코딩(Nominatim)으로 채워 서버에 저장한다. */
function pdGeoRun(d) {
  var miss = (d && d.geoMissing) || [];
  if (!miss.length || PD.geoBusy || typeof fetch !== 'function') { pdGeoNote(d); return; }
  var local = pdGeoStore(), send = [], todo = [], seen = {};
  miss.forEach(function (m) {
    var a = m.주소;
    if (!a || seen[a]) return;
    seen[a] = true;
    /* 실패한 주소도 2분 뒤에는 다시 시도한다(Nominatim 일시 오류 대비). */
    if (PD.geoDone[a] && (Date.now() - PD.geoDone[a]) < 120000) return;
    if (local[a]) send.push({ 주소: a, lat: local[a].lat, lng: local[a].lng, 출처: '캐시' });
    else todo.push(a);
  });
  var note = $('#pdGeoNote');
  if (send.length) {
    apiOnce('pickdrop_geo_save', { items: send }).then(function () { pdLoad(true); }).catch(function () { });
  }
  if (!todo.length) { pdGeoNote(d); return; }
  PD.geoBusy = true;
  if (note) note.textContent = '주소 ' + todo.length + '곳 위치 확인 중…';
  var batch = todo.slice(0, 3), got = [], idx = 0;
  function next() {
    if (idx >= batch.length) {
      PD.geoBusy = false;
      if (got.length) {
        apiOnce('pickdrop_geo_save', { items: got }).then(function () { pdLoad(true); }).catch(function () { });
      } else pdGeoNote(d);
      return;
    }
    var a = batch[idx++];
    PD.geoDone[a] = Date.now();
    pdNominatim(a).then(function (r) {
      if (r) { got.push({ 주소: a, lat: r.lat, lng: r.lng, 정확도: r.정확도, 출처: 'Nominatim' }); pdGeoRemember(a, r.lat, r.lng); }
      setTimeout(next, 1100);
    }).catch(function () { setTimeout(next, 1100); });
  }
  next();
}

function pdGeoNote(d) {
  var note = $('#pdGeoNote');
  if (!note) return;
  var miss = (d && d.geoMissing) || [];
  if (!miss.length) { note.textContent = ''; return; }
  note.innerHTML = '주소 미확인 ' + miss.length + '곳 · 목록의 [위치]로 지도에서 지정할 수 있습니다';
}

function pdPickAddress(addr) {
  PD.pickFor = addr;
  toast('지도를 클릭해 「' + addr + '」 위치를 지정해 주세요.');
}

function pdSaveCoord(addr, lat, lng, src) {
  PD.pickFor = '';
  pdGeoRemember(addr, lat, lng);
  apiOnce('pickdrop_geo_save', { items: [{ 주소: addr, lat: lat, lng: lng, 정확도: '수동', 출처: src || '지도' }] })
    .then(function () { toast('위치를 저장했습니다.'); PD.geoDone[addr] = 1; pdLoad(true); })
    .catch(function (e) { if (e) toast(e.message || '저장 실패'); });
}

/* ------------------------------ 경로 배당 ------------------------------ */

function pdRouteModal(roundKey, vehicle, focusDog) {
  var d = PD.data;
  if (!d) return;
  var round = pdRound(d, roundKey);
  if (!round) return;
  if (!(d.settings || {}).canAssign) { toast('경로 배당은 팀장 이상만 할 수 있습니다.'); return; }
  var stops = round.스톱 || [];
  if (!stops.length) { toast('이 회차에 배정할 대상이 없습니다.'); return; }
  PD.mode = PD.mode || '최단거리';
  var rows = '';
  stops.forEach(function (s) {
    var checked = (focusDog && s.dog_id === focusDog) || s.호차 === vehicle || !s.호차;
    rows += '<label class="pd-check"><input type="checkbox" data-pd-pick="' + esc(s.stop_id) + '"' + (checked ? ' checked' : '') + '>' +
      '<span class="pd-check-t"><b>' + esc(s.개체) + '</b> <span class="muted">' + esc(s.보호자 || '') + '</span><br>' +
      '<span class="muted">' + esc(s.주소 || '주소 없음') + (s.호차 ? ' · 현재 ' + esc(s.호차) : ' · 미배정') + '</span></span></label>';
  });
  var modes = PD_MODES.map(function (m) {
    return '<button class="btn sm' + (PD.mode === m ? ' primary' : '') + '" data-pd-mode="' + esc(m) + '">' + esc(m) + '</button>';
  }).join('');
  modal('<h3>' + esc(round.회차 + ' ' + round.이름) + ' · ' + esc(vehicle) + ' 경로 설정</h3>' +
    '<div class="muted">체크한 집만 배당합니다. 거리·시간은 무료 도로 경로(OSRM)로 계산하고, 응답이 없으면 직선 추정으로 배당합니다.</div>' +
    '<div class="row" style="margin:10px 0"><label class="f" style="max-width:150px"><span class="l">출발 시각</span>' +
      '<input type="time" id="pdDepart" value="' + esc(pdTime(round.출발) || '08:00') + '"></label>' +
      '<div><span class="l" style="display:block;font-size:12px;color:var(--idle);margin-bottom:5px">배당 기준</span><div class="row" id="pdModes">' + modes + '</div></div></div>' +
    '<div class="pd-picks">' + rows + '</div>' +
    '<div class="foot"><button class="btn" data-pd-close="1">닫기</button>' +
      '<button class="btn primary" id="pdGo">추천경로 배당</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
  $$('[data-pd-mode]').forEach(function (b) {
    b.onclick = function () { PD.mode = b.getAttribute('data-pd-mode'); pdRouteModalRetitle(roundKey, vehicle, focusDog); };
  });
  if ($('#pdGo')) $('#pdGo').onclick = function () { pdAssign(roundKey, vehicle); };
}

function pdRouteModalRetitle(roundKey, vehicle, focusDog) {
  var keep = {};
  $$('[data-pd-pick]').forEach(function (c) { keep[c.getAttribute('data-pd-pick')] = c.checked; });
  var dep = $('#pdDepart') ? $('#pdDepart').value : '';
  var focus = focusDog;
  if (!focus) {
    for (var k in keep) if (keep[k] && keep.hasOwnProperty(k)) { focus = ''; break; }
  }
  pdRouteModal(roundKey, vehicle, focus);
  if (dep && $('#pdDepart')) $('#pdDepart').value = dep;
  $$('[data-pd-pick]').forEach(function (c) {
    var id = c.getAttribute('data-pd-pick');
    if (keep.hasOwnProperty(id)) c.checked = keep[id];
  });
}

function pdAssign(roundKey, vehicle) {
  var d = PD.data;
  if (!d) return;
  var round = pdRound(d, roundKey);
  var ids = [];
  $$('[data-pd-pick]').forEach(function (c) { if (c.checked) ids.push(c.getAttribute('data-pd-pick')); });
  if (!ids.length) { toast('배당할 집을 하나 이상 체크해 주세요.'); return; }
  var depart = $('#pdDepart') ? $('#pdDepart').value : (pdTime(round.출발) || '');
  var picks = [];
  ids.forEach(function (id) { var s = pdStopById(d, id); if (s) picks.push(s); });
  var go = $('#pdGo');
  if (go) { go.disabled = true; go.textContent = '경로 계산 중…'; }
  var finish = function (mx, note) {
    api('pickdrop_assign', {
      date: d.date, 회차: roundKey, 호차: vehicle, mode: PD.mode, depart: depart,
      stop_ids: ids.join(','), matrix: mx || null
    }).then(function (r) {
      closeModal();
      PD.routes = {};
      toast(r.plan.회차 + ' ' + vehicle + ' · ' + r.plan.모드 + ' ' + (r.plan.스톱수) + '곳 · ' +
        (r.plan.총거리km) + 'km · 주행 ' + (r.plan.총시간분) + '분 배당 완료' + (note ? ' (' + note + ')' : ''));
      pdLoad(false, true);
    }).catch(function (e) {
      if (go) { go.disabled = false; go.textContent = '추천경로 배당'; }
      if (e) toast(e.message || '배당 실패');
    });
  };
  pdOsrmMatrix(d.center, picks).then(function (mx) {
    finish(mx, mx ? '' : '직선 추정');
  }).catch(function () { finish(null, '직선 추정'); });
}

/* ------------------------------ 완료 / 특이사항 ------------------------------ */

function pdCompleteModal(stopId) {
  var d = PD.data, s = pdStopById(d, stopId);
  if (!s) return;
  modal('<h3>' + esc(s.개체) + ' · ' + esc(s.회차) + ' ' + esc(s.구분) + ' 완료 체크</h3>' +
    '<div class="kv"><div class="k">보호자</div><div>' + esc(s.보호자 || '') + ' ' + esc(s.연락처 || '') + '</div>' +
    '<div class="k">주소</div><div>' + esc(s.주소 || '') + '</div>' +
    '<div class="k">예정 / 예상</div><div>' + esc(pdTime(s.예정시각) || '-') + ' / ' + esc(pdTime(s.도착예상) || '-') + '</div></div>' +
    '<label class="f"><span class="l">실제 완료 시각</span><input type="time" id="pdDoneTime" value="' + esc(nowHM()) + '"></label>' +
    '<label class="f"><span class="l">특이사항 (기재하면 팀장에게 즉시 알림)</span><textarea id="pdDoneNote" rows="3" placeholder="예: 집 앞 공사로 진입 지연, 보호자에게 안내함"></textarea></label>' +
    '<div class="muted">완료하면 다음 목적지 예상 도착시간을 다시 계산해 알려 드립니다.</div>' +
    '<div class="foot"><button class="btn" data-pd-close="1">닫기</button><button class="btn primary" id="pdDoneGo">완료 기록</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
  $('#pdDoneGo').onclick = function () {
    var t = $('#pdDoneTime').value || nowHM();
    var note = ($('#pdDoneNote').value || '').trim();
    var btn = $('#pdDoneGo');
    btn.disabled = true; btn.textContent = '기록 중…';
    api('pickdrop_complete', { stop_id: stopId, time: t, note: note }).then(function (r) {
      closeModal();
      pdResultToast(r);
      pdLoad(false, true);
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = '완료 기록';
      if (e) toast(e.message || '완료 기록 실패');
    });
  };
}

function pdResultToast(r) {
  if (!r) return;
  var msg = '완료 ' + (r.완료시각 ? String(r.완료시각).substring(11, 16) : '');
  if (r.지연분 > 0) msg += ' · ' + r.지연분 + '분 지연(' + r.지연율 + '%)';
  if (r.다음) msg += ' → 다음 ' + r.다음.개체 + ' 예상 ' + r.다음.도착예상;
  else if (r.남은 && r.남은.length) msg += ' → 남은 ' + r.남은.length + '곳';
  if (r.알림 && r.알림.sent) msg += ' · 팀장 알림 발송';
  else if (r.알림) msg += ' · 팀장 알림 큐 적재';
  toast(msg, 4200);
}

function pdNoteModal(stopId) {
  var d = PD.data, s = pdStopById(d, stopId);
  if (!s) return;
  modal('<h3>' + esc(s.개체) + ' 특이사항</h3>' +
    '<div class="muted">기재하면 팀장에게 즉시 알림이 갑니다.</div>' +
    '<label class="f"><span class="l">특이사항</span><textarea id="pdNoteText" rows="3">' + esc(s.특이사항 || '') + '</textarea></label>' +
    '<div class="foot"><button class="btn" data-pd-close="1">닫기</button><button class="btn primary" id="pdNoteGo">저장 · 알림</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
  $('#pdNoteGo').onclick = function () {
    var text = ($('#pdNoteText').value || '').trim();
    api('pickdrop_note', { stop_id: stopId, note: text }).then(function (r) {
      closeModal();
      toast(text ? '특이사항 저장 · 팀장 알림' + (r.알림 && r.알림.sent ? ' 발송' : ' 큐 적재') : '특이사항을 지웠습니다');
      pdLoad(false, true);
    }).catch(function (e) { if (e) toast(e.message || '저장 실패'); });
  };
}

function pdServiceLink(stopId) {
  var d = PD.data, s = pdStopById(d, stopId);
  if (!s) return;
  api('pickdrop_service', { date: d.date, 구분: s.구분, dog_id: s.dog_id, 호차: s.호차, session_id: s.session_id })
    .then(function (r) {
      toast(r.새로담김 ? '픽드랍 이용 항목을 장바구니에 담았습니다.' : '이미 이용 항목이 연결돼 있습니다.');
      pdLoad(false, true);
    }).catch(function (e) { if (e) toast(e.message || '연결 실패'); });
}

function pdReopen(stopId) {
  if (!confirm('완료 기록을 되돌릴까요?')) return;
  api('pickdrop_reopen', { stop_id: stopId }).then(function () {
    toast('완료를 되돌렸습니다.');
    pdLoad(false, true);
  }).catch(function (e) { if (e) toast(e.message || '되돌리기 실패'); });
}

function pdVehicleModal(stopId) {
  var d = PD.data, s = pdStopById(d, stopId);
  if (!s) return;
  modal('<h3>' + esc(s.개체) + ' · 호차 선택</h3>' +
    '<div class="muted">' + esc(s.회차) + ' ' + esc(s.구분) + ' · 보호자 ' + esc(s.보호자 || '') + '</div>' +
    '<div class="muted">' + esc(s.주소 || '주소 없음') + '</div>' +
    '<div class="row" style="margin-top:10px">' +
      '<button class="btn primary" id="pdV1">1호차 경로 설정</button>' +
      '<button class="btn" id="pdV2">2호차 경로 설정</button></div>' +
    '<div class="foot"><button class="btn" data-pd-close="1">닫기</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
  $('#pdV1').onclick = function () { closeModal(); pdRouteModal(s.회차, '1호차', s.dog_id); };
  $('#pdV2').onclick = function () { closeModal(); pdRouteModal(s.회차, '2호차', s.dog_id); };
}

/* ------------------------------ 팀장 알림 ------------------------------ */

function pdNoticeHtml(d) {
  var box = $('#pdNotices');
  if (!box) return;
  var list = d.notices || [];
  if (!list.length) { box.innerHTML = ''; return; }
  var html = '<div class="card pd-notice"><div class="card-t"><span class="dot"></span>픽드랍 특이사항 알림' +
    '<span class="spacer"></span><span class="muted">최근 ' + list.length + '건</span></div>';
  list.forEach(function (n) {
    html += '<div class="pd-notice-row"><span class="chip ' + (n.읽음 ? 'mini' : 'bad mini') + '">' + esc(String(n.시각).substring(11, 16)) + '</span>' +
      '<div class="pd-notice-t"><b>' + esc(n.제목) + '</b><div class="muted">' + esc(String(n.본문 || '').split('\n').join(' · ')) + '</div></div>' +
      (n.읽음 ? '' : '<button class="btn sm" data-pd-read="' + esc(n.알림_id) + '">확인</button>') + '</div>';
  });
  html += '</div>';
  box.innerHTML = html;
  $$('[data-pd-read]').forEach(function (b) {
    b.onclick = function () {
      api('notice_read', { notice_id: b.getAttribute('data-pd-read') }).then(function () { pdLoad(false); }).catch(function () { });
    };
  });
  var newest = list[0];
  if (newest && newest.알림_id && PD.lastNotice && PD.lastNotice !== newest.알림_id) {
    toast('팀장 알림: ' + newest.제목, 3600);
  }
  if (newest) PD.lastNotice = newest.알림_id;
}
