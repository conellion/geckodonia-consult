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
  /* v1.6.1 — Apps Script 동시 호출·일시 오류(네트워크/5xx)는 한 번 더 시도한다. */
  function v161Fetch(tries) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    }).then(function (r) {
      if (!r.ok && tries > 0) throw new Error('HTTP ' + r.status);
      return r.json();
    }).catch(function (e) {
      if (tries <= 0) throw e;
      return new Promise(function (res) { setTimeout(res, 900); }).then(function () { return v161Fetch(tries - 1); });
    });
  }
  return v161Fetch(2).then(function (j) {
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
      '<label class="f"><span class="l">쿠폰(선택)</span><select id="cpCoupon"><option value="">적용 안 함</option></select></label>' +
      '<div class="muted" id="cpCouponInfo">쿠폰을 고르면 할인이 반영됩니다.</div>' +
      '<label class="f"><span class="l">결제수단</span><select id="cpMethod">' + d.methods.map(function (m) {
        return '<option>' + esc(m) + '</option>';
      }).join('') + '</select></label>' +
      '<div id="cpTicketWrap" style="display:none"><label class="f"><span class="l">회차권 명</span><input type="text" id="cpTicket" placeholder="예: 재활 10회권"></label></div>' +
      '<label class="f"><span class="l">현금영수증(선택)</span><input type="text" id="cpReceipt" placeholder="휴대폰/사업자번호"></label>' +
      '<div class="foot"><button class="btn" id="cpX">닫기</button><button class="btn primary" id="cpPay">결제 완료</button></div>';
    modal(html);
    var cpDiscount = 0, cpId = '';
    api('coupon_list', { owner_id: ownerId, 사용가능: 1 }).then(function (cd) {
      var sel = $('#cpCoupon');
      if (!sel) return;
      var list = (cd && cd.items) || [];
      if (!list.length) { $('#cpCouponInfo').textContent = '이 보호자가 쓸 수 있는 쿠폰이 없습니다.'; return; }
      sel.innerHTML = '<option value="">적용 안 함</option>' + list.map(function (c) {
        return '<option value="' + esc(c.coupon_id) + '">' + esc(c.명칭) + ' · ' + esc(c.할인표시) + ' (' + esc(c.코드) + ')</option>';
      }).join('');
      sel.onchange = function () {
        cpId = this.value;
        if (!cpId) { cpDiscount = 0; $('#cpCouponInfo').textContent = '쿠폰을 고르면 할인이 반영됩니다.'; return; }
        guard(api('coupon_validate', { owner_id: ownerId, coupon_id: cpId })).then(function (r) {
          cpDiscount = r.할인;
          $('#cpCouponInfo').innerHTML = '쿠폰 할인 <b>-' + money(r.할인) + '원</b> → 결제 예정 <b>' + money(r.최종) + '원</b>';
        });
      };
    }).catch(function () { });
    $('#cpMethod').onchange = function () { $('#cpTicketWrap').style.display = this.value === '회차권' ? '' : 'none'; };
    $('#cpX').onclick = closeModal;
    $('#cpPay').onclick = function () {
      guard(api('cart_pay', { owner_id: ownerId, method: $('#cpMethod').value, ticket: $('#cpTicket') ? $('#cpTicket').value : '',
        receipt_no: $('#cpReceipt').value, coupon_id: cpId || '' })).then(function (r) {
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
    (typeof payItemsHtml === 'function' ? payItemsHtml(r.items) : '') +
    '<div class="pay-sum"><div>정가 ' + money(r.정가합계) + '원</div><div>할인 ' + money(r.할인액) + '원</div>' +
    (r.쿠폰 ? '<div class="muted">쿠폰 ' + esc(r.쿠폰.명칭) + ' (-' + money(r.쿠폰.할인) + '원)</div>' : '') +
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
  /* '10:14' · '2026-12-09 10:14:00' · '10:14 · 2026-12-09' · '1899-12-30T08:40:00.000Z' 모두 처리 */
  var hm = s.match(/(\d{1,2}):(\d{2})/);
  if (hm) return pad2(+hm[1]) + ':' + hm[2];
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
    '<div id="pdNotices"></div>' +
    '<div class="pd-wrap">' +
      '<div class="card pd-mapcard"><div id="pdMap" class="pd-map"><div class="pd-mapfallback">지도를 불러오는 중…</div></div>' +
        '<div class="pd-legend"><span class="pd-dot" style="background:#C80808"></span>1호차' +
        '<span class="pd-dot" style="background:#1F4FBF"></span>2호차' +
        '<span class="pd-dot" style="background:#9B9B9B"></span>미배정' +
        '<span class="spacer"></span><span class="muted" id="pdGeoNote"></span></div></div>' +
      '<div class="pd-side" id="pdSide"><div class="empty">불러오는 중…</div></div>' +
    '</div>';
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
    return '<span class="chip ok mini">완료' + (s.완료시각 ? ' ' + esc(pdTime(s.완료시각)) : '') + '</span>';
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
      if (plan.계산시각) html += ' · ' + esc(pdTime(plan.계산시각));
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
  if (typeof fetch !== 'function') return Promise.reject(new Error('no fetch'));
  return fetch(url, { headers: { 'Accept': 'application/json' } }).then(function (r) {

    return r.json();
  }).catch(function (e) {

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
  var msg = '완료 ' + (r.완료시각 ? pdTime(r.완료시각) : '');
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
    html += '<div class="pd-notice-row"><span class="chip ' + (n.읽음 ? 'mini' : 'bad mini') + '">' + esc(pdTime(n.시각)) + '</span>' +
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





























































































/* ===== v1.6.1 BEGIN ===== */
/* ============================================================
 * v1.6.1 프론트 (A) — 정식 브랜딩 · iOS PWA · 기능 설명서 · 알림센터 · 채팅
 * ============================================================ */

var V161 = {
  brand: { staff: '펫코워크', staffEn: 'PETKO WORK', guardian: '펫코노트', guardianEn: 'PETKO NOTE', exec: '펫코포탈', execEn: 'PETKO PORTAL' },
  bellTimer: null,
  chatTimer: null,
  lastNotif: 0
};

function v161AppKind(hash) {
  hash = hash || location.hash || '';
  if (hash.indexOf('#/guardian') === 0 || hash.indexOf('#/consent') === 0 || hash.indexOf('#/pay') === 0 || hash.indexOf('#/quote') === 0) return 'guardian';
  if (hash.indexOf('#/exec') === 0 || hash.indexOf('#/ceo') === 0) return 'exec';
  return 'staff';
}

function v161ApplyBrand() {
  var kind = v161AppKind();
  var vw = document.querySelector('#view');
  if (vw && kind !== 'guardian') vw.hidden = false;
  var b = V161.brand[kind];
  var title = b + ' (' + b2en(kind) + ')';
  try { document.title = title; } catch (e) { }
  var kr = document.querySelector('.brand-kr'), en = document.querySelector('.brand-en');
  if (kr) kr.textContent = kind === 'guardian' ? '보호자 알림장' : (kind === 'exec' ? '경영 포탈' : '크루 업무');
  if (en) en.textContent = b2en(kind);
  try {
    var m = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (m) m.setAttribute('content', b);
  } catch (e2) { }
  try { document.body.setAttribute('data-app', kind); } catch (e3) { }
}
function b2en(kind) { return kind === 'guardian' ? 'PETKO NOTE' : (kind === 'exec' ? 'PETKO PORTAL' : 'PETKO WORK'); }

/** PWA — manifest·아이콘·전체화면 메타를 보장한다(index.html 에도 있지만 구버전 캐시 대비). */
function v161EnsurePwa() {
  try {
    if (!document.querySelector('link[rel="manifest"]')) {
      var l = document.createElement('link');
      l.rel = 'manifest'; l.href = 'manifest.json';
      document.head.appendChild(l);
    }
    if (!document.querySelector('link[rel="apple-touch-icon"]')) {
      var a = document.createElement('link');
      a.rel = 'apple-touch-icon'; a.href = 'icons/apple-touch-icon.png';
      document.head.appendChild(a);
    }
    var metas = [
      ['apple-mobile-web-app-capable', 'yes'],
      ['mobile-web-app-capable', 'yes'],
      ['apple-mobile-web-app-status-bar-style', 'black-translucent']
    ];
    for (var i = 0; i < metas.length; i++) {
      if (document.querySelector('meta[name="' + metas[i][0] + '"]')) continue;
      var m = document.createElement('meta');
      m.setAttribute('name', metas[i][0]); m.setAttribute('content', metas[i][1]);
      document.head.appendChild(m);
    }
  } catch (e) { }
}

/* ------------------------------ 알림센터 ------------------------------ */

var V161_NOTIF_LABEL = { 픽드랍특이사항: '픽드랍', 근태반경외: '근태', 영상검수: '영상', 영상반려: '반려', 연차결재: '연차', 채팅: '채팅' };

function v161BellInit() {
  var right = document.querySelector('.hdr-right');
  if (!right || document.querySelector('#btnBell')) return;
  right.insertAdjacentHTML('afterbegin',
    '<button class="hdr-bell" id="btnBell" aria-label="알림"><span class="bell-i">🔔</span>' +
    '<span class="bell-badge" id="bellBadge" hidden>0</span></button>');
  var b = document.querySelector('#btnBell');
  if (b) b.onclick = v161NotifOpen;
  v161BellRefresh();
  if (V161.bellTimer) clearInterval(V161.bellTimer);
  V161.bellTimer = setInterval(function () {
    if (!state.token) return;
    v161BellRefresh();
  }, 60000);
}

function v161BellRefresh() {
  if (!state.token) return;
  api('notif_center', { limit: 1 }).then(function (d) {
    if (!d) return;
    var badge = document.querySelector('#bellBadge');
    if (!badge) return;
    var n = d.안읽음 || 0;
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.hidden = n === 0;
    if (d.안읽음 > V161.lastNotif && V161.lastNotif !== 0) toast('새 알림 ' + d.안읽음 + '건', 2600);
    V161.lastNotif = d.안읽음;
  }).catch(function () { });
}

function v161NotifOpen() {
  api('notif_center', { limit: 40 }).then(function (d) {
    var items = (d && d.items) || [];
    var html = '<h3>알림센터 <span class="muted">' + (d.안읽음 || 0) + '건 안읽음</span></h3>' +
      '<div class="row" style="gap:6px;margin-bottom:8px">' +
      '<button class="btn sm" data-nf-filter="all">전체</button>' +
      '<button class="btn sm" data-nf-filter="채팅">채팅</button>' +
      '<button class="btn sm" data-nf-filter="영상검수">영상</button>' +
      '<button class="btn sm" data-nf-filter="연차결재">연차</button>' +
      '<span class="spacer"></span><button class="btn sm ghost" id="nfAll">모두 읽음</button></div>';
    if (!items.length) html += '<div class="empty">새 알림이 없습니다.</div>';
    else {
      html += '<div class="nf-list">';
      items.forEach(function (it) {
        html += '<div class="nf-item' + (it.읽음 ? '' : ' unread') + '" data-nf-key="' + esc(it.key) + '" data-nf-link="' + esc(it.링크 || '') + '" data-nf-type="' + esc(it.유형) + '">' +
          '<div class="nf-head"><span class="chip mini">' + esc(V161_NOTIF_LABEL[it.유형] || it.유형) + '</span>' +
          '<b>' + esc(it.제목) + '</b><span class="spacer"></span><span class="muted">' + esc(String(it.시각 || '').substring(5, 16)) + '</span></div>' +
          '<div class="muted">' + esc(it.본문 || '') + '</div></div>';
      });
      html += '</div>';
    }
    html += '<div class="foot"><button class="btn" id="nfX">닫기</button></div>';
    modal(html);
    var closer = document.querySelector('#nfX'); if (closer) closer.onclick = closeModal;
    var all = document.querySelector('#nfAll');
    if (all) all.onclick = function () {
      guard(api('notif_read', { all: 1 })).then(function () { closeModal(); v161BellRefresh(); toast('모두 읽음 처리했습니다'); });
    };
    var filter = 'all';
    function applyFilter() {
      var nodes = document.querySelectorAll('.nf-item');
      for (var i = 0; i < nodes.length; i++) {
        var t = nodes[i].getAttribute('data-nf-type');
        nodes[i].style.display = (filter === 'all' || t === filter) ? '' : 'none';
      }
    }
    var fbtns = document.querySelectorAll('[data-nf-filter]');
    for (var f = 0; f < fbtns.length; f++) {
      fbtns[f].onclick = function () { filter = this.getAttribute('data-nf-filter'); applyFilter(); };
    }
    var rows = document.querySelectorAll('.nf-item');
    for (var r = 0; r < rows.length; r++) {
      rows[r].onclick = function () {
        var key = this.getAttribute('data-nf-key'), link = this.getAttribute('data-nf-link');
        guard(api('notif_read', { key: key })).then(function () { }).catch(function () { });
        closeModal();
        if (link) location.hash = link;
        if (link.indexOf('#/chat') === 0) v161ChatStart();
        v161BellRefresh();
      };
    }
  }).catch(function (e) { toast(e.message || '알림을 불러오지 못했습니다'); });
}

/* ------------------------------ 채팅 ------------------------------ */

var CHAT = { rooms: [], room: '', messages: [], data: null, timer: null, lastTs: '' };

function v161ChatStart() {
  v161ChatStop();
  if ((location.hash || '').indexOf('#/chat') !== 0 || !state.token) return;
  CHAT.timer = setInterval(function () {
    if ((location.hash || '').indexOf('#/chat') !== 0) { v161ChatStop(); return; }
    if (CHAT.room) v161ChatPoll();
    else v161ChatRoomsLoad(true);
  }, (CHAT.data && CHAT.data.폴링초 ? CHAT.data.폴링초 : 8) * 1000);
}
function v161ChatStop() { if (CHAT.timer) { clearInterval(CHAT.timer); CHAT.timer = null; } }

function viewChat() {
  var q = (location.hash.split('?')[1] || '');
  if (q.indexOf('room=') >= 0) CHAT.room = q.replace(/.*room=([^&]+).*/, '$1');
  var v = $('#view');
  v.innerHTML = pageHead('채팅', '사내 전체 · 팀방 · 직원 DM · 보호자 상담방',
    '<button class="btn sm primary" id="chatNew">+ 새 대화</button>' +
    '<a class="btn sm" href="#/manual#manual-chat">사용법</a>') +
    '<div class="chat-wrap"><div class="chat-rooms" id="chatRooms"></div>' +
    '<div class="chat-thread" id="chatThread"><div class="empty">왼쪽에서 대화방을 선택하세요.</div></div></div>';
  var nw = $('#chatNew');
  if (nw) nw.onclick = v161ChatNewModal;
  v161ChatRoomsLoad(false);
  if (CHAT.room) v161ChatOpenRoom(CHAT.room);
  v161ChatStart();
}

function v161ChatRoomsLoad(quiet) {
  api('chat_rooms', {}).then(function (d) {
    if (!d) return;
    CHAT.rooms = d.rooms || []; CHAT.data = d;
    var box = document.querySelector('#chatRooms');
    if (!box) return;
    var html = '';
    (d.rooms || []).forEach(function (r) {
      html += '<div class="chat-room' + (r.room_id === CHAT.room ? ' on' : '') + '" data-room="' + esc(r.room_id) + '">' +
        '<div class="cr-av">' + esc(r.유형 === '보호자상담방' ? '🐾' : r.유형 === '사내전체' ? '📢' : r.유형 === '팀방' ? '👥' : '💬') + '</div>' +
        '<div class="cr-main"><div class="cr-top"><b>' + esc(r.이름) + '</b>' + (r.안읽음 ? '<span class="cr-badge">' + r.안읽음 + '</span>' : '') + '</div>' +
        '<div class="cr-last">' + esc(r.최근메시지 || '대화를 시작해 보세요') + '</div></div></div>';
    });
    if (!html) html = '<div class="empty">대화방이 없습니다.</div>';
    box.innerHTML = html;
    var nodes = document.querySelectorAll('[data-room]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].onclick = function () { CHAT.room = this.getAttribute('data-room'); v161ChatOpenRoom(CHAT.room); v161ChatRoomsLoad(true); };
    }
  }).catch(function () { });
}

function v161ChatOpenRoom(roomId) {
  CHAT.room = roomId; CHAT.lastTs = '';
  api('chat_messages', { room_id: roomId, mark: 1 }).then(function (d) {
    if (!d) return;
    CHAT.messages = d.messages || [];
    CHAT.lastTs = CHAT.messages.length ? CHAT.messages[CHAT.messages.length - 1].시각 : '';
    v161ChatRender(d);
    v161BellRefresh();
  }).catch(function (e) { toast(e.message || '대화를 불러오지 못했습니다'); });
}

function v161ChatPoll() {
  if (!CHAT.room) return;
  api('chat_messages', { room_id: CHAT.room, after: CHAT.lastTs, mark: 1 }).then(function (d) {
    if (!d || !d.messages || !d.messages.length) return;
    for (var i = 0; i < d.messages.length; i++) CHAT.messages.push(d.messages[i]);
    CHAT.lastTs = d.messages[d.messages.length - 1].시각;
    var box = document.querySelector('#chatMsgs');
    if (!box) { v161ChatRender(d); return; }
    var near = v161ChatNearBottom();
    for (var j = 0; j < d.messages.length; j++) box.insertAdjacentHTML('beforeend', v161MsgHtml(d.messages[j]));
    if (near) v161ChatScrollEnd();
  }).catch(function () { });
}

function v161ChatNearBottom() {
  try { return (window.innerHeight + window.scrollY) >= document.body.scrollHeight - 160; } catch (e) { return true; }
}
function v161ChatScrollEnd() {
  try { window.scrollTo(0, document.body.scrollHeight); } catch (e) { }
}

function v161MsgHtml(m) {
  var mine = m.내가보냄 ? ' mine' : '';
  var who = m.보낸이유형 === 'guardian' ? '👤 ' : '';
  var html = '<div class="chat-msg' + mine + '">' +
    '<div class="cm-who">' + esc(who + (m.보낸이 || '')) + '<span class="muted"> ' + esc(String(m.시각 || '').substring(5, 16)) + '</span></div>';
  if (m.카드) html += v161CardHtml(m.카드);
  if (m.본문) html += '<div class="cm-bubble">' + esc(m.본문) + '</div>';
  html += '</div>';
  return html;
}

function v161CardHtml(c) {
  if (!c) return '';
  var img = c.image ? '<img src="' + esc(c.image) + '" alt="" class="cmc-img">' : '';
  var price = c.price ? '<b>' + money(c.price) + '원</b>' : '';
  var btn = c.url ? '<a class="btn sm primary" href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.button || '열기') + '</a>' : '';
  return '<div class="chat-card">' + img +
    '<div class="cmc-body"><div class="muted">' + esc(c.kind || '카드') + '</div><b>' + esc(c.title || '') + '</b>' +
    (c.body ? '<div class="muted">' + esc(c.body) + '</div>' : '') +
    '<div class="row" style="margin-top:6px">' + price + '<span class="spacer"></span>' + btn + '</div></div></div>';
}

function v161ChatRender(d) {
  var box = document.querySelector('#chatThread');
  if (!box) return;
  var room = null;
  for (var i = 0; i < CHAT.rooms.length; i++) if (CHAT.rooms[i].room_id === CHAT.room) room = CHAT.rooms[i];
  var html = '<div class="ct-head"><b>' + esc((room && room.이름) || d.이름 || '대화') + '</b>' +
    '<span class="muted">' + esc((room && room.유형) || '') + '</span><span class="spacer"></span>' +
    '<button class="btn sm" id="chatCard">🛍 카드 보내기</button></div>' +
    '<div class="chat-msgs" id="chatMsgs">';
  for (var m = 0; m < CHAT.messages.length; m++) html += v161MsgHtml(CHAT.messages[m]);
  if (!CHAT.messages.length) html += '<div class="empty">첫 메시지를 보내 보세요.</div>';
  html += '</div><div class="chat-in"><textarea id="chatBody" rows="2" placeholder="메시지를 입력하세요 (Enter 전송)"></textarea>' +
    '<button class="btn primary" id="chatSend">전송</button></div>';
  box.innerHTML = html;
  var send = document.querySelector('#chatSend');
  if (send) send.onclick = v161ChatSend;
  var ta = document.querySelector('#chatBody');
  if (ta) ta.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); v161ChatSend(); } };
  var card = document.querySelector('#chatCard');
  if (card) card.onclick = v161ChatCardModal;
  v161ChatScrollEnd();
}

function v161ChatSend() {
  var ta = document.querySelector('#chatBody');
  if (!ta) return;
  var body = ta.value.trim();
  if (!body) return;
  ta.value = '';
  guard(api('chat_send', { room_id: CHAT.room, 본문: body })).then(function () {
    v161ChatPoll();
    v161ChatRoomsLoad(true);
  });
}

function v161ChatNewModal() {
  guard(api('dogs', {})).then(function (d) {
    var dogs = (d && (d.dogs || d.items)) || [];
    var html = '<h3>새 대화</h3><div class="muted">보호자 상담방은 보호자를 고르면 열립니다.</div>' +
      '<label class="f"><span class="l">보호자 아이</span><select id="cnDog">' +
      dogs.map(function (x) { return '<option value="' + esc(x.dog_id || x.id) + '">' + esc(x.이름 || x.dog_id) + '</option>'; }).join('') +
      '</select></label><div class="foot"><button class="btn" id="cnX">닫기</button><button class="btn primary" id="cnGo">상담방 열기</button></div>';
    modal(html);
    var x = document.querySelector('#cnX'); if (x) x.onclick = closeModal;
    var go = document.querySelector('#cnGo');
    if (go) go.onclick = function () {
      guard(api('chat_open', { kind: 'GUARDIAN', dog_id: document.querySelector('#cnDog').value })).then(function (r) {
        closeModal(); CHAT.room = r.room_id; viewChat();
      });
    };
  });
}

function v161ChatCardModal() {
  api('pb_list', {}).then(function (d) {
    var items = (d && d.items) || [];
    var html = '<h3>카드 보내기</h3><div class="muted">추천 상품·동의서·리포트·결제 링크를 카드로 보냅니다.</div>' +
      '<label class="f"><span class="l">상품</span><select id="ccSku"><option value="">(상품 선택)</option>' +
      items.map(function (x) { return '<option value="' + esc(x.sku) + '">' + esc(x.품목명) + ' · ' + money(x.판매가) + '원</option>'; }).join('') +
      '</select></label>' +
      '<label class="f"><span class="l">제목</span><input id="ccTitle" type="text" placeholder="예: 겨울 보습 추천"></label>' +
      '<label class="f"><span class="l">링크(선택)</span><input id="ccUrl" type="text" placeholder="https://... 또는 #/cart"></label>' +
      '<div class="foot"><button class="btn" id="ccX">닫기</button><button class="btn primary" id="ccGo">보내기</button></div>';
    modal(html);
    var x = document.querySelector('#ccX'); if (x) x.onclick = closeModal;
    var go = document.querySelector('#ccGo');
    if (go) go.onclick = function () {
      var sku = document.querySelector('#ccSku').value;
      var pick = null;
      for (var i = 0; i < items.length; i++) if (items[i].sku === sku) pick = items[i];
      var card = {
        kind: pick ? pick.구분 : '안내',
        title: document.querySelector('#ccTitle').value || (pick ? pick.품목명 : '안내'),
        body: pick ? (pick.추천문구 || pick.협업브랜드 || '') : '',
        price: pick ? pick.판매가 : 0,
        image: pick ? pick.이미지URL : '',
        url: document.querySelector('#ccUrl').value || (pick && pick.외부링크) || '',
        button: pick && pick.외부링크 ? '콜라보 보기' : '열기'
      };
      guard(api('chat_send', { room_id: CHAT.room, 본문: '', 카드: card })).then(function () {
        closeModal(); v161ChatPoll();
      });
    };
  });
}

/* ------------------------------ 기능 설명서(#/manual) ------------------------------ */

var V161_MANUAL = [
  { id: 'manual-exec', title: '경영총괄 · 펫코포탈', icon: '📊', link: '#/exec',
    desc: '오늘 매출·등원·픽드랍·미결제·특이사항·영상 검수·연차를 한 화면에서 보는 경영 요약입니다.',
    why: '현장은 화면을 여러 번 오갈 시간이 없습니다. 의사결정에 필요한 숫자만 먼저 보여 주고, 누르면 해당 화면으로 바로 들어가게 설계했습니다.',
    use: ['상단 KPI에서 오늘 등원·매출·미결제·픽드랍 진행을 확인합니다.', '특이사항·검수 대기 카드에서 바로 처리 화면으로 이동합니다.', '브리핑 문장은 07:30 자동 생성분과 같은 기준입니다.'] },
  { id: 'manual-board', title: '타임라인 · 집중훈련/교대휴게', icon: '◧', link: '#/board',
    desc: '아이별 하루 흐름과 선생님 근무를 시간축으로 보여 주고, 집중훈련과 교대 휴게·영상검토/발송 슬롯을 구분해 배정합니다.',
    why: '촬영은 집중훈련 때 몰아서 하고, 편집·승인 요청은 휴게·검토 시간에 하도록 분리하면 촬영 품질과 발송 속도가 함께 올라갑니다.',
    use: ['타임라인에서 아이를 누르면 그 날 블록이 보입니다.', '집중훈련 블록은 촬영만 누적되고, 검토발송 블록에서 편집·코멘트·승인 요청을 합니다.', '겹치는 시간은 저장 시 경고합니다.'] },
  { id: 'manual-capture', title: '인앱 촬영 · 임시보관 · 편집', icon: '📹', link: '#/capture',
    desc: '앱 안에서 아이를 고르고 원터치로 촬영하면 자동 음소거·크롭·밝기 보정 후 기기(IndexedDB)에 임시 보관됩니다. 휴게 시간에 구간 자르기·음소거·크롭·밝기를 다시 만지고 선생님 말풍선을 붙여 승인 요청합니다.',
    why: '촬영과 편집을 한 자리에서 끝내면 파일을 옮기다 잃어버리는 일이 없고, 상사 승인 전 초안은 서버에 올리지 않아 개인정보 노출 위험이 줄어듭니다.',
    use: ['#/capture에서 개체·슬롯을 고르고 [촬영 시작]을 누릅니다.', '초안은 임시보관함에 남고, 앱을 닫아도 기기에 유지됩니다.', '[편집]에서 구간·음소거·크롭·밝기를 조정하고 한마디를 적은 뒤 [승인 요청]을 누릅니다.'] },
  { id: 'manual-media', title: '4슬롯 · 포토제닉', icon: '▤', link: '#/media/board',
    desc: '영상 1·2, 훈련, 식사 등 4슬롯 촬영 상황과 승인 상태를 한눈에 봅니다. ⭐ 포토제닉은 SNS 동의가 확인된 아이만 지정할 수 있습니다.',
    why: '슬롯을 비워 두면 보호자 알림장이 빕니다. 촬영·승인·발송 상태를 같은 판에서 보여 주어 누가 무엇을 해야 하는지 즉시 보이게 했습니다.',
    use: ['슬롯 셀을 눌러 촬영·승인·발송 상태를 확인합니다.', '팀장은 영상 승인함에서 반려 사유를 남길 수 있습니다.', '포토제닉 지정은 동의 미확인 아이에게는 막힙니다.'] },
  { id: 'manual-pickdrop', title: '픽드랍 라이브맵 · 자체 내비', icon: '🚐', link: '#/pickdrop',
    desc: '1·2호차 위치를 실시간으로 보고, 실제 도로 경로를 따라가는 앱 내 내비게이션과 카카오내비·티맵 길안내를 함께 씁니다. 센터 1.5km 이내는 1호차, 초과는 우주펫 위탁으로 자동 분류합니다.',
    why: '기사가 다른 앱을 오가면 도착이 늦어집니다. 앱 안에서 다음 목적지·남은 거리·회전 안내를 주고, 익숙한 내비는 한 번에 넘길 수 있게 했습니다.',
    use: ['운행자가 [운행 시작]을 누르면 위치 전송이 시작됩니다(퇴근·운행 종료 시 자동 중단).', '지도에서 🚗 1호차·2호차를 누르면 담당자와 다음 목적지가 보입니다.', '[카카오내비]·[티맵] 버튼으로 목적지를 그대로 넘깁니다.'] },
  { id: 'manual-att', title: 'GPS 30m 출퇴근 위젯', icon: '📍', link: '#/attendance',
    desc: '센터(서울 강남구 언주로 627) 반경 30m 안에서 출근·퇴근을 원터치로 기록합니다. 로그인 상태면 어느 화면에서든 위젯 바가 떠 있습니다.',
    why: '태블릿을 들고 다니지 않아도 되게, 그리고 대리 출퇴근을 막기 위해 위치를 함께 남깁니다. 반경 밖은 사유를 남기고 팀장에게 알립니다.',
    use: ['상단 위젯 바에서 [출근 체크]를 누릅니다.', '반경 밖이면 사유(외근·픽업 등)를 입력합니다.', '#/attendance에서 오늘 기록과 거리(m)·정상/지각/반경외를 확인합니다.'] },
  { id: 'manual-salon', title: '펫살롱', icon: '✂️', link: '#/salon',
    desc: '미용 예약·요금·동의서·Before/After 기록을 관리합니다.',
    why: '전화 예약을 종이에 적으면 중복·누락이 생깁니다. 예약과 동의서를 같은 흐름에 묶어 고객에게 링크로 보낼 수 있게 했습니다.',
    use: ['날짜별 예약을 확인하고 빈 시간에 예약을 넣습니다.', '동의서 링크를 보내고 서명 여부를 확인합니다.', 'Before/After 사진과 컨디션을 기록하면 보호자 알림장에 표시됩니다.'] },
  { id: 'manual-body', title: '멍바디 건강체크', icon: '🐾', link: '#/bodycheck',
    desc: '체중·체온·심박·호흡·CRT를 기록하고 판정과 메모를 남깁니다.',
    why: '작은 변화가 큰 신호입니다. 매일 같은 항목을 같은 순서로 남겨 비교할 수 있게 하고, 특이사항은 보호자 알림과 PB 추천에 함께 씁니다.',
    use: ['오늘 대상 아이 목록에서 체크합니다.', '판정·메모를 남기면 추천 상품 매칭에 반영됩니다.', '이상 시 이슈 체크로 팀장에게 알립니다.'] },
  { id: 'manual-cart', title: '장바구니 · 재고 · PB/콜라보 추천', icon: '🛍', link: '#/cart',
    desc: '서비스·용품을 담아 통합 결제하고, 견종·나이·멍바디 이슈·오늘 날씨에 맞는 PB·온라인 콜라보 상품을 추천합니다.',
    why: '보호자는 “우리 아이에게 맞는 것”을 원합니다. 상품 등록 시 추천 조건을 걸어 두면 앱이 오늘 날씨까지 반영해 자동으로 골라 줍니다.',
    use: ['#/master 상품 마스터에서 구분·협업 브랜드·추천 조건을 입력합니다.', '펫코노트·펫코워크에서 추천 카드를 눌러 장바구니에 담습니다.', '콜라보 상품은 외부 결제 링크로 바로 이동합니다.'] },
  { id: 'manual-voucher', title: '바우처(회차권) · 인앱 쿠폰', icon: '🎟', link: '#/voucher',
    desc: '개체별 서비스 횟수(총·사용·잔여·만료)를 관리하고, 쿠폰을 발행해 펫코노트 쿠폰함과 통합결제에 바로 연결합니다.',
    why: '회차권은 종이·메모로 관리하면 분실과 분쟁이 생깁니다. 잔여가 2회 이하면 미리 알리고, 결제 때 쿠폰을 한 번에 적용해 혜택이 새지 않게 했습니다.',
    use: ['#/voucher에서 아이·서비스를 골라 바우처를 발행하거나 [바우처 차감]을 누릅니다.', '잔여 2회 이하 배지가 뜨면 [재결제 담기]로 장바구니에 회차권을 담습니다.', '#/coupon에서 쿠폰을 발행하면 대상 보호자의 펫코노트 쿠폰함에 즉시 뜹니다. 통합결제 화면에서 쿠폰을 골라 적용합니다.'] },
  { id: 'manual-kakao', title: '카톡 대화내역 가져오기', icon: '💬', link: '#/owners',
    desc: '카카오톡 [대화 내보내기] .txt를 올리면 대화상대를 보호자와 자동 매칭하고, 날짜·발신자·메시지·사진/파일/링크 이력을 소통 기록으로 저장합니다.',
    why: '상담이 카톡에만 남으면 담당자가 바뀔 때 맥락이 끊깁니다. 보호자·개체에 붙여 크루 누구나 이어서 응대하게 했습니다.',
    use: ['#/owners/{id} 또는 #/dogs/{id}에서 [💬 카톡 대화내역(.txt) 가져오기]를 누릅니다.', '.txt 파일을 올리거나 내용을 붙여넣고 [미리보기]로 건수·대화상대·발송 정보를 확인합니다.', '자동 매칭이 안 되면 보호자를 직접 고른 뒤 [저장]합니다. 같은 메시지는 중복 저장되지 않습니다.'] },
  { id: 'manual-chat', title: '알림 · 사내/보호자 채팅', icon: '💬', link: '#/chat',
    desc: '상단 🔔 알림센터에서 픽드랍 특이사항·영상 검수/반려·연차·반경외 출퇴근·새 채팅을 모아 보고, #/chat에서 사내방과 보호자 상담방을 함께 응대합니다.',
    why: '알림이 메일·메신저로 흩어지면 놓칩니다. 앱 안에 모으고, 보호자에게는 추천 상품·동의서·리포트·결제 링크를 카드로 보낼 수 있게 했습니다.',
    use: ['🔔을 누르면 유형별로 필터해 확인하고 바로 이동합니다.', '채팅방에서 [카드 보내기]로 상품·링크 카드를 전송합니다.', '보호자는 펫코노트에서 실시간으로 답장합니다.'] },
  { id: 'manual-hr', title: '인사 · 연차 · 평가 · 퇴직금', icon: '👥', link: '#/org',
    desc: '조직도, 연차 신청·대체자 수락, 인사평가, 퇴직원과 퇴직금 정산을 관리합니다.',
    why: '규정과 실제 근무표가 어긋나면 분쟁이 생깁니다. 최신 규정집을 기준으로 계산하고, 모든 변경을 수정로그에 남깁니다.',
    use: ['연차는 신청 → 대체자 수락 → 팀장 확인 순서로 진행됩니다.', '평가는 회차를 열고 자기/상호/회사 평가를 입력합니다.', '퇴직원 제출 시 중간정산 여부를 확인합니다.'] },
  { id: 'manual-master', title: '마스터 · 시트/엑셀 연동', icon: '🗂', link: '#/master',
    desc: '직원·개체·보호자·상품·가격·설정을 앱과 구글 시트 양쪽에서 고칩니다. [시트 즉시 동기화]와 UTF-8 BOM CSV 내려받기/올리기를 지원합니다.',
    why: '현장은 시트로, 경영은 앱으로 입력합니다. 앞자리 0(비밀번호·전화번호)과 날짜가 엑셀에서 깨지지 않도록 텍스트로 고정해 왕복시킵니다.',
    use: ['[시트 즉시 동기화]를 누르면 앱 캐시가 즉시 비워집니다.', '[CSV 내려받기]로 엑셀 양식을 받아 채웁니다.', '[CSV 올리기]로 한 번에 최대 500행을 반영합니다.'] },
  { id: 'manual-note', title: '펫코노트 · iOS PWA', icon: '📱', link: '#/guardian',
    desc: '보호자는 토큰 링크로 펫코노트를 열어 타임라인·멍바디·미용·결제·채팅을 봅니다. 홈 화면에 추가하면 전체화면 앱처럼 동작합니다.',
    why: '앱 설치를 요구하면 보호자가 떠납니다. 링크 하나로 열리고, 아이폰에서는 홈 화면 추가만으로 앱과 같은 경험을 주게 했습니다.',
    use: ['보호자에게 #/guardian/{토큰} 링크를 보냅니다.', '아이폰 사파리 [공유] → [홈 화면에 추가]를 안내합니다.', '앱 안 [📘 이용 가이드]에서 고객용 사용법을 확인합니다.'] }
];

var V161_CHANGELOG = [
  { v: '1.6.1', date: '2026-12-09', items: ['알림센터·사내/보호자 채팅', 'GPS 30m 출퇴근 위젯', 'PB·온라인 콜라보 추천과 펫코노트 스토어', '픽드랍 운행자 위치·자체 내비', '인앱 촬영·임시보관·편집', '집중훈련/교대휴게·검토 슬롯', '마스터 시트 동기화·CSV 양방향', '펫코워크/펫코포탈/펫코노트 브랜딩·iOS PWA', '기능 설명서·고객용 이용 가이드', '픽드랍 우주펫 위탁 · 편도 1.5km 자체배송 자동 분류', '픽업/드랍 완료 인증샷 · 다음 목적지 안내', '보호자 펫코노트 실시간 배너·출발 알림', '픽드랍 기본운임 15,000원(1.5km 이내)'] },
  { v: '1.6.0', date: '2026-12-09', items: ['픽드랍 라이브맵', '1·2회차 최단거리/최단시간 배당', '완료·지연·특이사항 팀장 알림', '익일 등원예정견 배당'] },
  { v: '1.5.1', date: '2026-12-09', items: ['CacheService 교차 캐시·batchGet', 'SWR 즉시 표시', '경영총괄 캐시'] },
  { v: '1.5.0', date: '2026-12-08', items: ['펫살롱·장바구니·통합결제·재고', '마스터 설계·보호자 뷰'] }
];

function v161Version() {
  return (typeof window !== 'undefined' && window.PETKO_VERSION) ? window.PETKO_VERSION : '1.6.1';
}

function viewManual() {
  var v = $('#view');
  var html = pageHead('📘 기능 설명서', '펫코워크 · 펫코포탈 사용법 — 항목을 누르면 해당 설명으로 이동합니다',
    '<span class="chip ver-badge">v' + esc(v161Version()) + '</span>' +
    '<a class="btn sm" href="#/board">오늘 화면</a>');
  html += '<div class="manual-wrap"><nav class="manual-toc" id="manualToc"><div class="mt-title">목차</div>';
  V161_MANUAL.forEach(function (m, i) {
    html += '<a href="#/manual" data-mt="' + esc(m.id) + '"><span class="mt-n">' + (i + 1) + '</span>' + esc(m.title) + '</a>';
  });
  html += '<a href="#/manual" data-mt="manual-changelog"><span class="mt-n">★</span>버전 · 변경이력</a>';
  html += '</nav><div class="manual-body">';
  V161_MANUAL.forEach(function (m, i) {
    html += '<section class="card manual-sec" id="' + esc(m.id) + '">' +
      '<div class="ms-head"><span class="ms-icon">' + esc(m.icon) + '</span><div><h2>' + (i + 1) + '. ' + esc(m.title) + '</h2>' +
      '<div class="muted">' + esc(m.desc) + '</div></div><span class="spacer"></span>' +
      '<a class="btn sm primary" href="' + esc(m.link) + '">바로가기</a></div>' +
      '<div class="ms-grid"><div class="ms-box"><div class="ms-lb">설명</div><div>' + esc(m.desc) + '</div></div>' +
      '<div class="ms-box"><div class="ms-lb">설계 의도</div><div>' + esc(m.why) + '</div></div>' +
      '<div class="ms-box"><div class="ms-lb">사용법</div><ol>' + m.use.map(function (u) { return '<li>' + esc(u) + '</li>'; }).join('') + '</ol></div></div>' +
      '</section>';
  });
  html += '<section class="card manual-sec" id="manual-changelog"><div class="ms-head"><span class="ms-icon">🏷</span><div><h2>버전 · 변경이력</h2>' +
    '<div class="muted">이 설명서는 앱 버전(PETKO_VERSION)과 함께 갱신됩니다. 현재 <b>v' + esc(v161Version()) + '</b></div></div>' +
    '<span class="spacer"></span><span class="chip ver-badge">v' + esc(v161Version()) + '</span></div>';
  V161_CHANGELOG.forEach(function (c) {
    html += '<div class="chg-row' + (c.v === v161Version() ? ' on' : '') + '"><div class="chg-v">v' + esc(c.v) + '</div>' +
      '<div class="muted">' + esc(c.date) + '</div><div class="chg-i">' + c.items.map(function (x) { return '<span class="chip mini">' + esc(x) + '</span>'; }).join(' ') + '</div></div>';
  });
  html += '</section></div></div>';
  v.innerHTML = html;
  var links = document.querySelectorAll('[data-mt]');
  for (var i = 0; i < links.length; i++) {
    links[i].onclick = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      var id = this.getAttribute('data-mt');
      var el = document.getElementById(id);
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      var acts = document.querySelectorAll('[data-mt]');
      for (var k = 0; k < acts.length; k++) acts[k].classList.remove('on');
      this.classList.add('on');
      return false;
    };
  }
  var hash = (location.hash || '').split('#').slice(2).join('#');
  if (hash) {
    var t = document.getElementById(hash);
    if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' });
  }
}

/* 라우터 · 사이드 메뉴 연결 */
routes.push([/^#\/manual\/?$/, viewManual, 'manual']);
routes.push([/^#\/chat\/?(?:\?[^]*)?$/, viewChat, 'chat']);
(function () {
  var side = document.querySelector('#side');
  if (!side) return;
  var groups = side.querySelectorAll('.side-group');
  if (!groups.length) return;
  /* '오늘' 그룹 맨 앞에 채팅, '인사·경영' 뒤에 설명서 */
  if (!side.querySelector('a[href="#/chat"]')) groups[0].insertAdjacentHTML('afterbegin', '<a href="#/chat" data-nav="chat">💬 채팅</a>');
  var last = groups[groups.length - 1];
  if (!side.querySelector('a[href="#/manual"]')) last.insertAdjacentHTML('beforeend', '<a href="#/manual" data-nav="manual">📘 기능 설명서</a>');
})();

document.addEventListener('DOMContentLoaded', function () {
  v161EnsurePwa();
  v161ApplyBrand();
  v161BellInit();
  v161AttInit();
});
window.addEventListener('hashchange', function () {
  v161ApplyBrand();
  v161AttOnRoute();
});

/* ============================================================
 * v1.6.1 프론트 (B) — 펫코노트(보호자): 이용 가이드 · 채팅 · PB 추천
 * ============================================================ */

var GNOTE = { tok: '', timer: null, lastTs: '', data: null, weather: null };

function v161GuardianView(tok) {
  GNOTE.tok = tok;
  $('#hdr').hidden = true; $('#side').hidden = true; $('#tabs').hidden = true;
  var v = $('#view');
  v.hidden = false;
  v.innerHTML = '<div class="empty">펫코노트 불러오는 중…</div>';
  api('guardian', { g: tok }).then(function (d) {
    GNOTE.data = d;
    v.innerHTML = '<div class="guardian gnote">' +
      '<div class="g-head"><div class="g-mark">PETKO NOTE</div><div class="g-sub">' + esc(d.회사.이름) + ' · 보호자 알림장</div>' +
      '<div class="g-who">' + esc(d.보호자.이름) + ' 보호자님</div>' +
      '<div class="g-actions"><button class="btn sm" id="gGuide">📘 이용 가이드</button>' +
      '<button class="btn sm ghost" id="gInstall">📱 홈 화면에 추가</button>' +
      '<span class="chip ver-badge">v' + esc(v161Version()) + '</span></div></div>' +
      '<div id="gTrack"></div>' +
      '<div class="gn-tabs" id="gnTabs"><button class="on" data-gtab="note">📋 알림장</button>' +
      '<button data-gtab="store">🛍️ 스토어</button>' +
      '<button data-gtab="chat">💬 상담 채팅</button></div>' +
      '<div id="gTabNote">' + guardianHtml(d, true) +
      '<div class="card" id="gBenefit"><div class="card-t"><span class="dot"></span>바우처 · 쿠폰 혜택' +
      '<span class="spacer"></span><span class="muted" id="gBenefitSum"></span></div>' +
      '<div id="gBenefitBody" class="muted">불러오는 중…</div></div>' +
      '<div class="card" id="gPays"><div class="card-t"><span class="dot"></span>결제 내역 (항목별)' +
      '<span class="spacer"></span><span class="muted" id="gPaysSum"></span></div>' +
      '<div id="gPaysBody" class="muted">불러오는 중…</div></div>' +
      '</div>' +
      '<div id="gTabStore" hidden>' +
        '<div class="card" id="gPbBox"><div class="card-t"><span class="dot"></span>오늘 우리 아이 맞춤 추천' +
        '<span class="spacer"></span><span class="muted" id="gWxText"></span></div><div id="gPbList" class="muted">날씨와 아이 상태를 확인하는 중…</div></div>' +
        '<div class="card"><div class="card-t"><span class="dot"></span>스토어 전체 상품<span class="spacer"></span><span class="muted" id="gStoreCount"></span></div>' +
        '<div class="row" id="gStoreCats" style="gap:6px;margin-bottom:8px"></div>' +
        '<div id="gStoreList" class="gstore-list"><div class="empty">상품을 불러오는 중…</div></div></div>' +
      '</div>' +
      '<div class="card" id="gChatBox" hidden><div class="card-t"><span class="dot"></span>선생님과 상담 채팅' +
      '<span class="spacer"></span><span class="muted" id="gChatState">연결 중…</span></div>' +
      '<div class="chat-msgs gchat" id="gChatMsgs"></div>' +
      '<div class="chat-in"><textarea id="gChatBody" rows="2" placeholder="궁금한 점을 남겨 주세요"></textarea>' +
      '<button class="btn primary" id="gChatSend">보내기</button></div></div>' +
      '<div class="muted" style="text-align:center;padding:10px">' + esc(d.안내) + '</div></div>';
    var gb = document.querySelector('#gGuide'); if (gb) gb.onclick = v161GuideOpen;
    var gi = document.querySelector('#gInstall'); if (gi) gi.onclick = v161InstallGuide;
    var tabs = document.querySelectorAll('[data-gtab]');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].onclick = function () { v161GuardianTab(this.getAttribute('data-gtab')); };
    }
    setTimeout(function () {
      var hs = document.querySelectorAll('.guardian .g-head');
      for (var h = 1; h < hs.length; h++) if (hs[h].parentNode) hs[h].parentNode.removeChild(hs[h]);
    }, 0);
    v161GuardianStore();
    v161GuardianTrackLoop();
    v161GuardianBenefits();
    v161GuardianPays();
    v161GuardianChat(true);
    if (GNOTE.timer) clearInterval(GNOTE.timer);
    GNOTE.timer = setInterval(function () {
      if ((location.hash || '').indexOf('#/guardian') !== 0) { clearInterval(GNOTE.timer); GNOTE.timer = null; return; }
      v161GuardianChat(false);
    }, 8000);
  }).catch(function (e) {
    v.innerHTML = '<div class="card" style="max-width:520px;margin:40px auto"><div class="card-t"><span class="dot"></span>펫코노트</div>' +
      '<div class="empty">' + esc(e.message) + '</div></div>';
  });
}

function v161GuardianTab(key) {
  var map = { note: '#gTabNote', store: '#gTabStore', chat: '#gChatBox' };
  for (var k in map) {
    if (!map.hasOwnProperty(k)) continue;
    var el = document.querySelector(map[k]);
    if (el) el.hidden = (k !== key);
  }
  var tabs = document.querySelectorAll('[data-gtab]');
  for (var i = 0; i < tabs.length; i++) {
    if (tabs[i].getAttribute('data-gtab') === key) tabs[i].classList.add('on'); else tabs[i].classList.remove('on');
  }
  if (key === 'store') v161GuardianPb();
  if (key === 'chat') v161GuardianChat(false);
}

/* ---------------- 실시간 픽드랍 안내 배너 ---------------- */

var GTRACK = { timer: null };

function v161GuardianTrackLoop() {
  v161GuardianTrack();
  if (GTRACK.timer) clearInterval(GTRACK.timer);
  GTRACK.timer = setInterval(function () {
    if ((location.hash || '').indexOf('#/guardian') !== 0) { clearInterval(GTRACK.timer); GTRACK.timer = null; return; }
    v161GuardianTrack();
  }, 20000);
}

function v161GuardianTrack() {
  api('gtrack', { g: GNOTE.tok }).then(function (d) {
    var box = document.querySelector('#gTrack');
    if (!box) return;
    var list = (d && d.banners) || [];
    if (!list.length) { box.innerHTML = ''; return; }
    var html = '';
    list.forEach(function (b) {
      var done = b.상태 === '완료';
      html += '<div class="g-track' + (done ? ' done' : '') + '">' +
        '<div class="gt-main"><div class="gt-t">' + esc(b.텍스트) + '</div>' +
        '<div class="muted">' + esc(b.개체) + ' · ' + esc(b.회차) + ' ' + esc(b.유형) +
        (b.남은km !== null && b.남은km !== undefined ? ' · 약 ' + b.남은km + 'km' : '') + '</div></div>' +
        (b.인증URL ? '<img class="gt-shot" src="' + esc(b.인증URL) + '" alt="인증샷" loading="lazy">' : '') +
        '</div>';
    });
    box.innerHTML = html;
  }).catch(function () { });
}

/* ---------------- 스토어 ---------------- */

var GSTORE = { items: [], cat: '전체', data: null };

function v161GuardianStore() {
  api('gstore', { g: GNOTE.tok }).then(function (d) {
    if (!d) return;
    GSTORE.data = d; GSTORE.items = d.items || [];
    var cnt = document.querySelector('#gStoreCount');
    if (cnt) cnt.textContent = d.total + '개';
    var cats = [['전체', GSTORE.items.length], ['간식', d.categories['간식'] || 0], ['케어', d.categories['케어'] || 0], ['용품', d.categories['용품'] || 0], ['콜라보', d.categories['콜라보'] || 0]];
    var box = document.querySelector('#gStoreCats');
    if (box) {
      box.innerHTML = cats.map(function (c) { return '<button class="btn sm' + (GSTORE.cat === c[0] ? ' primary' : '') + '" data-gcat="' + esc(c[0]) + '">' + esc(c[0]) + ' ' + c[1] + '</button>'; }).join('');
      var btns = document.querySelectorAll('[data-gcat]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].onclick = function () { GSTORE.cat = this.getAttribute('data-gcat'); v161StorePaint(); v161GuardianStoreCats(); };
      }
    }
    v161StorePaint();
  }).catch(function (e) {
    var box = document.querySelector('#gStoreList');
    if (box) box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>';
  });
}

function v161GuardianStoreCats() {
  var cats = [['전체', GSTORE.items.length], ['간식', 0], ['케어', 0], ['용품', 0], ['콜라보', 0]];
  for (var i = 0; i < GSTORE.items.length; i++) {
    var c = GSTORE.items[i].category;
    for (var j = 0; j < cats.length; j++) if (cats[j][0] === c) cats[j][1]++;
  }
  var box = document.querySelector('#gStoreCats');
  if (!box) return;
  box.innerHTML = cats.map(function (c) { return '<button class="btn sm' + (GSTORE.cat === c[0] ? ' primary' : '') + '" data-gcat="' + esc(c[0]) + '">' + esc(c[0]) + ' ' + c[1] + '</button>'; }).join('');
  var btns = document.querySelectorAll('[data-gcat]');
  for (var k = 0; k < btns.length; k++) btns[k].onclick = function () { GSTORE.cat = this.getAttribute('data-gcat'); v161StorePaint(); v161GuardianStoreCats(); };
}

function v161StorePaint() {
  var box = document.querySelector('#gStoreList');
  if (!box) return;
  var list = GSTORE.items.filter(function (x) { return GSTORE.cat === '전체' || x.category === GSTORE.cat; });
  if (!list.length) { box.innerHTML = '<div class="empty">이 카테고리에 등록된 상품이 없습니다.</div>'; return; }
  var html = '';
  list.forEach(function (it) {
    var discount = it.할인율 > 0 ? '<span class="pb-off">' + it.할인율 + '%</span>' : '';
    var price = it.할인율 > 0 && it.정가 > it.판매가 ? '<s class="muted">' + money(it.정가) + '</s> <b>' + money(it.판매가) + '원</b>' : '<b>' + money(it.판매가) + '원</b>';
    html += '<div class="pb-card store-card">' +
      '<div class="pb-kind">' + esc(it.category) + (it.협업브랜드 ? ' · ' + esc(it.협업브랜드) : '') + discount + '</div>' +
      (it.이미지URL ? '<img src="' + esc(it.이미지URL) + '" alt="">' : '') +
      '<b>' + esc(it.품목명) + '</b><div class="muted">' + esc(it.규격 || '') + (it.현재고 !== null ? ' · 재고 ' + it.현재고 : '') + '</div>' +
      '<div class="pb-price">' + price + '</div>' +
      (it.배너 ? '<div class="pb-banner">' + esc(it.배너) + '</div>' : '') +
      (it.추천문구 ? '<div class="muted">' + esc(it.추천문구) + '</div>' : '') +
      '<div class="row" style="margin-top:6px">' +
      (it.외부링크 ? '<a class="btn sm primary" data-glink="' + esc(it.sku) + '" href="' + esc(it.외부링크) + '" target="_blank" rel="noopener">콜라보 보기</a>' : '') +
      '<button class="btn sm" data-gcart="' + esc(it.sku) + '">장바구니 담기</button></div></div>';
  });
  box.innerHTML = html;
  var btns = document.querySelectorAll('#gStoreList [data-gcart]');
  for (var i = 0; i < btns.length; i++) {
    btns[i].onclick = function () { gstoreAdd(this.getAttribute('data-gcart'), '장바구니'); };
  }
  var links = document.querySelectorAll('#gStoreList [data-glink]');
  for (var j = 0; j < links.length; j++) {
    links[j].onclick = function () { gstoreAdd(this.getAttribute('data-glink'), '콜라보클릭'); };
  }
}

function gstoreAdd(sku, type) {
  var dogId = '';
  if (GNOTE.data && GNOTE.data.개체 && GNOTE.data.개체.length) dogId = GNOTE.data.개체[0].dog_id;
  api('gstore_act', { g: GNOTE.tok, sku: sku, dog_id: dogId, 유형: type }).catch(function () { });
  if (type !== '장바구니') return;
  guard(api('guardian_cart', { g: GNOTE.tok, sku: sku, dog_id: dogId })).then(function (r) {
    toast(r.항목명 + '을(를) 담았습니다 · 선생님이 결제 링크를 보내드립니다');
  });
}

/* ---------------- 날씨(무료 Open-Meteo) ---------------- */

function v161Weather(force) {
  var cached = null;
  try { cached = JSON.parse(localStorage.getItem('petko_wx') || 'null'); } catch (e) { cached = null; }
  if (!force && cached && cached.at && (Date.now() - cached.at) < 30 * 60 * 1000) {
    GNOTE.weather = cached.v; return Promise.resolve(cached.v);
  }
  var lat = 37.5125, lng = 127.0351;
  if (typeof fetch !== 'function') return Promise.resolve({});
  var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lng +
    '&current=temperature_2m,relative_humidity_2m,weather_code,precipitation&timezone=Asia%2FSeoul';
  var air = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + lat + '&longitude=' + lng +
    '&current=pm10,pm2_5&timezone=Asia%2FSeoul';
  return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
    var c = (j && j.current) || {};
    var v = { temp: c.temperature_2m, humidity: c.relative_humidity_2m, code: c.weather_code, rain: (c.precipitation || 0) > 0 };
    return fetch(air).then(function (r2) { return r2.json(); }).then(function (a2) {
      var ac = (a2 && a2.current) || {};
      v.pm10 = ac.pm10; v.pm25 = ac.pm2_5;
      return v;
    }).catch(function () { return v; });
  }).then(function (v) {
    GNOTE.weather = v;
    try { localStorage.setItem('petko_wx', JSON.stringify({ at: Date.now(), v: v })); } catch (e2) { }
    return v;
  }).catch(function () { return {}; });
}

function v161WxText(w) {
  if (!w) return '';
  var t = (w.temp === undefined || w.temp === null) ? '' : Math.round(w.temp) + '°';
  var bits = [];
  if (w.rain) bits.push('강수');
  if (w.pm10 !== undefined && w.pm10 !== null) bits.push('PM10 ' + Math.round(w.pm10));
  return [t]. concat(bits).filter(Boolean).join(' · ');
}

/* ---------------- PB 추천 ---------------- */

function v161GuardianPb() {
  var d = GNOTE.data;
  if (!d || !d.개체 || !d.개체.length) return;
  v161Weather(false).then(function (w) {
    var dogs = d.개체;
    var jobs = dogs.map(function (dog) {
      return api('gpb', { g: GNOTE.tok, dog_id: dog.dog_id, wx: w || {} }).then(function (r) { return { dog: dog, r: r }; }).catch(function () { return null; });
    });
    Promise.all(jobs).then(function (list) {
      var box = document.querySelector('#gPbList');
      if (!box) return;
      var html = '<div class="muted" style="margin-bottom:8px">' + esc(v161WxText(w)) + (v161WxText(w) ? ' 기준' : '') + '</div>';
      var wt = document.querySelector('#gWxText'); if (wt) wt.textContent = v161WxText(w);
      var any = false;
      list.forEach(function (x) {
        if (!x || !x.r || !x.r.items || !x.r.items.length) return;
        any = true;
        html += '<div class="pb-dog"><div class="pb-dog-t"><b>' + esc(x.dog.이름) + '</b> <span class="muted">' + esc(x.r.dog.견종 || '') +
          (x.r.dog.연령대 ? ' · ' + esc(x.r.dog.연령대) : '') + '</span></div><div class="pb-cards">';
        x.r.items.forEach(function (it) {
          html += '<div class="pb-card"><div class="pb-kind">' + esc(it.구분) + (it.협업브랜드 ? ' · ' + esc(it.협업브랜드) : '') + '</div>' +
            (it.이미지URL ? '<img src="' + esc(it.이미지URL) + '" alt="">' : '') +
            '<b>' + esc(it.품목명) + '</b><div class="pb-price">' + money(it.판매가) + '원</div>' +
            (it.배너 ? '<div class="pb-banner">' + esc(it.배너) + '</div>' : '') +
            (it.이유 && it.이유.length ? '<div class="pb-why">' + it.이유.map(function (y) { return '<span class="chip mini">' + esc(y) + '</span>'; }).join('') + '</div>' : '') +
            '<div class="row" style="margin-top:6px">' +
            (it.외부링크 ? '<a class="btn sm primary" data-grlink="' + esc(it.sku) + '" href="' + esc(it.외부링크) + '" target="_blank" rel="noopener">콜라보 보기</a>' : '') +
            '<button class="btn sm" data-gcart="' + esc(it.sku) + '" data-gdog="' + esc(x.dog.dog_id) + '">장바구니 담기</button>' +
            '</div></div>';
        });
        html += '</div></div>';
      });
      if (!any) html += '<div class="empty">오늘 조건에 맞는 추천 상품이 아직 없습니다. 선생님이 곧 추가할 예정입니다.</div>';
      box.innerHTML = html;
      var btns = document.querySelectorAll('[data-gcart]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].onclick = function () {
          var sku = this.getAttribute('data-gcart'), dog = this.getAttribute('data-gdog');
          api('gstore_act', { g: GNOTE.tok, sku: sku, dog_id: dog, 유형: '추천담기' }).catch(function () { });
          guard(api('guardian_cart', { g: GNOTE.tok, sku: sku, dog_id: dog })).then(function (r) {
            toast(r.항목명 + '을(를) 담았습니다 · 선생님이 결제 링크를 보내드립니다');
          });
        };
      }
      var rlinks = document.querySelectorAll('[data-grlink]');
      for (var r = 0; r < rlinks.length; r++) {
        rlinks[r].onclick = function () {
          api('gstore_act', { g: GNOTE.tok, sku: this.getAttribute('data-grlink'), 유형: '추천클릭' }).catch(function () { });
        };
      }
    });
  });
}

/* ---------------- 바우처 · 쿠폰 · 결제 상세 ---------------- */

function v161GuardianBenefits() {
  api('gvouchers', { g: GNOTE.tok }).then(function (v) {
    api('gcoupons', { g: GNOTE.tok, mark: 1 }).then(function (c) {
      var box = document.querySelector('#gBenefitBody');
      if (!box) return;
      var vs = (v && v.items) || [], cs = (c && c.items) || [];
      var sum = document.querySelector('#gBenefitSum');
      if (sum) sum.textContent = (c && c.새쿠폰 ? '새 쿠폰 ' + c.새쿠폰 + ' · ' : '') + '사용가능 쿠폰 ' + ((c && c.사용가능) || 0);
      var html = '';
      var live = vs.filter(function (x) { return x.상태 === '사용중'; });
      html += '<div class="muted" style="margin:4px 0">바우처 잔여</div>';
      if (!live.length) html += '<div class="empty">등록된 바우처가 없습니다.</div>';
      else html += '<div class="row">' + live.map(function (x) {
        return '<span class="chip ' + (x.경고 ? 'warn' : 'ok') + '">' + esc(x.개체) + ' · ' + esc(x.서비스) + ' ' + x.잔여 + '/' + x.총횟수 + '회' +
          (x.만료일 ? ' · ~' + esc(x.만료일.substring(5)) : '') + '</span>';
      }).join('') + '</div>';
      html += '<div class="muted" style="margin:8px 0 4px">쿠폰함</div>';
      var usable = cs.filter(function (x) { return x.상태 === '발행'; });
      if (!usable.length) html += '<div class="empty">사용할 수 있는 쿠폰이 없습니다.</div>';
      else html += '<div class="row">' + usable.map(function (x) {
        return '<span class="chip ok">🏷 ' + esc(x.명칭) + ' · ' + esc(x.할인표시) + ' · ' + esc(x.만료일) + '까지</span>';
      }).join('') + '</div>';
      box.innerHTML = html;
    }).catch(function () { });
  }).catch(function () { });
}

function v161GuardianPays() {
  api('gpays', { g: GNOTE.tok }).then(function (d) {
    var box = document.querySelector('#gPaysBody');
    if (!box) return;
    var items = (d && d.items) || [];
    var sum = document.querySelector('#gPaysSum');
    if (sum) sum.textContent = items.length ? items.length + '건' : '';
    if (!items.length) { box.innerHTML = '<div class="empty">결제 내역이 없습니다.</div>'; return; }
    var html = '';
    items.slice(0, 6).forEach(function (p) {
      html += '<div class="gp-row"><div class="row"><b>' + esc(String(p.결제시각 || p.날짜).substring(0, 16)) + '</b>' +
        '<span class="chip mini">' + esc(p.결제수단) + '</span><span class="spacer"></span>' +
        '<b>' + money(p.최종결제액) + '원</b></div>' +
        '<div class="muted">정가 ' + money(p.정가합계) + ' · 할인 ' + money(p.할인액) + '원</div>' +
        payItemsHtml(p.항목) + '</div>';
    });
    box.innerHTML = html;
  }).catch(function () { });
}

/* ---------------- 보호자 채팅 ---------------- */

function v161GuardianChat(first) {
  if (!GNOTE.tok) return;
  api('gchat', { g: GNOTE.tok, after: first ? '' : GNOTE.lastTs, mark: 1 }).then(function (d) {
    if (!d) return;
    var st = document.querySelector('#gChatState');
    if (st) st.textContent = '실시간 연결';
    var box = document.querySelector('#gChatMsgs');
    if (!box) return;
    var msgs = d.messages || [];
    if (first) {
      GNOTE.lastTs = msgs.length ? msgs[msgs.length - 1].시각 : '';
      box.innerHTML = msgs.length ? msgs.map(v161MsgHtml).join('') : '<div class="empty">선생님께 궁금한 점을 남겨 보세요.</div>';
    } else if (msgs.length) {
      GNOTE.lastTs = msgs[msgs.length - 1].시각;
      if (box.querySelector('.empty')) box.innerHTML = '';
      for (var i = 0; i < msgs.length; i++) box.insertAdjacentHTML('beforeend', v161MsgHtml(msgs[i]));
    }
    var send = document.querySelector('#gChatSend');
    if (send && !send._bound) {
      send._bound = true;
      send.onclick = function () {
        var ta = document.querySelector('#gChatBody');
        if (!ta || !ta.value.trim()) return;
        var body = ta.value.trim(); ta.value = '';
        guard(api('gchat_send', { g: GNOTE.tok, 본문: body })).then(function () { v161GuardianChat(false); });
      };
    }
  }).catch(function () {
    var st = document.querySelector('#gChatState');
    if (st) st.textContent = '연결 지연';
  });
}

/* ---------------- 고객용 이용 가이드 ---------------- */

var V161_GUIDE = [
  { id: 'g-timeline', title: '오늘 하루 타임라인 · 4슬롯 영상', icon: '🎬', link: '#gNoteBody',
    desc: '오늘 아이가 어떤 활동을 했는지, 선생님이 남긴 영상·사진과 말풍선 코멘트를 시간 순서로 봅니다.',
    why: '보호자가 가장 궁금한 것은 “오늘 우리 아이가 어땠는지”입니다. 하루 흐름과 선생님의 말을 한 화면에 모았습니다.',
    use: ['위 알림장에서 아이를 고릅니다.', '선생님 말풍선과 4슬롯(영상 1·2, 훈련, 식사) 기록을 확인합니다.', '영상은 승인된 것만 보호자에게 공개됩니다.'] },
  { id: 'g-body', title: '멍바디 건강체크 · 특이사항', icon: '🐾', link: '#gNoteBody',
    desc: '체중·체온·심박·호흡과 그날의 판정, 특이사항을 확인합니다.',
    why: '집에서 놓치기 쉬운 작은 변화를 센터에서 매일 같은 기준으로 기록해 보호자와 공유합니다.',
    use: ['알림장의 멍바디 기록을 확인합니다.', '이상이 있으면 선생님이 이슈로 남기고 알림을 보냅니다.', '궁금한 점은 아래 채팅으로 바로 물어보세요.'] },
  { id: 'g-salon', title: '펫살롱 예약 · 모바일 동의서', icon: '✂️', link: '#gNoteBody',
    desc: '다음 미용 예약과 Before/After 기록을 보고, 미용 동의서를 휴대폰에서 서명합니다.',
    why: '종이 동의서는 잃어버리기 쉽습니다. 예약과 동의를 같은 링크에서 끝내도록 했습니다.',
    use: ['다음 미용 예약 날짜·메뉴를 확인합니다.', '동의서 링크를 받으면 손가락으로 서명합니다.', '미용 후 Before/After 사진과 코멘트를 확인합니다.'] },
  { id: 'g-pb', title: '맞춤 추천 · 장바구니 통합결제', icon: '🛍', link: '#gPbBox',
    desc: '아이의 견종·나이·건강 상태와 오늘 날씨에 맞는 PB·온라인 콜라보 상품을 추천합니다.',
    why: '모두에게 같은 광고를 보내지 않습니다. 우리 아이에게 필요한 것만 골라 보여 드립니다.',
    use: ['[오늘 우리 아이 맞춤 추천] 카드를 봅니다.', '[장바구니 담기]를 누르면 선생님이 결제 링크를 보내드립니다.', '콜라보 상품은 [콜라보 보기]로 브랜드 페이지에서 바로 결제합니다.'] },
  { id: 'g-chat', title: '실시간 보호자 상담 채팅', icon: '💬', link: '#gChatBox',
    desc: '선생님과 1:1로 대화하고, 추천 상품·동의서·리포트·결제 링크 카드를 받습니다.',
    why: '전화가 어려운 시간에도 바로 물어볼 수 있게 했습니다. 대화는 센터 상담 기록으로 남습니다.',
    use: ['맨 아래 [선생님과 상담 채팅]에 메시지를 씁니다.', '선생님이 보낸 카드에서 상품·동의서·결제로 이동합니다.', '답장은 자동으로 새로 고쳐집니다.'] },
  { id: 'g-benefit', title: '바우처(회차권) · 쿠폰 혜택', icon: '🎟', link: '#gBenefit',
    desc: '남은 회차권 횟수와 보유 쿠폰을 확인하고, 결제할 때 쿠폰을 바로 적용받습니다.',
    why: '횟수가 얼마나 남았는지, 쓸 수 있는 쿠폰이 있는지 모르면 혜택을 놓칩니다. 알림장 첫 화면에 모아 두었습니다.',
    use: ['[바우처 · 쿠폰 혜택]에서 잔여 횟수와 쿠폰을 확인합니다.', '결제할 때 선생님께 쿠폰 코드를 말하거나 앱에서 적용을 요청합니다.', '잔여가 2회 이하이면 재결제 안내를 드립니다.'] },
  { id: 'g-install', title: '아이폰 · 안드로이드 홈 화면 앱', icon: '📱', link: '#gInstall',
    desc: '링크를 홈 화면에 추가하면 주소창 없이 앱처럼 열립니다.',
    why: '앱스토어 설치 없이도 매일 쓰는 알림장을 앱처럼 쓰실 수 있게 했습니다.',
    use: ['아이폰 사파리: 아래 [공유] → [홈 화면에 추가].', '안드로이드 크롬: 오른쪽 위 ⋮ → [홈 화면에 추가].', '홈 화면의 펫코노트 아이콘으로 바로 열립니다.'] }
];

function v161GuideOpen() {
  var html = '<h3>📘 펫코노트 이용 가이드</h3><div class="muted">항목을 누르면 설명으로 이동합니다.</div>' +
    '<nav class="guide-toc">' + V161_GUIDE.map(function (g, i) {
      return '<a href="javas' + 'cript:void(0)" data-gt="' + esc(g.id) + '"><span class="mt-n">' + (i + 1) + '</span>' + esc(g.title) + '</a>';
    }).join('') + '</nav><div class="guide-body">';
  V161_GUIDE.forEach(function (g, i) {
    html += '<section class="guide-sec" id="' + esc(g.id) + '"><h4>' + esc(g.icon) + ' ' + (i + 1) + '. ' + esc(g.title) + '</h4>' +
      '<div class="ms-box"><div class="ms-lb">설명</div><div>' + esc(g.desc) + '</div></div>' +
      '<div class="ms-box"><div class="ms-lb">왜 이렇게 만들었나요</div><div>' + esc(g.why) + '</div></div>' +
      '<div class="ms-box"><div class="ms-lb">사용법</div><ol>' + g.use.map(function (u) { return '<li>' + esc(u) + '</li>'; }).join('') + '</ol></div></section>';
  });
  html += '</div><div class="foot"><span class="chip ver-badge">v' + esc(v161Version()) + '</span>' +
    '<span class="muted">가이드는 앱 버전과 함께 갱신됩니다.</span><span class="spacer"></span><button class="btn primary" id="gGuideX">확인</button></div>';
  modal(html);
  var x = document.querySelector('#gGuideX'); if (x) x.onclick = closeModal;
  var as = document.querySelectorAll('[data-gt]');
  for (var i = 0; i < as.length; i++) {
    as[i].onclick = function () {
      var el = document.getElementById(this.getAttribute('data-gt'));
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
      return false;
    };
  }
}

function v161InstallGuide() {
  modal('<h3>📱 홈 화면에 추가</h3>' +
    '<div class="ms-box"><div class="ms-lb">아이폰 (사파리)</div><div>아래 [공유] 버튼 → <b>홈 화면에 추가</b> → [추가]</div></div>' +
    '<div class="ms-box"><div class="ms-lb">안드로이드 (크롬)</div><div>오른쪽 위 ⋮ → <b>홈 화면에 추가</b> → [추가]</div></div>' +
    '<div class="muted">추가하면 주소창 없이 전체화면으로 열리고, 펫코노트 아이콘이 생깁니다.</div>' +
    '<div class="foot"><button class="btn primary" id="giX">확인</button></div>');
  var x = document.querySelector('#giX'); if (x) x.onclick = closeModal;
}

/* 기존 보호자 라우트를 v1.6.1 화면으로 교체 */
(function () {
  for (var i = 0; i < routes.length; i++) {
    if (String(routes[i][0]).indexOf('guardian') >= 0) routes[i][1] = v161GuardianView;
  }
})();

/* ============================================================
 * v1.6.1 프론트 (C) — GPS 출퇴근 위젯 바 · 근태 화면
 * ============================================================ */

var ATT = { state: null, timer: null, busy: false };

function v161Geo() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.reject(new Error('이 기기에서 위치를 사용할 수 없습니다. 브라우저 위치 권한을 허용해 주세요.'));
  }
  return new Promise(function (resolve, reject) {
    navigator.geolocation.getCurrentPosition(function (pos) {
      resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy || 0) });
    }, function (err) {
      reject(new Error('위치를 가져오지 못했습니다. GPS를 켜고 권한을 허용해 주세요.'));
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
}

/** 위치를 한 번 얻고 cb(pos|null) 로 넘긴다. 위치를 못 얻어도 화면은 계속 그린다. */
function v161Locate(cb) {
  var done = false;
  function once(pos) { if (done) return; done = true; cb(pos || null); }
  try {
    var p = v161Geo();
    if (p && p.then) p.then(function (pos) { once(pos); });
    if (p && p.catch) p.catch(function () { once(null); });
  } catch (e) { once(null); }
}

function v161AttBarHtml(d) {
  var phase = d.상태 || '출근 전';
  var cls = phase === '근무중' ? 'working' : (phase === '퇴근' ? 'done' : '');
  var sub = '';
  if (phase === '출근 전') sub = d.기준 && d.기준.주소 ? '기준 ' + (d.기준.반경 || 30) + 'm' : '';
  else if (phase === '근무중') sub = '출근 ' + esc(d.출근시각 || '') + (d.운행 && d.운행.운행중 ? ' · 🚗 ' + esc(d.운행.호차) : '');
  else sub = '퇴근 ' + esc(d.퇴근시각 || '') + ' 완료';
  var btn = d.다음 === 'checkout' ? '<button class="btn sm primary" id="attBarBtn">퇴근 체크</button>'
    : (d.다음 === 'checkin' ? '<button class="btn sm primary" id="attBarBtn">출근 체크</button>'
      : '<button class="btn sm ghost" id="attBarBtn" disabled>오늘 완료</button>');
  return '<div class="att-in ' + cls + '"><span class="att-dot"></span>' +
    '<span class="att-lb">' + esc(phase) + '</span><span class="att-sub">' + sub + '</span>' +
    '<span class="spacer"></span>' + btn + '</div>';
}

function v161AttInit() {
  var hdr = document.querySelector('#hdr');
  if (!hdr) return;
  if (!document.querySelector('#attBar')) {
    hdr.insertAdjacentHTML('afterend', '<div id="attBar" class="att-bar" hidden></div>');
  }
  var bar = document.querySelector('#attBar');
  if (bar) bar.onclick = function (e) {
    var b = e.target && e.target.id === 'attBarBtn' ? e.target : null;
    if (!b) return;
    v161AttDo(b.textContent.indexOf('퇴근') >= 0 ? 'checkout' : 'checkin');
  };
  v161AttRefresh();
  if (ATT.timer) clearInterval(ATT.timer);
  ATT.timer = setInterval(v161AttRefresh, 60000);
  /* ?action=checkin 원터치 딥링크 */
  try {
    var sp = new URLSearchParams(location.search || '');
    if (sp.get('action') === 'checkin' || sp.get('action') === 'checkout') {
      var mode = sp.get('action');
      setTimeout(function () { if (state.token) v161AttDo(mode); }, 800);
    }
  } catch (e) { }
}

function v161AttRefresh() {
  var bar = document.querySelector('#attBar');
  if (!bar) return;
  if (!state.token) { bar.hidden = true; return; }
  var kind = v161AppKind();
  if (kind === 'guardian' || (location.hash || '').indexOf('#/login') === 0) { bar.hidden = true; return; }
  bar.hidden = false;
  api('att_widget', {}).then(function (d) {
    if (!d) return;
    ATT.state = d;
    bar.innerHTML = v161AttBarHtml(d);
  }).catch(function () { bar.hidden = true; });
}

function v161AttOnRoute() {
  var bar = document.querySelector('#attBar');
  if (!bar) return;
  if (!state.token || v161AppKind() === 'guardian') { bar.hidden = true; return; }
  bar.hidden = false;
  v161AttRefresh();
}

function v161AttDo(mode) {
  if (ATT.busy) return;
  ATT.busy = true;
  toast('위치 확인 중…', 1500);
  v161Geo().then(function (pos) {
    return api('att_check', { mode: mode, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy });
  }).then(function (r) {
    if (r && r.need_reason) {
      ATT.busy = false;
      v161AttReasonModal(mode, r);
      return;
    }
    ATT.busy = false;
    var label = mode === 'checkin' ? '출근' : '퇴근';
    if (r && r.반경내 === false) toast(label + ' ' + r.시각 + ' · 반경외 ' + r.거리m + 'm (팀장님께 알림)');
    else toast(label + ' ' + (r.시각 || '') + (r.상태 === '지각' ? ' · 지각' : '') + (r.거리m !== undefined && r.거리m !== null ? ' · ' + r.거리m + 'm' : ''));
    v161AttRefresh();
    if ((location.hash || '').indexOf('#/attendance') === 0) v161AttendanceView();
  }).catch(function (e) {
    ATT.busy = false;
    toast(e.message || '출퇴근 체크에 실패했습니다');
  });
}

function v161AttReasonModal(mode, r) {
  modal('<h3>센터 반경 밖입니다</h3>' +
    '<div class="muted">현재 ' + esc(r.distance) + 'm · 허용 ' + esc(r.반경) + 'm. 사유를 남기면 팀장님께 알림이 갑니다.</div>' +
    '<label class="f"><span class="l">사유</span><select id="arKind"><option>외근</option><option>픽업</option><option>드랍</option><option>출장</option><option>재택</option><option>기타</option></select></label>' +
    '<label class="f"><span class="l">상세(선택)</span><input id="arMemo" type="text" placeholder="예: 학동로 픽업 중"></label>' +
    '<div class="foot"><button class="btn" id="arX">취소</button><button class="btn primary" id="arGo">사유 남기고 체크</button></div>');
  var x = document.querySelector('#arX'); if (x) x.onclick = function () { closeModal(); ATT.busy = false; };
  var go = document.querySelector('#arGo');
  if (go) go.onclick = function () {
    var reason = document.querySelector('#arKind').value + (document.querySelector('#arMemo').value ? ' · ' + document.querySelector('#arMemo').value : '');
    closeModal();
    v161Geo().then(function (pos) {
      return api('att_check', { mode: mode, lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, 사유: reason });
    }).then(function (res) {
      toast((mode === 'checkin' ? '출근' : '퇴근') + ' 기록 · 반경외 사유 저장');
      v161AttRefresh();
      if ((location.hash || '').indexOf('#/attendance') === 0) v161AttendanceView();
    }).catch(function (e) { toast(e.message || '체크 실패'); ATT.busy = false; });
  };
}

/* ---------------- 근태 화면 ---------------- */

function v161AttendanceView() {
  var v = $('#view');
  v.innerHTML = pageHead('근태', 'GPS 30m 출퇴근 · 정상/지각/반경외 · 오늘과 이번 달',
    '<button class="btn sm primary" id="attIn">출근 체크</button><button class="btn sm" id="attOut">퇴근 체크</button>' +
    '<a class="btn sm" href="#/manual#manual-att">사용법</a>') +
    '<div id="attState" class="empty">위치 확인 중…</div><div id="attToday" class="empty">불러오는 중…</div><div id="attMonth"></div>';
  var bi = document.querySelector('#attIn'); if (bi) bi.onclick = function () { v161AttDo('checkin'); };
  var bo = document.querySelector('#attOut'); if (bo) bo.onclick = function () { v161AttDo('checkout'); };
  v161Locate(function (pos) {
    api('att_state', pos ? { lat: pos.lat, lng: pos.lng } : {}).then(function (d) {
    if (!d) return;
    var box = document.querySelector('#attState');
    if (!box) return;
    var rec = d.기록 || {};
    var dist = d.거리m === null || d.거리m === undefined ? '-' : d.거리m + 'm';
    var inr = d.반경내 === null || d.반경내 === undefined ? '' : (d.반경내 ? '<span class="chip ok">반경 내</span>' : '<span class="chip bad">반경 밖</span>');
    var html = '<div class="card att-card"><div class="grid g4">' +
      stat('오늘 상태', d.상태) + stat('센터 거리', dist) + stat('허용 반경', (d.반경 || 30) + 'm') + stat('출근 기준', d.기준시각 || '-') +
      '</div><div class="row" style="margin-top:10px">' + inr +
      (d.지각예상 ? '<span class="chip warn">지각 예상</span>' : '') +
      '<span class="muted">' + esc((d.기준 && d.기준.주소) || '') + '</span><span class="spacer"></span>' +
      '<button class="btn sm" id="attMap">지도에서 보기</button></div>' +
      '<div class="muted" style="margin-top:8px">출근 ' + esc(rec.출근시각 || '-') + ' (' + esc(rec.출근상태 || '-') + ')' +
      ' · 퇴근 ' + esc(rec.퇴근시각 || '-') + ' (' + esc(rec.퇴근상태 || '-') + ')' +
      (rec.사유 ? ' · 사유 ' + esc(rec.사유) : '') + '</div></div>';
    box.outerHTML = '<div id="attState">' + html + '</div>';
    var mb = document.querySelector('#attMap');
    if (mb) mb.onclick = function () {
      var c = d.기준 || {};
      var url = 'https://map.kakao.com/link/map/' + encodeURIComponent('펫코도니아 센터') + ',' + c.lat + ',' + c.lng;
      window.open(url, '_blank');
    };
    });
  });
  api('att_list', { date: todayStr() }).then(function (d) {
    if (!d) return;
    var box = document.querySelector('#attToday');
    if (!box) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.date) + ' 근태' +
      '<span class="spacer"></span><span class="muted">출근 ' + d.summary.출근 + ' · 퇴근 ' + d.summary.퇴근 + ' · 지각 ' + d.summary.지각 + ' · 반경외 ' + d.summary.반경외 + '</span></div>';
    if (!d.rows.length) html += '<div class="empty">오늘 기록이 없습니다.</div>';
    else {
      html += '<table><thead><tr><th>이름</th><th>출근</th><th>거리</th><th>상태</th><th>퇴근</th><th>퇴근 거리</th><th>사유</th></tr></thead><tbody>';
      d.rows.forEach(function (r) {
        html += '<tr><td><b>' + esc(r.이름) + '</b></td><td>' + esc(r.출근시각 || '-') + '</td><td>' + (r.출근거리m === null ? '-' : r.출근거리m + 'm') + '</td>' +
          '<td>' + attChip(r.출근상태) + '</td><td>' + esc(r.퇴근시각 || '-') + '</td>' +
          '<td>' + (r.퇴근거리m === null ? '-' : r.퇴근거리m + 'm') + '</td><td class="muted">' + esc(r.사유 || '') + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
    box.outerHTML = '<div id="attToday">' + html + '</div>';
  });
  api('attendance', { month: monthOf(state.date) }).then(function (d) {
    if (!d) return;
    var box = document.querySelector('#attMonth');
    if (!box) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.month) + ' 월 기록' +
      '<span class="spacer"></span><span class="muted">연차 ' + d.연차사용 + '일 · 지각 ' + (d.지각횟수 || 0) + '회</span></div>';
    if (!d.rows.length) html += '<div class="empty">기록이 없습니다.</div>';
    else {
      html += '<table><thead><tr><th>날짜</th><th>근무</th><th>기준</th><th>출근</th><th>퇴근</th><th>지각</th></tr></thead><tbody>';
      d.rows.slice(-14).reverse().forEach(function (r) {
        html += '<tr><td>' + esc(r.날짜.substring(5)) + '(' + esc(r.요일) + ')</td><td>' + esc(r.예정) + (r.종료 ? '~' + esc(r.종료) : '') + '</td>' +
          '<td>' + esc(r.기준 || '') + '</td><td>' + esc(r.출근) + '</td><td>' + esc(r.퇴근) + '</td>' +
          '<td>' + (r.지각분 ? '<span class="chip bad">' + r.지각분 + '분</span>' : '-') + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
    box.innerHTML = html;
  });
}

function attChip(s) {
  if (!s) return '-';
  if (s === '반경외') return '<span class="chip bad">반경외</span>';
  if (s === '지각') return '<span class="chip warn">지각</span>';
  return '<span class="chip ok">' + esc(s) + '</span>';
}

(function () {
  for (var i = 0; i < routes.length; i++) {
    if (String(routes[i][0]).indexOf('#\\/attendance') >= 0 || String(routes[i][0]).indexOf('#/attendance') >= 0) routes[i][1] = v161AttendanceView;
  }
})();

/* ============================================================
 * v1.6.1 프론트 (D) — 인앱 촬영 · 임시보관(IndexedDB) · 편집/승인요청
 *               · 집중훈련 / 교대휴게·검토 슬롯 배정
 * ============================================================ */

var CAP = { db: null, drafts: [], stream: null, rec: null, chunks: [], timer: null, dog: '', slot: 'V1', mode: 'video', dbWarn: false };

var CAP_SLOTS = [['V1', '영상 1'], ['V2', '영상 2'], ['TR', '훈련'], ['MEAL', '식사']];

/* ---------------- IndexedDB ---------------- */

function capDbOpen() {
  if (CAP.db) return Promise.resolve(CAP.db);
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('이 브라우저는 임시보관을 지원하지 않습니다.'));
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open('petko_capture', 1);
    req.onupgradeneeded = function (e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
    };
    req.onsuccess = function (e) { CAP.db = e.target.result; resolve(CAP.db); };
    req.onerror = function () { reject(new Error('임시보관함을 열지 못했습니다.')); };
  });
}

function capSave(draft) {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('이 브라우저는 임시보관을 지원하지 않습니다.'));
  return capDbOpen().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('drafts', 'readwrite');
      tx.objectStore('drafts').put(draft);
      tx.oncomplete = function () { resolve(draft); };
      tx.onerror = function () { reject(new Error('임시보관 저장 실패')); };
    });
  });
}

