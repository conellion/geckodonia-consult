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
      if (['expired', 'bad_token', 'no_token'].indexOf(j.code) >= 0) { signOut(true); }
      throw new ApiError(j.code, j.error || '오류가 발생했습니다.');
    }
    state.token = state.token || '';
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

/* ------------------------------ auth ------------------------------ */
function signOut(silent) {
  state.token = ''; state.user = null; state.me = null;
  localStorage.removeItem('petko_token');
  location.hash = '#/login';
  if (!silent) toast('로그아웃되었습니다.');
}

function saveToken(t) { state.token = t; localStorage.setItem('petko_token', t); }

function boot() {
  if (new URLSearchParams(location.search).has('demo')) { hideBoot(); viewLogin(); return; }
  var saved = localStorage.getItem('petko_token');
  if (!apiUrl()) { renderSetup(); return; }
  if (!saved) { location.hash = '#/login'; route(); hideBoot(); return; }
  state.token = saved;
  api('me', {}).then(function (d) {
    state.user = d.user; state.me = d;
    hideBoot(); route();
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
  $$('#side a').forEach(function (a) {
    var lead = a.getAttribute('data-lead'), admin = a.getAttribute('data-admin');
    a.style.display = (lead && !user.canLead) || (admin && !user.canAdmin) ? 'none' : '';
  });
}

function setNav(key) {
  $$('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === key); });
}

/* ------------------------------ router ------------------------------ */
var routes = [
  [/^#?\/?login$/, viewLogin, 'login'],
  [/^#\/board\/assign\/?$/, viewBoardAssign, 'board'],
  [/^#\/board\/?$/, viewBoard, 'board'],
  [/^#\/today\/checkin\/?$/, viewCheckin, 'checkin'],
  [/^#\/dogs\/([^/]+)\/?$/, viewDog, 'dogs'],
  [/^#\/dogs\/?$/, viewDogs, 'dogs'],
  [/^#\/bodycheck\/([^/]+)\/?$/, viewBodyForm, 'bodycheck'],
  [/^#\/bodycheck\/?$/, viewBodyList, 'bodycheck'],
  [/^#\/report\/([^/]+)\/?$/, viewReport, 'form'],
  [/^#\/media\/review\/?$/, viewMediaReview, 'review'],
  [/^#\/media\/board\/?$/, viewMediaBoard, 'media'],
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
  var hash = location.hash || '#/board';
  for (var i = 0; i < routes.length; i++) {
    var m = hash.match(routes[i][0]);
    if (m) {
      if (routes[i][2] !== 'login') {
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
  location.hash = '#/board';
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
      return api('me', {});
    }).then(function (me) {
      state.me = me; state.user = me.user; state.date = todayStr();
      $('#lgErr').textContent = '';
      location.hash = '#/board';
      route();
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

/* ------------------------------ 1. 타임라인 보드 ------------------------------ */
function viewBoard() {
  var v = $('#view');
  v.innerHTML = pageHead('타임라인 보드', '오늘 누가 어느 아이를 맡고 있는지 한 화면에', dateNav('bDate', state.date)) +
    '<div id="bStats" class="grid g4" style="margin-bottom:12px"></div><div id="bBody"><div class="empty">불러오는 중…</div></div>';
  bindDateNav('bDate', viewBoard);
  api('board', { date: state.date }).then(function (d) {
    if (!d) return;
    var s = d.summary;
    $('#bStats').innerHTML =
      stat('등원 예정', s.등원예정) + stat('입실', s.입실) + stat('미배정 블록', s.미배정블록, s.미배정블록 > 0) +
      stat('지연', s.지연, s.지연 > 0) + stat('멍바디 미체크', s.멍바디미체크, s.멍바디미체크 > 0) +
      stat('승인대기', s.승인대기, s.승인대기 > 0) + stat('보고 미제출', s.보고미제출, s.보고미제출 > 0) + stat('연차', s.연차);
    $('#bBody').innerHTML = boardHtml(d);
    bindBoard(d);
  });
}

function boardHtml(d) {
  var H0 = 8, H1 = 20, cols = H1 - H0;
  var head = '<div class="board-head"><div>크루</div>';
  for (var h = H0; h < H1; h++) head += '<div>' + h + '</div>';
  head += '</div>';
  var rows = '';
  var nowMin = minutes(nowHM());
  for (var i = 0; i < d.staff.length; i++) {
    var st = d.staff[i];
    rows += '<div class="board-row"><div class="board-who"><b>' + esc(st.이름) + '</b>' +
      '<span class="muted">' + esc(st.코드) + ' ' + esc(st.시작 || '') + '~' + esc(st.종료 || '') + '</span></div>';
    for (var hh = H0; hh < H1; hh++) {
      rows += '<div class="board-cell" data-hour="' + hh + '" data-staff="' + esc(st.staff_id) + '"></div>';
    }
    rows += '</div>';
  }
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
        '<div><div class="t">' + esc(b.dog || b.유형) + ' · ' + esc(b.유형) + '</div>' +
        '<div class="muted">' + esc(b.start) + '~' + esc(b.end) + ' · ' + esc(b.상태) + (b.staff_id ? '' : ' · 미배정') + '</div></div></div>';
    });
  });
  html += '<div class="mobile-blocks">' + (mHtml || '<div class="empty">오늘 배정된 블록이 없습니다.</div>') + '</div>';
  html += '<div class="legend"><span><i style="background:#C80808"></i>케어</span>' +
    '<span><i style="background:#E51B54"></i>훈련</span><span><i style="background:#2B4C7E"></i>이동</span>' +
    '<span><i style="background:#0E7C66"></i>멍바디</span><span><i style="background:#9b9b9b"></i>미배정</span>' +
    '<span><i style="background:#C80808"></i>지연</span></div>';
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
    el.innerHTML = '<div class="d">' + esc(b.dog || b.유형) + '</div><div>' + esc(b.유형) + ' ' + esc(b.start) + '</div>';
    cell.appendChild(el);
  });
  $('#bBody').addEventListener('click', function (e) {
    var t = e.target.closest('[data-block]');
    if (!t) return;
    var id = t.getAttribute('data-block');
    var b = d.blocks.filter(function (x) { return x.block_id === id; })[0];
    if (b) blockModal(b, d);
  });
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
  api('board', { date: state.date }).then(function (d) {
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
  v.innerHTML = pageHead('아이들', '등원견 프로필·기본정보·멍바디 이력',
    '<input id="dogQ" type="text" placeholder="이름·견종 검색" style="width:180px">') + '<div id="dgBody" class="empty">불러오는 중…</div>';
  var load = function () {
    api('dogs', { q: $('#dogQ').value }).then(function (d) {
      if (!d) return;
      var html = '<div class="grid g3">';
      d.dogs.forEach(function (x) {
        html += '<a class="card" href="#/dogs/' + esc(x.dog_id) + '" style="display:block">' +
          '<div class="row"><div class="avatar">' + esc(initial(x.이름)) + '</div><div style="flex:1">' +
          '<div><b>' + esc(x.이름) + '</b> <span class="muted">' + esc(x.별칭 || '') + '</span></div>' +
          '<div class="muted">' + esc(x.견종) + ' · ' + esc(x.체중구간) + ' · ' + esc(x.사업부 || '-') + '</div></div>' +
          '<span class="chip ' + (x.상태 === '재원' ? 'ok' : '') + '">' + esc(x.상태) + '</span></div>' +
          '<div class="dotline"></div>' +
          '<div class="muted">보호자 ' + esc(x.보호자 || '-') + ' · 멍바디 ' + esc(x.멍바디요일 || '-') +
          ' · 촬영동의 ' + esc(x.촬영동의 || '-') + '</div></a>';
      });
      html += '</div>';
      $('#dgBody').outerHTML = d.dogs.length ? html : '<div class="empty">조건에 맞는 개체가 없습니다.</div>';
    });
  };
  $('#dogQ').addEventListener('input', function () { clearTimeout(window._dq); window._dq = setTimeout(load, 250); });
  load();
}

/* 6. 개체 카드 */
function viewDog(id) {
  var v = $('#view');
  v.innerHTML = pageHead('개체 카드', 'loading', '<a class="btn sm" href="#/dogs">목록</a>') + '<div id="dBody" class="empty">불러오는 중…</div>';
  api('dog', { id: id }).then(function (d) {
    if (!d) return;
    var g = d.dog;
    var html = pageHead(g.이름 + ' (' + g.견종 + ')', g.별칭 ? '별칭 ' + g.별칭 : '', '<a class="btn sm" href="#/dogs">목록</a>' +
      '<a class="btn sm primary" href="#/bodycheck/' + esc(g.dog_id) + '">멍바디 입력</a>');
    html += '<div class="grid g2">' +
      '<div class="card"><div class="card-t"><span class="dot"></span>프로필 · 기본정보</div><div class="kv">' +
      '<div class="k">견종</div><div>' + esc(g.견종) + '</div>' +
      '<div class="k">성별/중성화</div><div>' + esc(g.성별) + ' / ' + esc(g.중성화) + '</div>' +
      '<div class="k">생년월일</div><div>' + esc(g.생년월일) + '</div>' +
      '<div class="k">체중구간</div><div>' + esc(g.체중구간) + '</div>' +
      '<div class="k">동물등록번호</div><div>' + esc(g.동물등록번호 || '-') + '</div>' +
      '<div class="k">급여사료</div><div>' + esc(g.급여사료 || '-') + '</div>' +
      '<div class="k">알러지</div><div>' + esc(g.알러지 || '-') + '</div>' +
      '<div class="k">주요질병</div><div>' + esc(g.주요질병 || '-') + '</div>' +
      '<div class="k">배변</div><div>' + esc(g.배변) + '</div>' +
      '<div class="k">양치</div><div>' + esc(g.양치) + '</div>' +
      '<div class="k">멍바디 요일</div><div>' + esc(g.멍바디요일) + '</div>' +
      '<div class="k">촬영·SNS 동의</div><div>' + esc(g.촬영동의) + ' / ' + esc(g.SNS동의) + '</div>' +
      (d.owner ? '<div class="k">보호자</div><div>' + esc(d.owner.이름) + ' · ' + esc(d.owner.연락처) + '</div>' : '') +
      '</div></div>' +
      '<div class="card"><div class="card-t"><span class="dot"></span>월간 멍바디</div>' +
      (d.bodychecks.length ? '<table><thead><tr><th>날짜</th><th>체중</th><th>체온</th><th>판정</th></tr></thead><tbody>' +
        d.bodychecks.map(function (b) {
          return '<tr><td>' + esc(b.날짜.substring(5)) + '</td><td>' + esc(b.체중kg || '-') + '</td><td>' + esc(b.체온) + '</td>' +
            '<td><span class="chip ' + (b.판정 === '정상' ? 'ok' : b.판정 === '주의' ? 'warn' : 'bad') + '">' + esc(b.판정) + '</span></td></tr>';
        }).join('') + '</tbody></table>' : '<div class="empty">기록 없음</div>') +
      '</div></div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>프리노트 (내부)</div>' +
      '<div id="noteList">' + (d.notes.length ? d.notes.map(function (n) {
        return '<div class="list-item"><div class="muted" style="width:82px">' + esc(n.날짜.substring(5)) + '</div><div style="flex:1">' + esc(n.메모) + '</div></div>';
      }).join('') : '<div class="empty">메모 없음</div>') + '</div>' +
      '<div class="row" style="margin-top:8px"><input id="noteIn" type="text" placeholder="관찰 메모 추가" style="flex:1">' +
      '<button class="btn sm primary" id="noteGo">추가</button></div></div>';
    $('#view').innerHTML = html;
    $('#noteGo').onclick = function () {
      var memo = $('#noteIn').value.trim();
      if (!memo) return;
      api('dog_note', { dog_id: g.dog_id, memo: memo, date: todayStr() }).then(function (r) {
        if (r) { toast('메모 저장'); viewDog(g.dog_id); }
      }).catch(function () {});
    };
  });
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
  v.innerHTML = pageHead('영상·자료 승인함', '업무폰 메일로 온 검수 요청', '<a class="btn sm" href="#/media/board">상황판</a>') +
    '<div id="rvBody" class="empty">불러오는 중…</div>';
  api('media_review', {}).then(function (d) {
    if (!d) return;
    var html = '<div class="card"><div class="card-t"><span class="dot"></span>승인 대기 ' + d.total + '건</div>';
    if (!d.pending.length) html += '<div class="empty">승인할 항목이 없습니다.</div>';
    d.pending.forEach(function (p) {
      html += '<div class="list-item"><div class="avatar" style="background:#0E7C66;color:#fff">' + esc(initial(p.dog)) + '</div>' +
        '<div style="flex:1"><div><b>' + esc(p.dog) + '</b> <span class="muted">' + esc(p.사업부) + ' · ' + esc(p.slotLabel) + ' · ' + esc(p.media_type) + '</span></div>' +
        '<div class="muted">촬영 ' + esc(p.촬영자) + ' · 업로드 ' + esc(p.업로드시각) + (p.대기분 > 120 ? ' <b style="color:#C80808">(' + p.대기분 + '분 대기)</b>' : '') + '</div>' +
        (p.원본URL ? '<a class="small" href="' + esc(p.원본URL) + '" target="_blank" rel="noopener">원본 열기 ↗</a>' : '') + '</div>' +
        '<div class="row" style="gap:4px"><button class="btn sm primary" data-ap="' + esc(p.media_id) + '" data-dog="' + esc(p.dog_id) + '" data-date="' + esc(p.날짜) + '" data-slot="' + esc(p.slot) + '">승인</button>' +
        '<button class="btn sm" data-rj="' + esc(p.media_id) + '" data-dog="' + esc(p.dog_id) + '" data-date="' + esc(p.날짜) + '" data-slot="' + esc(p.slot) + '">반려</button></div></div>';
    });
    html += '</div>';
    $('#rvBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var a = e.target.closest('[data-ap]'), r = e.target.closest('[data-rj]');
      if (!a && !r) return;
      var t = a || r, dog = t.getAttribute('data-dog'), dt = t.getAttribute('data-date'), slot = t.getAttribute('data-slot');
      if (a) {
        api('media_save', { dog_id: dog, date: dt, slot: slot, op: 'approve' })
          .then(function () { toast('승인됨'); viewMediaReview(); }).catch(function () {});
      } else {
        var m = modal('<h3>반려 사유</h3><label class="f"><select id="rjR">' +
          ['흔들림', '견미검출', '사람노출', '길이초과', '동의없음', '기타'].map(function (x) { return '<option>' + x + '</option>'; }).join('') +
          '</select></label><button class="btn primary block" id="rjGo">반려</button>');
        m.querySelector('#rjGo').onclick = function () {
          api('media_save', { dog_id: dog, date: dt, slot: slot, op: 'reject', reason: m.querySelector('#rjR').value })
            .then(function () { toast('반려됨'); closeModal(); viewMediaReview(); }).catch(function () {});
        };
      }
    }, { once: true });
  });
}

/* 11. 4슬롯 상황판 */
function viewMediaBoard() {
  var dept = localStorage.getItem('petko_dept') || '유치원';
  var v = $('#view');
  v.innerHTML = pageHead('훈련영상 상황판', '견 × 필수 4슬롯 · 미촬영이 바로 보입니다',
    dateNav('mbDate', state.date)) + '<div id="mbBody" class="empty">불러오는 중…</div>';
  bindDateNav('mbDate', viewMediaBoard);
  api('media_board', { date: state.date, dept: dept }).then(function (d) {
    if (!d) return;
    var html = '<div class="row" style="margin-bottom:10px">' +
      d.depts.map(function (x) {
        return '<button class="chip' + (x === d.dept ? ' on' : '') + '" data-dept="' + esc(x) + '">' + esc(x) + '</button>';
      }).join('') + '</div>';
    html += '<div class="grid g4" style="margin-bottom:12px">' +
      stat('목표', d.target) + stat('미촬영', d.cards.미촬영, d.cards.미촬영 > 0) +
      stat('승인대기', d.cards.승인대기, d.cards.승인대기 > 0) + stat('완료율', d.완료율 + '%') + '</div>';
    html += '<div class="card" style="padding:8px;overflow:auto"><table class="mx"><thead><tr><th style="text-align:left">견 / 담당</th>' +
      d.slotLabels.map(function (l) { return '<th>' + esc(l) + '</th>'; }).join('') + '<th>완료</th><th>다음 조치</th></tr></thead><tbody>';
    d.subjects.forEach(function (s) {
      html += '<tr><td class="dog"><b>' + esc(s.이름) + '</b><div class="muted">' + esc(s.담당 || '-') + ' · ' + esc(s.사업부) + '</div></td>';
      s.cells.forEach(function (c) {
        html += '<td><div class="slot ' + c.status + '" data-dog="' + esc(s.dog_id) + '" data-slot="' + esc(c.slot) + '" data-status="' + esc(c.status) + '">' +
          '<span class="s">' + esc(c.statusLabel) + '</span>' + (c.time ? '<span>' + esc(c.time) + '</span>' : '') +
          (c.na사유 ? '<span>' + esc(c.na사유) + '</span>' : '') + '</div></td>';
      });
      html += '<td><b>' + s.완료 + '/' + s.전체 + '</b></td><td class="muted" style="text-align:left">' + esc(s.다음조치) + '</td></tr>';
    });
    html += '</tbody></table></div>';
    $('#mbBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
      var dp = e.target.closest('[data-dept]');
      if (dp) { localStorage.setItem('petko_dept', dp.getAttribute('data-dept')); viewMediaBoard(); return; }
      var cell = e.target.closest('.slot');
      if (cell) slotModal(cell.getAttribute('data-dog'), cell.getAttribute('data-slot'), cell.getAttribute('data-status'), d.dept);
    }, { once: true });
  });
}

function slotModal(dogId, slot, status, dept) {
  var html = '<h3>' + esc(SLOT_LABEL(slot)) + ' · ' + esc(statusLabel(status)) + '</h3>';
  if (status === 'none' || status === 'rejected' || status === 'na') {
    html += '<div class="range-note" style="margin-bottom:10px">업로드하면 <b>자동 크롭 · 자동 음소거 · 밝기 보정</b>이 기본 적용됩니다.</div>' +
      '<label class="f"><span class="l">자료 종류</span><select id="msType"><option value="photo">사진 (자동 크롭·밝기 보정)</option><option value="video">영상 (자동 크롭·음소거·밝기 보정)</option></select></label>' +
      '<label class="f"><span class="l">자동 크롭 비율</span><select id="msRatio"><option value="4:5">4:5 (기본)</option><option value="1:1">1:1 정방</option><option value="원본">원본 비율</option></select></label>' +
      '<label class="f"><span class="l">파일 선택 (사진/영상)</span><input id="msFile" type="file" accept="image/*,video/*"></label>' +
      '<div id="msPrev"></div>' +
      '<button class="btn primary block" id="msUp">업로드 · 자동 보정 · 승인요청</button>';
  }
  if (status === 'processing') {
    html += '<div class="muted" style="margin-bottom:8px">자동 보정(크롭·음소거·밝기)이 진행 중입니다.</div>' +
      '<button class="btn primary block" id="msDone">보정 완료 → 승인 요청</button>';
  }
  if (status === 'pending') {
    html += '<button class="btn primary block" id="msAp">승인</button><div style="height:8px"></div>' +
      '<button class="btn block" id="msRj">반려</button>';
  }
  if (status === 'approved') {
    html += '<button class="btn primary block" id="msSend">보호자 발송</button>';
  }
  html += '<div style="height:8px"></div><button class="btn ghost block" id="msNa">해당없음(사유)</button>' +
    '<div class="foot"><button class="btn ghost block" data-close="1">닫기</button></div>';
  var m = modal(html);
  var done = function (msg) { toast(msg); closeModal(); viewMediaBoard(); };
  var bind = function (id, fn) { var b = m.querySelector('#' + id); if (b) b.onclick = fn; };
  var picked = null, processed = null;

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
    var payload = { dog_id: dogId, date: state.date, slot: slot, op: 'upload', dept: dept, media_type: type,
                    url: picked ? picked.name : '', 자동크롭: true, 자동음소거: true, 밝기보정: true, 비율: ratio };
    api('media_save', payload).then(function (r) {
      if (!r) return;
      toast('업로드 완료 · 자동 보정 중');
      setTimeout(function () {
        api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'done', media_type: type,
          url: picked ? picked.name : '', result_url: processed ? processed.dataUrl : '', 비율: ratio,
          밝기값: processed ? processed.brightness : '자동' })
          .then(function (r2) { if (r2) done('자동 보정 완료 · 승인요청 메일 발송'); }).catch(function () {});
      }, type === 'photo' ? 500 : 1400);
    }).catch(function () {});
  });
  bind('msDone', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'done' })
      .then(function (r) { if (r) done('보정 완료 · 승인요청 메일 발송'); }).catch(function () {});
  });
  bind('msAp', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'approve' })
      .then(function (r) { if (r) done('승인됨'); }).catch(function () {});
  });
  bind('msRj', function () {
    var r = prompt('반려 사유 (흔들림/견미검출/사람노출/길이초과/동의없음/기타)', '흔들림');
    if (!r) return;
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'reject', reason: r })
      .then(function (x) { if (x) done('반려됨'); }).catch(function () {});
  });
  bind('msSend', function () {
    api('media_save', { dog_id: dogId, date: state.date, slot: slot, op: 'send' })
      .then(function (r) { if (r) done('보호자 발송 완료'); }).catch(function () {});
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

/* 12. 근무표 */
function viewShift() {
  var month = state.shiftMonth || monthOf(state.date);
  var v = $('#view');
  v.innerHTML = pageHead('근무표', month, '<button class="btn sm" data-mv="-1">◀</button><button class="btn sm" data-mv="1">▶</button>' +
    (state.user && state.user.canLead ? '<a class="btn sm primary" href="#/shift/edit">설정</a>' : '')) + '<div id="shBody" class="empty">불러오는 중…</div>';
  $('#view').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mv]');
    if (!b) return;
    state.shiftMonth = shiftMonth(month, +b.getAttribute('data-mv'));
    viewShift();
  }, { once: true });
  api('shift_board', { month: month }).then(function (d) {
    if (!d) return;
    var html = '<div class="shift-wrap"><table class="shift"><thead><tr><th class="name">직원</th>';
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
        html += '<td class="' + (day === todayStr() ? 'today' : '') + '"><span class="cell ' + cls + '" style="' + style + '">' +
          (cell ? esc(cell.code) : '·') + '</span></td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div><div class="legend" style="margin-top:10px">' +
      d.codes.slice(0, 11).map(function (c) {
        return '<span><i style="background:' + c.색상 + '"></i>' + esc(c.code) + ' ' + esc(c.명칭) + '</span>';
      }).join('') + '</div>';
    $('#shBody').outerHTML = html;
  });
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
        '<div class="row" style="gap:4px"><button class="btn sm primary" data-lc="' + esc(q.leave_id) + '" data-dec="confirm">확인</button>' +
        '<button class="btn sm" data-lc="' + esc(q.leave_id) + '" data-dec="reject">반려</button></div></div>';
    });
    html += '</div>';
    $('#lcBody').outerHTML = html;
    $('#view').addEventListener('click', function (e) {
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
    var html = '<div class="grid g3" style="margin-bottom:12px">' + stat('이번 달 연차', d.연차사용 + '일') +
      stat('기록 일수', d.rows.length) + stat('오늘', (d.오늘.기록 && d.오늘.기록.출근) || '-') + '</div>';
    html += '<div class="card"><div class="card-t"><span class="dot"></span>' + esc(d.month) + ' 기록</div>';
    if (!d.rows.length) html += '<div class="empty">기록이 없습니다. 출근 버튼으로 시작하세요.</div>';
    else {
      html += '<table><thead><tr><th>날짜</th><th>코드</th><th>예정</th><th>출근</th><th>퇴근</th><th>지각</th></tr></thead><tbody>';
      d.rows.forEach(function (r) {
        html += '<tr><td>' + esc(r.날짜.substring(5)) + '(' + esc(r.요일) + ')</td><td>' + esc(r.코드) + '</td>' +
          '<td>' + esc(r.예정) + '</td><td>' + esc(r.출근) + '</td><td>' + esc(r.퇴근) + '</td>' +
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
  api('form_get', { date: state.date }).then(function (d) {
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
    $('#fmSave').onclick = function () {
      api('form_save', { date: d.date, sections: collect(), dept: d.dept, 책임: $('#fmResp').value, 부문담당: $('#fmDept').value })
        .then(function (r) { if (r) toast('임시저장'); }).catch(function () {});
    };
    $('#fmSubmit').onclick = function () {
      api('form_save', { date: d.date, sections: collect(), dept: d.dept, 책임: $('#fmResp').value, 부문담당: $('#fmDept').value, submit: true })
        .then(function (r) { if (r) { toast('제출 완료'); viewForm(); } }).catch(function () {});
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
    $('#adBody').outerHTML = html;
  });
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
    ['#/board', '타임라인 보드'], ['#/today/checkin', '등원·퇴원 체크'], ['#/dogs', '아이들'],
    ['#/bodycheck', '멍바디'], ['#/media/board', '4슬롯 상황판'], ['#/media/review', '영상 승인함'],
    ['#/assign', '훈련 배정'], ['#/assign/me', '내 배정'], ['#/shift', '근무표'],
    ['#/shift/me', '내 근무'], ['#/leave/new', '연차 신청'], ['#/leave/substitute', '대체자 수락'],
    ['#/leave/check', '연차 확인'], ['#/attendance', '근태'], ['#/report-form', '업무보고서'],
    ['#/report-form/status', '제출 현황'], ['#/report-form/close', '마감 Checklist'],
    ['#/tasks', '내 업무'], ['#/handover', '인수인계'], ['#/admin', '경영지원 홈'], ['#/shift/edit', '근무표 설정']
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
