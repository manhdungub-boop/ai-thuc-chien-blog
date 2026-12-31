const menuButton = document.querySelector('.menu-toggle');
const nav = document.querySelector('.site-header nav');

if (menuButton && nav) {
  menuButton.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
    menuButton.textContent = open ? '×' : '☰';
  });

  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      nav.classList.remove('open');
      menuButton.setAttribute('aria-expanded', 'false');
      menuButton.setAttribute('aria-label', 'Mở menu');
      menuButton.textContent = '☰';
    });
  });
}

const year = document.querySelector('#year');
if (year) year.textContent = String(new Date().getFullYear());

// Count aggregate page views on every public HTML page; no visitor IP is sent or stored.
(() => {
  if (typeof fetch !== 'function' || typeof location === 'undefined') return;
  const endpoint = '/api/community';
  const viewNode = typeof document.getElementById === 'function' ? document.getElementById('site-view-count') : null;
  const updateCount = async () => {
    try {
      const response = await fetch(endpoint + '/analytics/stats', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      if (viewNode) viewNode.textContent = `Lượt xem trang: ${Number(data.totalViews || 0).toLocaleString('vi-VN')}`;
    } catch (_error) { /* Analytics must never block page rendering. */ }
  };
  fetch(endpoint + '/analytics/pageview', { method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: location.pathname }) })
    .then(updateCount).catch(updateCount);
})();

// Accessible copy buttons for reusable prompt templates and other text blocks.
const copyButtons = document.querySelectorAll('[data-copy-target]');
copyButtons.forEach((button) => {
  const targetId = button.getAttribute('data-copy-target');
  const statusId = button.getAttribute('data-copy-status');
  const target = targetId ? document.getElementById(targetId) : null;
  const status = statusId ? document.getElementById(statusId) : null;
  if (!target) {
    button.disabled = true;
    if (status) status.textContent = 'Không tìm thấy nội dung cần sao chép.';
    return;
  }
  button.addEventListener('click', async () => {
    const text = 'value' in target ? target.value : (target.textContent || '');
    if (!text.trim()) {
      if (status) status.textContent = 'Không có nội dung để sao chép.';
      return;
    }
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(text);
      if (status) status.textContent = 'Đã sao chép. Bạn có thể dán vào công cụ AI.';
    } catch (_error) {
      if (status) status.textContent = 'Không thể sao chép tự động. Hãy chọn nội dung rồi sao chép thủ công.';
    }
  });
});

// Client-side article search and topic filters. Topic cards used to point to the same
// unfiltered list; this keeps search and topic selection working together.
const articleSearch = document.querySelector('#article-search');
const articleSearchStatus = document.querySelector('#article-search-status');
const articleGrid = document.querySelector('#article-grid');
const searchableArticles = Array.from(document.querySelectorAll('#article-grid .article-card'));
const articleTools = document.querySelector('.article-tools');
const topicCards = Array.from(document.querySelectorAll('.topic-card[data-topic]'));
const topicLabels = {
  tools: 'Công cụ AI',
  automation: 'Tự động hóa',
  content: 'AI sáng tạo',
  earning: 'AI kiếm tiền'
};
const topicKeywords = {
  tools: ['công cụ', 'api key', 'rag', 'kiểm thử chất lượng ai', 'json schema', 'bản đồ công cụ'],
  automation: ['workflow', 'tự động hóa', 'activepieces', 'retry', 'chống trùng', 'schema'],
  content: ['prompt', 'kiểm chứng nội dung', 'bắt đầu với ai', 'seo kỹ thuật', 'search console', 'prompt injection'],
  // These are practical building blocks for an AI-powered online business, not promises of income.
  earning: ['đo hiệu quả blog', 'bản đồ công cụ', 'đo hiệu quả workflow', 'workflow ai có kiểm duyệt', 'seo kỹ thuật', 'activepieces']
};
let selectedTopic = '';