function capList() {
  if (typeof indexedDB === 'undefined') return Promise.resolve([]);
  return capDbOpen().then(function (db) {
    return new Promise(function (resolve) {
      var tx = db.transaction('drafts', 'readonly');
      var req = tx.objectStore('drafts').getAll();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { resolve([]); };
    });
  });
}

function capDelete(id) {
  if (typeof indexedDB === 'undefined') return Promise.resolve(false);
  return capDbOpen().then(function (db) {
    return new Promise(function (resolve) {
      var tx = db.transaction('drafts', 'readwrite');
      tx.objectStore('drafts').delete(id);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { resolve(false); };
    });
  });
}

/* ---------------- 촬영 화면 ---------------- */

function viewCapture() {
  var v = $('#view');
  v.innerHTML = pageHead('인앱 촬영 · 편집', '원터치 촬영 → 자동 음소거·크롭·밝기 → 기기 임시보관 → 휴게 시간에 편집·승인요청',
    '<a class="btn sm" href="#/media/board">4슬롯 상황판</a><a class="btn sm" href="#/manual#manual-capture">사용법</a>') +
    '<div class="grid g2">' +
    '<div class="card"><div class="card-t"><span class="dot"></span>촬영</div>' +
    '<div class="grid g2"><label class="f"><span class="l">아이</span><select id="capDog"></select></label>' +
    '<label class="f"><span class="l">슬롯</span><select id="capSlot">' + CAP_SLOTS.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select></label></div>' +
    '<div class="cap-stage"><video id="capPrev" autoplay muted playsinline></video>' +
    '<div class="cap-hint" id="capHint">[카메라 열기]를 누르면 촬영 화면이 켜집니다.</div></div>' +
    '<div class="row" style="margin-top:10px">' +
    '<button class="btn primary" id="capOpen">📷 카메라 열기</button>' +
    '<button class="btn" id="capRec" disabled>● 녹화 시작</button>' +
    '<button class="btn" id="capShot" disabled>📸 사진</button>' +
    '<label class="btn" style="display:inline-block">파일 선택<input type="file" id="capFile" accept="video/*,image/*" hidden></label>' +
    '</div>' +
    '<div class="muted" style="margin-top:6px">영상은 최대 15초, 세로 4:5로 저장됩니다. 촬영본은 서버에 바로 올라가지 않고 이 기기에만 보관됩니다.</div></div>' +
    '<div class="card"><div class="card-t"><span class="dot"></span>임시보관함 <span class="muted" id="capCount"></span></div>' +
    '<div id="capDrafts" class="cap-drafts"><div class="empty">불러오는 중…</div></div></div></div>';

  var sel = document.querySelector('#capDog');
  if (sel) {
    api('dogs', {}).then(function (d) {
      var dogs = (d && (d.dogs || d.items)) || [];
      sel.innerHTML = dogs.map(function (x) { return '<option value="' + esc(x.dog_id || x.id) + '">' + esc(x.이름 || x.dog_id) + '</option>'; }).join('');
      CAP.dog = dogs.length ? (dogs[0].dog_id || dogs[0].id) : '';
    }).catch(function () { });
  }
  var open = document.querySelector('#capOpen'); if (open) open.onclick = capCameraOpen;
  var rec = document.querySelector('#capRec'); if (rec) rec.onclick = capToggleRecord;
  var shot = document.querySelector('#capShot'); if (shot) shot.onclick = capPhoto;
  var file = document.querySelector('#capFile'); if (file) file.onchange = capFilePick;
  capRenderDrafts();
}

