/* GLUSE GPT V3.9 add-on: image attachments + account/credit/key panel.
   Add <script src="/gluse-v38-vision.js"></script> before </body>. */
(function () {
  'use strict';
  if (window.__GLUSE_V38__) return;
  window.__GLUSE_V38__ = true;

  var API = '';
  var DEVICE_STORAGE_KEY = 'gluse_device_v38';
  var deviceId = localStorage.getItem(DEVICE_STORAGE_KEY);
  if (!deviceId || !/^[a-f0-9]{32,64}$/i.test(deviceId)) {
    var bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    deviceId = Array.from(bytes).map(function (x) { return x.toString(16).padStart(2, '0'); }).join('');
    localStorage.setItem(DEVICE_STORAGE_KEY, deviceId);
  }

  var pendingImages = [];
  var account = null;
  var authMode = 'login';
  var rewardTimer = null;

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'style') node.setAttribute('style', attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    if (text != null) node.textContent = text;
    return node;
  }
  function toast(message) {
    var t = document.getElementById('gluse38Toast');
    if (!t) { t = el('div', { id: 'gluse38Toast' }); document.body.appendChild(t); }
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  async function api(path, body, method) {
    var options = { method: method || (body ? 'POST' : 'GET'), credentials: 'same-origin', headers: {} };
    if (body != null) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
    var response = await fetch(API + path, options);
    var data = {};
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));
    return data;
  }
  function updateLauncher() {
    var b = document.getElementById('gluse38Launcher');
    if (!b) return;
    b.textContent = account ? ('GLUSE · ' + account.credits + ' CR') : 'GLUSE · ĐĂNG NHẬP';
    b.title = account ? ('Tài khoản ' + account.username + ' · ' + account.credits + ' credit') : 'Đăng nhập / tạo tài khoản';
  }
  function setAccount(data) {
    account = data && data.account ? data.account : null;
    updateLauncher();
    renderPanel();
  }
  async function refreshAccount() {
    try { setAccount(await api('/api/account/me')); }
    catch (_) { account = null; updateLauncher(); }
  }

  var style = el('style', {});
  style.textContent = `
    #gluse38Launcher{position:fixed;z-index:9997;right:14px;top:14px;border:1px solid #41434b;background:#111318;color:#f5f6fa;border-radius:999px;padding:10px 14px;font:700 12px/1.1 system-ui;letter-spacing:.2px;box-shadow:0 8px 28px #0008;cursor:pointer}
    #gluse38Overlay{position:fixed;inset:0;z-index:9998;background:#050609b8;display:none;align-items:center;justify-content:center;padding:16px;backdrop-filter:blur(9px)}
    #gluse38Panel{width:min(440px,100%);max-height:88vh;overflow:auto;background:#111319;color:#f3f4f6;border:1px solid #30333b;border-radius:22px;padding:20px;box-shadow:0 24px 90px #000b;font:14px/1.45 system-ui}
    #gluse38Panel *{box-sizing:border-box}#gluse38Panel h2{font-size:20px;margin:0;font-weight:800}#gluse38Panel p{color:#a6a9b2;margin:6px 0 14px}
    #gluse38Panel input{width:100%;background:#090b0f;color:#f7f7f9;border:1px solid #353944;border-radius:12px;padding:12px 13px;margin:6px 0;font:14px system-ui;outline:none}
    #gluse38Panel input:focus{border-color:#aeb4c2}#gluse38Panel button{border:1px solid #454954;border-radius:12px;padding:11px 13px;background:#20232b;color:#f5f6fa;font:700 13px system-ui;cursor:pointer}
    #gluse38Panel button.primary{background:#f1f2f4;color:#121318;border-color:#f1f2f4}#gluse38Panel button:disabled{opacity:.45;cursor:not-allowed}
    #gluse38Panel .g38-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
    #gluse38Panel .g38-row{display:flex;gap:8px;align-items:center}#gluse38Panel .g38-row>*{flex:1}
    #gluse38Panel .g38-balance{background:#1a1d24;border:1px solid #343741;border-radius:16px;padding:15px;margin:14px 0}
    #gluse38Panel .g38-count{font-size:30px;font-weight:900;letter-spacing:-1px}#gluse38Panel .g38-key{word-break:break-all;background:#080a0e;border:1px dashed #737986;border-radius:12px;padding:12px;margin:10px 0;font:700 13px ui-monospace,monospace}
    #gluse38Panel .g38-note{font-size:12px;color:#9297a2;margin-top:12px}#gluse38Panel .g38-error{color:#ffb3b3;font-size:13px;min-height:18px;margin:6px 0}
    #gluse38Panel .g38-link{color:#c6cad3;text-decoration:underline;cursor:pointer;background:none!important;border:0!important;padding:4px!important}
    #gluse38Toast{position:fixed;z-index:10000;left:50%;bottom:24px;transform:translate(-50%,16px);opacity:0;pointer-events:none;max-width:90vw;background:#20232b;color:#fff;border:1px solid #444955;border-radius:13px;padding:11px 15px;font:13px system-ui;box-shadow:0 8px 30px #0008;transition:.2s}
    #gluse38Toast.show{opacity:1;transform:translate(-50%,0)}
    #gluse38Upload{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 10px;margin:0 0 8px;border:1px solid #383b44;border-radius:14px;background:#111318;color:#e9eaf0;font:12px system-ui}
    #gluse38Upload button{border:1px solid #4a4e59;background:#20232b;color:#f2f3f7;border-radius:10px;padding:8px 11px;font:700 12px system-ui;cursor:pointer}
    #gluse38Previews{display:flex;gap:7px;align-items:center;flex-wrap:wrap}#gluse38Previews .g38-thumb{position:relative;width:48px;height:48px;border-radius:9px;overflow:hidden;border:1px solid #50545e}
    #gluse38Previews img{width:100%;height:100%;object-fit:cover}#gluse38Previews button{position:absolute;top:1px;right:1px;padding:0;width:18px;height:18px;border:0;border-radius:50%;background:#000c;color:#fff;font:12px system-ui}
    @media(max-width:600px){#gluse38Launcher{top:10px;right:10px;padding:9px 11px;font-size:11px}#gluse38Panel{padding:16px;border-radius:18px}}
  `;
  document.head.appendChild(style);

  var launcher = el('button', { id: 'gluse38Launcher', type: 'button' }, 'GLUSE · ĐĂNG NHẬP');
  var overlay = el('div', { id: 'gluse38Overlay' });
  var panel = el('div', { id: 'gluse38Panel', role: 'dialog', 'aria-modal': 'true' });
  overlay.appendChild(panel);
  document.body.appendChild(launcher);
  document.body.appendChild(overlay);

  function closePanel() { overlay.style.display = 'none'; }
  function openPanel() { overlay.style.display = 'flex'; renderPanel(); }
  launcher.addEventListener('click', function () { openPanel(); refreshAccount(); var pendingState = sessionStorage.getItem('gluse_reward_pending'); if (pendingState) showRewardKey(pendingState, 0); });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) closePanel(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePanel(); });

  function renderPanel(errorText) {
    panel.replaceChildren();
    var head = el('div', { class: 'g38-head' });
    var brand = el('div', {}); brand.appendChild(el('h2', {}, 'GLUSE GPT')); brand.appendChild(el('p', {}, 'Tài khoản · Credit · Key kiểm tra'));
    var close = el('button', { type: 'button' }, 'Đóng'); close.addEventListener('click', closePanel);
    head.appendChild(brand); head.appendChild(close); panel.appendChild(head);
    var error = el('div', { class: 'g38-error', id: 'g38Error' }, errorText || ''); panel.appendChild(error);

    if (!account) {
      var title = el('h3', {}, authMode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản');
      panel.appendChild(title);
      var form = el('form', {});
      var username = el('input', { name: 'username', autocomplete: 'username', placeholder: 'Tên tài khoản (3–24 ký tự)', required: 'required', minlength: '3', maxlength: '24' });
      var password = el('input', { name: 'password', type: 'password', autocomplete: authMode === 'login' ? 'current-password' : 'new-password', placeholder: 'Mật khẩu (ít nhất 8 ký tự)', required: 'required', minlength: '8', maxlength: '128' });
      var submit = el('button', { class: 'primary', type: 'submit' }, authMode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản · Nhận 15 credit');
      form.appendChild(username); form.appendChild(password); form.appendChild(submit);
      form.addEventListener('submit', async function (e) {
        e.preventDefault(); submit.disabled = true; error.textContent = 'Đang xác thực…';
        try {
          var endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
          var data = await api(endpoint, { username: username.value, password: password.value });
          setAccount(data); toast(authMode === 'login' ? 'Đăng nhập thành công.' : 'Tài khoản đã tạo · 15 credit ban đầu.');
        } catch (err) { error.textContent = err.message; }
        finally { submit.disabled = false; }
      });
      panel.appendChild(form);
      var switcher = el('button', { class: 'g38-link', type: 'button' }, authMode === 'login' ? 'Chưa có tài khoản? Tạo tài khoản' : 'Đã có tài khoản? Đăng nhập');
      switcher.addEventListener('click', function () { authMode = authMode === 'login' ? 'register' : 'login'; renderPanel(); });
      panel.appendChild(switcher);
      panel.appendChild(el('div', { class: 'g38-note' }, 'Mỗi tài khoản có 15 credit khởi đầu. Mật khẩu được băm ở server; không đặt API key Gemini trong trình duyệt.'));
      return;
    }

    var balance = el('div', { class: 'g38-balance' });
    balance.appendChild(el('div', {}, 'Xin chào, ' + account.username));
    balance.appendChild(el('div', { class: 'g38-count' }, String(account.credits) + ' CR'));
    balance.appendChild(el('div', { class: 'g38-note' }, 'Mỗi lần gửi yêu cầu AI thành công sẽ dùng 1 credit.'));
    panel.appendChild(balance);

    var rewardTitle = el('h3', {}, 'Kiếm thêm credit'); panel.appendChild(rewardTitle);
    var rewardBtn = el('button', { class: 'primary', type: 'button' }, 'Kiếm 5 credit · Tối đa 5 lần/ngày');
    rewardBtn.addEventListener('click', async function () {
      rewardBtn.disabled = true; error.textContent = 'Đang tạo nhiệm vụ…';
      try { var reward = await api('/api/rewards/start', { deviceId: deviceId }); window.location.href = reward.url; }
      catch (err) { error.textContent = err.message; rewardBtn.disabled = false; }
    });
    panel.appendChild(rewardBtn);
    panel.appendChild(el('div', { class: 'g38-note' }, 'Credit chỉ được cấp sau khi hệ thống nhận webhook xác nhận hoàn tất từ nhà cung cấp nhiệm vụ.'));

    var keyTitle = el('h3', {}, 'Kiểm tra key'); panel.appendChild(keyTitle);
    var keyForm = el('form', {}); var keyInput = el('input', { name: 'key', placeholder: 'GLUSE-XXXXXXXXXXXXXXXX', autocomplete: 'off', maxlength: '22', required: 'required' });
    var redeem = el('button', { class: 'primary', type: 'submit' }, 'Kiểm tra key · +5 credit');
    keyForm.appendChild(keyInput); keyForm.appendChild(redeem);
    keyForm.addEventListener('submit', async function (e) {
      e.preventDefault(); redeem.disabled = true; error.textContent = 'Đang kiểm tra key trên server…';
      try { var data = await api('/api/keys/redeem', { key: keyInput.value, deviceId: deviceId }); account.credits = data.credits; renderPanel(); toast('Key hợp lệ · +' + data.added + ' credit.'); }
      catch (err) { error.textContent = err.message; }
      finally { redeem.disabled = false; }
    });
    panel.appendChild(keyForm);

    var logout = el('button', { type: 'button' }, 'Đăng xuất');
    logout.addEventListener('click', async function () { try { await api('/api/auth/logout', {}); } catch (_) {} account = null; authMode = 'login'; renderPanel(); updateLauncher(); });
    panel.appendChild(logout);
    panel.appendChild(el('div', { class: 'g38-note' }, 'Key dùng một lần, hết hạn sau 30 phút và gắn với hồ sơ trình duyệt đã tạo nhiệm vụ (không phải mã phần cứng). Xóa dữ liệu trình duyệt có thể làm mất mã thiết bị đã lưu.'));
  }

  async function showRewardKey(state, attempt) {
    if (!state || !/^[a-f0-9]{48}$/.test(state)) return;
    openPanel();
    var tries = attempt || 0;
    try {
      var result = await api('/api/rewards/status?state=' + encodeURIComponent(state), null, 'GET');
      if (result.status === 'completed' && result.key) {
        var existing = panel.querySelector('.g38-reward-result');
        if (existing) existing.remove();
        var wrap = el('div', { class: 'g38-balance g38-reward-result' });
        wrap.appendChild(el('h3', {}, 'Nhiệm vụ hoàn tất · Key của bạn'));
        wrap.appendChild(el('div', { class: 'g38-key' }, result.key));
        var copy = el('button', { class: 'primary', type: 'button' }, 'Copy key');
        copy.addEventListener('click', async function () { try { await navigator.clipboard.writeText(result.key); sessionStorage.removeItem('gluse_reward_pending'); toast('Đã copy key.'); } catch (_) { toast('Không copy được. Hãy chọn và copy key thủ công.'); } });
        wrap.appendChild(copy); wrap.appendChild(el('div', { class: 'g38-note' }, 'Quay về sảnh, dán key vào mục Kiểm tra key để nhận 5 credit.'));
        panel.appendChild(wrap);
        return;
      }
      if (result.status === 'pending' && tries < 20) {
        var note = panel.querySelector('#g38RewardWait');
        if (!note) { note = el('div', { id: 'g38RewardWait', class: 'g38-note' }, 'Đang chờ server xác nhận nhiệm vụ…'); panel.appendChild(note); }
        rewardTimer = setTimeout(function () { showRewardKey(state, tries + 1); }, 3000);
      } else if (result.status !== 'completed') toast('Nhiệm vụ chưa được xác nhận.');
    } catch (err) { toast(err.message); }
  }

  var search = new URLSearchParams(location.search);
  var rewardState = search.get('gluse_reward');
  if (rewardState) {
    sessionStorage.setItem('gluse_reward_pending', rewardState);
    search.delete('gluse_reward');
    var clean = location.pathname + (search.toString() ? '?' + search.toString() : '') + location.hash;
    history.replaceState({}, '', clean);
    refreshAccount().then(function () { showRewardKey(rewardState, 0); });
  } else refreshAccount();

  // Upload tray. It attaches images to the outgoing /api/chat request without
  // saving their base64 data in local chat history or localStorage.
  function fileToDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Không đọc được ảnh.')); };
      reader.readAsDataURL(blob);
    });
  }
  async function compressImage(file) {
    if (!file.type || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('Chỉ nhận ảnh JPG, PNG hoặc WebP.');
    if (file.size > 12 * 1024 * 1024) throw new Error('Ảnh gốc tối đa 12 MB.');
    var bitmap;
    try { bitmap = await createImageBitmap(file); } catch (_) { throw new Error('Trình duyệt không đọc được ảnh này.'); }
    var scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    var ctx = canvas.getContext('2d', { alpha: false });
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/webp', 0.82); });
    if (!blob) blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.78); });
    var quality = 0.72;
    while (blob && blob.size > 2.5 * 1024 * 1024 && quality >= 0.45) {
      blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', quality); });
      quality -= 0.1;
    }
    if (!blob || blob.size > 3 * 1024 * 1024) throw new Error('Ảnh sau nén vẫn quá lớn.');
    var dataUrl = await fileToDataUrl(blob);
    var comma = dataUrl.indexOf(',');
    return { mimeType: blob.type || 'image/jpeg', data: dataUrl.slice(comma + 1), preview: dataUrl, size: blob.size };
  }
  function drawPreviews() {
    var box = document.getElementById('gluse38Previews'); if (!box) return;
    box.replaceChildren();
    pendingImages.forEach(function (item, index) {
      var thumb = el('div', { class: 'g38-thumb' });
      var img = el('img', { alt: 'Ảnh đính kèm ' + (index + 1), src: item.preview });
      var remove = el('button', { type: 'button', title: 'Xóa ảnh' }, '×');
      remove.addEventListener('click', function () { pendingImages.splice(index, 1); drawPreviews(); });
      thumb.appendChild(img); thumb.appendChild(remove); box.appendChild(thumb);
    });
  }
  function installUploadTray() {
    var composer = document.querySelector('.composer');
    if (!composer || document.getElementById('gluse38Upload')) return !!composer;
    var tray = el('div', { id: 'gluse38Upload' });
    var pick = el('button', { type: 'button' }, '＋ Upload ảnh');
    var hint = el('span', {}, 'JPG · PNG · WebP · tối đa 3 ảnh');
    var previews = el('div', { id: 'gluse38Previews' });
    var input = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: 'multiple', hidden: 'hidden' });
    pick.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', async function () {
      var files = Array.from(input.files || []); input.value = '';
      for (var i = 0; i < files.length; i++) {
        if (pendingImages.length >= 3) { toast('Tối đa 3 ảnh mỗi câu hỏi.'); break; }
        try {
          var image = await compressImage(files[i]);
          var sum = pendingImages.reduce(function (n, x) { return n + x.size; }, 0) + image.size;
          if (sum > 6 * 1024 * 1024) { toast('Tổng dung lượng ảnh tối đa 6 MB.'); break; }
          pendingImages.push(image);
        } catch (err) { toast(err.message); }
      }
      drawPreviews();
    });
    tray.appendChild(pick); tray.appendChild(hint); tray.appendChild(previews); tray.appendChild(input);
    composer.insertBefore(tray, composer.firstChild);
    return true;
  }
  if (!installUploadTray()) {
    var observer = new MutationObserver(function () { if (installUploadTray()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  var originalFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var requestInit = init ? Object.assign({}, init) : {};
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var isChat = false;
    try { isChat = new URL(url, location.href).pathname.endsWith('/api/chat'); } catch (_) {}
    if (isChat && requestInit.body && typeof requestInit.body === 'string') {
      var sentImages = [];
      try {
        var payload = JSON.parse(requestInit.body);
        var messages = Array.isArray(payload.messages) ? payload.messages : [];
        var lastUser = null;
        for (var i = messages.length - 1; i >= 0; i--) if (messages[i] && messages[i].role === 'user') { lastUser = messages[i]; break; }
        if (lastUser && pendingImages.length) {
          sentImages = pendingImages.slice();
          lastUser.images = sentImages.map(function (x) { return { mimeType: x.mimeType, data: x.data }; });
          pendingImages = []; drawPreviews();
          requestInit.body = JSON.stringify(payload);
        }
      } catch (_) {}
      if (!requestInit.credentials) requestInit.credentials = 'same-origin';
      return originalFetch(input, requestInit).then(function (response) {
        var updated = response.headers.get('X-GLUSE-Credits');
        if (updated != null && account) { account.credits = Number(updated); updateLauncher(); }
        if (response.status === 402) { toast('Đã hết credit. Mở tài khoản để kiếm thêm.'); openPanel(); }
        if (response.status === 401) { toast('Đăng nhập để tiếp tục dùng AI.'); openPanel(); }
        if (!response.ok && sentImages.length) { pendingImages = sentImages.concat(pendingImages).slice(0, 3); drawPreviews(); }
        return response;
      }).catch(function (error) {
        if (sentImages.length) { pendingImages = sentImages.concat(pendingImages).slice(0, 3); drawPreviews(); }
        throw error;
      });
    }
    return originalFetch(input, requestInit);
  };

  window.GLUSEVision = {
    version: '3.9',
    deviceId: deviceId,
    clearImages: function () { pendingImages = []; drawPreviews(); },
    pendingImageCount: function () { return pendingImages.length; },
    refreshAccount: refreshAccount,
    openAccount: openPanel
  };
})();