const normalizeSearchText = (value) => String(value || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .trim();

const filterArticles = () => {
  const query = normalizeSearchText(articleSearch ? articleSearch.value : '');
  const keywords = (topicKeywords[selectedTopic] || []).map(normalizeSearchText);
  let visibleCount = 0;

  searchableArticles.forEach((article) => {
    const searchableText = normalizeSearchText(article.textContent || '');
    const matchesQuery = !query || searchableText.includes(query);
    const matchesTopic = !selectedTopic || keywords.some((keyword) => searchableText.includes(keyword));
    article.hidden = !(matchesQuery && matchesTopic);
    if (!article.hidden) visibleCount += 1;
  });

  if (!articleSearchStatus) return;
  const topicPrefix = selectedTopic ? `Chủ đề: ${topicLabels[selectedTopic]}. ` : '';
  if (!query && !selectedTopic) {
    articleSearchStatus.textContent = `Hiển thị tất cả ${searchableArticles.length} bài viết.`;
  } else if (visibleCount) {
    const earningNote = selectedTopic === 'earning' ? ' Đây là các bài nền tảng vận hành, không phải cam kết thu nhập.' : '';
    articleSearchStatus.textContent = `${topicPrefix}Hiển thị ${visibleCount}/${searchableArticles.length} bài viết phù hợp${query ? ' với từ khóa tìm kiếm' : ''}.${earningNote}`;
  } else if (selectedTopic === 'earning' && !query) {
    articleSearchStatus.textContent = 'Chưa có bài chuyên biệt về tạo doanh thu bằng AI. Các bài đang hiển thị sẽ được bổ sung khi có nội dung phù hợp; hãy chọn chủ đề khác để tiếp tục đọc.';
  } else {
    articleSearchStatus.textContent = 'Không tìm thấy bài viết phù hợp. Thử từ khóa khác hoặc chọn lại chủ đề đang mở.';
  }
};

if (searchableArticles.length) {
  if (articleSearch) articleSearch.addEventListener('input', filterArticles);
  if (articleTools) articleTools.hidden = false;
  topicCards.forEach((card) => {
    card.addEventListener('click', () => {
      const topic = card.getAttribute('data-topic') || '';
      selectedTopic = selectedTopic === topic ? '' : topic;
      topicCards.forEach((item) => {
        if (item === card && selectedTopic) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      });
      if (articleSearch) articleSearch.value = '';
      filterArticles();
    });
  });
  filterArticles();
}

const revealItems = document.querySelectorAll('.topic-card, .article-card, .intro-grid');
const reduceMotion = window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if ('IntersectionObserver' in window && !reduceMotion && revealItems.length) {
  const revealStyle = document.createElement('style');
  revealStyle.textContent = [
    '.reveal-ready{opacity:0;transform:translateY(14px);transition:opacity .6s ease,transform .6s ease}',
    '.reveal-ready.visible{opacity:1;transform:translateY(0)}',
    '@media(prefers-reduced-motion:reduce){.reveal-ready{opacity:1;transform:none;transition:none}}'
  ].join('');
  document.head.appendChild(revealStyle);

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });

  revealItems.forEach((element) => {
    element.classList.add('reveal-ready');
    observer.observe(element);
  });
} else {
  // Keep content visible when reveal animations are unavailable or not wanted.
  revealItems.forEach((element) => element.classList.add('visible'));
}