function capCameraOpen() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('이 기기/브라우저에서는 카메라를 열 수 없습니다. [파일 선택]을 사용해 주세요.');
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1080 }, height: { ideal: 1350 } }, audio: true })
    .then(function (s) {
      CAP.stream = s;
      var vid = document.querySelector('#capPrev');
      if (vid) { vid.srcObject = s; vid.play().catch(function () { }); }
      var hint = document.querySelector('#capHint');
      if (hint) hint.textContent = '카메라 준비 완료. [● 녹화 시작] 또는 [📸 사진]을 누르세요.';
      var rb = document.querySelector('#capRec'); if (rb) { rb.disabled = false; rb.textContent = '● 녹화 시작'; }
      var sb = document.querySelector('#capShot'); if (sb) sb.disabled = false;
    }).catch(function (e) {
      toast('카메라를 열지 못했습니다: ' + (e.message || e) + ' · 파일 선택을 사용해 주세요.');
    });
}

function capToggleRecord() {
  if (CAP.rec && CAP.rec.state === 'recording') { CAP.rec.stop(); return; }
  if (!CAP.stream || typeof MediaRecorder === 'undefined') { toast('녹화를 지원하지 않습니다. 파일 선택을 사용해 주세요.'); return; }
  CAP.chunks = [];
  var types = ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  var mime = '';
  for (var i = 0; i < types.length; i++) if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(types[i])) { mime = types[i]; break; }
  try { CAP.rec = mime ? new MediaRecorder(CAP.stream, { mimeType: mime }) : new MediaRecorder(CAP.stream); }
  catch (e) { toast('녹화를 시작할 수 없습니다.'); return; }
  CAP.rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) CAP.chunks.push(ev.data); };
  CAP.rec.onstop = function () {
    var blob = new Blob(CAP.chunks, { type: (CAP.rec && CAP.rec.mimeType) || 'video/webm' });
    capSaveDraft(blob, 'video');
    var rb = document.querySelector('#capRec'); if (rb) rb.textContent = '● 녹화 시작';
    if (CAP.timer) { clearTimeout(CAP.timer); CAP.timer = null; }
  };
  CAP.rec.start();
  var rb2 = document.querySelector('#capRec'); if (rb2) rb2.textContent = '■ 녹화 중지';
  CAP.timer = setTimeout(function () { if (CAP.rec && CAP.rec.state === 'recording') CAP.rec.stop(); }, 15000);
}

