"use strict";

/**
 * Notice ID · 校园通知中心（课堂演示版）
 * ------------------------------------------------------------
 * 纯 Node.js + 内置 node:sqlite，无 npm 依赖。
 * 运行：node server.js
 *
 * 功能：
 * - 账号登录、角色权限（教师 / 班委 / 学生）
 * - 统一收件箱：只展示与当前用户相关的通知，按截止时间排序
 * - 发布者发送通知、查看自己发布的记录和已读人数
 * - 服务端生成唯一 Notice ID，不再依赖浏览器本地随机
 * - 通知六要素：发布主体、受众、截止时间、事项、材料位置、联系人
 *
 * 说明：这是课程演示 MVP，不包含公开注册、找回密码、
 * 多学院组织架构、邮件/短信推送等生产能力。
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DB_PATH = path.join(DATA_DIR, "platform.db");
const SECRET_PATH = path.join(DATA_DIR, "session.secret");

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const SESSION_COOKIE = "nid_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEMO_PASSWORD = "demo1234";
const ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ============================================================
   一、数据库初始化
   ============================================================ */
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('teacher', 'student_leader', 'student')),
    org TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS notices (
    id TEXT PRIMARY KEY,
    author_id INTEGER NOT NULL REFERENCES users(id),
    author_name TEXT NOT NULL,
    author_org TEXT NOT NULL,
    audience_label TEXT NOT NULL,
    target TEXT NOT NULL CHECK (target IN ('all', 'students', 'teachers')),
    deadline TEXT NOT NULL,
    task TEXT NOT NULL,
    material TEXT NOT NULL,
    contact TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reads (
    notice_id TEXT NOT NULL REFERENCES notices(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at TEXT NOT NULL,
    PRIMARY KEY (notice_id, user_id)
  );

  CREATE INDEX IF NOT EXISTS idx_notices_deadline ON notices(deadline);
  CREATE INDEX IF NOT EXISTS idx_notices_author ON notices(author_id);
  CREATE INDEX IF NOT EXISTS idx_reads_user ON reads(user_id);
`);

const ROLE_LABELS = {
  teacher: "教师",
  student_leader: "班委",
  student: "学生"
};

const TARGET_LABELS = {
  all: "全体师生",
  students: "学生",
  teachers: "教师"
};

const DEMO_USERS = [
  {
    username: "teacher",
    name: "信息课老师",
    role: "teacher",
    org: "2026级 · 信息课",
    title: "任课教师"
  },
  {
    username: "teacher2",
    name: "心理助教",
    role: "teacher",
    org: "大学生心理健康教育课程组",
    title: "心理助教"
  },
  {
    username: "publisher",
    name: "团支书",
    role: "student_leader",
    org: "2026级1班 · 团支部",
    title: "团支书"
  },
  {
    username: "student",
    name: "林同学",
    role: "student",
    org: "2026级1班",
    title: "大一学生"
  },
  {
    username: "student2",
    name: "陈同学",
    role: "student",
    org: "2026级1班",
    title: "大一学生"
  }
];

/* ============================================================
   二、密码、Notice ID、会话
   ============================================================ */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function createPasswordFields(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { salt, hash: hashPassword(password, salt) };
}

function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = Buffer.from(hashPassword(password, salt), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** 服务端生成 Notice ID：日期段 + 6 位随机段，并在数据库内查重。 */
function createNoticeId() {
  const date = new Date();
  const datePart = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("");

  const exists = db.prepare("SELECT 1 FROM notices WHERE id = ?");

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    let randomPart = "";
    for (const byte of bytes) randomPart += ID_ALPHABET[byte % ID_ALPHABET.length];
    const id = `NID-${datePart}-${randomPart}`;
    if (!exists.get(id)) return id;
  }

  // 理论兜底。
  return `NID-${datePart}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

function loadSessionSecret() {
  try {
    return fs.readFileSync(SECRET_PATH, "utf8").trim();
  } catch {
    const secret = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(SECRET_PATH, secret, { mode: 0o600 });
    return secret;
  }
}

const SESSION_SECRET = loadSessionSecret();

function signSession(userId) {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = Buffer.from(`${userId}.${expiresAt}`, "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  return { token: `${payload}.${signature}`, expiresAt };
}

function verifySession(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, signature] = parts;
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");

  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (signatureBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) return null;

  let decoded;
  try {
    decoded = Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return null;
  }

  const [userIdRaw, expiresRaw] = decoded.split(".");
  const userId = Number(userIdRaw);
  const expiresAt = Number(expiresRaw);
  if (!Number.isInteger(userId) || !Number.isFinite(expiresAt)) return null;
  if (expiresAt < Date.now()) return null;

  return db.prepare("SELECT * FROM users WHERE id = ?").get(userId) || null;
}

function parseCookies(header = "") {
  const cookies = {};
  header.split(";").forEach((part) => {
    const index = part.indexOf("=");
    if (index === -1) return;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) cookies[key] = decodeURIComponent(value);
  });
  return cookies;
}

function getUserFromRequest(req) {
  const cookies = parseCookies(req.headers.cookie || "");
  return verifySession(cookies[SESSION_COOKIE]);
}

/* ============================================================
   三、种子数据
   ============================================================ */
function seedUsers() {
  const findUser = db.prepare("SELECT * FROM users WHERE username = ?");
  const insertUser = db.prepare(`
    INSERT INTO users
      (username, password_salt, password_hash, name, role, org, title, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const demo of DEMO_USERS) {
    if (findUser.get(demo.username)) continue;
    const { salt, hash } = createPasswordFields(DEMO_PASSWORD);
    insertUser.run(
      demo.username,
      salt,
      hash,
      demo.name,
      demo.role,
      demo.org,
      demo.title,
      new Date().toISOString()
    );
  }
}

function localDateAt(dayOffset, hour, minute) {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function hoursAgo(hours) {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

function seedNotices() {
  const count = db.prepare("SELECT COUNT(*) AS total FROM notices").get().total;
  if (count > 0) return;

  const userByName = (username) => db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  const teacher = userByName("teacher");
  const teacher2 = userByName("teacher2");
  const publisher = userByName("publisher");
  const student = userByName("student");
  const student2 = userByName("student2");

  if (!teacher || !teacher2 || !publisher || !student || !student2) return;

  const insert = db.prepare(`
    INSERT INTO notices
      (id, author_id, author_name, author_org, audience_label, target,
       deadline, task, material, contact, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  function addNotice({ author, audienceLabel, target, deadline, task, material, contact, createdAt }) {
    const id = createNoticeId();
    insert.run(
      id,
      author.id,
      author.name,
      author.org,
      audienceLabel,
      target,
      deadline,
      task,
      material,
      contact,
      createdAt
    );
    return id;
  }

  const excelNotice = addNotice({
    author: teacher,
    audienceLabel: "2026级全体同学",
    target: "all",
    deadline: localDateAt(5, 23, 59),
    task: "本周三（11月25日）的上机课调至 12月5日（周六），当天进行 Excel 单元上机考试。\n考试时间按班委通知执行；12月2日（周三）上机课照常，继续练习 Excel 单元任务 C、D。",
    material: "上机教室 / 班委后续通知",
    contact: "信息课老师 / 班委",
    createdAt: hoursAgo(28)
  });

  const committeeNotice = addNotice({
    author: publisher,
    audienceLabel: "2026级1班全体同学",
    target: "students",
    deadline: localDateAt(3, 19, 45),
    task: "班委选拔通知：\n1. 岗位：班长、文体委员、心理委员、学习委员，每个教学班各1名。\n2. 竞聘同学需准备发言稿，包含个人基本信息、竞选岗位、个人优势和工作设想。\n3. 竞选采用无记名投票，每班需监票员、计票员各1名。\n4. 会议时间：本周四19:45，地点后续通知。",
    material: "发言稿（自行准备）/ 会议地点后续通知",
    contact: "团支书",
    createdAt: hoursAgo(6)
  });

  const activityNotice = addNotice({
    author: publisher,
    audienceLabel: "2026级1班全体同学",
    target: "students",
    deadline: localDateAt(1, 7, 50),
    task: "明天参加团日活动的同学：\n集合地点：2号门\n集合时间：7:50（8:00准时出发），务必按时集合！\n车牌号：粤B·（请以群内最新通知为准）",
    material: "2号门集合",
    contact: "团支书",
    createdAt: hoursAgo(3)
  });

  const psychNotice = addNotice({
    author: teacher2,
    audienceLabel: "2026级全体同学",
    target: "all",
    deadline: localDateAt(8, 0, 0),
    task: "《大学生心理健康教育》期末安排：\n1. 慕课观看截止12月8日0点，此后不计入有效时长。\n2. 慕课考试：12月8日0点至12月15日0点，在知到APP完成；中途退出或掉线视为自动提交。\n3. 期末论文：即日起至12月8日0点，通过问卷星提交，不少于2000字，务必填写正确学号。\n4. 本学期不设补考或补交。",
    material: "知到APP / 问卷星：https://v.wjx.cn/vm/OtzLd8v.aspx#",
    contact: "心理助教；今日校园私信 / 课程通知邮箱",
    createdAt: hoursAgo(12)
  });

  const courseNotice = addNotice({
    author: publisher,
    audienceLabel: "2026级1班全体同学",
    target: "students",
    deadline: localDateAt(15, 23, 59),
    task: "近期课程小组作业与汇报提醒：\n大学语文、中国现代史、微积分等课程有小组作业和课堂汇报，请各组尽快确认分工与展示时间。\n具体提交要求和时间以任课老师通知为准。",
    material: "各课程群 / 学习通",
    contact: "团支书 / 学习委员",
    createdAt: hoursAgo(18)
  });

  // 预置少量已读状态，方便课堂演示“未读/已读/已读人数”。
  const markRead = db.prepare(
    "INSERT OR IGNORE INTO reads (notice_id, user_id, read_at) VALUES (?, ?, ?)"
  );
  markRead.run(excelNotice, student.id, hoursAgo(1.5));
  markRead.run(psychNotice, teacher.id, hoursAgo(3));
  markRead.run(activityNotice, student2.id, hoursAgo(0.5));
  markRead.run(psychNotice, student.id, hoursAgo(8));
}

seedUsers();
seedNotices();

/* ============================================================
   四、通用 HTTP 工具
   ============================================================ */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; " +
    "script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; " +
    "form-action 'self'; frame-ancestors 'none'",
  "Cache-Control": "no-store"
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    ...BASE_HEADERS,
    "Content-Type": "application/json; charset=utf-8"
  });
  res.end(JSON.stringify(payload));
}