// Member registration and persistent topic discussion rooms.
(() => {
  if (!document.body || typeof document.createElement !== 'function') return;
  const root = document.getElementById('cong-dong');
  if (!root) return;
  const primaryHost = 'ai-thuc-chien-blog.manhdungub.workers.dev';
  const authPanel = root.querySelector('#community-auth-panel');
  const memberPanel = root.querySelector('#community-member-panel');
  const authForm = root.querySelector('#community-auth-form');
  const authTitle = root.querySelector('#community-auth-title');
  const authDescription = root.querySelector('#community-auth-description');
  const authSubmit = root.querySelector('#community-auth-submit');
  const authStatus = root.querySelector('#community-auth-status');

  // Keep Google sign-in controls in server-rendered HTML so they do not depend on dynamic DOM insertion.
  const socialAuthContainer = root.querySelector('#community-social-auth');
  const socialGoogleButton = root.querySelector('#community-google-signin');
  if (socialGoogleButton) socialGoogleButton.href = '/api/community/oauth/google/start';
  let googleOAuthReady = false;
  let oauthNotice = null;
  const verifyButton = root.querySelector('#community-verify-confirm');
  const resendButton = root.querySelector('#community-resend-verification');
  const forgotPasswordButton = root.querySelector('#community-forgot-password');
  const passwordResetForm = root.querySelector('#community-password-reset-form');
  const newPasswordInput = root.querySelector('#community-new-password');
  const passwordResetSubmit = root.querySelector('#community-password-reset-submit');
  let pendingVerificationEmail = '';
  const queryParams = new URLSearchParams(window.location.search);
  // Email links may carry reset tokens in the query portion of the URL fragment.
  const fragmentQuery = window.location.hash.includes('?') ? window.location.hash.slice(window.location.hash.indexOf('?') + 1) : '';
  const fragmentParams = new URLSearchParams(fragmentQuery);
  const verificationToken = queryParams.get('verify') || fragmentParams.get('verify') || '';
  const passwordResetToken = queryParams.get('reset') || fragmentParams.get('reset') || '';
  const switchCopy = root.querySelector('#community-switch-copy');
  const switchModeButton = root.querySelector('#community-switch-mode');
  const usernameWrap = root.querySelector('#community-username-wrap');
  const usernameInput = root.querySelector('#community-username');
  const displayWrap = root.querySelector('#community-display-wrap');
  const displayInput = root.querySelector('#community-display-name');
  const emailInput = root.querySelector('#community-email');
  const passwordInput = root.querySelector('#community-password');
  const memberName = root.querySelector('#community-member-name');
  const memberIp = root.querySelector('#community-member-ip');
  const memberStatus = root.querySelector('#community-member-status');
  const topicViewCount = root.querySelector('#community-topic-views');
  const topicOnlineCount = root.querySelector('#community-topic-online');
  const logoutButton = root.querySelector('#community-logout');
  const roomTitle = root.querySelector('#community-room-title');
  const roomDescription = root.querySelector('#community-room-description');
  const roomTabs = Array.from(root.querySelectorAll('[data-community-topic]'));
  const loginPrompt = root.querySelector('#community-login-prompt');
  const messageList = root.querySelector('#community-messages');
  const roomStatus = root.querySelector('#community-room-status');
  const chatForm = root.querySelector('#community-chat-form');
  const messageInput = root.querySelector('#community-message-input');
  const sendButton = root.querySelector('#community-send');
  const roomInfo = {
    tools: { title: 'Công cụ AI', description: 'Hỏi đáp và chia sẻ cách chọn, sử dụng công cụ AI.' },
    automation: { title: 'Tự động hóa', description: 'Trao đổi workflow, tích hợp ứng dụng và xử lý lỗi.' },
    content: { title: 'AI sáng tạo', description: 'Chia sẻ prompt, quy trình viết và kiểm chứng nội dung.' },
    earning: { title: 'AI kiếm tiền', description: 'Thảo luận thử nghiệm mô hình, đo nhu cầu và hiệu quả thực tế.' }
  };
  let authMode = 'register';
  let currentMember = null;
  let currentTopic = 'tools';
  let sending = false;
  let loading = false;

  const setStatus = (node, text, kind = '') => {
    if (!node) return;
    node.textContent = text || '';
    node.dataset.kind = kind;
  };
  const api = async (path, options = {}) => {
    const response = await fetch(`/api/community${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    let payload = {};
    try { payload = await response.json(); } catch (_error) { /* Keep a safe fallback for non-JSON responses. */ }
    if (!response.ok) {
      const error = new Error(payload.error || `Yêu cầu thất bại (${response.status}).`);
      error.status = response.status;
      error.code = payload.code || "";
      throw error;
    }
    return payload;
  };
  const setAuthMode = (mode) => {
    authMode = mode;
    const registering = mode === 'register';
    authTitle.textContent = registering ? 'Tham gia cộng đồng' : 'Chào mừng trở lại';
    authDescription.textContent = registering ? 'Đăng ký miễn phí để tham gia các phòng thảo luận theo chủ đề.' : 'Đăng nhập để tiếp tục các cuộc thảo luận của bạn.';
    usernameWrap.hidden = !registering;
    usernameInput.hidden = !registering;
    usernameInput.required = registering;
    displayWrap.hidden = !registering;
    displayInput.hidden = !registering;
    displayInput.required = false;
    passwordInput.autocomplete = registering ? 'new-password' : 'current-password';
    passwordInput.minLength = registering ? 10 : 1;
    authSubmit.innerHTML = registering ? 'Đăng ký thành viên <span>→</span>' : 'Đăng nhập <span>→</span>';
    switchCopy.textContent = registering ? 'Đã có tài khoản?' : 'Chưa có tài khoản?';
    switchModeButton.textContent = registering ? 'Đăng nhập' : 'Đăng ký miễn phí';
    setStatus(authStatus, '');
    if (forgotPasswordButton) forgotPasswordButton.hidden = registering || Boolean(verificationToken) || Boolean(passwordResetToken);
    if (passwordResetForm) passwordResetForm.hidden = !passwordResetToken;
    if (socialAuthContainer) socialAuthContainer.hidden = !googleOAuthReady || Boolean(verificationToken) || Boolean(passwordResetToken) || Boolean(authPanel.hidden);
  };
  const showMember = (member, currentIp = null) => {
    currentMember = member || null;
    // Keep the global header synchronized with the same session state as the community panel.
    const headerLoginLinks = document.querySelectorAll('#header-login-link, #header-login-cta');
    headerLoginLinks.forEach((link) => {
      link.dataset.authenticated = currentMember ? 'true' : 'false';
      if (currentMember) {
        const accountLabel = currentMember.username ? `@${currentMember.username}` : (currentMember.displayName || 'Tài khoản');
        link.textContent = accountLabel;
        link.href = '#cong-dong';
        link.setAttribute('aria-label', `Tài khoản đã đăng nhập: ${accountLabel}`);
        link.setAttribute('title', 'Bạn đã đăng nhập. Mở khu vực tài khoản.');
        link.classList.add('is-authenticated');
      } else {
        link.textContent = 'Đăng nhập';
        if (link.id === 'header-login-cta') {
          const arrow = document.createElement('span');
          arrow.textContent = '↗';
          link.appendChild(arrow);
        }
        link.href = '#cong-dong';
        link.setAttribute('aria-label', 'Đăng nhập cộng đồng AI Thực Chiến');
        link.removeAttribute('title');
        link.classList.remove('is-authenticated');
      }
    });
    authPanel.hidden = Boolean(currentMember);
    if (socialAuthContainer) socialAuthContainer.hidden = !googleOAuthReady || Boolean(verificationToken) || Boolean(passwordResetToken) || Boolean(currentMember);
    memberPanel.hidden = !currentMember;
    loginPrompt.hidden = Boolean(currentMember);
    chatForm.hidden = !currentMember;
    if (currentMember) {
      memberName.textContent = `${currentMember.displayName || currentMember.username} (@${currentMember.username})`;
      if (memberIp) memberIp.textContent = currentIp ? `IP công khai hiện tại của bạn: ${currentIp}` : 'Chưa xác định được địa chỉ IP của kết nối này.';
      setStatus(authStatus, '');
      setStatus(memberStatus, '');
    } else if (memberIp) memberIp.textContent = '';
  };
  const formatDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const refreshTopicStats = async (topic = currentTopic) => {
    try {
      const [sr, pr] = await Promise.all([
        fetch(`/api/community/analytics/stats?topic=${encodeURIComponent(topic)}`, { credentials: 'same-origin', cache: 'no-store' }),
        fetch(`/api/community/presence?topic=${encodeURIComponent(topic)}`, { credentials: 'same-origin', cache: 'no-store' })
      ]);
      if (!sr.ok || !pr.ok) return;
      const [stats, presence] = await Promise.all([sr.json(), pr.json()]);
      if (topic === currentTopic) {
        if (topicViewCount) topicViewCount.textContent = `Lượt xem chủ đề: ${Number(stats.topicViews || 0).toLocaleString('vi-VN')}`;
        if (topicOnlineCount) topicOnlineCount.textContent = `Thành viên đang online: ${Number(presence.onlineMembers || 0).toLocaleString('vi-VN')}`;
      }
      const node = document.getElementById('site-view-count');
      if (node) node.textContent = `Lượt xem trang: ${Number(stats.totalViews || 0).toLocaleString('vi-VN')}`;
    } catch (_error) { /* Counters must not interrupt community use. */ }
  };
  const recordTopicView = async (topic) => {
    try { await api('/analytics/pageview', { method: 'POST', body: JSON.stringify({ path: location.pathname, topic }) }); }
    catch (_error) { /* Topic navigation remains available if analytics is unavailable. */ }
    refreshTopicStats(topic);
  };
  const sendPresence = async () => {
    if (!currentMember || document.visibilityState !== 'visible') return;
    try {
      await api('/presence', { method: 'POST', body: JSON.stringify({ topic: currentTopic }) });
      refreshTopicStats(currentTopic);
    } catch (error) { if (error.status === 401) showMember(null); }
  };
  const renderMessages = (messages) => {
    messageList.replaceChildren();
    if (!messages.length) {
      const empty = document.createElement('p');
      empty.className = 'community-empty';
      empty.textContent = 'Chưa có tin nhắn trong phòng này. Hãy là người mở đầu cuộc trò chuyện nhé!';
      messageList.appendChild(empty);
      return;
    }
    messages.forEach((message) => {
      const item = document.createElement('article');
      item.className = `community-message${message.own ? ' own' : ''}`;
      const meta = document.createElement('div');
      meta.className = 'community-message-meta';
      const author = document.createElement('strong');
      author.textContent = message.displayName || message.username || 'Thành viên';
      const time = document.createElement('time');
      time.textContent = formatDate(message.createdAt);
      if (message.createdAt) time.dateTime = message.createdAt;
      meta.append(author, time);
      const body = document.createElement('p');
      body.textContent = message.body;
      item.append(meta, body);
      if (message.own) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'community-delete-message';
        remove.textContent = 'Xóa tin nhắn của tôi';
        remove.addEventListener('click', async () => {
          if (!window.confirm('Bạn muốn xóa tin nhắn này?')) return;
          remove.disabled = true;
          try {
            await api(`/messages/${encodeURIComponent(message.id)}`, { method: 'DELETE' });
            await loadMessages();
          } catch (error) {
            setStatus(roomStatus, error.message, 'error');
            remove.disabled = false;
          }
        });
        item.appendChild(remove);
      }
      messageList.appendChild(item);
    });
    messageList.scrollTop = messageList.scrollHeight;
  };
  async function loadMessages() {
    if (!currentMember || loading) return;
    loading = true;
    try {
      const payload = await api(`/messages?topic=${encodeURIComponent(currentTopic)}`, { method: 'GET', headers: {} });
      renderMessages(payload.messages || []);
      setStatus(roomStatus, 'Đã cập nhật tin nhắn. Phòng tự làm mới khoảng 15 giây khi bạn đang xem.', 'success');
    } catch (error) {
      if (error.status === 401) {
        showMember(null);
        setStatus(roomStatus, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 'error');
      } else {
        setStatus(roomStatus, error.message, 'error');
      }
    } finally {
      loading = false;
    }
  }
  const selectTopic = (topic) => {
    if (!roomInfo[topic]) return;
    currentTopic = topic;
    roomTabs.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.communityTopic === topic)));
    roomTitle.textContent = roomInfo[topic].title;
    roomDescription.textContent = roomInfo[topic].description;
    setStatus(roomStatus, '');
    recordTopicView(topic);
    if (currentMember) { loadMessages(); sendPresence(); }
    else {
      messageList.replaceChildren();
      const prompt = document.createElement('p');
      prompt.className = 'community-empty';
      prompt.textContent = 'Đăng nhập để xem và tham gia cuộc thảo luận trong phòng này.';
      messageList.appendChild(prompt);
    }
  };

  // Permit the isolated PR Preview for end-to-end email-verification testing.
  const communityAuthHosts = new Set([
    primaryHost,
    'feature-required-email-verification-ai-thuc-chien-blog.manhdungub.workers.dev',
    'ai-thuc-chien-blog-auth-app-preview.manhdungub.workers.dev'
  ]);
  if (!communityAuthHosts.has(window.location.hostname)) {
    authPanel.hidden = true;
    memberPanel.hidden = true;
    loginPrompt.hidden = true;
    chatForm.hidden = true;
    // Authentication is intentionally restricted to the canonical and dedicated auth hosts.
    // On other Worker previews, send the header login actions to the canonical community
    // instead of leaving the user on a page where the form is deliberately hidden.
    document.querySelectorAll('#header-login-link, #header-login-cta').forEach((headerLink) => {
      headerLink.href = `https://${primaryHost}/#cong-dong`;
      headerLink.setAttribute('aria-label', 'Đăng nhập trên website chính');
      headerLink.setAttribute('title', 'Mở trang đăng nhập trên website chính.');
    });
    const link = document.createElement('a');
    link.href = `https://${primaryHost}/#cong-dong`;
    link.textContent = 'Mở cộng đồng trên website chính';
    link.className = 'community-primary-link';
    messageList.replaceChildren();
    const note = document.createElement('p');
    note.className = 'community-empty';
    note.textContent = 'Để bảo vệ phiên đăng nhập, hãy sử dụng tên miền chính của blog.';
    messageList.append(note, link);
    return;
  }

  switchModeButton.addEventListener('click', () => setAuthMode(authMode === 'register' ? 'login' : 'register'));
  // Make login discoverable from the global header on desktop and the mobile menu.
  const headerLoginLinks = document.querySelectorAll('#header-login-link, #header-login-cta');
  headerLoginLinks.forEach((link) => link.addEventListener('click', () => {
    if (!currentMember && !verificationToken && !passwordResetToken) setAuthMode('login');
    const primaryNav = document.getElementById('primary-nav');
    if (primaryNav) primaryNav.classList.remove('open');
    const menuToggle = document.querySelector('.menu-toggle');
    if (menuToggle) menuToggle.setAttribute('aria-expanded', 'false');
  }));
  authForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    authSubmit.disabled = true;
    setStatus(authStatus, authMode === 'register' ? 'Đang tạo tài khoản an toàn…' : 'Đang đăng nhập…');
    const payload = { email: emailInput.value.trim(), password: passwordInput.value };
    if (authMode === 'register') {
      payload.username = usernameInput.value.trim().toLowerCase();
      payload.displayName = displayInput.value.trim() || payload.username;
    }
    try {
      const result = await api(authMode === 'register' ? '/register' : '/login', { method: 'POST', body: JSON.stringify(payload) });
      passwordInput.value = '';
      if (authMode === 'register' && result.verificationRequired) {
        pendingVerificationEmail = payload.email;
        resendButton.hidden = false;
        setStatus(authStatus, result.message || 'Đã gửi email xác nhận. Hãy kiểm tra hộp thư.', 'success');
        return;
      }
      showMember(result.member, result.currentIp);
      setStatus(roomStatus, 'Đăng nhập thành công. Đang tải phòng thảo luận…', 'success');
      await loadMessages();
      sendPresence();
    } catch (error) {
      if (error.code === 'EMAIL_NOT_VERIFIED') { pendingVerificationEmail = emailInput.value.trim(); resendButton.hidden = false; }
      setStatus(authStatus, error.message, 'error');
    } finally {
      authSubmit.disabled = false;
    }
  });
  verifyButton.addEventListener('click', async () => {
    if (!verificationToken) return;
    verifyButton.disabled = true;
    setStatus(authStatus, 'Đang xác nhận email…');
    try {
      const result = await api('/verify-email', { method: 'POST', body: JSON.stringify({ token: verificationToken }) });
      emailInput.value = result.email || emailInput.value;
      verifyButton.hidden = true;
      resendButton.hidden = true;
      pendingVerificationEmail = '';
      window.history.replaceState({}, '', `${window.location.pathname}#cong-dong`);
      setAuthMode('login');
      setStatus(authStatus, result.message || 'Email đã được xác nhận. Bạn có thể đăng nhập.', 'success');
    } catch (error) {
      setStatus(authStatus, error.message, 'error');
      resendButton.hidden = false;
      pendingVerificationEmail = emailInput.value.trim();
    } finally { verifyButton.disabled = false; }
  });
  resendButton.addEventListener('click', async () => {
    const email = (pendingVerificationEmail || emailInput.value).trim();
    if (!email) { setStatus(authStatus, 'Hãy nhập email đã đăng ký trước.', 'error'); emailInput.focus(); return; }
    resendButton.disabled = true;
    try {
      const result = await api('/resend-verification', { method: 'POST', body: JSON.stringify({ email }) });
      setStatus(authStatus, result.message || 'Nếu tài khoản đang chờ xác nhận, email mới sẽ được gửi.', 'success');
    } catch (error) { setStatus(authStatus, error.message, 'error'); }
    finally { resendButton.disabled = false; }
  });

  forgotPasswordButton.addEventListener('click', async () => {
    const email = emailInput.value.trim();
    if (!email) { setStatus(authStatus, 'Nhập email tài khoản trước, sau đó chọn Quên mật khẩu.', 'error'); emailInput.focus(); return; }
    forgotPasswordButton.disabled = true;
    try {
      const result = await api('/password-reset/request', { method: 'POST', body: JSON.stringify({ email }) });
      setStatus(authStatus, result.message || 'Nếu email này có tài khoản hợp lệ, hướng dẫn đặt lại mật khẩu sẽ được gửi.', 'success');
    } catch (error) { setStatus(authStatus, error.message, 'error'); }
    finally { forgotPasswordButton.disabled = false; }
  });

  passwordResetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    passwordResetSubmit.disabled = true;
    setStatus(authStatus, 'Đang cập nhật mật khẩu…');
    try {
      const result = await api('/password-reset/complete', { method: 'POST', body: JSON.stringify({ token: passwordResetToken, password: newPasswordInput.value }) });
      newPasswordInput.value = '';
      passwordResetForm.hidden = true;
      authForm.hidden = false;
      switchModeButton.parentElement.hidden = false;
      window.history.replaceState({}, '', `${window.location.pathname}#cong-dong`);
      setAuthMode('login');
      forgotPasswordButton.hidden = false;
      setStatus(authStatus, result.message || 'Mật khẩu đã được đặt lại. Vui lòng đăng nhập.', 'success');
    } catch (error) { setStatus(authStatus, error.message, 'error'); }
    finally { passwordResetSubmit.disabled = false; }
  });

  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    try {
      await api('/logout', { method: 'POST', body: '{}' });
      showMember(null);
      messageList.replaceChildren();
      const prompt = document.createElement('p');
      prompt.className = 'community-empty';
      prompt.textContent = 'Bạn đã đăng xuất. Đăng nhập để tiếp tục thảo luận.';
      messageList.appendChild(prompt);
      setStatus(roomStatus, 'Bạn đã đăng xuất.', 'success');
    } catch (error) {
      setStatus(memberStatus, error.message, 'error');
    } finally {
      logoutButton.disabled = false;
    }
  });
  roomTabs.forEach((button) => button.addEventListener('click', () => selectTopic(button.dataset.communityTopic)));
  chatForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = messageInput.value.trim();
    if (!body || sending || !currentMember) return;
    sending = true;
    sendButton.disabled = true;
    setStatus(roomStatus, 'Đang gửi tin nhắn…');
    try {
      await api('/messages', { method: 'POST', body: JSON.stringify({ topic: currentTopic, body }) });
      messageInput.value = '';
      await loadMessages();
      messageInput.focus();
    } catch (error) {
      setStatus(roomStatus, error.message, 'error');
    } finally {
      sending = false;
      sendButton.disabled = false;
    }
  });

  setAuthMode('register');
  selectTopic('tools');

  const oauthParams = new URLSearchParams(window.location.search);
  const oauthResult = oauthParams.get('oauth');
  const oauthProvider = oauthParams.get('provider');
  const oauthError = oauthParams.get('oauth_error');
  if (oauthResult) {
    oauthParams.delete('oauth');
    oauthParams.delete('provider');
    oauthParams.delete('oauth_error');
    const remaining = oauthParams.toString();
    window.history.replaceState({}, '', window.location.pathname + (remaining ? '?' + remaining : '') + '#cong-dong');
    setAuthMode('login');
    if (oauthResult === 'success') {
      oauthNotice = { text: 'Đăng nhập bằng Google thành công.', kind: 'success' };
    } else if (oauthResult === 'cancelled') {
      oauthNotice = { text: 'Bạn đã hủy đăng nhập Google.', kind: 'error' };
    } else {
      const diagnostics = {
        OAUTH_STATE_INVALID: 'Phiên đăng nhập không còn hợp lệ. Hãy thử lại.',
        OAUTH_CODE_MISSING: 'Google không trả về mã xác thực.',
        OAUTH_VERIFIER_MISSING: 'Phiên đăng nhập thiếu khóa PKCE. Hãy bắt đầu lại.',
        OAUTH_TOKEN_EXCHANGE_FAILED: 'Google từ chối đổi mã xác thực. Cần kiểm tra cấu hình OAuth.',
        OAUTH_GOOGLE_ENDPOINT_UNREACHABLE: 'Worker không kết nối được tới máy chủ OAuth của Google.',
        OAUTH_TOKEN_REQUEST_FAILED: 'Yêu cầu đổi mã OAuth tới Google thất bại.',
        OAUTH_TOKEN_TIMEOUT: 'Máy chủ Google không phản hồi đúng thời hạn.',
        OAUTH_TOKEN_RESPONSE_INVALID: 'Phản hồi đổi mã OAuth của Google không hợp lệ.',
        OAUTH_GOOGLE_INVALID_CLIENT: 'Google không chấp nhận OAuth Client ID/Client Secret.',
        OAUTH_GOOGLE_INVALID_GRANT: 'Mã đăng nhập hết hạn, đã sử dụng hoặc không khớp PKCE.',
        OAUTH_GOOGLE_REDIRECT_URI_MISMATCH: 'Callback URI không khớp cấu hình OAuth trên Google.',
        OAUTH_EMAIL_UNVERIFIED: 'Google chưa xác nhận địa chỉ email này.',
        OAUTH_MEMBER_PERSIST_FAILED: 'Không lưu được tài khoản vào cơ sở dữ liệu staging.'
      };
      oauthNotice = { text: 'Không thể đăng nhập bằng Google. ' + (diagnostics[oauthError] || 'Vui lòng thử lại.') + (oauthError ? ' (Mã: ' + oauthError + ')' : ''), kind: 'error' };
    }
    root.scrollIntoView({ block: 'start' });
  }

  api('/oauth/providers', { method: 'GET', headers: {} }).then((providers) => {
    googleOAuthReady = providers.google === true;
    socialGoogleButton.hidden = !googleOAuthReady;
    socialAuthContainer.hidden = !googleOAuthReady || Boolean(verificationToken) || Boolean(passwordResetToken) || Boolean(authPanel.hidden);
  }).catch(() => {
    googleOAuthReady = false;
    socialGoogleButton.hidden = true;
    socialAuthContainer.hidden = true;
  });

  if (verificationToken) {
    setAuthMode('login');
    verifyButton.hidden = false;
    setStatus(authStatus, 'Liên kết email đã mở. Bấm nút bên dưới để xác nhận tài khoản.', 'success');
  }
  if (passwordResetToken) {
    setAuthMode('login');
    authForm.hidden = true;
    switchModeButton.parentElement.hidden = true;
    if (socialAuthContainer) socialAuthContainer.hidden = true;
    passwordResetForm.hidden = false;
    setStatus(authStatus, 'Tạo mật khẩu mới. Liên kết chỉ dùng một lần và có hiệu lực 30 phút.', 'success');
  }
  api('/me', { method: 'GET', headers: {} }).then((result) => {
    // A reset link takes precedence over an existing session; keep the reset form visible.
    if (passwordResetToken) showMember(null);
    else {
      showMember(result.member, result.currentIp);
      if (result.member) { loadMessages(); sendPresence(); }
    }
    if (oauthNotice) {
      if (result.member && oauthNotice.kind === 'success') setStatus(memberStatus, oauthNotice.text, 'success');
      else setStatus(authStatus, oauthNotice.text, oauthNotice.kind);
    }
  }).catch((error) => {
    if (oauthNotice) setStatus(authStatus, oauthNotice.text, oauthNotice.kind);
    setStatus(authStatus, error.status === 503 ? 'Cộng đồng đang chờ cấu hình cơ sở dữ liệu. Tài khoản và tin nhắn chưa thể lưu cho đến khi quản trị viên hoàn tất thiết lập.' : error.message, 'error');
    authSubmit.disabled = error.status === 503;
    switchModeButton.disabled = error.status === 503;
    roomTabs.forEach((button) => { button.disabled = error.status === 503; });
  });
  window.setInterval(() => {
    if (currentMember && document.visibilityState === 'visible') loadMessages();
  }, 15000);
  window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (currentMember) sendPresence();
    refreshTopicStats(currentTopic);
  }, 30000);
})();