function capPhoto() {
  var vid = document.querySelector('#capPrev');
  if (!vid || !vid.videoWidth) { toast('카메라 화면이 아직 준비되지 않았습니다.'); return; }
  var cv = document.createElement('canvas');
  var rect = capCropRect(vid.videoWidth, vid.videoHeight, '4:5');
  cv.width = rect.w; cv.height = rect.h;
  var ctx = cv.getContext('2d');
  ctx.filter = 'brightness(1.05)';
  ctx.drawImage(vid, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  if (cv.toBlob) cv.toBlob(function (blob) { capSaveDraft(blob, 'photo'); }, 'image/jpeg', 0.9);
  else toast('사진 저장을 지원하지 않습니다.');
}

function capFilePick(e) {
  var f = e && e.target && e.target.files ? e.target.files[0] : null;
  if (!f) return;
  capSaveDraft(f, (f.type || '').indexOf('video') >= 0 ? 'video' : 'photo');
}

/** 4:5 크롭 영역(픽셀). 비율은 '4:5','1:1','9:16','원본'. */
function capCropRect(w, h, ratio) {
  prompt;
  var target = ratio === '1:1' ? 1 : ratio === '9:16' ? 9 / 16 : ratio === '원본' ? (w / h) : 4 / 5;
  var cur = w / h, cw, ch, x, y;
  if (cur > target) { ch = h; cw = Math.round(h * target); x = Math.round((w - cw) / 2); y = 0; }
  else { cw = w; ch = Math.round(w / target); x = 0; y = Math.round((h - ch) / 2); }
  return { x: x, y: y, w: cw, h: ch };
}

function capSaveDraft(blob, kind) {
  if (!blob) return;
  var sel = document.querySelector('#capDog');
  var dogId = sel ? sel.value : CAP.dog;
  var slotSel = document.querySelector('#capSlot');
  var slot = slotSel ? slotSel.value : CAP.slot;
  if (!dogId) { toast('아이를 먼저 선택해 주세요'); return; }
  var draft = {
    id: 'CAP' + Date.now() + Math.floor(Math.random() * 900 + 100),
    dog_id: dogId, date: todayStr(), slot: slot, kind: kind,
    blob: blob, size: blob.size || 0, created: new Date().toISOString(),
    edit: { start: 0, end: kind === 'video' ? 15 : 0, mute: true, crop: '4:5', bright: 1.05 },
    comment: '', status: 'draft'
  };
  capSave(draft).then(function () {
    toast('임시보관함에 저장했습니다 · 자동 음소거·크롭·밝기 적용');
    capRenderDrafts();
  }).catch(function (e) {
    CAP.drafts.push(draft);
    toast(e.message + ' (이번 화면에서만 보관됩니다)');
    capRenderDrafts();
  });
}

function capRenderDrafts() {
  capList().then(function (list) {
    CAP.drafts = list || [];
    capPaintDrafts();
  }).catch(function () { capPaintDrafts(); });
}

function capPaintDrafts() {
  var box = document.querySelector('#capDrafts');
  var cnt = document.querySelector('#capCount');
  if (cnt) cnt.textContent = CAP.drafts.length + '건';
  if (!box) return;
  if (!CAP.drafts.length) { box.innerHTML = '<div class="empty">임시보관된 촬영본이 없습니다.</div>'; return; }
  var html = '';
  CAP.drafts.sort(function (a, b) { return a.created < b.created ? 1 : -1; });
  CAP.drafts.forEach(function (d) {
    var url = '';
    try { url = URL.createObjectURL(d.blob); } catch (e) { url = ''; }
    html += '<div class="cap-draft"><div class="cd-thumb">' +
      (d.kind === 'video' ? '<video src="' + url + '" muted playsinline preload="metadata"></video>' : '<img src="' + url + '" alt="">') +
      '</div><div class="cd-main"><b>' + esc(d.dog_id) + ' · ' + esc(capSlotLabel(d.slot)) + '</b>' +
      '<div class="muted">' + esc(String(d.created || '').substring(5, 16).replace('T', ' ')) + ' · ' +
      (d.kind === 'video' ? '영상' : '사진') + (d.size ? ' · ' + Math.round(d.size / 1024) + 'KB' : '') + '</div>' +
      '<div class="muted">음소거 ' + (d.edit && d.edit.mute ? 'ON' : 'OFF') + ' · 크롭 ' + esc(d.edit ? d.edit.crop : '') + '</div></div>' +
      '<div class="cd-act"><button class="btn sm primary" data-cedit="' + esc(d.id) + '">편집</button>' +
      '<button class="btn sm ghost" data-cdel="' + esc(d.id) + '">삭제</button></div></div>';
  });
  box.innerHTML = html;
  var es = document.querySelectorAll('[data-cedit]');
  for (var i = 0; i < es.length; i++) {
    es[i].onclick = function () { capEdit(this.getAttribute('data-cedit')); };
  }
  var ds = document.querySelectorAll('[data-cdel]');
  for (var j = 0; j < ds.length; j++) {
    ds[j].onclick = function () {
      var id = this.getAttribute('data-cdel');
      capDelete(id).then(function () { capRenderDrafts(); toast('삭제했습니다'); });
    };
  }
}

function capSlotLabel(s) {
  for (var i = 0; i < CAP_SLOTS.length; i++) if (CAP_SLOTS[i][0] === s) return CAP_SLOTS[i][1];
  return s;
}

/* ---------------- 편집 ---------------- */

function capEdit(id) {
  var d = null;
  for (var i = 0; i < CAP.drafts.length; i++) if (CAP.drafts[i].id === id) d = CAP.drafts[i];
  if (!d) return;
  var url = '';
  try { url = URL.createObjectURL(d.blob); } catch (e) { }
  var ed = d.edit || { start: 0, end: 15, mute: true, crop: '4:5', bright: 1.05 };
  var html = '<h3>편집 · ' + esc(d.dog_id) + ' / ' + esc(capSlotLabel(d.slot)) + '</h3>' +
    '<div class="cap-editor"><div class="ce-prev">' +
    (d.kind === 'video' ? '<video id="ceVid" src="' + url + '" controls playsinline></video>' : '<img id="ceImg" src="' + url + '" alt="">') +
    '</div><div class="ce-ctl">' +
    (d.kind === 'video' ? '<label class="f"><span class="l">시작(초)</span><input type="range" id="ceStart" min="0" max="15" step="0.1" value="' + (ed.start || 0) + '"><span class="muted" id="ceStartV">' + (ed.start || 0) + '초</span></label>' +
      '<label class="f"><span class="l">끝(초)</span><input type="range" id="ceEnd" min="0.5" max="15" step="0.1" value="' + (ed.end || 15) + '"><span class="muted" id="ceEndV">' + (ed.end || 15) + '초</span></label>' +
      '<label class="f row"><input type="checkbox" id="ceMute"' + (ed.mute ? ' checked' : '') + '> <span>음소거</span></label>' : '') +
    '<label class="f"><span class="l">크롭</span><select id="ceCrop">' +
    ['4:5', '1:1', '9:16', '원본'].map(function (r) { return '<option' + (r === ed.crop ? ' selected' : '') + '>' + r + '</option>'; }).join('') + '</select></label>' +
    '<label class="f"><span class="l">밝기</span><input type="range" id="ceBright" min="0.6" max="1.6" step="0.01" value="' + (ed.bright || 1.05) + '"><span class="muted" id="ceBrightV">' + Math.round((ed.bright || 1.05) * 100) + '%</span></label>' +
    '<label class="f"><span class="l">선생님 한마디</span><textarea id="ceComment" rows="2" maxlength="90" placeholder="보호자에게 보일 코멘트">' + esc(d.comment || '') + '</textarea></label>' +
    '</div></div>' +
    '<div class="foot"><button class="btn" id="ceX">닫기</button><button class="btn" id="ceSave">드래프트 저장</button>' +
    '<button class="btn primary" id="ceSend">승인 요청</button></div>';
  modal(html);
  var x = document.querySelector('#ceX'); if (x) x.onclick = closeModal;
  var st = document.querySelector('#ceStart'), en = document.querySelector('#ceEnd');
  if (st) st.oninput = function () { document.querySelector('#ceStartV').textContent = this.value + '초'; };
  if (en) en.oninput = function () { document.querySelector('#ceEndV').textContent = this.value + '초'; };
  var br = document.querySelector('#ceBright');
  if (br) br.oninput = function () { document.querySelector('#ceBrightV').textContent = Math.round(this.value * 100) + '%'; };
  function readEdit() {
    return {
      start: st ? Number(st.value) : 0, end: en ? Number(en.value) : 0,
      mute: document.querySelector('#ceMute') ? document.querySelector('#ceMute').checked : true,
      crop: document.querySelector('#ceCrop').value, bright: Number(document.querySelector('#ceBright').value)
    };
  }
  var sv = document.querySelector('#ceSave');
  if (sv) sv.onclick = function () {
    d.edit = readEdit(); d.comment = document.querySelector('#ceComment').value;
    capSave(d).then(function () { closeModal(); capRenderDrafts(); toast('드래프트를 저장했습니다'); });
  };
  var sd = document.querySelector('#ceSend');
  if (sd) sd.onclick = function () {
    d.edit = readEdit(); d.comment = document.querySelector('#ceComment').value;
    capExport(d).then(function (blob) {
      return capUpload(blob, d);
    }).then(function (r) {
      return api('media_save', { dog_id: d.dog_id, date: d.date, slot: d.slot, op: 'done', immediate: 1,
                                 media_type: d.kind, url: r.url, 코멘트: d.comment, 처리도구: 'inapp-canvas' });
    }).then(function (res) {
      d.status = 'sent';
      capSave(d).then(function () { });
      closeModal();
      toast('승인 요청을 보냈습니다' + (res && res.승인상태 ? ' · ' + res.승인상태 : ''));
      capRenderDrafts();
    }).catch(function (e) { toast(e.message || '발송에 실패했습니다'); });
  };
}

/** 편집값(구간·크롭·밝기·음소거)을 적용해 다시 인코딩한다. */
function capExport(d, cb) {
  return new Promise(function (resolve, reject) {
    if (!d || !d.blob) { reject(new Error('촬영본이 없습니다.')); return; }
    if (d.kind !== 'video') {
      var img = new Image();
      img.onload = function () {
        var cv = document.createElement('canvas');
        var rect = capCropRect(img.width, img.height, d.edit.crop);
        cv.width = rect.w; cv.height = rect.h;
        var ctx = cv.getContext('2d');
        ctx.filter = 'brightness(' + (d.edit.bright || 1) + ')';
        ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
        if (cv.toBlob) cv.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.92);
        else resolve(d.blob);
      };
      img.onerror = function () { reject(new Error('사진을 읽지 못했습니다.')); };
      try { img.src = URL.createObjectURL(d.blob); } catch (e) { reject(e); }
      return;
    }
    if (typeof MediaRecorder === 'undefined') { resolve(d.blob); return; }
    var vid = document.createElement('video');
    vid.muted = true; vid.playsInline = true; vid.src = URL.createObjectURL(d.blob);
    vid.onloadedmetadata = function () {
      var start = Math.max(0, Number(d.edit.start) || 0);
      var end = Number(d.edit.end) || vid.duration || 15;
      if (end > vid.duration) end = vid.duration;
      if (end <= start) end = Math.min(vid.duration, start + 1);
      var cv = document.createElement('canvas');
      var rect = capCropRect(vid.videoWidth || 720, vid.videoHeight || 900, d.edit.crop);
      cv.width = rect.w; cv.height = rect.h;
      var ctx = cv.getContext('2d');
      var stream = cv.captureStream ? cv.captureStream(30) : null;
      if (!stream) { resolve(d.blob); return; }
      var out = new MediaStream(stream.getVideoTracks());
      try {
        if (!d.edit.mute) {
          /* 원본 오디오 트랙을 그대로 붙인다(음소거 OFF). */
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            var ac = new AC();
            var srcNode = ac.createMediaElementSource(vid);
            var dest = ac.createMediaStreamDestination();
            srcNode.connect(dest);
            var at = dest.stream.getAudioTracks()[0];
            if (at) out.addTrack(at);
          }
        }
      } catch (eA) { }
      var rec;
      try { rec = new MediaRecorder(out, { mimeType: 'video/webm;codecs=vp8' }); }
      catch (e2) { try { rec = new MediaRecorder(out); } catch (e3) { resolve(d.blob); return; } }
      var chunks = [];
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () { resolve(new Blob(chunks, { type: 'video/webm' })); };
      vid.currentTime = start;
      vid.onseeked = function () {
        vid.play();
        rec.start();
        var stopAt = function () {
          if (vid.currentTime >= end || vid.ended) {
            try { rec.stop(); } catch (e4) { }
            vid.pause();
            return;
          }
          requestAnimationFrame(stopAt);
        };
        var draw = function () {
          if (vid.paused && vid.currentTime >= end) return;
          ctx.filter = 'brightness(' + (d.edit.bright || 1) + ')';
          ctx.drawImage(vid, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
          if (vid.currentTime < end && !vid.ended) requestAnimationFrame(draw);
        };
        draw();
        stopAt();
      };
    };
    vid.onerror = function () { reject(new Error('영상을 읽지 못했습니다.')); };
  });
}

