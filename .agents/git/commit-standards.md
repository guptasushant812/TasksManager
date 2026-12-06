# TasksManager Commit Message Standards

This guide defines the formatting, phrasing, tone, and quality standards for all Git commit messages in the **TasksManager** project. Every commit message serves as permanent documentation for your team, collaborators, and future self.

---

## 1. The Anatomy of a Commit Message

A well-crafted commit message consists of three distinct parts separated by blank lines:

```text
type(scope): concise imperative subject line <= 50 chars

Detailed explanatory body written in everyday layman terms. Explain
what was changed and why this change was needed. Keep each line
wrapped cleanly at 72 characters or fewer.

Fixes #123 (optional issue footer)
```

### The 50/72 Rule (Simple Everyday Words)
1. **Check the Real Problem & Diff First**:
   - Always inspect `git status` and `git diff` for only the files in the current task before writing a message. Never write about unrelated work in the folder.
   - Match the real problem or request the user shared. Never guess or invent a fake problem.
   - If you are unsure about what problem was solved or which files belong together, **ask the user first**.
2. **Title ($\le 50$ Characters)**:
   - Must be 50 characters or fewer (72 max only if needed for clarity).
   - Start with Conventional Commit type and optional area (e.g., `feat(tasks):`, `fix(auth):`).
   - Start the summary with a lowercase action word (`add`, `fix`, `show`, `stop`, `update`, `remove`).
   - **Never end with a period (`.`)**.
3. **Blank Line**:
   - Always place one empty line between the title and the body. Without this blank line, Git tools like `rebase`, `log --oneline`, and GitHub UI cannot separate the title from the body.
4. **Body (Wrapped at $\le 72$ Characters per line)**:
   - Write **1 or 2 proper, complete sentences** (up to 3 only for very big changes) in **simple everyday words**.
   - Never use bullet lists, filler sentences, or repeat the title.
   - *For bug fixes*: Sentence 1 = what was going wrong; Sentence 2 = what works properly now.
   - *For new features or updates*: Sentence 1 = what was missing or needed; Sentence 2 = what changed or works now.
5. **Footer (Optional)**:
   - Issue references (e.g., `Fixes #42`, `Closes #18`).
   - Breaking changes marked with `BREAKING CHANGE: description`.

### The Logical Commit Separation & Decision-Making Rule
Act as a Senior Git & GitHub Specialist. Decide commit boundaries based on the **logical task and purpose**, not blindly by file counts or folder boundaries:

1. **One Logical Task = One Commit**:
   - If multiple files across modules contribute to the **same objective** (e.g., updating a theme token and adjusting header + button styles for it), keep them together in one commit.
   - If changes solve **independent problems** (e.g., fixing header spacing vs. resolving a follow-up reminder bug), separate them into distinct commits.
   - If unrelated changes exist in the same file, use Git partial staging to separate them cleanly.
   - Avoid creating fragmented micro-commits for single-task changes, and never bundle unrelated work just to minimize commits.

2. **Analyze Before Staging**:
   - Run `git status` and inspect modified/untracked files.
   - Review changes with `git diff`.
   - Group changes according to their logical purpose and identify dependencies.

3. **Present a Commit Plan for Review**:
   - State the **Task / Objective** and **Files involved**.
   - Explain the **Reason for grouping**.
   - Present the exact **Proposed commit subject** (50 chars max) and **body** (wrapped at 72 chars, natural layman English) for user confirmation before staging or committing.

---

## 2. Conventional Commit Types for TasksManager

| Type | Purpose | TasksManager Example |
| :--- | :--- | :--- |
| **`feat`** | A new user-facing feature or capability | `feat(tasks): add week drilldown to timeline` |
| **`fix`** | A bug fix or correction | `fix(status): stop password prompt on 404 page` |
| **`refactor`**| Code change that neither fixes a bug nor adds a feature | `refactor(auth): remove help link from lock screen` |
| **`style`** | Visual UI styling, padding, colors, fonts (no logic change) | `style(header): update New Task button design` |
| **`perf`** | Performance improvement (speed, loading, payload size) | `perf(auth): speed up password verification check` |
| **`docs`** | Documentation updates, FAQ guides, README edits | `docs(help): update FAQ answers for task export` |
| **`chore`** | Maintenance, package updates, gitignore rules | `chore(git): ignore temporary scratch review files` |

---

## 3. The Layman Translation Guide

Never use difficult design jargon, high English, or raw implementation mechanics when simple everyday words explain the change better.

