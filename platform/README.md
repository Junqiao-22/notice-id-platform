# Platform · Setup and API Notes

This folder is the full-stack version of Notice ID.

## Run

```bash
cd platform
node server.js
# open http://localhost:8787
```

Node.js **22.5+** is required because the server uses the built-in `node:sqlite` module. No third-party npm packages are needed.

The server listens on `0.0.0.0:8787` by default. Override with environment variables:

```bash
PORT=8080 HOST=127.0.0.1 node server.js
```

## Demo accounts

Password for all accounts: `demo1234`.

| Username | Role | Display name |
|---|---|---|
| `teacher` | teacher | 信息课老师 |
| `teacher2` | teacher | 心理助教 |
| `publisher` | student_leader | 团支书 |
| `student` | student | 林同学 |
| `student2` | student | 陈同学 |

## Data

SQLite data is created at `data/platform.db` on first run. It is excluded from Git.

To reset all demo accounts and notices:

1. Stop the server.
2. Delete `data/platform.db` and its `-shm` / `-wal` files.
3. Start the server again.

This is a demo database. Do not use it for real student records.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/login` | Authenticate and create a session |
| `POST` | `/api/logout` | Clear the session |
| `GET` | `/api/me` | Current user and summary |
| `GET` | `/api/demo-accounts` | Public demo account list |
| `GET` | `/api/summary` | Inbox and sent counts |
| `GET` | `/api/notices` | Inbox or sent notices |
| `POST` | `/api/notices` | Publish a notice |
| `GET` | `/api/notices/:id` | Notice detail; records read for recipients |

Supported list parameters:

- `box=inbox|sent`
- `status=open|expired|all`
- `sort=deadline|published`
- `q=<search>`

## Access control

- Teachers can publish to all users, students, or teachers.
- Class committee members can publish to all users or students.
- Students can only read notices addressed to all users or students, and cannot publish.
- A notice author cannot be counted as a recipient of their own notice.
- A detail request from an unauthorised user returns 404 rather than revealing the notice.

## Demo limitations

- Public registration is not implemented.
- Audience targeting is role-based only.
- There is no production-grade deployment, email/push delivery, or password recovery.
- Sessions are signed cookies; the demo secret is generated locally on first run.

## Files

- `server.js` — Node HTTP server, auth, API, SQLite schema and seed data
- `public/index.html` — page structure and templates
- `public/styles.css` — responsive visual design
- `public/app.js` — frontend views and API integration