function capUpload(blob, d) {
  return new Promise(function (resolve, reject) {
    if (!blob) { reject(new Error('보낼 파일이 없습니다.')); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var name = 'petko_' + (d.dog_id || 'dog') + '_' + d.slot + '_' + Date.now() + (d.kind === 'video' ? '.webm' : '.jpg');
      api('media_upload', { data: fr.result, name: name, mime: blob.type || (d.kind === 'video' ? 'video/webm' : 'image/jpeg') })
        .then(resolve).catch(reject);
    };
    fr.onerror = function () { reject(new Error('파일을 읽지 못했습니다.')); };
    fr.readAsDataURL(blob);
  });
}

/* ---------------- 집중훈련 · 교대휴게/검토 슬롯 ---------------- */

var TP = { date: '', data: null };

function viewTrainingPlan() {
  var v = $('#view');
  v.innerHTML = pageHead('집중훈련 · 교대휴게/검토', '촬영은 집중훈련에, 편집·승인 요청은 휴게·검토 슬롯에',
    '<button class="btn sm primary" id="tpAdd">+ 배정</button><a class="btn sm" href="#/media/board">4슬롯</a>') +
    dateNav('tpDate', state.date) + '<div id="tpBody" class="empty">불러오는 중…</div>';
  bindDateNav('tpDate', viewTrainingPlan);
  TP.date = state.date;
  api('training_plan', { date: state.date }).then(function (d) {
    TP.data = d;
    var html = '<div class="grid g4" style="margin:10px 0">' + stat('집중훈련', d.counts.집중훈련) +
      stat('검토·발송', d.counts.검토발송) + stat('교대휴게', d.counts.휴게) + stat('검수 대기', d.검수대기, d.검수대기 > 0) + '</div>';
    [['집중훈련', '🎯 집중훈련 — 촬영만 누적'], ['검토발송', '🎬 교대 휴게·영상검토/발송'], ['휴게', '☕ 교대 휴게']].forEach(function (g) {
      var list = d[g[0]] || [];
      html += '<div class="card"><div class="card-t"><span class="dot"></span>' + g[1] + '<span class="spacer"></span><span class="muted">' + list.length + '건</span></div>';
      if (!list.length) html += '<div class="empty">배정이 없습니다.</div>';
      else {
        html += '<table><thead><tr><th>시간</th><th>선생님</th><th>아이</th><th>상태</th><th></th></tr></thead><tbody>';
        list.forEach(function (b) {
          html += '<tr><td>' + esc(b.start) + '~' + esc(b.end) + '</td><td><b>' + esc(b.staff) + '</b></td>' +
            '<td>' + esc(b.개체 || '-') + '</td><td>' + esc(b.상태) + '</td>' +
            '<td>' + (d.canEdit ? '<button class="btn sm" data-tdel="' + esc(b.block_id) + '">취소</button>' : '') + '</td></tr>';
        });
        html += '</tbody></table>';
      }
      html += '</div>';
    });
    html += '<div class="card"><div class="card-t"><span class="dot"></span>오늘 4슬롯</div>' +
      (d.슬롯.length ? '<div class="row">' + d.슬롯.map(function (s) {
        return '<span class="chip ' + (s.승인상태 === 'pending' ? 'warn' : s.승인상태 === 'approved' ? 'ok' : 'mini') + '">' +
          esc(s.개체) + ' · ' + esc(s.slotLabel) + ' · ' + esc(s.승인상태 || '-') + '</span>';
      }).join('') + '</div>' : '<div class="empty">오늘 촬영 기록이 없습니다.</div>') + '</div>';
    var box = document.querySelector('#tpBody');
    if (box) box.outerHTML = '<div id="tpBody">' + html + '</div>';
    var dels = document.querySelectorAll('[data-tdel]');
    for (var i = 0; i < dels.length; i++) {
      dels[i].onclick = function () {
        var id = this.getAttribute('data-tdel');
        guard(api('training_block', { op: 'remove', block_id: id })).then(function () { toast('취소했습니다'); viewTrainingPlan(); });
      };
    }
  });
  var add = document.querySelector('#tpAdd');
  if (add) add.onclick = tpAddModal;
}

function tpAddModal() {
  api('staffs', {}).then(function (sd) {
    api('dogs', {}).then(function (dd) {
      var staff = (sd && sd.staff) || [], dogs = (dd && (dd.dogs || dd.items)) || [];
      var html = '<h3>집중훈련 · 휴게 배정</h3>' +
        '<div class="grid g2"><label class="f"><span class="l">구분</span><select id="tpType"><option value="집중훈련">집중훈련(촬영 누적)</option><option value="검토발송">교대휴게·영상검토/발송</option><option value="휴게">교대 휴게</option></select></label>' +
        '<label class="f"><span class="l">선생님</span><select id="tpStaff">' + staff.map(function (s) { return '<option value="' + esc(s.staff_id) + '">' + esc(s.이름) + ' · ' + esc(s.팀 || '') + '</option>'; }).join('') + '</select></label></div>' +
        '<div class="grid g2"><label class="f"><span class="l">시작</span><input type="time" id="tpStart" value="10:30"></label>' +
        '<label class="f"><span class="l">종료</span><input type="time" id="tpEnd" value="11:10"></label></div>' +
        '<label class="f"><span class="l">아이(선택)</span><select id="tpDog"><option value="">(없음)</option>' +
        dogs.map(function (x) { return '<option value="' + esc(x.dog_id || x.id) + '">' + esc(x.이름 || x.dog_id) + '</option>'; }).join('') + '</select></label>' +
        '<div class="foot"><button class="btn" id="tpX">닫기</button><button class="btn primary" id="tpGo">저장</button></div>';
      modal(html);
      var x = document.querySelector('#tpX'); if (x) x.onclick = closeModal;
      var go = document.querySelector('#tpGo');
      if (go) go.onclick = function () {
        guard(api('training_block', { date: TP.date || state.date, 유형: document.querySelector('#tpType').value,
          staff_id: document.querySelector('#tpStaff').value, dog_id: document.querySelector('#tpDog').value,
          start: document.querySelector('#tpStart').value, end: document.querySelector('#tpEnd').value }))
          .then(function () { closeModal(); toast('배정했습니다'); viewTrainingPlan(); });
      };
    });
  });
}

/* 4슬롯 상황판 위에 오늘의 훈련/휴게 요약을 붙인다. */
function v161MediaBoardWrap() {
  viewMediaBoard();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/media/board') !== 0) return;
    var head = document.querySelector('#view .page-h');
    if (!head || document.querySelector('#tpMini')) return;
    api('training_plan', { date: state.date }).then(function (d) {
      if (!d) return;
      head.insertAdjacentHTML('afterend',
        '<div class="card tpm-mini" id="tpMini"><div class="card-t"><span class="dot"></span>오늘 훈련·휴게 슬롯' +
        '<span class="spacer"></span><a class="btn sm" href="#/training-plan">배정/수정</a>' +
        '<button class="btn sm primary" id="tpCapture">📹 인앱 촬영</button></div>' +
        '<div class="row"><span class="chip">🎯 집중훈련 ' + d.counts.집중훈련 + '</span>' +
        '<span class="chip">🎬 검토·발송 ' + d.counts.검토발송 + '</span>' +
        '<span class="chip">☕ 휴게 ' + d.counts.휴게 + '</span>' +
        '<span class="chip ' + (d.검수대기 ? 'warn' : 'ok') + '">검수 대기 ' + d.검수대기 + '</span></div></div>');
      var b = document.querySelector('#tpCapture');
      if (b) b.onclick = function () { location.hash = '#/capture'; };
    }).catch(function () { });
  }, 0);
}

routes.push([/^#\/capture\/?$/, viewCapture, 'capture']);
routes.push([/^#\/training-plan\/?$/, viewTrainingPlan, 'training']);
(function () {
  for (var i = 0; i < routes.length; i++) {
    if (String(routes[i][0]).indexOf('#\\/media\\/board') >= 0) routes[i][1] = v161MediaBoardWrap;
  }
  var side = document.querySelector('#side');
  if (side) {
    var groups = side.querySelectorAll('.side-group');
    if (groups[1] && !side.querySelector('a[href="#/capture"]')) {
      groups[1].insertAdjacentHTML('beforeend', '<a href="#/capture" data-nav="capture">📹 인앱 촬영</a>' +
        '<a href="#/training-plan" data-nav="training">🎯 훈련·휴게 배정</a>');
    }
  }
})();

/* ============================================================
 * v1.6.1 프론트 (E) — 픽드랍 운행자 실시간 위치 · 앱 내 자체 내비 · 카카오/티맵
 * ============================================================ */

var VEH = { data: null, timer: null, markers: {}, nav: null, navTimer: null, layer: null, routeLine: null, follow: false };

function v161DriveLink(service, name, lat, lng) {
  var n = encodeURIComponent(name || '목적지');
  if (service === 'kakao') return 'kakaonavi://navigate?name=' + n + '&x=' + lng + '&y=' + lat + '&coord_type=wgs84&rp=' + n;
  return 'tmap://route?goalname=' + n + '&goalx=' + lng + '&goaly=' + lat;
}
function v161DriveWeb(service, name, lat, lng) {
  if (service === 'kakao') return 'https://map.kakao.com/link/to/' + encodeURIComponent(name || '목적지') + ',' + lat + ',' + lng;
  return 'https://tmap.life/'; /* 티맵 웹은 목적지 프리필을 지원하지 않아 앱 실행 안내로 대체 */
}

function v161VehiclePanelHtml(d) {
  var veh = (d && d.vehicles) || [];
  var html = '<div class="card veh-card" id="vehCard"><div class="card-t"><span class="dot"></span>🚗 실시간 운행 위치' +
    '<span class="spacer"></span><span class="muted">' + esc((d && d.폴링초) || 30) + '초 갱신 · ' + esc(String((d && d.시각) || '').substring(11, 16)) + '</span>' +
    '<button class="btn sm" id="vehRefresh">↻</button></div>';
  if (!veh.length) {
    html += '<div class="empty">운행 기록이 없습니다. 운행자가 [운행 시작]을 누르면 여기에 표시됩니다.</div></div>';
    return html;
  }
  veh.forEach(function (v) {
    var run = v.운행중;
    var stale = v.정지분 !== null && v.정지분 !== undefined ? v.정지분 : null;
    html += '<div class="veh-row' + (run ? ' on' : '') + '">' +
      '<div class="veh-ic">🚗</div><div class="veh-main"><div><b>' + esc(v.호차) + ' · ' + esc(v.담당자) + '</b> ' +
      '<span class="chip ' + (run ? (stale !== null && stale > 5 ? 'warn' : 'ok') : 'mini') + '">' + (run ? (stale !== null ? '운행중 · ' + stale + '분 전 수신' : '운행중') : '운행 종료') + '</span></div>';
    if (v.다음) {
      html += '<div class="muted">다음 ' + esc(v.다음.회차 || '') + ' · <b>' + esc(v.다음.개체) + '</b> ' +
        esc(v.다음.주소 || '') + (v.다음.남은km !== null && v.다음.남은km !== undefined ? ' · ' + v.다음.남은km + 'km / 약 ' + v.다음.eta분 + '분' : '') + '</div>';
    } else {
      html += '<div class="muted">' + (run ? '배정된 다음 목적지가 없습니다.' : '마지막 수신 ' + esc(String(v.시각 || '').substring(5, 16))) + '</div>';
    }
    html += '</div><div class="veh-act">';
    if (v.다음) {
      html += '<button class="btn sm primary" data-nav="' + esc(v.호차) + '">앱 내비</button>' +
        '<a class="btn sm" href="' + esc(v161DriveLink('kakao', v.다음.개체, v.다음.lat, v.다음.lng)) + '">카카오내비</a>' +
        '<a class="btn sm" href="' + esc(v161DriveLink('tmap', v.다음.개체, v.다음.lat, v.다음.lng)) + '">티맵</a>';
    }
    html += '</div></div>';
  });
  html += '<div class="muted" style="margin-top:6px">운행 위치는 업무·운행 중에만 수집되고 퇴근·운행 종료 시 자동 중단됩니다.</div></div>';
  return html;
}

function v161VehLoad() {
  if (!state.token) return;
  api('drive_positions', { date: PD.date || todayStr() }).then(function (d) {
    VEH.data = d;
    var card = document.querySelector('#vehCard');
    if (card) card.outerHTML = v161VehiclePanelHtml(d);
    else {
      var anchor = document.querySelector('#pdNotices') || document.querySelector('.pd-wrap');
      if (anchor && anchor.insertAdjacentHTML) anchor.insertAdjacentHTML('beforebegin', v161VehiclePanelHtml(d));
    }
    var rf = document.querySelector('#vehRefresh'); if (rf) rf.onclick = v161VehLoad;
    var nbs = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < nbs.length; i++) nbs[i].onclick = function () { v161NavStart(this.getAttribute('data-nav')); };
    v161VehMapDraw(d);
  }).catch(function () { });
}

function v161VehMapDraw(d) {
  if (typeof L === 'undefined' || !PD.map) return;
  if (!VEH.layer) VEH.layer = L.layerGroup().addTo(PD.map);
  VEH.layer.clearLayers();
  VEH.markers = {};
  var list = (d && d.vehicles) || [];
  list.forEach(function (v) {
    if (v.lat === null || v.lat === undefined) return;
    var color = PD_VEH_COLOR[v.호차] || '#1F1F1F';
    var mk = L.marker([v.lat, v.lng], {
      icon: L.divIcon({ className: 'pd-ic', html: '<div class="veh-pin" style="--pin:' + color + '">🚗</div>', iconSize: [36, 36], iconAnchor: [18, 18] }),
      zIndexOffset: 900
    });
    mk.bindPopup('<b>🚗 ' + esc(v.호차) + ' · ' + esc(v.담당자) + '</b><br>' +
      (v.운행중 ? '운행중' : '운행 종료') + (v.시각 ? ' · ' + esc(String(v.시각).substring(5, 16)) : '') +
      (v.다음 ? '<br>다음: ' + esc(v.다음.개체) + ' (' + (v.다음.남은km === null ? '-' : v.다음.남은km + 'km') + ')' : ''));
    VEH.layer.addLayer(mk);
    VEH.markers[v.호차] = mk;
  });
  if (VEH.nav) v161NavUpdate();
}

function v161NavStart(vehLabel) {
  var list = (VEH.data && VEH.data.vehicles) || [], v = null;
  for (var i = 0; i < list.length; i++) if (list[i].호차 === vehLabel) v = list[i];
  if (!v) { toast('차량 위치를 찾을 수 없습니다'); return; }
  if (!v.다음) { toast('다음 목적지가 없습니다'); return; }
  VEH.nav = { 호차: v.호차, 다음: v.다음, lastRoute: null, lastKey: '' };
  VEH.follow = true;
  v161NavUpdate(true);
  if (VEH.navTimer) clearInterval(VEH.navTimer);
  VEH.navTimer = setInterval(function () {
    if (!VEH.nav || (location.hash || '').indexOf('#/pickdrop') !== 0) { clearInterval(VEH.navTimer); VEH.navTimer = null; return; }
    v161VehLoad();
  }, 10000);
}

function v161NavStop() {
  VEH.nav = null; VEH.follow = false;
  if (VEH.navTimer) { clearInterval(VEH.navTimer); VEH.navTimer = null; }
  var b = document.querySelector('#navBar'); if (b) b.innerHTML = '';
  if (VEH.routeLine && PD.map) { try { PD.map.removeLayer(VEH.routeLine); } catch (e) { } }
  VEH.routeLine = null;
}

function v161NavUpdate(force) {
  if (!VEH.nav) return;
  var list = (VEH.data && VEH.data.vehicles) || [], v = null;
  for (var i = 0; i < list.length; i++) if (list[i].호차 === VEH.nav.호차) v = list[i];
  if (!v) return;
  if (v.다음) VEH.nav.다음 = v.다음;
  var d = VEH.nav.다음;
  var bar = document.querySelector('#navBar');
  if (!bar) {
    var host = document.querySelector('#view .page-h');
    if (host && host.insertAdjacentHTML) host.insertAdjacentHTML('afterend', '<div id="navBar"></div>');
    bar = document.querySelector('#navBar');
  }
  if (!bar) return;
  var head = '<div class="nav-bar"><div class="nav-i">🧭</div><div class="nav-main"><div class="nav-t">앱 내 자체 내비 · ' + esc(VEH.nav.호차) + '</div>' +
    '<div class="nav-turn" id="navTurn">경로 계산 중…</div>' +
    '<div class="muted" id="navRest">다음 ' + esc(d.개체) + ' · ' + esc(d.주소 || '') + '</div></div>' +
    '<div class="nav-act"><button class="btn sm" id="navFollow">중심 ' + (VEH.follow ? 'ON' : 'OFF') + '</button>' +
    '<a class="btn sm" href="' + esc(v161DriveLink('kakao', d.개체, d.lat, d.lng)) + '">카카오</a>' +
    '<a class="btn sm" href="' + esc(v161DriveLink('tmap', d.개체, d.lat, d.lng)) + '">티맵</a>' +
    '<button class="btn sm ghost" id="navX">종료</button></div></div>';
  bar.innerHTML = head;
  var fx = document.querySelector('#navX'); if (fx) fx.onclick = v161NavStop;
  var ff = document.querySelector('#navFollow');
  if (ff) ff.onclick = function () { VEH.follow = !VEH.follow; v161NavUpdate(true); };

  if (v.lat === null || v.lat === undefined) return;
  var key = v.호차 + '|' + d.stop_id + '|' + Math.round(v.lat * 10000) + ',' + Math.round(v.lng * 10000);
  if (!force && VEH.nav.lastKey === key) {
    v161NavPaintDistance(v, d);
    return;
  }
  VEH.nav.lastKey = key;
  v161OsrmRoute(v, d).then(function (r) {
    if (!r) { v161NavPaintDistance(v, d); return; }
    VEH.nav.lastRoute = r;
    v161NavPaintDistance(v, d, r);
    v161NavDrawLine(r);
    if (VEH.follow && PD.map) {
      try { PD.map.setView([v.lat, v.lng], Math.max(PD.map.getZoom(), 15), { animate: true }); } catch (e) { }
    }
  });
}

function v161NavPaintDistance(v, d, route) {
  var turn = document.querySelector('#navTurn'), rest = document.querySelector('#navRest');
  if (!turn) return;
  var km = d.남은km, min = d.eta분;
  var instr = '직진';
  if (route) {
    km = Math.round((route.distance || 0) / 100) / 10;
    min = Math.max(1, Math.round((route.duration || 0) / 60));
    instr = v161TurnText(route.next);
  } else {
    for (var i = 0; i < ((VEH.data && VEH.data.vehicles) || []).length; i++) {
      var x = VEH.data.vehicles[i];
      if (x.호차 === v.호차 && x.다음) { km = x.다음.남은km; min = x.다음.eta분; }
    }
  }
  turn.innerHTML = '<b>' + esc(instr) + '</b>' + (km !== null && km !== undefined ? ' · <b>' + km + 'km</b> · 약 ' + min + '분' : '');
  rest.innerHTML = '다음 ' + esc(d.개체) + ' · ' + esc(d.주소 || '') + ' · 예정 ' + esc(pdTime(d.예정시각) || '-');
}

function v161TurnText(step) {
  if (!step) return '경로를 따라 직진';
  var m = step.maneuver || {};
  var type = m.type || '', mod = m.modifier || '';
  var road = step.name ? ' (' + step.name + ')' : '';
  var map = {
    'turn': '회전', 'new name': '직진', 'continue': '직진', 'merge': '합류', 'on ramp': '진입',
    'off ramp': '진출', 'fork': '갈림길', 'end of road': '도로 끝', 'roundabout': '회전교차로', 'arrive': '목적지 도착'
  };
  if (type === 'arrive') return '목적지 도착';
  var dir = { 'left': '좌회전', 'right': '우회전', 'slight left': '좌측', 'slight right': '우측',
              'sharp left': '급좌회전', 'sharp right': '급우회전', 'straight': '직진', 'uturn': '유턴' }[mod] || '';
  var dist = step.distance ? ' · ' + Math.round(step.distance) + 'm' : '';
  return (dir || map[type] || '직진') + road + dist;
}

function v161OsrmRoute(from, to) {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  if (from.lat === null || from.lat === undefined || to.lat === null || to.lat === undefined) return Promise.resolve(null);
  var url = PD_OSRM + '/route/v1/driving/' + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat +
    '?overview=full&geometries=geojson&steps=true';
  return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
    var rt = j && j.routes && j.routes[0];
    if (!rt) return null;
    var step = null, legs = rt.legs || [];
    if (legs[0] && legs[0].steps && legs[0].steps.length) step = legs[0].steps[0];
    return { distance: rt.distance, duration: rt.duration, coords: rt.geometry.coordinates, next: step };
  }).catch(function () { return null; });
}

function v161NavDrawLine(r) {
  if (typeof L === 'undefined' || !PD.map || !r || !r.coords) return;
  if (VEH.routeLine) { try { PD.map.removeLayer(VEH.routeLine); } catch (e) { } }
  var pts = [];
  for (var i = 0; i < r.coords.length; i++) pts.push([r.coords[i][1], r.coords[i][0]]);
  VEH.routeLine = L.polyline(pts, { color: '#0E7C66', weight: 6, opacity: 0.85, dashArray: '1 0' }).addTo(PD.map);
}

/* 기존 팝업에 목적지별 카카오/티맵 버튼을 덧붙인다. */
(function () {
  if (typeof pdPopupHtml !== 'function') return;
  var orig = pdPopupHtml;
  pdPopupHtml = function (s) {
    var h = orig(s);
    if (s.lat === null || s.lat === undefined) return h;
    var k = v161DriveLink('kakao', s.개체, s.lat, s.lng), t = v161DriveLink('tmap', s.개체, s.lat, s.lng);
    return h.replace(/<\/div>\s*$/, '') +
      '<div class="row" style="gap:4px;margin-top:4px"><a class="btn sm" href="' + esc(k) + '">카카오내비</a>' +
      '<a class="btn sm" href="' + esc(t) + '">티맵</a>' +
      '<a class="btn sm ghost" href="' + esc(v161DriveWeb('kakao', s.개체, s.lat, s.lng)) + '" target="_blank" rel="noopener">웹지도</a></div></div>';
  };
})();

function v161PickdropWrap() {
  viewPickdrop();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/pickdrop') !== 0) return;
    v161VehLoad();
    if (VEH.timer) clearInterval(VEH.timer);
    VEH.timer = setInterval(function () {
      if ((location.hash || '').indexOf('#/pickdrop') !== 0) { clearInterval(VEH.timer); VEH.timer = null; return; }
      if (typeof document !== 'undefined' && document.hidden) return;
      v161VehLoad();
    }, 30000);
  }, 0);
}