// Site-wide AI reader assistant. Conversation stays in this tab and is not persisted.
(() => {
  // Never expose the Production-only reader assistant inside the isolated Preview environment.
  if (typeof location !== 'undefined' && location.hostname === 'ai-thuc-chien-blog-auth-app-preview.manhdungub.workers.dev') return;
  // Keep non-browser test harnesses and partial DOM environments unaffected.
  if (!document.body || typeof document.createElement !== 'function' || typeof document.getElementById !== 'function') return;
  if (document.getElementById('reader-ai-chat')) return;
  const apiUrl = 'https://ai-thuc-chien-blog.manhdungub.workers.dev/api/chat';
  const root = document.createElement('div');
  root.id = 'reader-ai-chat';
  root.innerHTML = `
    <button class="reader-chat-launcher" type="button" aria-expanded="false" aria-controls="reader-chat-panel"><span aria-hidden="true">✦</span><span class="reader-chat-launcher-label">Hỏi AI</span></button>
    <section class="reader-chat-panel" id="reader-chat-panel" role="dialog" aria-modal="false" aria-labelledby="reader-chat-title" hidden>
      <header class="reader-chat-header"><div class="reader-chat-brand"><span class="reader-chat-avatar" aria-hidden="true">AI</span><div><h2 id="reader-chat-title">Trợ lý AI Thực Chiến</h2><p><span class="reader-chat-status-dot"></span> Hỏi về AI và bài viết trên blog</p></div></div><button class="reader-chat-close" type="button" aria-label="Đóng khung chat">×</button></header>
      <div class="reader-chat-messages" role="log" aria-live="polite" aria-relevant="additions text"><div class="reader-chat-message assistant"><p>Xin chào! 👋 Bạn đang cần giải đáp điều gì về AI, công cụ hoặc tự động hóa?</p></div><div class="reader-chat-quick"><button type="button" data-chat-prompt="Tôi mới bắt đầu dùng AI, nên bắt đầu từ đâu?">Tôi mới dùng AI</button><button type="button" data-chat-prompt="Làm sao kiểm chứng câu trả lời của AI?">Kiểm chứng AI</button><button type="button" data-chat-prompt="Gợi ý một workflow AI miễn phí cho công việc của tôi.">Workflow miễn phí</button></div></div>
      <p class="reader-chat-error" role="status" hidden></p>
      <form class="reader-chat-form"><label class="reader-chat-sr-only" for="reader-chat-input">Nhập câu hỏi</label><textarea id="reader-chat-input" rows="1" maxlength="1200" placeholder="Nhập câu hỏi của bạn…" required></textarea><button class="reader-chat-send" type="submit" aria-label="Gửi câu hỏi">➤</button></form>
      <p class="reader-chat-disclaimer">AI có thể mắc lỗi. Đừng gửi mật khẩu, mã OTP hoặc API key.</p>
    </section>`;
  document.body.appendChild(root);
  const launcher = root.querySelector('.reader-chat-launcher');
  const panel = root.querySelector('.reader-chat-panel');
  const close = root.querySelector('.reader-chat-close');
  const log = root.querySelector('.reader-chat-messages');
  const form = root.querySelector('.reader-chat-form');
  const input = root.querySelector('#reader-chat-input');
  const send = root.querySelector('.reader-chat-send');
  const error = root.querySelector('.reader-chat-error');
  const messages = [];
  let busy = false;

  const setOpen = (open) => {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.querySelector('.reader-chat-launcher-label').textContent = open ? 'Đóng chat' : 'Hỏi AI';
    if (open) input.focus();
  };
  launcher.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => { setOpen(false); launcher.focus(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !panel.hidden) setOpen(false); });

  const addMessage = (role, text, extraClass = '') => {
    const item = document.createElement('div');
    item.className = `reader-chat-message ${role} ${extraClass}`.trim();
    const paragraph = document.createElement('p');
    if (role === 'assistant') {
      // Render only verified internal article links; all other text remains plain text.
      const linkPattern = /\[([^\]\n]{1,180})\]\((https:\/\/[^)\s]{1,2048})\)/g;
      const trustedArticleOrigin = 'https://ai-thuc-chien-blog.manhdungub.workers.dev';
      let cursor = 0;
      let match;
      while ((match = linkPattern.exec(text)) !== null) {
        let safeSlug = '';
        try {
          const candidate = new URL(match[2]);
          if (
            candidate.protocol === 'https:' &&
            candidate.origin === trustedArticleOrigin &&
            /^\/articles\/[a-z0-9-]+$/.test(candidate.pathname) &&
            !candidate.search &&
            !candidate.hash &&
            !candidate.username &&
            !candidate.password
          ) safeSlug = candidate.pathname.slice('/articles/'.length);
        } catch (_error) {
          safeSlug = '';
        }
        if (!safeSlug) continue;
        paragraph.appendChild(document.createTextNode(text.slice(cursor, match.index)));
        const link = document.createElement('a');
        link.textContent = match[1];
        link.href = trustedArticleOrigin + '/articles/' + safeSlug;
        link.rel = 'noopener noreferrer';
        paragraph.appendChild(link);
        cursor = linkPattern.lastIndex;
      }
      paragraph.appendChild(document.createTextNode(text.slice(cursor)));
    } else {
      paragraph.textContent = text;
    }
    item.appendChild(paragraph);
    log.appendChild(item);
    log.scrollTop = log.scrollHeight;
    return item;
  };
  const ask = async (rawText) => {
    const text = String(rawText || '').trim();
    if (!text || busy) return;
    const quick = log.querySelector('.reader-chat-quick');
    if (quick) quick.remove();
    error.hidden = true;
    error.textContent = '';
    addMessage('user', text);
    messages.push({ role: 'user', content: text.slice(0, 1200) });
    input.value = '';
    busy = true;
    send.disabled = true;
    input.disabled = true;
    const loading = addMessage('assistant', 'Đang tìm câu trả lời…', 'is-loading');
    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: messages.slice(-8),
          page: { title: document.title, path: location.pathname },
        }),
      });
      const data = await response.json().catch(() => ({}));
      loading.remove();
      if (!response.ok || typeof data.answer !== 'string' || !data.answer.trim()) {
        throw new Error(data.error || 'Chưa thể trả lời lúc này. Vui lòng thử lại sau.');
      }
      const answer = data.answer.trim().slice(0, 6000);
      addMessage('assistant', answer);
      messages.push({ role: 'assistant', content: answer });
      if (messages.length > 8) messages.splice(0, messages.length - 8);
    } catch (err) {
      loading.remove();
      error.textContent = err instanceof TypeError
        ? 'Không kết nối được với trợ lý. Hãy kiểm tra mạng hoặc thử lại sau.'
        : (err.message || 'Có lỗi xảy ra. Vui lòng thử lại.');
      error.hidden = false;
    } finally {
      busy = false;
      send.disabled = false;
      input.disabled = false;
      input.focus();
    }
  };
  form.addEventListener('submit', (event) => { event.preventDefault(); ask(input.value); });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  root.querySelectorAll('[data-chat-prompt]').forEach((button) => {
    button.addEventListener('click', () => ask(button.getAttribute('data-chat-prompt')));
  });
})();