| Avoid (High English / Jargon) | Use Instead (Everyday Layman Terms) | Why |
| :--- | :--- | :--- |
| *dismissal / dismissed* | *closing accidentally / closed by mistake* | Plain, clear words describing the problem. |
| *distorted / warping* | *stretched / broke the layout / misaligned* | Simple everyday words describing visual misalignment. |
| *harmonize geometry, sheen, aesthetic* | *update button colors, borders, and hover look* | Everyday users and teammates understand visual elements, not design buzzwords. |
| *prune private routes from sitemap* | *remove private pages from public search listings* | Plain words clearly explain what happened to search listings. |
| *schema markup / structured JSON-LD* | *search preview details / search engine info* | Focuses on the user outcome (search results) rather than technical tags. |
| *ephemeral filesystems / buffers* | *temporary server storage / database storage* | Explains where files are saved in simple terms. |
| *production domain* | *live website address* | Plain language. |
| *token-optimized single-task regeneration* | *faster single task updates with AI helper* | Focuses on the user benefit (speed) rather than token economics. |
| *persistent draft recovery* | *save unfinished task drafts automatically* | Describes the behavior clearly. |
| *deduplication & distinct field contracts* | *remove duplicate tasks and clean up form fields* | Clear and direct. |
| *debounced search* | *search that waits briefly as you type* | Explains the action in human terms. |
| *hydration mismatch / warning* | *display sync warning on page load* | Plain description of the visual issue. |
| *soft-delete protection* | *keep deleted tasks safely archived* | Plain explanation of safety. |
| *origin / cross-site* | *other websites / approved sites* | Plain words anyone can understand. |
| *spoof / forge* | *fake / pretend* | Direct everyday words. |
| *detect / trigger* | *see / cause / open* | Simple action verbs. |
| *mask / obfuscate* | *hide with dots* | Describes what the user sees on screen. |
| *authentication / credentials* | *login / password* | Everyday words for signing in. |
| *session token* | *login session* | Simple explanation without token jargon. |

---

## 4. Zero Tolerance: Banned AI Artifacts & Promotional Hype

Commit messages must **never** contain:
- **Prompt filenames**: `MediaQueryPrompt.md`, `Prompt_v2.md`, `RequirementDoc.md`.
- **Mock image references**: `matching Image 1`, `per screenshot 2`.
- **Corporate hype**: `MNC-grade`, `Top MNC Enterprise`, `Poka-Yoke Zero-Defect`, `Tactile Brand Header`.
- **Technical error codes in subjects**: `fix: resolve TypeScript TS2790 error by making...`.

---

## 5. Practical Good vs. Bad Examples

### Example 1: UI Styling
- ❌ **Bad (High English & Jargon)**:
  ```text
  fix(ui): harmonize new task button hierarchy, geometry, and hover sheen with dashboard aesthetic
  ```
- ✅ **Good (Clean Layman Terms)**:
  ```text
  style(header): update New Task button design

  Update the New Task button in the top header with better colors,
  rounded corners, and smooth hover effects so it matches the rest
  of the dashboard design.
  ```

### Example 2: SEO & Web Configuration
- ❌ **Bad (Overly Technical)**:
  ```text
  fix(seo): configure production domain, prune private routes from sitemap, and add schema markup
  ```
- ✅ **Good (Clean Layman Terms)**:
  ```text
  fix(seo): update website address and search info

  Set the correct live website address for search engines. Remove
  private task pages from public search listings so user data stays
  private, and add helpful details so the site looks good in search
  results.
  ```

### Example 3: File Attachments & Downloads
- ❌ **Bad (Raw Technical Errors)**:
  ```text
  Fix: resolve TypeScript TS2790 error by making Buffer data optional and using destructuring
  ```
- ✅ **Good (Clean Layman Terms)**:
  ```text
  fix(attachments): fix file download type error

  Make attachment file data optional when preparing file downloads.
  This prevents build errors during deployment and ensures files
  download smoothly.
  ```

### Example 4: AI Task Drafting
- ❌ **Bad (Vague & Jargon)**:
  ```text
  feat(ai): enforce DRY principle, distinct field contracts, and deduplication
  ```
- ✅ **Good (Clean Layman Terms)**:
  ```text
  feat(ai): clean up task draft generation

  Clean up AI task generation so fields are not repeated and duplicate
  tasks are avoided. Keep each task input clear and organized.
  ```

### Example 5: Modal Protection & Safe Exit (DRY 2-Sentence Standard)
- ❌ **Bad (High English & Vague)**:
  ```text
  fix(tasks): mitigate backdrop dismissal anomalies and orchestrate stateful confirmation
  ```
- ✅ **Good (Clean Layman Terms & Strictly DRY)**:
  ```text
  fix(tasks): stop accidental modal close on click and escape

  Clicking outside or pressing Escape closed the modal and lost unsaved work.
  Now the dialog stays open, asks before discarding changes, and adds clear header navigation.
  ```

### Example 6: Form Validation & Field Limits (DRY 2-Sentence Standard)
- ❌ **Bad (Jargon & Redundant)**:
  ```text
  feat(tasks): enforce input constraints and rectify distorted grid topology
  ```
- ✅ **Good (Clean Layman Terms & Strictly DRY)**:
  ```text
  feat(tasks): add input validation, minimum text limits, and fix date layout

  Empty forms or single letters were accepted, and date errors broke the row layout.
  Now required fields show a star (*), inputs check minimum letters as you type, and date rows stay aligned.
  ```

---

## 6. How to Commit via Terminal

Use multiple `-m` arguments to separate the subject and paragraphs cleanly without opening an interactive editor:

#### Windows PowerShell
```powershell
git commit -m "fix(status): stop password prompt on 404 page" `
           -m "Opening /status briefly showed a password box before showing the 404 page. This happened because the website was treating /status as a missing page and loading the password gate by default." `
           -m "Add a direct status page that shows the 404 screen right away, and make error pages public. Now visitors only see the 404 page without any password popups."
```

#### Bash (Linux / macOS)
```bash
git commit -m "fix(status): stop password prompt on 404 page" \
           -m "Opening /status briefly showed a password box before showing the 404 page. This happened because the website was treating /status as a missing page and loading the password gate by default." \
           -m "Add a direct status page that shows the 404 screen right away, and make error pages public. Now visitors only see the 404 page without any password popups."
```