/* 경영포탈에도 차량 요약 카드 */
function v161ExecWrap() {
  viewExec();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/exec') !== 0 && (location.hash || '').indexOf('#/ceo') !== 0) return;
    var head = document.querySelector('#view .page-h') || document.querySelector('#view h1');
    if (!head || document.querySelector('#execVeh')) return;
    head.insertAdjacentHTML('afterend', '<div class="card" id="execVeh"><div class="card-t"><span class="dot"></span>🚗 픽드랍 운행' +
      '<span class="spacer"></span><a class="btn sm" href="#/pickdrop">라이브맵</a></div>' +
      '<div class="muted">오늘 운행 기록을 불러오는 중…</div></div>');
    var box = document.querySelector('#execVeh');
    api('drive_positions', { date: todayStr() }).then(function (d) {
      if (!box) return;
      var veh = (d && d.vehicles) || [];
      var html = '<div class="card-t"><span class="dot"></span>🚗 픽드랍 운행' +
        '<span class="spacer"></span><a class="btn sm" href="#/pickdrop">라이브맵</a></div>';
      if (!veh.length) html += '<div class="muted">오늘 운행 기록이 없습니다.</div>';
      else html += '<div class="row">' + veh.map(function (v) {
        return '<span class="chip ' + (v.운행중 ? 'ok' : 'mini') + '">🚗 ' + esc(v.호차) + ' · ' + esc(v.담당자) +
          (v.다음 ? ' → ' + esc(v.다음.개체) + (v.다음.eta분 ? ' ' + v.다음.eta분 + '분' : '') : '') + '</span>';
      }).join('') + '</div>';
      box.innerHTML = html;
    }).catch(function () {
      setTimeout(function () {
        api('drive_positions', { date: todayStr() }).then(function (d) {
          var veh = (d && d.vehicles) || [];
          if (!box) return;
          box.innerHTML = '<div class="card-t"><span class="dot"></span>🚗 픽드랍 운행' +
            '<span class="spacer"></span><a class="btn sm" href="#/pickdrop">라이브맵</a></div>' +
            (veh.length ? '<div class="row">' + veh.map(function (v) {
              return '<span class="chip ' + (v.운행중 ? 'ok' : 'mini') + '">🚗 ' + esc(v.호차) + ' · ' + esc(v.담당자) + '</span>';
            }).join('') + '</div>' : '<div class="muted">오늘 운행 기록이 없습니다.</div>');
        }).catch(function () {
          if (box) box.innerHTML = '<div class="card-t"><span class="dot"></span>🚗 픽드랍 운행</div><div class="muted">운행 정보를 불러오지 못했습니다. 새로고침해 주세요.</div>';
        });
      }, 1500);
    });
  }, 0);
}

(function () {
  for (var i = 0; i < routes.length; i++) {
    var src = String(routes[i][0]);
    if (src.indexOf('#\\/pickdrop') >= 0) routes[i][1] = v161PickdropWrap;
    if (src.indexOf('#\\/exec') >= 0) routes[i][1] = v161ExecWrap;
  }
})();

/* ============================================================
 * v1.6.1 프론트 (F) — 마스터 동기화/CSV · 견주 상세(스토어·채팅·동의) · PB
 * ============================================================ */

/* ---------------- 마스터 툴바 ---------------- */

function v161MasterView() {
  viewMaster();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/master') !== 0) return;
    var head = document.querySelector('#view .page-h');
    if (!head || document.querySelector('#msSyncBar')) return;
    head.insertAdjacentHTML('afterend',
      '<div class="card ms-toolbar" id="msSyncBar"><div class="card-t"><span class="dot"></span>시트 · 엑셀 양방향' +
      '<span class="spacer"></span><span class="muted">앞자리 0·날짜 보존(UTF-8 BOM)</span></div>' +
      '<div class="row">' +
      '<button class="btn sm primary" id="msSync">↻ 시트 즉시 동기화</button>' +
      '<button class="btn sm" id="msExport">⬇ CSV 내려받기</button>' +
      '<button class="btn sm" id="msImport">⬆ CSV 올리기</button>' +
      '<button class="btn sm" id="msValid">▣ 시트 드롭다운 적용</button>' +
      '<span class="spacer"></span><span class="muted" id="msSyncInfo"></span></div></div>');
    var s = document.querySelector('#msSync'); if (s) s.onclick = v161MasterSync;
    var ex = document.querySelector('#msExport'); if (ex) ex.onclick = v161MasterExport;
    var im = document.querySelector('#msImport'); if (im) im.onclick = v161MasterImport;
    var va = document.querySelector('#msValid'); if (va) va.onclick = v161MasterValidation;
  }, 0);
}

function v161MasterSync() {
  var info = document.querySelector('#msSyncInfo');
  if (info) info.textContent = '동기화 중…';
  guard(api('master_sync', { table: MASTER_TABLE })).then(function (r) {
    var keys = [];
    for (var k in (r.counts || {})) if (r.counts.hasOwnProperty(k)) keys.push(k + ' ' + r.counts[k]);
    toast('시트 즉시 동기화 완료 · ' + keys.slice(0, 4).join(' · '));
    if (info) info.textContent = '동기화 ' + String(r.시각 || '').substring(11, 19);
    cacheBust('');
    loadMaster();
  });
}