// Article social sharing: progressive enhancement; no third-party SDKs or tracking.
(() => {
  const main = document.querySelector('main#main-content');
  const heading = main?.querySelector(':scope > h1');
  if (!main || !heading || document.querySelector('.article-share')) return;

  const canonical = document.querySelector('link[rel="canonical"]')?.href || window.location.href;
  const pageUrl = new URL(canonical, window.location.href).href;
  const pageTitle = (document.querySelector('meta[property="og:title"]')?.content || heading.textContent || document.title).trim();
  const pageText = encodeURIComponent(pageTitle);
  const encodedUrl = encodeURIComponent(pageUrl);

  const share = document.createElement('section');
  share.className = 'article-share';
  share.setAttribute('aria-label', 'Chia sẻ bài viết');
  const label = document.createElement('span');
  label.className = 'article-share-label';
  label.textContent = 'CHIA SẺ BÀI VIẾT';
  const links = document.createElement('div');
  links.className = 'article-share-links';

  const networks = [
    ['Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + encodedUrl, 'facebook'],
    ['Zalo', 'https://zalo.me/share?url=' + encodedUrl, 'zalo'],
    ['X', 'https://twitter.com/intent/tweet?url=' + encodedUrl + '&text=' + pageText, 'x'],
    ['LinkedIn', 'https://www.linkedin.com/sharing/share-offsite/?url=' + encodedUrl, 'linkedin'],
    ['Telegram', 'https://t.me/share/url?url=' + encodedUrl + '&text=' + pageText, 'telegram'],
    ['WhatsApp', 'https://api.whatsapp.com/send?text=' + pageText + '%20' + encodedUrl, 'whatsapp']
  ];

  networks.forEach(([name, href, key]) => {
    const link = document.createElement('a');
    link.className = 'article-share-link article-share-' + key;
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = name;
    link.setAttribute('aria-label', 'Chia sẻ bài viết qua ' + name);
    links.appendChild(link);
  });

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'article-share-action';
  copy.textContent = 'Sao chép liên kết';
  copy.setAttribute('aria-label', 'Sao chép liên kết bài viết');
  copy.addEventListener('click', async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(pageUrl);
      } else {
        const field = document.createElement('textarea');
        field.value = pageUrl;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('copy-unavailable');
      }
      copy.textContent = 'Đã sao chép!';
    } catch (_error) {
      copy.textContent = 'Không sao chép được';
    }
    window.setTimeout(() => { copy.textContent = 'Sao chép liên kết'; }, 2200);
  });
  links.appendChild(copy);

  if (navigator.share) {
    const native = document.createElement('button');
    native.type = 'button';
    native.className = 'article-share-action article-share-native';
    native.textContent = 'Chia sẻ…';
    native.addEventListener('click', async () => {
      try { await navigator.share({ title: pageTitle, url: pageUrl }); }
      catch (error) { if (error?.name !== 'AbortError') native.textContent = 'Chưa thể chia sẻ'; }
    });
    links.appendChild(native);
  }

  share.append(label, links);
  const byline = main.querySelector('.article-byline');
  (byline || heading).insertAdjacentElement('afterend', share);
})();