function sendNoContent(res, status = 204) {
  res.writeHead(status, BASE_HEADERS);
  res.end();
}

function cookieHeader(value, req, maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000)) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const secure = forwardedProto === "https" || Boolean(req.socket.encrypted);
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; ` +
    `SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}

function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  try {
    if (new URL(origin).host !== req.headers.host) {
      throw new HttpError(403, "请求来源不合法");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(403, "请求来源不合法");
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 256 * 1024) {
        reject(new HttpError(413, "请求内容过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "请求格式不正确"));
      }
    });
    req.on("error", reject);
  });
}

function requireUser(req) {
  const user = getUserFromRequest(req);
  if (!user) throw new HttpError(401, "请先登录");
  return user;
}

/* ============================================================
   五、权限与通知数据访问
   ============================================================ */
function canPublish(user) {
  return user.role === "teacher" || user.role === "student_leader";
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role],
    org: user.org,
    title: user.title,
    canPublish: canPublish(user)
  };
}

function targetMatchesUser(target, user) {
  if (target === "all") return true;
  if (target === "students") return user.role === "student" || user.role === "student_leader";
  if (target === "teachers") return user.role === "teacher";
  return false;
}

function isRecipient(notice, user) {
  return notice.author_id !== user.id && targetMatchesUser(notice.target, user);
}