function v161MasterExport() {
  guard(api('master_export', { table: MASTER_TABLE })).then(function (r) {
    if (!r || !r.csv) { toast('내보낼 데이터가 없습니다'); return; }
    try {
      var blob = new Blob([r.csv], { type: 'text/csv;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = r.filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast(r.rows + '행 CSV를 내려받았습니다 · 엑셀에서 바로 열립니다');
    } catch (e) {
      modal('<h3>CSV</h3><div class="muted">' + esc(r.filename) + '</div><textarea rows="12" style="width:100%">' + esc(r.csv) + '</textarea>' +
        '<div class="foot"><button class="btn" id="cexCsv">닫기</button></div>');
      var x = document.querySelector('#cexCsv'); if (x) x.onclick = closeModal;
    }
  });
}

function v161MasterImport() {
  modal('<h3>CSV · 엑셀 일괄 올리기</h3>' +
    '<div class="muted">[⬇ CSV 내려받기]로 받은 양식에 값을 채워 올리면 됩니다. 최대 500행 · ' + esc(MASTER_TABLE) + '</div>' +
    '<label class="f"><span class="l">파일</span><input type="file" id="miFile" accept=".csv,text/csv"></label>' +
    '<label class="f"><span class="l">또는 붙여넣기</span><textarea id="miText" rows="6" placeholder="헤더 포함 CSV"></textarea></label>' +
    '<div class="foot"><button class="btn" id="miX">닫기</button><button class="btn primary" id="miGo">반영</button></div>');
  var x = document.querySelector('#miX'); if (x) x.onclick = closeModal;
  var file = document.querySelector('#miFile');
  if (file) file.onchange = function () {
    var f = file.files && file.files[0];
    if (!f) return;
    var fr = new FileReader();
    fr.onload = function () { var t = document.querySelector('#miText'); if (t) t.value = fr.result; };
    fr.readAsText(f, 'utf-8');
  };
  var go = document.querySelector('#miGo');
  if (go) go.onclick = function () {
    var csv = document.querySelector('#miText').value;
    if (!csv.trim()) { toast('CSV 내용이 없습니다'); return; }
    guard(api('master_import', { table: MASTER_TABLE, csv: csv })).then(function (r) {
      closeModal();
      toast('반영 완료 · 신규 ' + r.created + ' · 수정 ' + r.updated + ' · 건너뜀 ' + r.skipped);
      if (r.errors && r.errors.length) {
        modal('<h3>일부 행 오류</h3><div class="muted">' + r.errors.length + '건</div><table><thead><tr><th>행</th><th>키</th><th>오류</th></tr></thead><tbody>' +
          r.errors.map(function (e) { return '<tr><td>' + e.row + '</td><td>' + esc(e.id) + '</td><td>' + esc(e.error) + '</td></tr>'; }).join('') +
          '</tbody></table><div class="foot"><button class="btn" id="miErrX">닫기</button></div>');
        var e2 = document.querySelector('#miErrX'); if (e2) e2.onclick = closeModal;
      }
      cacheBust(''); loadMaster();
    });
  };
}

function v161MasterValidation() {
  guard(api('master_validation', {})).then(function (r) {
    toast('시트 드롭다운 ' + r.applied + '개 열 적용');
    var skipped = (r.details || []).filter(function (x) { return x.error; });
    if (skipped.length) toast('일부 열은 시트 권한/형식 때문에 건너뛰었습니다', 3000);
  });
}

/* ---------------- 견주 상세 — 스토어·채팅·동의 이력 ---------------- */

function v161OwnerView(id) {
  viewOwner(id);
  var v = $('#view');
  if (v && v.insertAdjacentHTML) v.insertAdjacentHTML('beforeend', '<div id="owAct" class="empty">활동 불러오는 중…</div>');
  v161OwnerActivity(id, '');
}

function v161OwnerActivity(ownerId, dogId) {
  var wx = GNOTE.weather || {};
  api('owner_activity', { owner_id: ownerId, wx: wx }).then(function (d) {
    var box = document.querySelector('#owAct');
    if (!box || !d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>견주 활동 · 스토어/채팅/동의' +
      '<span class="spacer"></span><a class="btn sm" href="#/chat?room=' + esc(d.chat.room_id) + '">채팅 열기</a></div>' +
      '<div class="grid g4" style="margin-bottom:8px">' + stat('미결제', money(d.미결제합계) + '원', d.미결제합계 > 0) +
      stat('스토어 활동', d.store.length + '건') + stat('채팅 안읽음', d.chat.안읽음, d.chat.안읽음 > 0) +
      stat('동의서', d.consents.length + '건') + '</div>' +
      '<div class="grid g4" style="margin-bottom:8px">' +
      stat('바우처 잔여', (d.vouchers || []).filter(function (x) { return x.상태 === '사용중'; }).reduce(function (a, b) { return a + b.잔여; }, 0) + '회') +
      stat('사용가능 쿠폰', (d.coupons || []).filter(function (x) { return x.상태 === '발행'; }).length) +
      stat('카톡 이력', (d.kakaoTotal || 0) + '건') +
      stat('결제', (d.pays || []).length + '건') + '</div>';

    if (d.추천 && d.추천.length) {
      html += '<div class="muted" style="margin:6px 0 2px">추천 매칭</div><div class="row">';
      d.추천.forEach(function (r) {
        html += '<span class="chip">' + esc(r.개체) + ' · ' + (r.items.length ? esc(r.items[0].품목명) + ' 외 ' + r.items.length : '매칭 없음') + '</span>';
      });
      html += '</div>';
    }

    html += '<div class="muted" style="margin:10px 0 2px">바우처 · 쿠폰</div>';
    var vlist = (d.vouchers || []).filter(function (x) { return x.상태 !== '취소'; });
    if (!vlist.length) html += '<div class="empty">보유 바우처가 없습니다.</div>';
    else html += '<div class="row">' + vlist.map(function (v) {
      return '<span class="chip ' + (v.상태 !== '사용중' ? 'mini' : (v.경고 ? 'warn' : 'ok')) + '">' + esc(v.개체) + ' · ' + esc(v.서비스) + ' ' + v.잔여 + '/' + v.총횟수 + '회' + (v.만료일 ? ' · ~' + esc(v.만료일) : '') + '</span>';
    }).join('') + '</div>';
    var clist = (d.coupons || []).filter(function (x) { return x.상태 === '발행'; });
    if (clist.length) html += '<div class="row" style="margin-top:6px">' + clist.map(function (c) {
      return '<span class="chip ok">🏷 ' + esc(c.명칭) + ' · ' + esc(c.할인표시) + ' · ' + esc(c.코드) + '</span>';
    }).join('') + '</div>';
    else html += '<div class="muted" style="margin-top:4px">사용 가능한 쿠폰이 없습니다. <a href="#/coupon">쿠폰 발행</a></div>';

    html += '<div class="muted" style="margin:10px 0 2px">카톡 상담/소통 이력</div>';
    html += '<div class="row" style="margin-bottom:6px"><button class="btn sm primary" id="owKakao">💬 카톡 대화내역(.txt) 가져오기</button>' +
      '<span class="muted">' + (d.kakaoTotal || 0) + '건 저장됨</span></div>';
    if (!(d.kakao || []).length) html += '<div class="empty">가져온 카톡 이력이 없습니다.</div>';
    else html += '<div class="ow-chat">' + d.kakao.slice(0, 8).map(function (k) {
      return '<div class="cm-line"><span class="muted">' + esc(k.날짜 + ' ' + k.시각) + ' · ' + esc(k.발신자) + '</span> ' +
        (k.유형 && k.유형 !== '텍스트' ? '<span class="chip mini">' + esc(k.유형) + '</span> ' : '') + esc(String(k.내용 || '').replace(/\n/g, ' ').substring(0, 80)) + '</div>';
    }).join('') + '</div>';

    html += '<div class="muted" style="margin:10px 0 2px">스토어 활동(추천·장바구니·구매)</div>';
    if (!d.store.length) html += '<div class="empty">스토어 활동이 없습니다.</div>';
    else {
      html += '<table><thead><tr><th>시각</th><th>유형</th><th>개체</th><th>상품</th><th>금액</th></tr></thead><tbody>';
      d.store.slice(0, 12).forEach(function (s) {
        html += '<tr><td>' + esc(String(s.시각).substring(5, 16)) + '</td><td>' + storeChip(s.유형) + '</td>' +
          '<td>' + esc(s.개체 || s.dog_id) + '</td><td>' + esc(s.품목명 || s.sku) + '</td><td>' + (s.금액 ? money(s.금액) + '원' : '-') + '</td></tr>';
      });
      html += '</tbody></table>';
    }

    html += '<div class="muted" style="margin:10px 0 2px">장바구니 · 결제</div>';
    if (!d.cart.length) html += '<div class="empty">장바구니 이력이 없습니다.</div>';
    else {
      html += '<table><thead><tr><th>날짜</th><th>개체</th><th>항목</th><th>금액</th><th>상태</th></tr></thead><tbody>';
      d.cart.slice(0, 10).forEach(function (c) {
        html += '<tr><td>' + esc(c.날짜) + '</td><td>' + esc(c.개체) + '</td><td>' + esc(c.항목명) + '</td>' +
          '<td>' + money(c.금액) + '원</td><td>' + esc(c.상태) + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    if (d.pays && d.pays.length) {
      html += '<div class="muted" style="margin:10px 0 2px">결제 내역 (항목별)</div>';
      d.pays.slice(0, 5).forEach(function (p) {
        html += '<div class="gp-row"><div class="row"><b>' + esc(String(p.결제시각).substring(0, 16)) + '</b>' +
          '<span class="chip mini">' + esc(p.결제수단) + '</span>' + (p.개체 ? '<span class="chip mini">' + esc(p.개체) + '</span>' : '') +
          '<span class="spacer"></span><b>' + money(p.금액) + '원</b></div>' +
          '<div class="muted">정가 ' + money(p.정가합계) + ' · 할인 ' + money(p.할인액) + '원</div>' +
          payItemsHtml(p.항목) + '</div>';
      });
    }

    html += '<div class="muted" style="margin:10px 0 2px">보호자 상담 채팅</div>';
    if (!d.chat.messages.length) html += '<div class="empty">아직 대화가 없습니다. <a href="#/chat?room=' + esc(d.chat.room_id) + '">첫 메시지 보내기</a></div>';
    else {
      html += '<div class="ow-chat">' + d.chat.messages.slice(-4).map(function (m) {
        return '<div class="cm-line' + (m.내가보냄 ? ' mine' : '') + '"><b>' + esc(m.보낸이) + '</b> ' + esc(m.본문 || '[' + (m.카드 && m.카드.title || '카드') + ']') + '</div>';
      }).join('') + '</div>';
    }

    if (d.consents.length) {
      html += '<div class="muted" style="margin:10px 0 2px">미용 동의서</div><div class="row">' +
        d.consents.map(function (c) { return '<span class="chip ok">' + esc(c.개체) + ' · ' + esc(c.서명자명 || '') + ' · ' + esc(String(c.서명시각 || c.날짜).substring(0, 10)) + '</span>'; }).join('') + '</div>';
    }

    html += '<div class="row" style="margin-top:10px"><button class="btn sm primary" id="owLink">펫코노트 링크</button>' +
      '<button class="btn sm" id="owStore">스토어 추천 새로고침</button>' +
      '<a class="btn sm" href="#/cart">장바구니</a></div></div>';
    box.outerHTML = '<div id="owAct">' + html + '</div>';
    var kk = document.querySelector('#owKakao');
    if (kk) kk.onclick = function () { v161KakaoImportModal(ownerId, ''); };
    var lk = document.querySelector('#owLink');
    if (lk) lk.onclick = function () {
      guard(api('guardian_link', { owner_id: ownerId })).then(function (r) {
        modal('<h3>펫코노트 링크</h3><div class="muted">' + esc(r.owner_id) + '</div>' +
          '<textarea rows="3" style="width:100%" id="owLinkTxt" readonly>' + esc(r.url) + '</textarea>' +
          '<div class="muted">보호자에게 보내면 알림장·스토어·채팅이 열립니다.</div>' +
          '<div class="foot"><button class="btn" id="owLinkX">닫기</button></div>');
        var x = document.querySelector('#owLinkX'); if (x) x.onclick = closeModal;
      });
    };
    var st = document.querySelector('#owStore');
    if (st) st.onclick = function () { v161Weather(true).then(function (w) { v161OwnerActivity(ownerId, dogId); }); };
  }).catch(function (e) { toast(e.message || '활동을 불러오지 못했습니다'); });
}

function storeChip(t) {
  var cls = t === '구매' ? 'ok' : (t === '장바구니' ? 'warn' : 'mini');
  return '<span class="chip ' + cls + '">' + esc(t) + '</span>';
}

/* ---------------- 카톡 대화내역 가져오기 ---------------- */

function v161KakaoImportModal(ownerId, dogId) {
  KAK = { ownerId: ownerId, dogId: dogId, items: [], previews: [], results: [] };
  var html = '<h3>💬 카톡 대화내역 가져오기</h3>' +
    '<div class="muted">카카오톡 [대화 내보내기] .txt 파일을 <b>여러 개 한 번에</b> 선택할 수 있습니다. 파일마다 대화상대를 자동 인식해 보호자를 매칭합니다.</div>' +
    '<label class="f"><span class="l">.txt 파일 (여러 개 선택 가능)</span><input type="file" id="kiFile" accept=".txt,text/plain" multiple></label>' +
    '<label class="f"><span class="l">또는 붙여넣기</span><textarea id="kiText" rows="4" placeholder="○○○ 님과 카카오톡 대화\n--------------- 2026년 3월 5일 화요일 ---------------\n오후 2:33, 김서연 : 안녕하세요"></textarea></label>' +
    '<div id="kiPreview" class="muted"></div>' +
    '<div class="foot"><button class="btn" id="kiX">닫기</button><button class="btn" id="kiParse">미리보기</button>' +
    '<button class="btn primary" id="kiGo">일괄 저장</button></div>';
  modal(html);
  var x = document.querySelector('#kiX'); if (x) x.onclick = closeModal;
  var file = document.querySelector('#kiFile');
  if (file) file.onchange = function () { v161KakaoReadFiles(file.files); };
  var pv = document.querySelector('#kiParse');
  if (pv) pv.onclick = function () {
    var ta = document.querySelector('#kiText');
    if (ta && ta.value.trim()) { KAK.items.push({ name: '붙여넣기', text: ta.value }); ta.value = ''; }
    v161KakaoPreviewAll();
  };
  var go = document.querySelector('#kiGo');
  if (go) go.onclick = function () {
    var ta2 = document.querySelector('#kiText');
    if (ta2 && ta2.value.trim()) { KAK.items.push({ name: '붙여넣기', text: ta2.value }); ta2.value = ''; }
    v161KakaoSaveAll();
  };
}

var KAK = { ownerId: '', dogId: '', items: [], previews: [], results: [] };

function v161KakaoReadFiles(list) {
  if (!list || !list.length) return;
  var i = 0;
  function next() {
    if (i >= list.length) { v161KakaoPreviewAll(); return; }
    var f = list[i++];
    var fr = new FileReader();
    fr.onload = function () { KAK.items.push({ name: f.name || ('kakao' + KAK.items.length + '.txt'), text: String(fr.result || '') }); next(); };
    fr.onerror = function () { next(); };
    fr.readAsText(f, 'utf-8');
  }
  next();
}

function v161KakaoPreviewAll() {
  var box = document.querySelector('#kiPreview');
  if (!KAK.items.length) { if (box) box.textContent = '파일을 선택하거나 내용을 붙여넣어 주세요.'; return; }
  if (box) box.innerHTML = '<div class="muted">대화상대 확인 중…</div>';
  KAK.previews = [];
  var i = 0;
  function next() {
    if (i >= KAK.items.length) { v161KakaoPaintPreview(); return; }
    var it = KAK.items[i++];
    guard(api('kakao_parse', { text: it.text })).then(function (r) {
      KAK.previews.push({ name: it.name, text: it.text, p: r || {} });
      next();
    }).catch(function () { KAK.previews.push({ name: it.name, text: it.text, p: { count: 0, error: '파싱 실패' } }); next(); });
  }
  next();
}

function v161KakaoPaintPreview() {
  var box = document.querySelector('#kiPreview');
  if (!box) return;
  if (!KAK.previews.length) { box.textContent = '미리보기 결과가 없습니다.'; return; }
  var html = '<div class="muted" style="margin:8px 0 4px">' + KAK.previews.length + '개 파일 · 자동 매칭 결과</div>';
  KAK.previews.forEach(function (pv, idx) {
    var p = pv.p || {};
    var kinds = [];
    for (var k in (p.kinds || {})) if (p.kinds.hasOwnProperty(k)) kinds.push(k + ' ' + p.kinds[k]);
    html += '<div class="gp-row"><div class="row"><b>' + esc(pv.name) + '</b>' +
      '<span class="chip mini">' + (p.count || 0) + '건</span>' +
      (p.counterpart ? '<span class="chip">' + esc(p.counterpart) + '</span>' : '<span class="chip warn">대화상대 미확인</span>') +
      '<span class="spacer"></span><span class="muted">' + esc(p.from || '') + ' ~ ' + esc(p.to || '') + '</span></div>' +
      '<div class="muted">' + (kinds.length ? '발송 정보: ' + esc(kinds.join(', ')) + ' · ' : '') +
      (p.matched ? '→ <b>' + esc(p.matched.이름) + '</b> 보호자 자동 매칭' : '→ 보호자를 직접 선택하세요') + '</div>' +
      (KAK.ownerId || p.matched ? '' :
        '<label class="f"><span class="l">보호자 연결</span><select data-kaksel="' + idx + '"><option value="">선택</option>' +
        (p.candidates || []).map(function (c) { return '<option value="' + esc(c.owner_id) + '">' + esc(c.이름) + ' · ' + esc(c.match) + '</option>'; }).join('') +
        '</select></label>') +
      '</div>';
  });
  box.innerHTML = html;
  if (!KAK.ownerId) {
    var sels = document.querySelectorAll('[data-kaksel]');
    for (var i = 0; i < sels.length; i++) {
      sels[i].onchange = function () {
        var idx = Number(this.getAttribute('data-kaksel'));
        if (KAK.previews[idx]) KAK.previews[idx].selected = this.value;
      };
    }
  }
}

function v161KakaoSaveAll() {
  if (!KAK.previews.length && KAK.items.length) { v161KakaoPreviewAll(); setTimeout(v161KakaoSaveAll, 300); return; }
  if (!KAK.previews.length) { toast('먼저 파일을 선택하거나 내용을 붙여넣어 주세요'); return; }
  var added = 0, skipped = 0, need = [];
  var i = 0;
  function next() {
    if (i >= KAK.previews.length) {
      var msg = '카톡 ' + added + '건 저장' + (skipped ? ' · 중복 ' + skipped + '건' : '');
      if (need.length) msg += ' · 보호자 미연결 ' + need.length + '개';
      closeModal();
      toast(msg, 3600);
      if (location.hash.indexOf('#/owners/') === 0) v161OwnerActivity(KAK.ownerId || '', '');
      else if (location.hash.indexOf('#/dogs/') === 0) route();
      return;
    }
    var pv = KAK.previews[i++];
    var p = pv.p || {};
    var oid = KAK.ownerId || pv.selected || (p.matched && p.matched.owner_id) || '';
    if (!oid) { need.push(pv.name); next(); return; }
    guard(api('kakao_import', { owner_id: oid, dog_id: KAK.dogId || '', text: pv.text, filename: pv.name }))
      .then(function (r) {
        if (r && r.needs_owner) need.push(pv.name);
        else { added += (r.added || 0); skipped += (r.skipped || 0); }
        next();
      }).catch(function (e) { KAK.results.push({ name: pv.name, error: e.message }); next(); });
  }
  next();
}

/* 개체 화면 — 견주 활동/스토어 링크 */
function v161DogView(id) {
  viewDog(id);
  var v = $('#view');
  if (v && v.insertAdjacentHTML) v.insertAdjacentHTML('beforeend', '<div id="dogAct"></div>');
  api('dog', { id: id }).then(function (d) {
    if (!d || !d.dog) return;
    var ownerId = d.dog.owner_id;
    api('owner_activity', { owner_id: ownerId }).then(function (a) {
      var box = document.querySelector('#dogAct');
      if (!box) return;
      var mine = (a.store || []).filter(function (s) { return s.dog_id === id; });
      var vdog = (a.vouchers || []).filter(function (x) { return x.dog_id === id && x.상태 === '사용중'; });
      var cd = (a.coupons || []).filter(function (x) { return x.상태 === '발행'; });
      var pdog = (a.pays || []).filter(function (p) { return p.dog_id === id; });
      var html = '<div class="card"><div class="card-t"><span class="dot"></span>이 아이 바우처·쿠폰·결제</div>' +
        '<div class="row"><a class="btn sm" href="#/owners/' + esc(ownerId) + '">견주 상세</a>' +
        '<a class="btn sm" href="#/chat?room=' + esc(a.chat.room_id) + '">보호자 채팅</a>' +
        '<a class="btn sm" href="#/cart">장바구니</a>' +
        '<a class="btn sm" href="#/voucher">바우처</a>' +
        '<button class="btn sm primary" id="dogKakao">💬 카톡 가져오기</button>' +
        '<span class="spacer"></span><span class="muted">스토어 ' + mine.length + '건 · 동의서 ' + (a.consents || []).filter(function (c) { return c.dog_id === id; }).length + '건</span></div>' +
        '<div class="row" style="margin-top:6px">' +
        (vdog.length ? vdog.map(function (v) { return '<span class="chip ' + (v.경고 ? 'warn' : 'ok') + '">' + esc(v.서비스) + ' ' + v.잔여 + '/' + v.총횟수 + '회</span>'; }).join('') : '<span class="muted">바우처 없음</span>') +
        (cd.length ? cd.map(function (c) { return '<span class="chip ok">🏷 ' + esc(c.명칭) + ' ' + esc(c.할인표시) + '</span>'; }).join('') : '') + '</div>';
      if (mine.length) {
        html += '<div class="row" style="margin-top:8px">' + mine.slice(0, 6).map(function (s) {
          return '<span class="chip mini">' + esc(s.유형) + ' · ' + esc(s.품목명 || s.sku) + '</span>';
        }).join('') + '</div>';
      } else html += '<div class="muted" style="margin-top:6px">아직 스토어 활동이 없습니다.</div>';
      if (pdog.length) {
        html += '<div class="muted" style="margin:8px 0 2px">결제 내역 (항목별)</div>';
        pdog.slice(0, 3).forEach(function (p) {
          html += '<div class="gp-row"><div class="row"><b>' + esc(String(p.결제시각).substring(0, 16)) + '</b>' +
            '<span class="chip mini">' + esc(p.결제수단) + '</span><span class="spacer"></span><b>' + money(p.금액) + '원</b></div>' +
            '<div class="muted">정가 ' + money(p.정가합계) + ' · 할인 ' + money(p.할인액) + '원</div>' + payItemsHtml(p.항목) + '</div>';
        });
      }
      var kk2 = (a.kakao || []).filter(function (k) { return !k.dog_id || k.dog_id === id; });
      if (kk2.length) html += '<div class="muted" style="margin:8px 0 2px">카톡 이력</div><div class="ow-chat">' + kk2.slice(0, 4).map(function (k) {
        return '<div class="cm-line"><span class="muted">' + esc(k.날짜 + ' ' + k.시각 + ' · ' + k.발신자) + '</span> ' + esc(String(k.내용 || '').substring(0, 60)) + '</div>';
      }).join('') + '</div>';
      html += '</div>';
      box.innerHTML = html;
      var bk = document.querySelector('#dogKakao');
      if (bk) bk.onclick = function () { v161KakaoImportModal(ownerId, id); };
    }).catch(function () { });
  }).catch(function () { });
}

/* 장바구니 — 보호자 묶음마다 [견주 상세] 링크 */
function v161CartWrap() {
  viewCart();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/cart') !== 0) return;
    var body = document.querySelector('#cartBody');
    if (!body) return;
    var obs = null;
    try {
      if (typeof MutationObserver !== 'undefined') {
        obs = new MutationObserver(function () { v161CartLinks(); });
        obs.observe(body, { childList: true, subtree: true });
      }
    } catch (e) { obs = null; }
    setTimeout(v161CartLinks, 300);
  }, 0);
}

function v161CartLinks() {
  var pays = document.querySelectorAll('[data-pay]');
  for (var i = 0; i < pays.length; i++) {
    var btn = pays[i], oid = btn.getAttribute('data-pay');
    var card = btn.closest ? btn.closest('.card') : null;
    if (!card || !oid) continue;
    if (card.querySelector('[data-owlink]')) continue;
    var a = document.createElement('a');
    a.className = 'btn sm';
    a.setAttribute('data-owlink', oid);
    a.setAttribute('href', '#/owners/' + oid);
    a.textContent = '견주 상세';
    if (btn.parentNode) btn.parentNode.insertBefore(a, btn);
  }
}

/* 재고 화면 — PB/콜라보 배지 */
function v161InventoryWrap() {
  viewInventory();
  setTimeout(function () {
    if ((location.hash || '').indexOf('#/inventory') !== 0) return;
    var head = document.querySelector('#view .page-h');
    if (!head || document.querySelector('#invPb')) return;
    api('pb_list', {}).then(function (d) {
      var items = (d && d.items) || [];
      var html = '<div class="card" id="invPb"><div class="card-t"><span class="dot"></span>PB · 온라인 콜라보' +
        '<span class="spacer"></span><a class="btn sm" href="#/master?table=sku">상품 등록/수정</a></div>';
      if (!items.length) html += '<div class="muted">아직 PB·콜라보 상품이 없습니다. 마스터에서 구분을 지정해 등록하세요.</div>';
      else html += '<div class="row">' + items.slice(0, 12).map(function (x) {
        return '<span class="chip ' + (x.구분 === '온라인 콜라보' ? 'warn' : 'ok') + '">' + esc(x.구분) + ' · ' + esc(x.품목명) + (x.협업브랜드 ? ' · ' + esc(x.협업브랜드) : '') + '</span>';
      }).join('') + '</div></div>';
      head.insertAdjacentHTML('afterend', html);
    }).catch(function () { });
  }, 0);
}

(function () {
  for (var i = 0; i < routes.length; i++) {
    var src = String(routes[i][0]);
    if (src.indexOf('#\\/master') >= 0) routes[i][1] = v161MasterView;
    if (src.indexOf('#\\/owners\\/([^/]+)\\/?$') >= 0 && src.indexOf('edit') < 0) routes[i][1] = v161OwnerView;
    if (src.indexOf('#\\/dogs\\/([^/]+)\\/?$') >= 0 && src.indexOf('edit') < 0) routes[i][1] = v161DogView;
    if (src.indexOf('#\\/cart') >= 0) routes[i][1] = v161CartWrap;
    if (src.indexOf('#\\/inventory') >= 0) routes[i][1] = v161InventoryWrap;
  }
})();

/* ============================================================
 * v1.6.1 프론트 (G) — 바우처(회차권) · 인앱 쿠폰 · 결제 항목 상세
 * ============================================================ */

var VC = { dogId: '', service: '', vouchers: [], coupons: [] };

/* ---------------- 바우처 화면 ---------------- */

function viewVoucher() {
  var v = $('#view');
  v.innerHTML = pageHead('바우처 · 회차권', '개체별 서비스 횟수 · 잔여 · 만료 · 차감/재결제',
    '<button class="btn sm primary" id="vcAdd">+ 바우처 발행</button><a class="btn sm" href="#/manual#manual-voucher">사용법</a>') +
    '<div class="row" style="margin-bottom:8px"><select id="vcDog" style="max-width:220px"><option value="">전체 아이</option></select>' +
    '<span id="vcSvc" class="row" style="gap:4px"></span><span class="spacer"></span><span class="muted" id="vcSum"></span></div>' +
    '<div id="vcBody" class="empty">불러오는 중…</div>';
  api('dogs', {}).then(function (d) {
    var dogs = (d && (d.dogs || d.items)) || [];
    var sel = document.querySelector('#vcDog');
    if (sel) {
      sel.innerHTML = '<option value="">전체 아이</option>' + dogs.map(function (x) {
        return '<option value="' + esc(x.dog_id || x.id) + '">' + esc(x.이름 || x.dog_id) + '</option>';
      }).join('');
      sel.onchange = function () { VC.dogId = this.value; v161VoucherLoad(); };
    }
  });
  var add = document.querySelector('#vcAdd');
  if (add) add.onclick = function () { v161VoucherModal(null); };
  v161VoucherLoad();
}

function v161VoucherLoad() {
  api('voucher_list', { dog_id: VC.dogId, 서비스: VC.service }).then(function (d) {
    VC.vouchers = d.items || [];
    var sum = document.querySelector('#vcSum');
    if (sum) sum.textContent = '사용중 ' + VC.vouchers.filter(function (x) { return x.상태 === '사용중'; }).length + '건 · 잔여 ' + d.잔여합계 + '회 · 경고 ' + d.경고;
    var svc = document.querySelector('#vcSvc');
    if (svc) {
      svc.innerHTML = ['', '유치원', '호텔', '펫살롱', '재활', '픽드랍'].map(function (s) {
        return '<button class="btn sm' + ((VC.service || '') === s ? ' primary' : '') + '" data-vsvc="' + esc(s) + '">' + esc(s || '전체') + '</button>';
      }).join('');
      var bs = document.querySelectorAll('[data-vsvc]');
      for (var i = 0; i < bs.length; i++) bs[i].onclick = function () { VC.service = this.getAttribute('data-vsvc'); v161VoucherLoad(); };
    }
    var box = document.querySelector('#vcBody');
    if (!box) return;
    if (!VC.vouchers.length) { box.outerHTML = '<div id="vcBody"><div class="empty">등록된 바우처가 없습니다. [+ 바우처 발행]으로 시작하세요.</div></div>'; return; }
    var html = '<div class="grid g3">';
    VC.vouchers.forEach(function (x) {
      var pct = x.총횟수 ? Math.round(x.잔여 / x.총횟수 * 100) : 0;
      var chip = x.상태 === '사용중' ? (x.경고 ? 'warn' : 'ok') : (x.상태 === '만료' ? 'bad' : 'mini');
      html += '<div class="card vc-card"><div class="card-t"><span class="dot"></span>' + esc(x.개체) + ' · ' + esc(x.서비스) +
        '<span class="spacer"></span><span class="chip ' + chip + '">' + esc(x.상태) + '</span></div>' +
        '<div class="vc-nums"><b>' + x.잔여 + '</b><span class="muted"> / ' + x.총횟수 + '회</span>' +
        (x.경고 ? '<span class="chip bad">잔여 ' + x.잔여 + '회 — 재결제 필요</span>' : '') +
        (x.만료임박 ? '<span class="chip warn">만료 ' + x.남은일 + '일 전</span>' : '') + '</div>' +
        '<div class="vc-bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="muted">사용 ' + x.사용횟수 + '회 · ' + esc(x.시작일) + ' ~ ' + esc(x.만료일 || '제한 없음') + '</div>' +
        (x.메모 ? '<div class="muted">' + esc(x.메모) + '</div>' : '') +
        '<div class="row" style="margin-top:8px">' +
        (x.상태 === '사용중' ? '<button class="btn sm primary" data-vuse="' + esc(x.voucher_id) + '">바우처 차감</button>' : '') +
        '<button class="btn sm" data-vedit="' + esc(x.voucher_id) + '">수정</button>' +
        '<button class="btn sm" data-vrebuy="' + esc(x.dog_id) + '" data-vsvc2="' + esc(x.서비스) + '">재결제 담기</button>' +
        '<a class="btn sm ghost" href="#/owners/' + esc(x.owner_id) + '">견주</a></div></div>';
    });
    html += '</div>';
    box.outerHTML = '<div id="vcBody">' + html + '</div>';
    var us = document.querySelectorAll('[data-vuse]');
    for (var u = 0; u < us.length; u++) {
      us[u].onclick = function () { v161VoucherRedeem(this.getAttribute('data-vuse')); };
    }
    var ed = document.querySelectorAll('[data-vedit]');
    for (var e = 0; e < ed.length; e++) {
      ed[e].onclick = function () {
        var id = this.getAttribute('data-vedit'), hit = null;
        VC.vouchers.forEach(function (x) { if (x.voucher_id === id) hit = x; });
        v161VoucherModal(hit);
      };
    }
    var rb = document.querySelectorAll('[data-vrebuy]');
    for (var r = 0; r < rb.length; r++) {
      rb[r].onclick = function () { v161VoucherRebuy(this.getAttribute('data-vrebuy'), this.getAttribute('data-vsvc2')); };
    }
  }).catch(function (e) {
    var box = document.querySelector('#vcBody');
    if (box) box.outerHTML = '<div id="vcBody"><div class="empty">' + esc(e.message) + '</div></div>';
  });
}

function v161VoucherRedeem(id) {
  modal('<h3>바우처 차감</h3><div class="muted">오늘 이용분으로 차감하고 장바구니에 회차차감 기록을 남깁니다.</div>' +
    '<div class="foot"><button class="btn" id="vrX">취소</button><button class="btn primary" id="vrGo">차감</button></div>');
  var x = document.querySelector('#vrX'); if (x) x.onclick = closeModal;
  var go = document.querySelector('#vrGo');
  if (go) go.onclick = function () {
    guard(api('voucher_redeem', { voucher_id: id })).then(function (r) {
      closeModal();
      toast(r.개체 + ' ' + r.서비스 + ' 차감 · 잔여 ' + r.잔여 + '회' + (r.경고 ? ' (재결제 필요)' : ''));
      v161VoucherLoad();
    });
  };
}

function v161VoucherModal(row) {
  api('dogs', {}).then(function (d) {
    var dogs = (d && (d.dogs || d.items)) || [];
    var html = '<h3>' + (row ? '바우처 수정' : '바우처 발행') + '</h3>' +
      '<label class="f"><span class="l">아이</span><select id="vmDog">' + dogs.map(function (x) {
        return '<option value="' + esc(x.dog_id || x.id) + '"' + (row && row.dog_id === (x.dog_id || x.id) ? ' selected' : '') + '>' + esc(x.이름 || x.dog_id) + '</option>';
      }).join('') + '</select></label>' +
      '<div class="grid g2"><label class="f"><span class="l">서비스</span><select id="vmSvc">' +
      ['유치원', '호텔', '펫살롱', '재활', '픽드랍'].map(function (s) { return '<option' + (row && row.서비스 === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') +
      '</select></label><label class="f"><span class="l">총 횟수</span><input type="number" id="vmTotal" min="1" value="' + (row ? row.총횟수 : 10) + '"></label></div>' +
      '<div class="grid g2"><label class="f"><span class="l">사용 횟수</span><input type="number" id="vmUsed" min="0" value="' + (row ? row.사용횟수 : 0) + '"></label>' +
      '<label class="f"><span class="l">상태</span><select id="vmStatus">' + ['사용중', '소진', '만료', '취소'].map(function (s) { return '<option' + (row && row.상태 === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="grid g2"><label class="f"><span class="l">시작일</span><input type="date" id="vmStart" value="' + (row ? row.시작일 : todayStr()) + '"></label>' +
      '<label class="f"><span class="l">만료일</span><input type="date" id="vmEnd" value="' + (row ? row.만료일 : addDays(todayStr(), 180)) + '"></label></div>' +
      '<label class="f"><span class="l">메모</span><input type="text" id="vmMemo" value="' + esc(row ? row.메모 : '') + '"></label>' +
      '<div class="foot"><button class="btn" id="vmX">닫기</button><button class="btn primary" id="vmGo">저장</button></div>';
    modal(html);
    var x = document.querySelector('#vmX'); if (x) x.onclick = closeModal;
    var go = document.querySelector('#vmGo');
    if (go) go.onclick = function () {
      guard(api('voucher_save', {
        voucher_id: row ? row.voucher_id : '', dog_id: document.querySelector('#vmDog').value,
        서비스: document.querySelector('#vmSvc').value, 총횟수: document.querySelector('#vmTotal').value,
        사용횟수: document.querySelector('#vmUsed').value, 상태: document.querySelector('#vmStatus').value,
        시작일: document.querySelector('#vmStart').value, 만료일: document.querySelector('#vmEnd').value,
        메모: document.querySelector('#vmMemo').value
      })).then(function (r) { closeModal(); toast('저장했습니다 · 잔여 ' + r.잔여 + '회'); v161VoucherLoad(); });
    };
  });
}

function v161VoucherRebuy(dogId, service) {
  api('voucher_suggest', { dog_id: dogId }).then(function (d) {
    var item = null;
    (d.items || []).forEach(function (x) { if (x.서비스 === service) item = x; });
    var price = item && item.재결제단가 ? item.재결제단가 : 0;
    if (!price) { toast('가격표에 ' + service + ' 단가가 없습니다. #/master 에서 먼저 등록하세요.'); return; }
    guard(api('cart_add', { dog_id: dogId, 구분: '서비스', 항목명: service + ' 회차권(재결제)', 정가: price, 수량: 1, memo: '바우처 재결제' }))
      .then(function () { toast(service + ' 회차권을 장바구니에 담았습니다 · ' + money(price) + '원'); });
  });
}

/* ---------------- 쿠폰 화면 ---------------- */

function viewCoupon() {
  var v = $('#view');
  v.innerHTML = pageHead('인앱 쿠폰', '발행 즉시 펫코노트 쿠폰함에 노출 · 통합결제에서 원클릭 적용',
    '<button class="btn sm primary" id="cpIssue">+ 쿠폰 발행</button><a class="btn sm" href="#/manual#manual-voucher">사용법</a>') +
    '<div id="cpBody" class="empty">불러오는 중…</div>';
  var b = document.querySelector('#cpIssue');
  if (b) b.onclick = v161CouponModal;
  api('coupon_list', {}).then(function (d) {
    VC.coupons = d.items || [];
    var box = document.querySelector('#cpBody');
    if (!box) return;
    var html = '<div class="grid g4" style="margin-bottom:10px">' + stat('전체', d.total) + stat('사용가능', d.사용가능) +
      stat('사용', VC.coupons.filter(function (x) { return x.상태 === '사용'; }).length) +
      stat('만료', VC.coupons.filter(function (x) { return x.상태 === '만료'; }).length) + '</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>쿠폰 목록</div>';
    if (!VC.coupons.length) html += '<div class="empty">발행된 쿠폰이 없습니다.</div>';
    else {
      html += '<table><thead><tr><th>코드</th><th>명칭</th><th>할인</th><th>대상</th><th>범위</th><th>기간</th><th>상태</th><th></th></tr></thead><tbody>';
      VC.coupons.forEach(function (c) {
        var chip = c.상태 === '발행' ? 'ok' : (c.상태 === '사용' ? 'mini' : 'bad');
        html += '<tr><td><b>' + esc(c.코드) + '</b></td><td>' + esc(c.명칭) + '</td><td>' + esc(c.할인표시) + '</td>' +
          '<td>' + esc(c.대상유형 === '보호자' ? '보호자 ' + c.대상id : '전체') + '</td><td>' + esc(c.적용범위) + '</td>' +
          '<td class="muted">' + esc(c.시작일) + '~' + esc(c.만료일) + '</td>' +
          '<td><span class="chip ' + chip + '">' + esc(c.상태) + '</span></td>' +
          '<td><button class="btn sm" data-cpcopy="' + esc(c.코드) + '">코드 복사</button></td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</div>';
    box.outerHTML = '<div id="cpBody">' + html + '</div>';
    var bs = document.querySelectorAll('[data-cpcopy]');
    for (var i = 0; i < bs.length; i++) {
      bs[i].onclick = function () {
        var code = this.getAttribute('data-cpcopy');
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code);
        } catch (e) { }
        modal('<h3>쿠폰 코드</h3><div class="muted">보호자에게 이 코드를 알려 주세요. 펫코노트 쿠폰함에도 함께 표시됩니다.</div>' +
          '<div class="cp-code">' + esc(code) + '</div><div class="foot"><button class="btn primary" id="ccx">확인</button></div>');
        var x = document.querySelector('#ccx'); if (x) x.onclick = closeModal;
      };
    }
  }).catch(function (e) {
    var box = document.querySelector('#cpBody');
    if (box) box.outerHTML = '<div id="cpBody"><div class="empty">' + esc(e.message) + '</div></div>';
  });
}

function v161CouponModal() {
  api('owners', {}).then(function (d) {
    var owners = (d && (d.owners || d.items)) || [];
    var html = '<h3>쿠폰 발행</h3>' +
      '<label class="f"><span class="l">명칭</span><input id="ciName" type="text" placeholder="예: 겨울 감사 5,000원 할인"></label>' +
      '<div class="grid g2"><label class="f"><span class="l">코드(비우면 자동)</span><input id="ciCode" type="text" placeholder="PK..."></label>' +
      '<label class="f"><span class="l">할인유형</span><select id="ciType"><option value="정액">정액(원)</option><option value="정률">정률(%)</option></select></label></div>' +
      '<div class="grid g2"><label class="f"><span class="l">할인값</span><input id="ciValue" type="number" min="1" value="5000"></label>' +
      '<label class="f"><span class="l">적용범위</span><select id="ciScope">' + ['전체', '서비스', '스토어'].map(function (s) { return '<option>' + s + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="grid g2"><label class="f"><span class="l">대상</span><select id="ciTarget"><option value="전체">전체 보호자</option><option value="보호자">특정 보호자</option></select></label>' +
      '<label class="f"><span class="l">보호자</span><select id="ciOwner"><option value="">(대상=특정일 때)</option>' +
      owners.map(function (o) { return '<option value="' + esc(o.owner_id || o.id) + '">' + esc(o.이름 || o.owner_id) + ' · ' + esc(o.연락처 || '') + '</option>'; }).join('') +
      '</select></label></div>' +
      '<div class="grid g2"><label class="f"><span class="l">시작일</span><input type="date" id="ciStart" value="' + todayStr() + '"></label>' +
      '<label class="f"><span class="l">만료일</span><input type="date" id="ciEnd" value="' + addDays(todayStr(), 30) + '"></label></div>' +
      '<label class="f"><span class="l">메모</span><input id="ciMemo" type="text"></label>' +
      '<div class="foot"><button class="btn" id="ciX">닫기</button><button class="btn primary" id="ciGo">발행 · 펫코노트 노출</button></div>';
    modal(html);
    var x = document.querySelector('#ciX'); if (x) x.onclick = closeModal;
    var go = document.querySelector('#ciGo');
    if (go) go.onclick = function () {
      var target = document.querySelector('#ciTarget').value;
      guard(api('coupon_issue', {
        명칭: document.querySelector('#ciName').value, 코드: document.querySelector('#ciCode').value,
        할인유형: document.querySelector('#ciType').value, 할인값: document.querySelector('#ciValue').value,
        적용범위: document.querySelector('#ciScope').value, 대상유형: target,
        대상id: target === '보호자' ? document.querySelector('#ciOwner').value : '',
        시작일: document.querySelector('#ciStart').value, 만료일: document.querySelector('#ciEnd').value,
        메모: document.querySelector('#ciMemo').value
      })).then(function (r) {
        closeModal(); toast('쿠폰 ' + r.코드 + ' 발행 · ' + r.할인표시);
        viewCoupon();
      });
    };
  });
}

/* ---------------- 결제 항목 상세 렌더(공용) ---------------- */

function payItemsHtml(items) {
  if (!items || !items.length) return '';
  var html = '<table class="pay-items"><thead><tr><th>구분</th><th>항목</th><th>수량</th><th>정가</th><th>할인</th><th>실결제</th></tr></thead><tbody>';
  items.forEach(function (l) {
    html += '<tr><td>' + esc(l.구분) + (l.바우처 ? '<span class="chip mini">바우처</span>' : '') + '</td>' +
      '<td>' + esc(l.항목명) + (l.sku ? '<div class="muted">' + esc(l.sku) + '</div>' : '') + '</td>' +
      '<td>' + l.수량 + '</td><td>' + money(l.정가) + '</td>' +
      '<td>' + (l.할인 ? '-' + money(l.할인) + (l.할인사유 ? '<div class="muted">' + esc(l.할인사유) + '</div>' : '') : '-') + '</td>' +
      '<td><b>' + money(l.금액) + '</b></td></tr>';
  });
  html += '</tbody></table>';
  return html;
}

/* 라우트 · 메뉴 */
routes.push([/^#\/voucher\/?$/, viewVoucher, 'voucher']);
routes.push([/^#\/coupon\/?$/, viewCoupon, 'coupon']);
(function () {
  var side = document.querySelector('#side');
  if (!side) return;
  var groups = side.querySelectorAll('.side-group');
  if (groups[3] && !side.querySelector('a[href="#/voucher"]')) groups[3].insertAdjacentHTML('beforeend',
    '<a href="#/voucher" data-nav="voucher">🎟 바우처·회차권</a><a href="#/coupon" data-nav="coupon">🏷 인앱 쿠폰</a>');
})();

/* ============================================================
 * v1.6.1 프론트 (H) — 우주펫 위탁 · 1.5km 자체반경 · 자동 배정
 * ============================================================ */

var WOROO = '우주펫';

function v161WorooFare() {
  var s = (PD.data && PD.data.settings) || {};
  return s.우주펫운임 || 10900;
}
function v161SelfRadiusKm() {
  var s = (PD.data && PD.data.settings) || {};
  return s.자체반경km || 1.5;
}

/* 핀 팝업 — 자동 추천(1.5km) 표시 + 우주펫 버튼 */
(function () {
  if (typeof pdPopupHtml !== 'function') return;
  var orig = pdPopupHtml;
  pdPopupHtml = function (s) {
    var h = orig(s);
    var auto = s.자동호차 || '';
    var km = (s.센터거리km === null || s.센터거리km === undefined) ? null : s.센터거리km;
    var chip = auto ? '<div class="pd-auto">편도 ' + (km === null ? '-' : km + 'km') + ' · 자동 추천 <b>' +
      (auto === WOROO ? '우주펫 위탁' : auto) + '</b></div>' : '';
    var wo = '<button class="btn sm" onclick="pdPickVehicle(\'' + s.stop_id + '\',\'' + WOROO + '\')">우주펫</button>';
    return h.replace(/<\/div>\s*$/, chip + wo + '</div>');
  };
})();

/* 1호차/2호차/우주펫 선택 — 우주펫은 경로 최적화 없이 위탁 배정 */
(function () {
  var orig = pdPickVehicle;
  pdPickVehicle = function (stopId, vehicle) {
    if (vehicle !== WOROO) { orig(stopId, vehicle); return; }
    var d = PD.data, s = pdStopById(d, stopId);
    if (!s) return;
    if (!(d.settings || {}).canAssign) { toast('배정은 팀장 이상만 할 수 있습니다.'); return; }
    var fare = v161WorooFare();
    modal('<h3>' + esc(s.개체) + ' · 우주펫 위탁</h3>' +
      '<div class="muted">' + esc(s.회차) + ' ' + esc(s.구분) + ' · ' + esc(s.주소 || '') + '</div>' +
      '<div class="muted">편도 ' + (s.센터거리km === null || s.센터거리km === undefined ? '-' : s.센터거리km + 'km') +
      ' · 예상 운임 <b>' + money(fare) + '원</b> (편도 기준)</div>' +
      '<div class="muted" style="margin-top:6px">1호차 추천경로에서 자동으로 빠지고, 위탁 건수·운임으로 집계됩니다.</div>' +
      '<div class="foot"><button class="btn" data-pd-close="1">취소</button>' +
      '<button class="btn primary" id="woGo">우주펫 위탁 배정</button></div>');
    $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
    var go = document.querySelector('#woGo');
    if (go) go.onclick = function () {
      go.disabled = true; go.textContent = '배정 중…';
      api('pickdrop_assign', { date: d.date, 회차: s.회차, 호차: WOROO, stop_ids: s.stop_id })
        .then(function (r) {
          closeModal(); PD.routes = {};
          toast('우주펫 위탁 ' + r.plan.스톱수 + '건 · 예상 ' + money((r.우주펫 || {}).운임 || fare) + '원');
          pdLoad(false, true);
        }).catch(function (e) { go.disabled = false; go.textContent = '우주펫 위탁 배정'; toast(e.message || '배정 실패'); });
    };
  };
})();

/* 경로 설정 모달 — 우주펫은 체크박스+운임 요약으로 간단히 */
(function () {
  var orig = pdRouteModal;
  pdRouteModal = function (roundKey, vehicle, focusDog) {
    if (vehicle !== WOROO) { orig(roundKey, vehicle, focusDog); return; }
    var d = PD.data;
    if (!d) return;
    var round = pdRound(d, roundKey);
    if (!round) return;
    if (!(d.settings || {}).canAssign) { toast('배정은 팀장 이상만 할 수 있습니다.'); return; }
    var fare = v161WorooFare(), picks = 0;
    var rows = '';
    (round.스톱 || []).forEach(function (s) {
      var far = s.자동호차 === WOROO;
      var checked = focusDog ? s.dog_id === focusDog : (s.호차 === WOROO || far);
      if (checked) picks++;
      rows += '<label class="pd-check"><input type="checkbox" data-wo-pick="' + esc(s.stop_id) + '"' + (checked ? ' checked' : '') + '>' +
        '<span class="pd-check-t"><b>' + esc(s.개체) + '</b> <span class="muted">' + esc(s.주소 || '') + '</span><br>' +
        '<span class="muted">편도 ' + (s.센터거리km === null || s.센터거리km === undefined ? '-' : s.센터거리km + 'km') +
        (far ? ' · 1.5km 초과 자동 추천' : ' · 1.5km 이내') + (s.호차 ? ' · 현재 ' + esc(s.호차) : '') + '</span></span></label>';
    });
    modal('<h3>' + esc(round.회차 + ' ' + round.이름) + ' · ' + esc(WOROO) + ' 위탁 배정</h3>' +
      '<div class="muted">편도 ' + money(fare) + '원 기준으로 건수·예상 운임을 집계합니다. 위탁한 집은 1호차 추천경로에서 자동 제외됩니다.</div>' +
      '<div class="pd-picks">' + rows + '</div>' +
      '<div class="foot"><button class="btn" data-pd-close="1">닫기</button>' +
      '<button class="btn primary" id="woAssign">위탁 배정</button></div>');
    $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
    var go = document.querySelector('#woAssign');
    if (go) go.onclick = function () {
      var ids = [];
      $$('[data-wo-pick]').forEach(function (c) { if (c.checked) ids.push(c.getAttribute('data-wo-pick')); });
      if (!ids.length) { toast('위탁할 집을 하나 이상 체크해 주세요.'); return; }
      go.disabled = true; go.textContent = '배정 중…';
      api('pickdrop_assign', { date: d.date, 회차: roundKey, 호차: WOROO, stop_ids: ids.join(',') })
        .then(function (r) {
          closeModal(); PD.routes = {};
          toast('우주펫 위탁 ' + r.plan.스톱수 + '건 · 예상 ' + money((r.우주펫 || {}).운임 || (ids.length * fare)) + '원');
          pdLoad(false, true);
        }).catch(function (e) { go.disabled = false; go.textContent = '위탁 배정'; toast(e.message || '배정 실패'); });
    };
  };
})();

/* 지도 — 센터 반경 1.5km 점선 원 */
(function () {
  if (typeof pdMapDraw !== 'function') return;
  var orig = pdMapDraw;
  pdMapDraw = function (d) {
    orig(d);
    if (!PD.map || typeof L === 'undefined') return;
    var c = d.center || {};
    if (!c.lat || !c.lng) return;
    var km = v161SelfRadiusKm();
    try {
      if (PD.woroCircle && PD.woroMap === PD.map) {
        PD.woroCircle.setRadius(km * 1000);
      } else {
        if (PD.woroCircle) { try { PD.map.removeLayer(PD.woroCircle); } catch (e) { } }
        PD.woroCircle = L.circle([c.lat, c.lng], {
          radius: km * 1000, color: '#C80808', weight: 2, opacity: 0.7,
          dashArray: '8 7', fill: true, fillColor: '#C80808', fillOpacity: 0.04
        }).addTo(PD.map);
        PD.woroMap = PD.map;
        try {
          PD.woroCircle.bindTooltip('자체배송 반경 ' + km + 'km', { permanent: false });
        } catch (e2) { }
      }
    } catch (e3) { }
  };
})();

/* 사이드 — 우주펫 요약 + 1.5km 자동 배정 */
(function () {
  if (typeof pdRender !== 'function') return;
  var orig = pdRender;
  pdRender = function (d, meta) {
    orig(d, meta);
    if (!d || PD.round === undefined) return;
    var side = document.querySelector('#pdSide');
    if (!side || document.querySelector('#woroSummary')) return;
    var round = pdRound(d, PD.round);
    if (!round) return;
    var far = [], near = 0;
    (round.스톱 || []).forEach(function (s) {
      var auto = s.자동호차 || '';
      if (auto === WOROO) far.push(s);
      else if (auto === '1호차') near++;
    });
    var fare = v161WorooFare();
    var assigned = 0;
    (round.스톱 || []).forEach(function (s) { if (s.호차 === WOROO) assigned++; });
    var html = '<div class="card woro-card" id="woroSummary"><div class="card-t"><span class="dot"></span>🚕 우주펫 위탁' +
      '<span class="spacer"></span><span class="chip mini">편도 ' + money(fare) + '원</span></div>' +
      '<div class="row"><span class="chip ok">1호차 추천 ' + near + '</span>' +
      '<span class="chip warn">우주펫 추천 ' + far.length + '</span>' +
      '<span class="chip">배정 ' + assigned + ' · 예상 ' + money(assigned * fare) + '원</span>' +
      '<span class="spacer"></span>' +
      '<button class="btn sm primary" id="woroAuto">1.5km 자동 배정</button>' +
      '<button class="btn sm" id="woroManual">위탁 선택</button></div>' +
      '<div class="muted" style="margin-top:4px">반경 ' + v161SelfRadiusKm() + 'km 이내는 1호차, 초과는 우주펫으로 자동 분류합니다. 핀을 눌러 직접 바꿀 수 있습니다.</div></div>';
    side.insertAdjacentHTML('afterbegin', html);
    var b = document.querySelector('#woroAuto');
    if (b) b.onclick = function () { v161AutoAssign(round.회차); };
    var m = document.querySelector('#woroManual');
    if (m) m.onclick = function () { pdRouteModal(round.회차, WOROO, ''); };
  };
})();

/** 1.5km 자동 배정 — 1호차(이내) → 우주펫(초과) 순서. */
function v161AutoAssign(roundKey) {
  var d = PD.data;
  if (!d) return;
  if (!(d.settings || {}).canAssign) { toast('배정은 팀장 이상만 할 수 있습니다.'); return; }
  toast('1.5km 기준 자동 배정 중…', 2000);
  api('pickdrop_assign', { date: d.date, 회차: roundKey, 호차: '1호차', mode: '최단거리', auto: 1 })
    .then(function (r1) {
      return api('pickdrop_assign', { date: d.date, 회차: roundKey, 호차: WOROO, auto: 1 })
        .then(function (r2) {
          PD.routes = {};
          toast('1호차 ' + r1.plan.스톱수 + '곳 · 우주펫 ' + r2.plan.스톱수 + '건(' +
            money((r2.우주펫 || {}).운임 || 0) + '원) 배정');
          pdLoad(false, true);
        });
    }).catch(function (e) {
      /* 1호차 대상이 0곳이어도 우주펫은 배정한다. */
      if (String(e.message || '').indexOf('대상이 없') >= 0) {
        api('pickdrop_assign', { date: d.date, 회차: roundKey, 호차: WOROO, auto: 1 })
          .then(function (r2) {
            PD.routes = {};
            toast('우주펫 ' + r2.plan.스톱수 + '건(' + money((r2.우주펫 || {}).운임 || 0) + '원) 배정');
            pdLoad(false, true);
          }).catch(function (e2) { toast(e2.message || '자동 배정 실패'); });
      } else toast(e.message || '자동 배정 실패');
    });
}

/* ============================================================
 * v1.6.1 프론트 (I) — 픽드랍 완료 인증 촬영 · 다음 목적지 안내 · 보호자 인증샷
 * ============================================================ */

var PDSHOT = { stop: null, stream: null, blob: null, url: '' };

function v161StopLabel(s) {
  return s.구분 === '드랍' ? '드랍 완료' : '픽업 완료';
}

/* 완료 버튼 문구·동작 교체 */
(function () {
  if (typeof pdStopRow !== 'function') return;
  var orig = pdStopRow;
  pdStopRow = function (s, idx) {
    var h = orig(s, idx);
    if (s.상태 === '완료') return h;
    return h.replace(/<button class="btn sm primary" data-pd-done="([^"]+)">완료<\/button>/,
      '<button class="btn sm primary" data-pd-shot="$1">' + v161StopLabel(s) + '</button>');
  };
})();

(function () {
  if (typeof pdRender !== 'function') return;
  var orig = pdRender;
  pdRender = function (d, meta) {
    orig(d, meta);
    setTimeout(function () {
      var btns = document.querySelectorAll('[data-pd-shot]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].onclick = function () { v161ShotOpen(this.getAttribute('data-pd-shot')); };
      }
    }, 0);
  };
})();

function v161ShotOpen(stopId) {
  var d = PD.data, s = pdStopById(d, stopId);
  if (!s) return;
  PDSHOT = { stop: s, stream: null, blob: null, url: '' };
  modal('<h3>' + esc(v161StopLabel(s)) + ' · ' + esc(s.개체) + '</h3>' +
    '<div class="muted">' + esc(s.회차) + ' ' + esc(s.구분) + ' · ' + esc(s.주소 || '') + '</div>' +
    '<div class="muted" style="margin-bottom:6px">' + (s.구분 === '드랍' ? '전달·대문 인증' : '차량 켄넬 탑승 인증') + ' 사진을 남겨 주세요.</div>' +
    '<div class="cap-stage pd-shot-stage"><video id="pdShotV" autoplay muted playsinline></video>' +
    '<img id="pdShotImg" alt="" hidden><div class="cap-hint" id="pdShotHint">[카메라 열기] 또는 [파일 선택]</div></div>' +
    '<div class="row" style="margin-top:8px">' +
    '<button class="btn" id="pdShotCam">📷 카메라 열기</button>' +
    '<button class="btn" id="pdShotTake" disabled>📸 촬영</button>' +
    '<label class="btn" style="display:inline-block">파일 선택<input type="file" id="pdShotFile" accept="image/*" hidden></label></div>' +
    '<label class="f"><span class="l">특이사항(선택)</span><input type="text" id="pdShotNote" placeholder="예: 대문 앞 전달, 보호자 확인"></label>' +
    '<div class="foot"><button class="btn" data-pd-close="1">닫기</button>' +
    '<button class="btn primary" id="pdShotGo" disabled>' + esc(v161StopLabel(s)) + ' 저장</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = v161ShotClose; });
  var cam = document.querySelector('#pdShotCam'); if (cam) cam.onclick = v161ShotCamera;
  var take = document.querySelector('#pdShotTake'); if (take) take.onclick = v161ShotCapture;
  var file = document.querySelector('#pdShotFile'); if (file) file.onchange = v161ShotFile;
  var go = document.querySelector('#pdShotGo'); if (go) go.onclick = v161ShotSubmit;
}

function v161ShotClose() {
  try { if (PDSHOT.stream) { var t = PDSHOT.stream.getTracks(); for (var i = 0; i < t.length; i++) t[i].stop(); } } catch (e) { }
  PDSHOT.stream = null;
  closeModal();
}

function v161ShotCamera() {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('카메라를 열 수 없습니다. [파일 선택]을 사용해 주세요.');
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1080 }, height: { ideal: 1350 } }, audio: false })
    .then(function (s) {
      PDSHOT.stream = s;
      var v = document.querySelector('#pdShotV');
      if (v) { v.srcObject = s; v.play().catch(function () { }); v.hidden = false; }
      var hint = document.querySelector('#pdShotHint'); if (hint) hint.textContent = '준비 완료 · [촬영]을 누르세요';
      var t = document.querySelector('#pdShotTake'); if (t) t.disabled = false;
    }).catch(function (e) { toast('카메라 오류: ' + (e.message || e) + ' · 파일 선택을 사용해 주세요.'); });
}

function v161ShotCapture() {
  var v = document.querySelector('#pdShotV');
  if (!v || !v.videoWidth) { toast('카메라가 아직 준비되지 않았습니다'); return; }
  var cv = document.createElement('canvas');
  var rect = capCropRect(v.videoWidth, v.videoHeight, '4:5');
  cv.width = rect.w; cv.height = rect.h;
  var ctx = cv.getContext('2d');
  ctx.filter = 'brightness(1.06) contrast(1.02)';
  ctx.drawImage(v, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
  var done = function (blob) {
    PDSHOT.blob = blob;
    var url = ''; try { url = URL.createObjectURL(blob); } catch (e) { }
    var img = document.querySelector('#pdShotImg');
    if (img) { img.src = url; img.hidden = false; }
    var vv = document.querySelector('#pdShotV'); if (vv) vv.hidden = true;
    var go = document.querySelector('#pdShotGo'); if (go) go.disabled = false;
    var hint = document.querySelector('#pdShotHint'); if (hint) hint.textContent = '촬영 완료 · 저장을 누르세요';
  };
  if (cv.toBlob) cv.toBlob(done, 'image/jpeg', 0.9); else toast('사진 저장을 지원하지 않습니다');
}

function v161ShotFile(e) {
  var f = e && e.target && e.target.files ? e.target.files[0] : null;
  if (!f) return;
  PDSHOT.blob = f;
  var url = ''; try { url = URL.createObjectURL(f); } catch (err) { }
  var img = document.querySelector('#pdShotImg');
  if (img) { img.src = url; img.hidden = false; }
  var v = document.querySelector('#pdShotV'); if (v) v.hidden = true;
  var go = document.querySelector('#pdShotGo'); if (go) go.disabled = false;
}

function v161ShotSubmit() {
  var s = PDSHOT.stop;
  if (!s) return;
  if (!PDSHOT.blob) { toast('인증 사진을 먼저 촬영해 주세요'); return; }
  var go = document.querySelector('#pdShotGo');
  if (go) { go.disabled = true; go.textContent = '업로드 중…'; }
  var note = (document.querySelector('#pdShotNote') || {}).value || '';
  capUpload(PDSHOT.blob, { dog_id: s.dog_id, slot: s.구분 === '드랍' ? 'DR' : 'PU', kind: 'photo' })
    .then(function (r) {
      return api('pickdrop_complete', { stop_id: s.stop_id, note: note, photo_url: r.url, 호차: s.호차 });
    }).then(function (r) {
      v161ShotClose();
      toast(v161StopLabel(s) + ' · 인증 저장');
      var roundKey = s.회차, veh = s.호차;
      pdLoad(false, true);
      setTimeout(function () { v161NextStopModal(roundKey, veh, s.stop_id); }, 600);
    }).catch(function (e) {
      if (go) { go.disabled = false; go.textContent = v161StopLabel(s) + ' 저장'; }
      toast(e.message || '완료 저장에 실패했습니다');
    });
}

/* 다음 미완료 목적지 안내 */
function v161NextStopModal(roundKey, vehicle, doneId) {
  var d = PD.data;
  if (!d) return;
  var round = pdRound(d, roundKey);
  if (!round) return;
  var next = null, after = null;
  (round.스톱 || []).forEach(function (s) {
    if (s.stop_id === doneId) return;
    if (s.상태 === '완료') return;
    if (vehicle && s.호차 && s.호차 !== vehicle) return;
    if (after) { if ((num_(s.순번) || 0) < (num_(after.순번) || 0)) after = s; return; }
    if (!next) next = s;
  });
  if (after) next = after;
  if (!next) {
    modal('<h3>' + esc(roundKey) + ' 완료</h3><div class="muted">이 회차에 남은 목적지가 없습니다. 수고하셨습니다.</div>' +
      '<div class="foot"><button class="btn primary" data-pd-close="1">닫기</button></div>');
    $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
    return;
  }
  var eta = next.도착예상 || next.예정시각 || '-';
  var tel = String(next.연락처 || '').replace(/[^0-9+]/g, '');
  var kUrl = v161DriveLink('kakao', next.개체, next.lat, next.lng);
  var tUrl = v161DriveLink('tmap', next.개체, next.lat, next.lng);
  modal('<h3>다음 목적지 안내</h3>' +
    '<div class="next-card"><div class="next-name">' + esc(next.개체) + ' <span class="muted">' + esc(next.견종 || '') + '</span></div>' +
    '<div class="next-row">보호자 <b>' + esc(next.보호자 || '') + '</b>' +
    (tel ? ' <a class="btn sm" href="tel:' + esc(tel) + '">📞 ' + esc(next.연락처) + '</a>' : '') + '</div>' +
    '<div class="next-row">' + esc(next.주소 || '주소 없음') + '</div>' +
    '<div class="next-row">예상 도착 <b>' + esc(pdTime(eta)) + '</b> · ' + esc(next.회차) + ' ' + esc(next.구분) +
    (next.센터거리km !== null && next.센터거리km !== undefined ? ' · 편도 ' + next.센터거리km + 'km' : '') + '</div>' +
    '<div class="row" style="margin-top:8px"><a class="btn primary" href="' + esc(kUrl) + '">카카오내비</a>' +
    '<a class="btn" href="' + esc(tUrl) + '">티맵</a>' +
    '<button class="btn" id="nextMap">지도에서 보기</button></div></div>' +
    '<div class="foot"><button class="btn primary" data-pd-close="1">확인</button></div>');
  $$('[data-pd-close]').forEach(function (b) { b.onclick = closeModal; });
  var mp = document.querySelector('#nextMap');
  if (mp) mp.onclick = function () {
    closeModal();
    try {
      if (PD.map && next.lat) { PD.map.setView([next.lat, next.lng], 16); }
      PD.focus = next.stop_id;
      pdRender(PD.data);
    } catch (e) { }
  };
}

/* 보호자 펫코노트 — 픽업/드랍 인증샷 */
(function () {
  if (typeof v161GuardianView !== 'function') return;
  var orig = v161GuardianView;
  v161GuardianView = function (tok) {
    orig(tok);
    setTimeout(function () {
      var d = GNOTE.data;
      if (!d || !d.개체) return;
      var note = document.querySelector('#gTabNote');
      if (!note || document.querySelector('#gProof')) return;
      var html = '<div class="card" id="gProof"><div class="card-t"><span class="dot"></span>안심 인증샷' +
        '<span class="spacer"></span><span class="muted">픽업·드랍 완료 사진</span></div>';
      var any = false;
      d.개체.forEach(function (dog) {
        var proofs = dog.인증샷 || [];
        if (!proofs.length) return;
        any = true;
        html += '<div class="g-proof-dog"><b>' + esc(dog.이름) + '</b><div class="g-proofs">';
        proofs.forEach(function (p) {
          html += '<figure class="g-proof"><img src="' + esc(p.URL) + '" alt="' + esc(p.유형) + '" loading="lazy">' +
            '<figcaption>' + esc(p.유형) + '<span class="muted"> ' + esc(String(p.시각 || p.날짜).substring(0, 10)) + '</span></figcaption></figure>';
        });
        html += '</div></div>';
      });
      if (!any) html += '<div class="muted">아직 등록된 인증샷이 없습니다.</div>';
      html += '</div>';
      note.insertAdjacentHTML('beforeend', html);
    }, 0);
  };
})();

/* ===== v1.6.1 END ===== */
