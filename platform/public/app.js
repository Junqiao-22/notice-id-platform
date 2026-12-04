"use strict";

/**
 * Notice ID · 2026级通知中心 · 前端
 * ------------------------------------------------------------
 * 所有用户内容都通过 textContent 注入，避免通知内容触发 XSS。
 * 数据由同一 Node 服务提供，多个账号看到的是同一份共享数据。
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const qs = (selector, root = document) => root.querySelector(selector);
  const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];

  const els = {
    loginView: $("loginView"),
    appView: $("appView"),
    entryPublisher: $("entryPublisher"),
    entryReceiver: $("entryReceiver"),
    loginEyebrow: $("loginEyebrow"),
    loginTitle: $("loginTitle"),
    loginSubtitle: $("loginSubtitle"),
    loginForm: $("loginForm"),
    loginUsername: $("loginUsername"),
    loginPassword: $("loginPassword"),
    loginError: $("loginError"),
    loginBtn: $("loginBtn"),
    demoAccounts: $("demoAccounts"),

    userName: $("userName"),
    userTitle: $("userTitle"),
    unreadBadge: $("unreadBadge"),
    sentNav: $("sentNav"),
    sentNavCount: $("sentNavCount"),
    composeBtn: $("composeBtn"),
    logoutBtn: $("logoutBtn"),

    inboxView: $("inboxView"),
    sentView: $("sentView"),
    composeView: $("composeView"),

    summaryUnread: $("summaryUnread"),
    summaryOpen: $("summaryOpen"),
    summaryExpired: $("summaryExpired"),

    inboxSearch: $("inboxSearch"),
    inboxStatusFilters: $("inboxStatusFilters"),
    inboxSort: $("inboxSort"),
    refreshInboxBtn: $("refreshInboxBtn"),
    inboxResultCount: $("inboxResultCount"),
    inboxList: $("inboxList"),
    inboxEmpty: $("inboxEmpty"),
    inboxEmptyText: $("inboxEmptyText"),

    sentComposeBtn: $("sentComposeBtn"),
    refreshSentBtn: $("refreshSentBtn"),
    sentResultCount: $("sentResultCount"),
    sentList: $("sentList"),
    sentEmpty: $("sentEmpty"),

    composeForm: $("composeForm"),
    composeError: $("composeError"),
    composeOrg: $("composeOrg"),
    composeTarget: $("composeTarget"),
    composeAudience: $("composeAudience"),
    composeDeadline: $("composeDeadline"),
    composeTask: $("composeTask"),
    composeMaterial: $("composeMaterial"),
    composeContact: $("composeContact"),
    publishBtn: $("publishBtn"),
    cancelComposeBtn: $("cancelComposeBtn"),

    previewId: $("previewId"),
    previewIssued: $("previewIssued"),
    previewDeadline: $("previewDeadline"),
    previewDeadlineStatus: $("previewDeadlineStatus"),
    previewPublisher: $("previewPublisher"),
    previewAudience: $("previewAudience"),
    previewTask: $("previewTask"),
    previewMaterial: $("previewMaterial"),
    previewContact: $("previewContact"),

    noticeModal: $("noticeModal"),
    modalBackdrop: $("modalBackdrop"),
    modalCloseBtn: $("modalCloseBtn"),
    noticeModalContent: $("noticeModalContent"),
    noticeItemTemplate: $("noticeItemTemplate"),
    noticeCardTemplate: $("noticeCardTemplate"),

    toast: $("toast")
  };

  const state = {
    user: null,
    summary: { inboxTotal: 0, unread: 0, open: 0, expired: 0, sent: 0 },
    demoAccounts: [],
    entry: "publisher",
    view: "inbox",
    inbox: { status: "open", sort: "deadline", q: "" },
    inboxNotices: [],
    sentNotices: [],
    inboxSeq: 0,
    sentSeq: 0,
    composeInitialized: false,
    lastAutoAudience: "",
    lastFocus: null,
    toastTimer: null,
    searchTimer: null
  };

  const ROLE_LABELS = { teacher: "教师", student_leader: "班委", student: "学生" };
  const STATUS = {
    open: { label: "待处理", className: "" },
    soon: { label: "24小时内", className: "is-soon" },
    expired: { label: "已截止", className: "is-overdue" }
  };
  const AUDIENCE_SUGGESTIONS = {
    all: "全体师生",
    students: "全体学生",
    teachers: "全体教师"
  };
  const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

  /* ============================================================
     启动与 API
     ============================================================ */
  document.addEventListener("DOMContentLoaded", init);

  async function init() {
    bindEvents();
    await loadDemoAccounts();
    try {
      const data = await api("/api/me");
      enterApp(data.user, data.summary);
    } catch (error) {
      if (error.status && error.status !== 401) console.error(error);
      showLoginView();
    }
  }

  async function api(path, { method = "GET", body } = {}) {
    // 静态云端演示版会挂载 NoticeIdCloudApi；正式版继续走上方的本地 Node API。
    if (window.NoticeIdCloudApi && typeof window.NoticeIdCloudApi.request === "function") {
      return window.NoticeIdCloudApi.request(path, { method, body });
    }

    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin"
    });

    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }

    if (!response.ok) {
      const error = new Error(data.error || "请求失败，请稍后再试");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function handleApiError(error, fallback = "操作失败，请稍后再试") {
    console.error(error);
    if (error.status === 401) {
      showLoginView();
      showToast("登录已过期，请重新登录", "error");
      return;
    }
    showToast(error.message || fallback, "error");
  }

  /* ============================================================
     登录与演示账号
     ============================================================ */
  async function loadDemoAccounts() {
    try {
      const data = await api("/api/demo-accounts");
      state.demoAccounts = data.accounts || [];
      renderDemoAccounts();
    } catch (error) {
      console.error(error);
      els.demoAccounts.replaceChildren(
        createEl("p", "demo-loading", "演示账号加载失败，请刷新页面。")
      );
    }
  }

  function setEntry(entry) {
    state.entry = entry === "receiver" ? "receiver" : "publisher";
    const isPublisher = state.entry === "publisher";

    els.entryPublisher.classList.toggle("is-active", isPublisher);
    els.entryReceiver.classList.toggle("is-active", !isPublisher);
    els.entryPublisher.setAttribute("aria-selected", String(isPublisher));
    els.entryReceiver.setAttribute("aria-selected", String(!isPublisher));

    els.loginEyebrow.textContent = isPublisher ? "PUBLISHER ACCESS" : "RECEIVER ACCESS";
    els.loginTitle.textContent = isPublisher ? "发布通知，统一收件" : "所有通知，一处查看";
    els.loginSubtitle.textContent = isPublisher
      ? "教师和班委登录后可以发布通知，并查看自己的发布记录。"
      : "学生登录后，按截止时间查看与自己相关的全部通知。";

    renderDemoAccounts();
  }

  function renderDemoAccounts() {
    if (!state.demoAccounts.length) return;

    const accounts = state.demoAccounts.filter((account) => account.entry === state.entry);
    els.demoAccounts.replaceChildren();

    accounts.forEach((account) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "demo-account";
      button.title = `用 ${account.name} 的账号直接登录`;
      button.setAttribute("aria-label", `一键登录：${account.name}，${account.roleLabel}`);

      const avatar = createEl("span", "demo-avatar", account.name.slice(0, 1));
      const main = createEl("span", "demo-account-main");
      const nameRow = createEl("span", "demo-account-name");
      nameRow.append(
        document.createTextNode(account.name),
        createEl("small", "", account.roleLabel)
      );
      const idRow = createEl(
        "span",
        "demo-account-id",
        `@${account.username} · ${account.title}`
      );
      main.append(nameRow, idRow);
      const enter = createEl("span", "demo-enter", "进入 →");

      button.append(avatar, main, enter);
      button.addEventListener("click", () => {
        els.loginUsername.value = account.username;
        els.loginPassword.value = account.password;
        performLogin(account.username, account.password, button);
      });
      els.demoAccounts.append(button);
    });
  }

  function showLoginView() {
    state.user = null;
    els.loginView.hidden = false;
    els.appView.hidden = true;
    closeModal({ restoreFocus: false });
    document.title = "Notice ID · 2026级通知中心";
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function showLoginError(message) {
    els.loginError.textContent = message;
    els.loginError.hidden = !message;
  }

  async function performLogin(username, password, triggerElement) {
    showLoginError("");
    if (!username.trim() || !password) {
      showLoginError("请输入账号和密码");
      return;
    }

    const allButtons = [els.loginBtn, ...qsa(".demo-account", els.demoAccounts)];
    allButtons.forEach((button) => {
      button.disabled = true;
    });
    els.loginBtn.classList.add("is-loading");

    try {
      const data = await api("/api/login", {
        method: "POST",
        body: { username: username.trim(), password }
      });
      enterApp(data.user, data.summary);
    } catch (error) {
      showLoginError(error.message || "登录失败，请稍后再试");
      if (error.status === 429) showToast(error.message, "error");
    } finally {
      allButtons.forEach((button) => {
        button.disabled = false;
      });
      els.loginBtn.classList.remove("is-loading");
    }
  }

  function enterApp(user, summary) {
    state.user = user;
    state.summary = summary || state.summary;
    state.composeInitialized = false;

    els.loginView.hidden = true;
    els.appView.hidden = false;
    els.loginForm.reset();
    showLoginError("");

    els.userName.textContent = user.name;
    els.userTitle.textContent = user.roleLabel === user.title
      ? user.title
      : `${user.roleLabel} · ${user.title}`;
    els.composeOrg.textContent = user.org;

    qsa(".publisher-only").forEach((element) => {
      element.hidden = !user.canPublish;
    });

    configureComposeTargets();
    configureComposeDefaults();
    updateSummaryUI(state.summary);
    activateView("inbox");
    document.title = "Notice ID · 2026级通知中心";
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  async function logout() {
    try {
      await api("/api/logout", { method: "POST", body: {} });
    } catch (error) {
      console.error(error);
    }
    showLoginView();
    els.loginForm.reset();
    showLoginError("");
    showToast("已退出登录");
  }

  /* ============================================================
     视图和摘要
     ============================================================ */
  async function activateView(view) {
    if (!state.user) return;
    if ((view === "sent" || view === "compose") && !state.user.canPublish) view = "inbox";
    if (!["inbox", "sent", "compose"].includes(view)) view = "inbox";

    state.view = view;

    qsa(".nav-btn").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.view === view);
    });

    els.inboxView.hidden = view !== "inbox";
    els.sentView.hidden = view !== "sent";
    els.composeView.hidden = view !== "compose";

    window.scrollTo({ top: 0, behavior: "smooth" });

    if (view === "inbox") {
      await loadInbox();
    } else if (view === "sent") {
      await loadSent();
    } else {
      prepareCompose();
    }
  }

  function updateSummaryUI(summary) {
    if (summary) state.summary = { ...state.summary, ...summary };
    const current = state.summary;

    els.unreadBadge.textContent = String(current.unread || 0);
    els.unreadBadge.hidden = !current.unread;
    els.sentNavCount.textContent = current.sent ? String(current.sent) : "";
    els.summaryUnread.textContent = String(current.unread || 0);
    els.summaryOpen.textContent = String(current.open || 0);
    els.summaryExpired.textContent = String(current.expired || 0);
  }

  /* ============================================================
     收件箱
     ============================================================ */
  async function loadInbox() {
    const seq = ++state.inboxSeq;
    setListLoading(els.inboxList, "正在读取你的通知…");
    els.inboxEmpty.hidden = true;
    els.inboxResultCount.textContent = "正在读取通知…";

    const params = new URLSearchParams({
      box: "inbox",
      status: state.inbox.status,
      sort: state.inbox.sort
    });
    if (state.inbox.q) params.set("q", state.inbox.q);

    try {
      const data = await api(`/api/notices?${params.toString()}`);
      if (seq !== state.inboxSeq) return;
      state.inboxNotices = data.notices;
      updateSummaryUI(data.summary);
      renderInbox();
    } catch (error) {
      if (seq !== state.inboxSeq) return;
      els.inboxList.replaceChildren();
      els.inboxEmpty.hidden = false;
      els.inboxEmptyText.textContent = "通知加载失败，请稍后刷新重试。";
      els.inboxResultCount.textContent = "加载失败";
      handleApiError(error, "通知加载失败");
    }
  }

  function renderInbox() {
    els.inboxList.replaceChildren();
    const notices = state.inboxNotices;

    if (!notices.length) {
      els.inboxList.hidden = true;
      els.inboxEmpty.hidden = false;
      els.inboxResultCount.textContent = "0 条通知";
      if (state.inbox.q) {
        els.inboxEmptyText.textContent = "没有找到匹配的通知，试试搜索 Notice ID、事项或发布者。";
      } else if (state.inbox.status === "expired") {
        els.inboxEmptyText.textContent = "还没有已截止的通知。";
      } else {
        els.inboxEmptyText.textContent = "暂时没有待处理的通知，放松一下。";
      }
      return;
    }

    els.inboxList.hidden = false;
    els.inboxEmpty.hidden = true;
    notices.forEach((notice) => {
      els.inboxList.append(createNoticeItem(notice, "inbox"));
    });

    const sortLabel = state.inbox.sort === "published" ? "按发布时间" : "按截止时间";
    els.inboxResultCount.textContent = `${notices.length} 条通知 · ${sortLabel}`;
  }


  /* ============================================================
     我发布的
     ============================================================ */
  async function loadSent() {
    const seq = ++state.sentSeq;
    setListLoading(els.sentList, "正在读取发布记录…");
    els.sentEmpty.hidden = true;
    els.sentResultCount.textContent = "正在读取发布记录…";

    try {
      const data = await api("/api/notices?box=sent&status=all&sort=published");
      if (seq !== state.sentSeq) return;
      state.sentNotices = data.notices;
      updateSummaryUI(data.summary);
      renderSent();
    } catch (error) {
      if (seq !== state.sentSeq) return;
      els.sentList.replaceChildren();
      els.sentEmpty.hidden = false;
      els.sentResultCount.textContent = "加载失败";
      handleApiError(error, "发布记录加载失败");
    }
  }

  function renderSent() {
    els.sentList.replaceChildren();
    const notices = state.sentNotices;

    if (!notices.length) {
      els.sentList.hidden = true;
      els.sentEmpty.hidden = false;
      els.sentResultCount.textContent = "0 条发布记录";
      return;
    }

    els.sentList.hidden = false;
    els.sentEmpty.hidden = true;
    notices.forEach((notice) => {
      els.sentList.append(createNoticeItem(notice, "sent"));
    });
    els.sentResultCount.textContent = `${notices.length} 条发布记录 · 按发布时间倒序`;
  }

  /* ============================================================
     通知列表项
     ============================================================ */
  function createNoticeItem(notice, mode) {
    const node = els.noticeItemTemplate.content.firstElementChild.cloneNode(true);
    const unread = mode === "inbox" && !notice.read;
    node.classList.toggle("is-unread", unread);
    if (mode === "sent") node.classList.add("is-sent");

    const deadlineState = getDeadlineState(notice.deadline);
    qs(".notice-id-text", node).textContent = notice.id;
    const statusPill = qs(".status-pill", node);
    statusPill.textContent = deadlineState.label;
    if (deadlineState.className) statusPill.classList.add(deadlineState.className);

    const title = firstLine(notice.task, 64);
    qs(".notice-item-title", node).textContent = title;
    qs(".notice-item-snippet", node).textContent = collapseWhitespace(notice.task);
    qs(".meta-deadline", node).textContent = `截止 ${formatDeadline(notice.deadline)}`;
    qs(".meta-publisher", node).textContent = `发布者 ${notice.author.name}`;
    qs(".meta-audience", node).textContent = `受众 ${notice.audienceLabel}`;
    qs(".meta-published", node).textContent = `发布 ${formatShortTime(notice.createdAt)}`;

    const readState = qs(".read-state", node);
    if (mode === "sent") {
      readState.replaceWith(createReadProgress(notice.readCount, notice.recipientCount));
      qs(".unread-dot", node).remove();
    } else {
      readState.textContent = notice.read ? "已读" : "未读";
      if (notice.readAt && notice.read) {
        readState.textContent = `已读 · ${formatShortTime(notice.readAt)}`;
      }
    }

    node.setAttribute("aria-label", `${title}，截止 ${formatDeadline(notice.deadline)}，${mode === "sent" ? "我发布的" : deadlineState.label}`);
    node.addEventListener("click", () => openNotice(notice.id));
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openNotice(notice.id);
      }
    });

    return node;
  }

  function createReadProgress(read, total) {
    const wrap = createEl("span", "read-progress");
    const safeTotal = Math.max(Number(total) || 0, 0);
    const safeRead = Math.max(Math.min(Number(read) || 0, safeTotal), 0);
    wrap.append(document.createTextNode(`已读 ${safeRead}/${safeTotal}`));
    const track = createEl("span", "read-progress-bar");
    const bar = document.createElement("i");
    bar.style.width = `${safeTotal ? Math.round((safeRead / safeTotal) * 100) : 0}%`;
    track.append(bar);
    wrap.append(track);
    return wrap;
  }

  function setListLoading(container, text) {
    container.hidden = false;
    container.replaceChildren(createEl("div", "loading-state", text));
  }

  /* ============================================================
     详情弹窗
     ============================================================ */
  async function openNotice(noticeId) {
    state.lastFocus = document.activeElement;
    try {
      const data = await api(`/api/notices/${encodeURIComponent(noticeId)}`);
      updateSummaryUI(data.summary);
      state.currentNotice = data.notice;

      if (state.view === "inbox") {
        const local = state.inboxNotices.find((notice) => notice.id === noticeId);
        if (local) local.read = true;
        renderInbox();
      }

      renderNoticeModal(data.notice, data.meta);
      openModal();
    } catch (error) {
      handleApiError(error, "通知详情加载失败");
    }
  }

  function renderNoticeModal(notice, meta) {
    const layout = createEl("div", "modal-layout");
    const card = buildNoticeCard(notice);
    const side = createEl("div", "modal-side");

    if (meta.isAuthor) {
      const panel = createEl("section", "side-panel");
      panel.append(
        createEl("p", "side-kicker", "DELIVERY"),
        createEl("h3", "", "送达与已读")
      );

      const stats = createEl("div", "side-stats");
      stats.append(
        createStat("收件人", meta.recipientCount),
        createStat("已读", meta.readCount)
      );
      panel.append(stats);

      const percent = meta.recipientCount
        ? Math.min(100, Math.round((meta.readCount / meta.recipientCount) * 100))
        : 0;
      const meter = createEl("div", "read-meter");
      const label = createEl("div", "read-meter-label");
      label.append(
        document.createTextNode("已读进度"),
        document.createTextNode(`${percent}%`)
      );
      const track = createEl("div", "read-meter-track");
      const fill = document.createElement("i");
      fill.style.width = `${percent}%`;
      track.append(fill);
      meter.append(label, track);
      panel.append(meter);
      panel.append(
        createEl("p", "side-note", "收件人打开通知详情后会计入已读；同一个账号只计一次。")
      );
      side.append(panel);
    } else if (meta.isRecipient) {
      const panel = createEl("section", "side-panel");
      panel.append(
        createEl("p", "side-kicker", "DELIVERED"),
        createEl("h3", "", "你已收到这条通知")
      );
      const status = createEl("span", "side-badge", "● 已读");
      panel.append(status);
      panel.append(
        createEl("p", "side-note", "打开详情即标记为已读。请按截止时间完成事项。")
      );
      side.append(panel);
    }

    const factsPanel = createEl("section", "side-panel");
    factsPanel.append(createEl("p", "side-kicker", "TRACE"), createEl("h3", "", "通知信息"));
    const facts = createEl("dl", "side-facts");
    facts.append(
      fact("发布人", `${notice.author.name} · ${notice.author.roleLabel}`),
      fact("发布时间", formatDateTime(notice.createdAt)),
      fact("发送范围", `${notice.targetLabel} / ${notice.audienceLabel}`),
      fact("Notice ID", notice.id)
    );
    factsPanel.append(facts);
    side.append(factsPanel);

    const actionsPanel = createEl("section", "side-panel side-actions-panel");
    actionsPanel.append(createEl("p", "side-kicker", "SHARE"), createEl("h3", "", "带走这条通知"));
    const actions = createEl("div", "side-actions");
    actions.append(
      createActionButton("复制公告文案", () => copyText(buildAnnouncement(notice), "公告文案已复制")),
      createActionButton("复制日历文本", () => copyText(buildCalendarText(notice), "日历文本已复制")),
      createActionButton("下载 .ics 文件", () => downloadIcs(notice)),
      createActionButton("复制 Notice ID", () => copyText(notice.id, "Notice ID 已复制"))
    );
    actionsPanel.append(actions);
    side.append(actionsPanel);

    layout.append(card, side);
    els.noticeModalContent.replaceChildren(layout);
  }

  function createStat(label, value) {
    const node = createEl("div", "side-stat");
    node.append(createEl("span", "", label), createEl("strong", "", String(value)));
    return node;
  }

  function fact(label, value) {
    const row = document.createElement("div");
    row.append(createEl("dt", "", label), createEl("dd", "", value));
    return row;
  }

  function createActionButton(label, handler) {
    const button = createEl("button", "btn", label);
    button.type = "button";
    button.addEventListener("click", handler);
    return button;
  }

  function buildNoticeCard(notice) {
    const node = els.noticeCardTemplate.content.firstElementChild.cloneNode(true);
    const stateInfo = getDeadlineState(notice.deadline);

    qs(".notice-id", node).textContent = notice.id;
    qs(".issued-badge", node).textContent = "已开卡";
    qs(".card-deadline", node).textContent = formatDeadline(notice.deadline);
    const status = qs(".card-deadline-status", node);
    status.textContent = stateInfo.label;
    if (stateInfo.className) status.classList.add(stateInfo.className);
    qs(".card-publisher", node).textContent = notice.author.org;
    qs(".card-audience", node).textContent = notice.audienceLabel;
    qs(".card-task", node).textContent = notice.task;
    qs(".card-material", node).textContent = notice.material;
    qs(".card-contact", node).textContent = notice.contact;
    qs(".card-created", node).textContent = `发布于 ${formatDateTime(notice.createdAt)}`;
    return node;
  }

  function openModal() {
    els.noticeModal.hidden = false;
    document.body.classList.add("modal-open");
    els.modalCloseBtn.focus();
  }

  function closeModal({ restoreFocus = true } = {}) {
    if (els.noticeModal.hidden) return;
    els.noticeModal.hidden = true;
    document.body.classList.remove("modal-open");
    els.noticeModalContent.replaceChildren();
    state.currentNotice = null;
    if (restoreFocus && state.lastFocus && document.contains(state.lastFocus)) {
      state.lastFocus.focus();
    }
  }

  /* ============================================================
     发布通知
     ============================================================ */
  function configureComposeTargets() {
    if (!state.user) return;
    const options = state.user.role === "teacher"
      ? [
          { value: "all", label: "全体师生" },
          { value: "students", label: "学生" },
          { value: "teachers", label: "教师" }
        ]
      : [
          { value: "all", label: "全体师生" },
          { value: "students", label: "学生" }
        ];

    els.composeTarget.replaceChildren();
    options.forEach((option) => {
      const node = document.createElement("option");
      node.value = option.value;
      node.textContent = option.label;
      els.composeTarget.append(node);
    });
    els.composeTarget.value = state.user.role === "teacher" ? "all" : "students";
  }

  function configureComposeDefaults() {
    const target = els.composeTarget.value || "students";
    const suggestion = AUDIENCE_SUGGESTIONS[target] || "";
    els.composeAudience.value = suggestion;
    state.lastAutoAudience = suggestion;
    els.composeDeadline.min = toLocalInputValue(new Date());
    els.composeDeadline.value = toLocalInputValue(defaultDeadline());
    els.composeTask.value = "";
    els.composeMaterial.value = "";
    els.composeContact.value = "";
    hideComposeError();
    updateComposePreview();
  }

  function prepareCompose() {
    if (!state.user?.canPublish) return;
    els.composeOrg.textContent = state.user.org;
    if (!state.composeInitialized) {
      state.composeInitialized = true;
      configureComposeDefaults();
    }
    els.composeDeadline.min = toLocalInputValue(new Date());
    updateComposePreview();
    els.composeTarget.focus({ preventScroll: true });
  }

  function resetCompose() {
    configureComposeTargets();
    configureComposeDefaults();
  }

  function applyAudienceSuggestion() {
    const suggestion = AUDIENCE_SUGGESTIONS[els.composeTarget.value] || "";
    const current = els.composeAudience.value.trim();
    if (!current || current === state.lastAutoAudience) {
      els.composeAudience.value = suggestion;
    }
    state.lastAutoAudience = suggestion;
    updateComposePreview();
  }

  function updateComposePreview() {
    if (!state.user) return;

    const deadlineValue = els.composeDeadline.value;
    const deadlineDate = deadlineValue ? new Date(deadlineValue) : null;
    const validDeadline = deadlineDate && !Number.isNaN(deadlineDate.getTime());
    const deadlineState = validDeadline ? getDeadlineState(deadlineDate.toISOString()) : null;

    setPreviewText(els.previewPublisher, state.user.org, "—");
    setPreviewText(els.previewAudience, els.composeAudience.value.trim(), "待填写");
    setPreviewText(els.previewTask, els.composeTask.value.trim(), "填写通知后，这里显示需要完成的事项。");
    setPreviewText(els.previewMaterial, els.composeMaterial.value.trim(), "待填写");
    setPreviewText(els.previewContact, els.composeContact.value.trim(), "待填写");
    setPreviewText(
      els.previewDeadline,
      validDeadline ? formatDeadline(deadlineDate.toISOString()) : "",
      "待填写"
    );

    if (deadlineState) {
      els.previewDeadlineStatus.hidden = false;
      els.previewDeadlineStatus.textContent = deadlineState.label;
      els.previewDeadlineStatus.className = `deadline-status ${deadlineState.className}`.trim();
    } else {
      els.previewDeadlineStatus.hidden = true;
    }
  }

  async function publishNotice(event) {
    event.preventDefault();
    hideComposeError();

    if (!state.user?.canPublish) {
      showComposeError("当前账号没有发布权限。");
      return;
    }

    const target = els.composeTarget.value;
    const audienceLabel = els.composeAudience.value.trim();
    const deadlineValue = els.composeDeadline.value;
    const task = els.composeTask.value.trim();
    const material = els.composeMaterial.value.trim();
    const contact = els.composeContact.value.trim();

    const missing = [];
    if (!target) missing.push(["composeTarget", "发送范围"]);
    if (!audienceLabel) missing.push(["composeAudience", "受众说明"]);
    if (!deadlineValue) missing.push(["composeDeadline", "截止时间"]);
    if (!task) missing.push(["composeTask", "需要完成事项"]);
    if (!material) missing.push(["composeMaterial", "材料位置"]);
    if (!contact) missing.push(["composeContact", "咨询联系人"]);

    if (missing.length) {
      showComposeError(`请补全：${missing.map((item) => item[1]).join("、")}`);
      const first = $(missing[0][0]);
      if (first) first.focus();
      return;
    }

    const deadlineDate = new Date(deadlineValue);
    if (Number.isNaN(deadlineDate.getTime())) {
      showComposeError("截止时间格式不正确，请重新选择。");
      els.composeDeadline.focus();
      return;
    }
    if (deadlineDate.getTime() <= Date.now()) {
      showComposeError("截止时间必须晚于当前时间。");
      els.composeDeadline.focus();
      return;
    }

    const originalLabel = els.publishBtn.textContent;
    els.publishBtn.disabled = true;
    els.publishBtn.textContent = "正在发布…";

    try {
      const data = await api("/api/notices", {
        method: "POST",
        body: {
          target,
          audienceLabel,
          deadline: deadlineDate.toISOString(),
          task,
          material,
          contact
        }
      });

      updateSummaryUI(data.summary);
      showToast(`发布成功：${data.notice.id}`);
      resetCompose();
      await activateView("sent");
      await openNotice(data.notice.id);
    } catch (error) {
      showComposeError(error.message || "发布失败，请稍后重试");
      if (error.status === 401) handleApiError(error);
    } finally {
      els.publishBtn.disabled = false;
      els.publishBtn.textContent = originalLabel;
    }
  }

  function showComposeError(message) {
    els.composeError.textContent = message;
    els.composeError.hidden = !message;
  }

  function hideComposeError() {
    els.composeError.hidden = true;
    els.composeError.textContent = "";
  }

  /* ============================================================
     复制、日历与下载
     ============================================================ */
  function buildAnnouncement(notice) {
    return [
      `【校园通知 · ${notice.id}】`,
      "",
      `发布主体：${notice.author.org}`,
      `发布人：${notice.author.name}（${notice.author.roleLabel}）`,
      `受众：${notice.audienceLabel}`,
      `截止时间：${formatDeadline(notice.deadline)}`,
      "",
      "需要完成事项：",
      notice.task,
      "",
      `材料位置：${notice.material}`,
      `咨询联系人：${notice.contact}`,
      "",
      `转发请保留 Notice ID：${notice.id}。同号即同一条通知，无需重复阅读或重复转发。`
    ].join("\n");
  }

  function toIcsUtc(date) {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  }

  function escapeIcsText(value) {
    return String(value)
      .replace(/\\/g, "\\\\")
      .replace(/\r?\n/g, "\\n")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,");
  }

  function foldIcsLine(line) {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const bytes = encoder.encode(line);
    if (bytes.length <= 75) return [line];

    const chunks = [];
    let start = 0;
    let limit = 75;

    while (start < bytes.length) {
      let end = Math.min(start + limit, bytes.length);
      while (end > start && end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
      chunks.push(decoder.decode(bytes.slice(start, end)));
      start = end;
      limit = 74;
    }

    return chunks.map((chunk, index) => (index === 0 ? chunk : ` ${chunk}`));
  }

  function buildCalendarText(notice) {
    const deadline = new Date(notice.deadline);
    const endDate = new Date(deadline.getTime() + 30 * 60 * 1000);
    const summaryTitle = firstLine(notice.task, 42);
    const description = [
      `Notice ID：${notice.id}`,
      `发布主体：${notice.author.org}`,
      `发布人：${notice.author.name}`,
      `受众：${notice.audienceLabel}`,
      `截止时间：${formatDeadline(notice.deadline)}`,
      `需要完成事项：${notice.task}`,
      `材料位置：${notice.material}`,
      `咨询联系人：${notice.contact}`,
      "",
      "同一 Notice ID = 同一通知，多次转发不重复。"
    ].join("\n");

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Notice ID//Campus Notice Center//CN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${escapeIcsText("通知身份证")}`,
      "BEGIN:VEVENT",
      `UID:${notice.id}@notice-id.center`,
      `DTSTAMP:${toIcsUtc(new Date())}`,
      `DTSTART:${toIcsUtc(deadline)}`,
      `DTEND:${toIcsUtc(endDate)}`,
      `SUMMARY:${escapeIcsText(`${notice.author.org}｜${summaryTitle}（${notice.id}）`)}`,
      `DESCRIPTION:${escapeIcsText(description)}`,
      `LOCATION:${escapeIcsText(notice.material)}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "BEGIN:VALARM",
      "TRIGGER:-PT30M",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeIcsText(`提醒：${notice.id} 的截止时间快到了`)}`,
      "END:VALARM",
      "END:VEVENT",
      "END:VCALENDAR"
    ];

    return lines.flatMap((line) => foldIcsLine(line)).join("\r\n");
  }

  function downloadIcs(notice) {
    const blob = new Blob([buildCalendarText(notice)], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${notice.id}.ics`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("日历文件已下载");
  }

  async function copyText(text, successMessage) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        showToast(successMessage);
        return;
      }
    } catch (error) {
      console.warn("Clipboard API unavailable", error);
    }

    try {
      const helper = document.createElement("textarea");
      helper.value = text;
      helper.setAttribute("readonly", "");
      helper.style.position = "fixed";
      helper.style.left = "-9999px";
      helper.style.opacity = "0";
      document.body.append(helper);
      helper.select();
      helper.setSelectionRange(0, helper.value.length);
      const copied = document.execCommand("copy");
      helper.remove();
      if (copied) {
        showToast(successMessage);
        return;
      }
    } catch (error) {
      console.warn("Copy fallback failed", error);
    }
    showToast("复制失败，请手动选中文本后复制", "error");
  }

  function showToast(message, type = "normal") {
    clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.classList.toggle("is-error", type === "error");
    els.toast.classList.add("is-visible");
    state.toastTimer = window.setTimeout(() => {
      els.toast.classList.remove("is-visible");
    }, 2800);
  }

  /* ============================================================
     事件绑定
     ============================================================ */
  function bindEvents() {
    els.entryPublisher.addEventListener("click", () => setEntry("publisher"));
    els.entryReceiver.addEventListener("click", () => setEntry("receiver"));

    els.loginForm.addEventListener("submit", (event) => {
      event.preventDefault();
      performLogin(els.loginUsername.value, els.loginPassword.value, els.loginBtn);
    });
    [els.loginUsername, els.loginPassword].forEach((input) => {
      input.addEventListener("input", () => showLoginError(""));
    });

    qsa(".nav-btn").forEach((button) => {
      button.addEventListener("click", () => activateView(button.dataset.view));
    });
    els.composeBtn.addEventListener("click", () => activateView("compose"));
    els.sentComposeBtn.addEventListener("click", () => activateView("compose"));
    els.refreshInboxBtn.addEventListener("click", () => loadInbox());
    els.refreshSentBtn.addEventListener("click", () => loadSent());
    els.logoutBtn.addEventListener("click", logout);

    qsa(".chip", els.inboxStatusFilters).forEach((button) => {
      button.addEventListener("click", () => {
        state.inbox.status = button.dataset.status;
        qsa(".chip", els.inboxStatusFilters).forEach((chip) => {
          chip.classList.toggle("is-active", chip === button);
        });
        loadInbox();
      });
    });
    els.inboxSort.addEventListener("change", () => {
      state.inbox.sort = els.inboxSort.value;
      loadInbox();
    });
    els.inboxSearch.addEventListener("input", () => {
      clearTimeout(state.searchTimer);
      state.inbox.q = els.inboxSearch.value.trim();
      state.searchTimer = window.setTimeout(loadInbox, 220);
    });

    els.composeForm.addEventListener("submit", publishNotice);
    els.cancelComposeBtn.addEventListener("click", () => activateView("inbox"));
    els.composeTarget.addEventListener("change", applyAudienceSuggestion);
    [els.composeAudience, els.composeDeadline, els.composeTask, els.composeMaterial, els.composeContact]
      .forEach((field) => {
        field.addEventListener("input", () => {
          hideComposeError();
          updateComposePreview();
        });
      });
    els.composeDeadline.addEventListener("change", updateComposePreview);

    els.modalCloseBtn.addEventListener("click", () => closeModal());
    els.modalBackdrop.addEventListener("click", () => closeModal());
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !els.noticeModal.hidden) closeModal();
    });

    // 切回页面时自动拉取一次最新状态，方便课堂中多个账号同时试用。
    window.addEventListener("focus", () => {
      if (!state.user || !els.noticeModal.hidden) return;
      if (state.view === "inbox") loadInbox();
      else if (state.view === "sent") loadSent();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden || !state.user || !els.noticeModal.hidden) return;
      if (state.view === "inbox") loadInbox();
      else if (state.view === "sent") loadSent();
    });
  }

  /* ============================================================
     工具
     ============================================================ */
  function createEl(tag, className = "", text = "") {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== "") node.textContent = text;
    return node;
  }

  function setPreviewText(element, text, placeholder) {
    element.textContent = text || placeholder;
    element.classList.toggle("is-placeholder", !text);
  }

  function firstLine(text, maxLength = 60) {
    const line = String(text || "").split(/\r?\n/).find((part) => part.trim()) || "";
    const clean = line.trim();
    if (clean.length <= maxLength) return clean;
    return `${clean.slice(0, maxLength)}…`;
  }

  function collapseWhitespace(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function formatDeadline(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "待填写";
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function formatDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return `${date.getFullYear()}.${pad2(date.getMonth() + 1)}.${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function formatShortTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return `${date.getMonth() + 1}/${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function getDeadlineState(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return STATUS.open;
    const diff = date.getTime() - Date.now();
    if (diff < 0) return STATUS.expired;
    if (diff <= 24 * 60 * 60 * 1000) return STATUS.soon;
    return STATUS.open;
  }

  function toLocalInputValue(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function defaultDeadline() {
    const date = new Date();
    date.setDate(date.getDate() + 3);
    date.setHours(18, 0, 0, 0);
    return date;
  }
})();