function getRecipientCount(target, authorId) {
  if (target === "all") {
    return db.prepare("SELECT COUNT(*) AS c FROM users WHERE id != ?").get(authorId).c;
  }
  if (target === "students") {
    return db
      .prepare("SELECT COUNT(*) AS c FROM users WHERE id != ? AND role IN ('student', 'student_leader')")
      .get(authorId).c;
  }
  if (target === "teachers") {
    return db
      .prepare("SELECT COUNT(*) AS c FROM users WHERE id != ? AND role = 'teacher'")
      .get(authorId).c;
  }
  return 0;
}

function noticeForClient(row, user) {
  const deadlineTime = new Date(row.deadline).getTime();
  const now = Date.now();
  return {
    id: row.id,
    author: {
      id: row.author_id,
      name: row.author_name,
      org: row.author_org,
      role: row.author_role || null,
      roleLabel: row.author_role ? ROLE_LABELS[row.author_role] : ""
    },
    audienceLabel: row.audience_label,
    target: row.target,
    targetLabel: TARGET_LABELS[row.target],
    deadline: row.deadline,
    task: row.task,
    material: row.material,
    contact: row.contact,
    createdAt: row.created_at,
    read: Boolean(row.my_read_at),
    readAt: row.my_read_at || null,
    readCount: Number(row.read_count || 0),
    recipientCount: getRecipientCount(row.target, row.author_id),
    isExpired: deadlineTime < now,
    isNearDeadline: deadlineTime >= now && deadlineTime - now <= 24 * 60 * 60 * 1000,
    isAuthor: row.author_id === user.id
  };
}

