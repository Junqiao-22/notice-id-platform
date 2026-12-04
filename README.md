# Notice ID · Campus Notification Platform

A lightweight, multi-user notification platform for reducing information overload in campus group chats.

The project started as a single-file notice-card generator and grew into a small full-stack platform for **publishers** (teachers and class committee members) and **receivers** (students). Every notice receives a unique **Notice ID**, a required six-field structure, a deadline-sorted inbox, and a read count for the publisher.

> This is a course prototype, not a production system. Demo accounts are public, and the local server uses a SQLite demo database.

## Screenshots

| Login | Student inbox |
|---|---|
| ![Login](docs/screenshots/01-login.png) | ![Student inbox](docs/screenshots/02-student-inbox.png) |

| Notice detail | Publish with live preview |
|---|---|
| ![Notice detail](docs/screenshots/03-notice-detail.png) | ![Publish](docs/screenshots/04-compose.png) |

![Publisher sent notices and read counts](docs/screenshots/05-sent.png)

## Features

- **Two entry points:** publisher entrance for teachers/class committee members, receiver entrance for students.
- **Role-based access:** teachers, class committee members, and students see different capabilities.
- **Unified student inbox:** all relevant notices in one place, ordered by deadline.
- **Six required fields:** publisher, audience, deadline, required action, material location, and contact person.
- **Unique Notice ID:** each notice has a stable identifier. Same ID means the same notice.
- **Publisher dashboard:** “My published notices”, with recipient count and read count.
- **Read tracking:** a recipient is marked as read when the notice detail is opened.
- **Search and filtering:** search by ID/content, filter pending/expired/all, and sort by deadline or publication time.
- **Copyable outputs:** announcement text, `.ics` calendar text, and Notice ID.
- **Responsive UI:** desktop and mobile layouts.
- **No frontend framework:** plain HTML, CSS, and JavaScript.

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | HTML + CSS + vanilla JavaScript |
| Backend | Node.js 22.5+ native HTTP server |
| Database | SQLite via Node built-in `node:sqlite` |
| Authentication | scrypt password hashing + HMAC-signed session cookie |
| Dependencies | None required at runtime |
| Single-file version | `notice-id.html` with inline html2canvas |

## Quick start

Requirements: **Node.js 22.5 or newer**.

```bash
cd platform
node server.js
```

Open:

```text
http://localhost:8787
```

No `npm install` is required. The server creates its SQLite database automatically under `platform/data/`.

## Demo accounts

All demo accounts use the password `demo1234`.

| Role | Username | Name | Permissions |
|---|---|---|---|
| Teacher | `teacher` | Information course teacher | Publish, view sent notices and read counts |
| Psychological TA | `teacher2` | Psychological teaching assistant | Publish, view sent notices and read counts |
| Youth League secretary | `publisher` | Class committee member | Publish to all/students, view sent notices |
| Student | `student` | Student A | View relevant notices |
| Student | `student2` | Student B | View relevant notices |

The login page also supports one-click demo login.

## Project structure

```text
.
├── notice-id.html                 # Legacy single-file local tool
├── platform/
│   ├── server.js                  # HTTP server, auth, API, SQLite access
│   ├── package.json
│   ├── public/
│   │   ├── index.html             # Login + app views
│   │   ├── styles.css             # Responsive UI
│   │   └── app.js                 # Frontend state and API calls
│   └── README.md                  # Server-specific setup notes
├── docs/screenshots/
├── LICENSE
├── THIRD_PARTY_NOTICES.md
└── .gitignore
```

## How it works

```text
Browser
  │
  │  HTML / CSS / JS
  ▼
Node HTTP API ───────────────► SQLite
  │                              │
  │  session cookie              │ users
  │  role + audience rules       │ notices
  │  Notice ID generation        │ reads
  ▼                              ▼
JSON responses ─────────────► Browser UI
```

### Data model

**users**
- `id`, `username`, `password_salt`, `password_hash`
- `name`, `role`, `org`, `title`

**notices**
- `id` (Notice ID)
- `author_id`, `author_name`, `author_org`
- `audience_label`, `target`
- `deadline`, `task`, `material`, `contact`
- `created_at`

**reads**
- `notice_id`, `user_id`, `read_at`
- Unique per user and notice

### Notice ID

The server generates IDs in the form:

```text
NID-YYYYMMDD-XXXXXX
```

The random segment uses a reduced alphabet that avoids easily confused characters. IDs are checked against existing notices before being issued.

The project rule is:

> A notice without a Notice ID is not considered published.

That rule is visible in the login interface. It is a management standard, not a hard security boundary.

## Management rationale

The product structure maps to four principles from scientific management:

| Principle | Product implementation |
|---|---|
| Standardization | Six required fields before publishing |
| Planning before execution | Complete all notice elements before pressing publish |
| Eliminate wasted motion | Short, action-focused notice card instead of long chat messages |
| Exception principle | A standard “no card, no notice” rule with room for genuine exceptions |

The design does not try to eliminate all group chats. It adds a light coordination layer on top of existing communication habits.

## Security and limitations

This repository is a **course demo**:

- Demo passwords are intentionally public.
- There is no public registration, password reset, or account administration UI.
- The audience model supports `all`, `students`, and `teachers`; it does not implement multiple faculties or cohorts.
- There is no email/SMS/WeChat push integration.
- “Read” means the detail page was opened, not that the task was completed.
- SQLite is local to the running server. It is not a production database.
- The deployed classroom version used a separate hosted demo data store. Its write credentials are intentionally **not included** in this repository.

Before any real deployment:

1. Replace demo accounts and credentials.
2. Move secrets into environment variables.
3. Use HTTPS and a production database.
4. Add rate limits, CSRF protection, and proper account lifecycle management.
5. Define a privacy and data-retention policy.

## Legacy single-file version

`notice-id.html` is the earlier standalone version. It runs entirely in the browser and stores its history in `localStorage`.

- No server required.
- It includes the html2canvas library inline for screenshot export.
- It is useful as a quick local demo, but its data is limited to one browser.

## License

Project code is released under the MIT License. See [LICENSE](LICENSE).

The legacy single-file version includes [html2canvas](https://html2canvas.hertzen.com/) under the MIT License. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
