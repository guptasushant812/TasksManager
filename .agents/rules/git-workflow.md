# Git & GitHub AI Workflow Rules

Mandatory behavioral rules for AI assistants performing Git and GitHub operations in the TasksManager project. Follow these rules strictly to prevent data loss, secret leaks, and history corruption.

## 1. Safety Gates & Pre-Execution Checks

Before running any Git command that changes state:
1. **Always Inspect Status**: Run `git status` first to know exactly what is modified, untracked, or staged.
2. **Explicit User Consent for Commits**: Never commit automatically unless the user explicitly asks to commit (e.g., "commit this", "commit and push").
3. **Explicit User Consent for Pushing**: Never run `git push` unless the user explicitly requests it. A request to "commit" is NOT a permission to "push".
4. **Zero Destructive Actions**: Never run `git reset --hard`, `git clean -f`, or `git checkout -- .` without explaining the exact consequence to the user and receiving explicit confirmation.
5. **Never Force-Push to Protected Branches**: Do not run `git push --force` or `--force-with-lease` on `main` unless the user explicitly requested a history rewrite operation.

## 2. Staging Rules (Clean & Atomic)

- **Targeted Staging**: Stage only the specific files modified for the current task (e.g., `git add client/components/...`).
- **No Blind `git add .`**: Never use `git add .` or `git add -A` when untracked scratch files, experimental files, or unrelated modifications exist.
- **Inspect Staged Diffs**: Run `git diff --staged` before committing to ensure no unintended files or whitespace changes are included.
- **Atomic Commits (Keep Minor Changes Separate)**: Never merge distinct minor fixes or separate user-requested changes into one single commit. Commit each specific fix or improvement separately so it is easy to trace what problem was faced, what was fixed, and which files changed.

## 3. Secret & Hygiene Protection

- **Zero Secret Tolerance**: Never stage or commit environment files (`.env`, `.env.local`, `.env.*`), private keys, API secrets, database connection URIs, or auth tokens.
- **Ignore Temporary & Scratch Files**: Never commit files in `scratch/`, review JSON files, OS metadata (`.DS_Store`, `Thumbs.db`), or editor caches (`.vscode/`, `.idea/`).
- **Build Output Guard**: Never commit `node_modules/`, Next.js build output (`client/.next/`), or TypeScript compilation output (`server/dist/`).

## 4. Commit Message Quality Gate

Every commit message must follow the **Simple Everyday 50/72 Rule**:
1. **Check the Real Task & Diff First**:
   - Inspect `git status` and `git diff` for only the files in the current task; ignore unrelated work in the folder.
   - Match the real problem or request from the user's message or screenshot. Never invent a fake problem or guess details.
   - **Ask When Unsure**: If something about the fix or file grouping is unclear, stop and ask the user before writing the message.
2. **Title (Subject Line)**:
   - Maximum 50 characters (72 max only if needed for clarity).
   - Start with Conventional Commit type (`feat:`, `fix:`, `refactor:`, `style:`, `chore:`, `docs:`, `perf:`).
   - Start the description with a lowercase action word (`add`, `fix`, `show`, `stop`, `update`, `remove`).
   - **No trailing period**.
3. **Blank Line**: Exactly one empty line between the title and the body.
4. **Body**:
   - Wrapped cleanly at 72 characters or fewer per line.
   - Write **1 or 2 short, clear sentences** in simple everyday words (or concise bullet points when helpful to list detailed changes), without repeating the title.
   - Base the message on the user's input prompt and the actual code changes: state the problem or request the user shared, then explain what was implemented to solve it.
   - *For bug fixes*: explain what was going wrong, then what works properly now.
   - *For new features or updates*: explain what was missing or needed, then what changed or works now.
5. **Simple Everyday Words & Clean Language**:
   - Write clean, properly punctuated sentences in simple everyday words that anyone can understand.
   - Zero tolerance for AI prompt references (`MediaQueryPrompt.md`, requirement file names, screenshot names) or corporate buzzwords (`MNC`, `Poka-Yoke`, `Enterprise grade`, `Zero-defect`).
   - Never use hard technical words when simple words work better:
     - *origin / cross-site* → *other websites / approved sites*
     - *spoof / forge* → *fake / pretend*
     - *detect / trigger* → *see / cause / open*
     - *mask / obfuscate* → *hide with dots*
     - *restrict / mitigate / harmonize* → *block / stop / match*
     - *render / display* → *show*
     - *authentication / credentials* → *login / password*
     - *session token* → *login session*

## 5. Post-Operation Verification

After performing any Git operation:
1. Verify repository state using `git status` to ensure working directory is clean.
2. Verify recent history using `git log -1 --format=fuller` to confirm subject, body, author, and timestamp.
3. Report the result clearly to the user with the commit hash and the exact message used.