function inboxAudienceSql(role) {
  return role === "teacher"
    ? "(n.target = 'all' OR n.target = 'teachers')"
    : "(n.target = 'all' OR n.target = 'students')";
}

function listNotices(user, { box = "inbox", status = "all", sort = "deadline", q = "" } = {}) {
  if (box === "sent" && !canPublish(user)) {
    throw new HttpError(403, "当前账号没有发布权限");
  }

  const conditions = [];
  const params = [];

  if (box === "sent") {
    conditions.push("n.author_id = ?");
    params.push(user.id);
  } else {
    conditions.push("n.author_id != ?");
    params.push(user.id);
    conditions.push(inboxAudienceSql(user.role));
  }

  const now = new Date().toISOString();
  if (status === "open") {
    conditions.push("n.deadline >= ?");
    params.push(now);
  } else if (status === "expired") {
    conditions.push("n.deadline < ?");
    params.push(now);
  }

  const keyword = String(q || "").trim().slice(0, 100);
  if (keyword) {
    const like = `%${keyword}%`;
    conditions.push(
      "(n.id LIKE ? OR n.task LIKE ? OR n.audience_label LIKE ? OR n.author_name LIKE ? OR n.author_org LIKE ? OR n.material LIKE ? OR n.contact LIKE ?)"
    );
    params.push(like, like, like, like, like, like, like);
  }

  const sql = `
    SELECT n.*, u.role AS author_role,
      (SELECT COUNT(*) FROM reads r WHERE r.notice_id = n.id) AS read_count,
      rme.read_at AS my_read_at
    FROM notices n
    JOIN users u ON u.id = n.author_id
    LEFT JOIN reads rme ON rme.notice_id = n.id AND rme.user_id = ?
    WHERE ${conditions.join(" AND ")}
  `;

  const rows = db.prepare(sql).all(user.id, ...params);
  const nowTime = Date.now();

  rows.sort((a, b) => {
    if (sort === "published") {
      return b.created_at.localeCompare(a.created_at);
    }

    if (status === "expired") {
      return b.deadline.localeCompare(a.deadline);
    }
    if (status === "open") {
      return a.deadline.localeCompare(b.deadline);
    }

    const aOpen = new Date(a.deadline).getTime() >= nowTime;
    const bOpen = new Date(b.deadline).getTime() >= nowTime;
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    return aOpen
      ? a.deadline.localeCompare(b.deadline)
      : b.deadline.localeCompare(a.deadline);
  });

  return rows.map((row) => noticeForClient(row, user));
}

function getNoticeById(id, user, { markRead = false } = {}) {
  const row = db
    .prepare(`
      SELECT n.*, u.role AS author_role,
        (SELECT COUNT(*) FROM reads r WHERE r.notice_id = n.id) AS read_count,
        rme.read_at AS my_read_at
      FROM notices n
      JOIN users u ON u.id = n.author_id
      LEFT JOIN reads rme ON rme.notice_id = n.id AND rme.user_id = ?
      WHERE n.id = ?
    `)
    .get(user.id, id);

  if (!row) throw new HttpError(404, "通知不存在");

  const recipient = isRecipient(row, user);
  const author = row.author_id === user.id;
  if (!author && !recipient) throw new HttpError(404, "通知不存在");

  if (recipient && markRead) {
    db.prepare(
      "INSERT OR IGNORE INTO reads (notice_id, user_id, read_at) VALUES (?, ?, ?)"
    ).run(id, user.id, new Date().toISOString());
    row.my_read_at = row.my_read_at || new Date().toISOString();
    row.read_count = db.prepare("SELECT COUNT(*) AS c FROM reads WHERE notice_id = ?").get(id).c;
  }

  return {
    notice: noticeForClient(row, user),
    meta: {
      isAuthor: author,
      isRecipient: recipient,
      readCount: Number(row.read_count || 0),
      recipientCount: getRecipientCount(row.target, row.author_id)
    }
  };
}

function getSummary(user) {
  const now = new Date().toISOString();
  const audienceSql = inboxAudienceSql(user.role);

  const inbox = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN r.notice_id IS NULL THEN 1 ELSE 0 END), 0) AS unread,
        COALESCE(SUM(CASE WHEN n.deadline >= ? THEN 1 ELSE 0 END), 0) AS open,
        COALESCE(SUM(CASE WHEN n.deadline < ? THEN 1 ELSE 0 END), 0) AS expired
      FROM notices n
      LEFT JOIN reads r ON r.notice_id = n.id AND r.user_id = ?
      WHERE n.author_id != ? AND ${audienceSql}
    `)
    .get(now, now, user.id, user.id);

  const sent = canPublish(user)
    ? db.prepare("SELECT COUNT(*) AS total FROM notices WHERE author_id = ?").get(user.id).total
    : 0;

  return {
    inboxTotal: Number(inbox.total || 0),
    unread: Number(inbox.unread || 0),
    open: Number(inbox.open || 0),
    expired: Number(inbox.expired || 0),
    sent: Number(sent || 0)
  };
}

/* ============================================================
   六、登录限流与演示账号
   ============================================================ */
const loginBuckets = new Map();

function checkLoginRate(req) {
  const ip = String(
    req.headers["cf-connecting-ip"] ||
      String(req.headers["x-forwarded-for"] || "").split(",")[0] ||
      req.socket.remoteAddress ||
      "unknown"
  ).trim();

  const now = Date.now();
  let bucket = loginBuckets.get(ip);
  if (!bucket || bucket.resetAt < now) {
    bucket = { count: 0, resetAt: now + 60_000 };
    loginBuckets.set(ip, bucket);
  }

  bucket.count += 1;
  if (bucket.count > 100) {
    throw new HttpError(429, "登录尝试过多，请一分钟后再试");
  }
  return ip;
}

function getDemoAccounts() {
  return DEMO_USERS.map((user) => ({
    username: user.username,
    password: DEMO_PASSWORD,
    name: user.name,
    role: user.role,
    roleLabel: ROLE_LABELS[user.role],
    title: user.title,
    org: user.org,
    entry: canPublish(user) ? "publisher" : "receiver"
  }));
}

/* ============================================================
   七、请求处理
   ============================================================ */
function validateText(value, maxLength, fieldName) {
  if (typeof value !== "string") throw new HttpError(400, `${fieldName}不能为空`);
  const text = value.trim();
  if (!text) throw new HttpError(400, `${fieldName}不能为空`);
  if (text.length > maxLength) throw new HttpError(400, `${fieldName}不能超过 ${maxLength} 个字符`);
  return text;
}

function createNotice(user, body) {
  if (!canPublish(user)) throw new HttpError(403, "当前账号没有发布权限");

  const audienceLabel = validateText(body.audienceLabel, 100, "受众");
  const task = validateText(body.task, 1000, "需要完成事项");
  const material = validateText(body.material, 200, "材料位置");
  const contact = validateText(body.contact, 120, "咨询联系人");
  const target = validateText(body.target, 20, "发送范围");

  const allowedTargets = user.role === "teacher"
    ? ["all", "students", "teachers"]
    : ["all", "students"];
  if (!allowedTargets.includes(target)) {
    throw new HttpError(400, "发送范围不合法");
  }

  const deadlineDate = new Date(String(body.deadline || ""));
  if (Number.isNaN(deadlineDate.getTime())) {
    throw new HttpError(400, "截止时间格式不正确");
  }
  if (deadlineDate.getTime() <= Date.now()) {
    throw new HttpError(400, "截止时间必须晚于当前时间");
  }

  const id = createNoticeId();
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO notices
      (id, author_id, author_name, author_org, audience_label, target,
       deadline, task, material, contact, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    user.id,
    user.name,
    user.org,
    audienceLabel,
    target,
    deadlineDate.toISOString(),
    task,
    material,
    contact,
    createdAt
  );

  return getNoticeById(id, user).notice;
}

async function handleApi(req, res, url) {
  const method = req.method || "GET";
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
  }

  if (method === "GET" && pathname === "/api/demo-accounts") {
    return sendJson(res, 200, { accounts: getDemoAccounts() });
  }

  if (method === "POST" && pathname === "/api/login") {
    assertSameOrigin(req);
    checkLoginRate(req);
    const body = await readJsonBody(req);
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!username || !password) throw new HttpError(400, "请输入账号和密码");

    const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
    if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
      throw new HttpError(401, "账号或密码不正确");
    }

    const { token } = signSession(user.id);
    res.setHeader("Set-Cookie", cookieHeader(token, req));
    return sendJson(res, 200, { user: publicUser(user), summary: getSummary(user) });
  }

  if (method === "POST" && pathname === "/api/logout") {
    assertSameOrigin(req);
    res.setHeader("Set-Cookie", cookieHeader("", req, 0));
    return sendJson(res, 200, { ok: true });
  }

  // 以下接口都需要登录。
  const user = requireUser(req);

  if (method === "GET" && pathname === "/api/me") {
    return sendJson(res, 200, { user: publicUser(user), summary: getSummary(user) });
  }

  if (method === "GET" && pathname === "/api/summary") {
    return sendJson(res, 200, { summary: getSummary(user) });
  }

  if (method === "GET" && pathname === "/api/notices") {
    const box = url.searchParams.get("box") === "sent" ? "sent" : "inbox";
    const status = ["open", "expired", "all"].includes(url.searchParams.get("status"))
      ? url.searchParams.get("status")
      : "all";
    const sort = url.searchParams.get("sort") === "published" ? "published" : "deadline";
    const q = url.searchParams.get("q") || "";

    return sendJson(res, 200, {
      notices: listNotices(user, { box, status, sort, q }),
      summary: getSummary(user)
    });
  }

  if (method === "POST" && pathname === "/api/notices") {
    assertSameOrigin(req);
    const body = await readJsonBody(req);
    const notice = createNotice(user, body);
    return sendJson(res, 201, {
      notice,
      summary: getSummary(user)
    });
  }

  const detailMatch = pathname.match(/^\/api\/notices\/([^/]+)$/);
  if (method === "GET" && detailMatch) {
    const detail = getNoticeById(decodeURIComponent(detailMatch[1]), user, { markRead: true });
    return sendJson(res, 200, {
      ...detail,
      summary: getSummary(user)
    });
  }

  throw new HttpError(404, "接口不存在");
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml"
};

const ALLOWED_STATIC_FILES = new Set(["index.html", "styles.css", "app.js"]);

function serveStatic(req, res, url) {
  if (url.pathname === "/favicon.ico") return sendNoContent(res, 204);

  const fileName = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (!ALLOWED_STATIC_FILES.has(fileName)) {
    res.writeHead(404, {
      ...BASE_HEADERS,
      "Content-Type": "text/plain; charset=utf-8"
    });
    return res.end("Not found");
  }

  const filePath = path.join(PUBLIC_DIR, fileName);
  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, {
        ...BASE_HEADERS,
        "Content-Type": "text/plain; charset=utf-8"
      });
      return res.end("Not found");
    }

    res.writeHead(200, {
      ...BASE_HEADERS,
      "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
      "Content-Length": content.length
    });
    if (req.method === "HEAD") return res.end();
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  } catch {
    return sendJson(res, 400, { error: "无效的请求地址" });
  }

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      throw new HttpError(405, "请求方法不允许");
    }

    serveStatic(req, res, url);
  } catch (error) {
    if (error instanceof HttpError) {
      if (!res.headersSent) sendJson(res, error.status, { error: error.message });
      else res.end();
      return;
    }

    console.error("Unhandled request error:", error);
    if (!res.headersSent) sendJson(res, 500, { error: "服务器内部错误" });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Notice ID platform running at http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}`);
  console.log(`Demo accounts use password: ${DEMO_PASSWORD}`);
});
