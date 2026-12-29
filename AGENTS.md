# Codebase Guidelines & Quality Standards

## Commenting Standards (Strict)

Always write code comments as if you are an experienced software engineer communicating directly and concisely with another engineer. Never output AI-generated boilerplate, decorative separators, or obvious annotations.

### 1. Zero Tolerance for AI Artifacts & Promotional Hype
- **No decorative banners or section dividers**: Never use Unicode or dash lines (e.g., `// ── Section ──────────────────`, `/* ── Header ── */`).
- **No prompt or design-spec references**: Never mention prompt names, requirement docs, or mock images (e.g., `MediaQueryPrompt.md`, `matching Image 2`, `Image 1 specification`).
- **No corporate buzzwords or hype**: Never use phrases like `MNC-grade`, `Top MNC Enterprise Alert Modal`, `Poka-Yoke Zero-Defect Quality Gate`, `Tactile Brand Header`, etc.

### 2. Follow the DRY Principle — Remove Obvious Comments
- **No self-evident JSX / HTML labels**: Do not put comments directly above obvious tags (e.g., `{/* Checkbox */}`, `{/* Header */}`, `{/* Footer */}`, `{/* Title */}`, `{/* Description */}`).
- **No trivial line-by-line narrations**: Do not explain standard syntax (e.g., avoid `// set state to true` before `setState(true)`, `// increment count` before `count++`).
- **Default to clean, self-documenting code**: If variable and function names already make the intent obvious, omit the comment entirely.

### 3. What Comments to Include
Only write comments for non-obvious context, technical constraints, or domain logic:
- **Non-obvious business logic or mathematical quirks** (e.g., ISO week calculations, Sunday boundary handling).
- **Technical workarounds & race condition guards** (e.g., two-phase resequencing to prevent MongoDB unique index collision, Cloudinary streaming settle delays).
- **Environment & infrastructure constraints** (e.g., Render free-tier cold-start wake-up pings, Route mounting order dependencies).
- **Security & performance precautions** (e.g., regex escaping to avoid ReDoS, body scroll locking on mobile drawers).

### 4. Tone and Style
- **Simple, human phrasing**: Use plain words and short, natural sentences.
- **Concise**: 1 to 2 lines maximum per comment.
- **Professional**: Direct, factual, and practical.

### 5. Pre-Delivery Rule
Before presenting code to the user, inspect all modified and newly generated code to ensure every comment complies with these rules. Bulk comment cleanups should never be necessary.

## Behavioral Engineering Guidelines (Karpathy Principles)

Bias toward caution and precision over speed.

### 1. Think Before Coding
- **Don't assume or hide confusion**: Explicitly state assumptions. When uncertain or when instructions have multiple interpretations, stop and ask before coding.
- **Surface tradeoffs**: Propose simpler alternatives or push back when a simpler design exists.

### 2. Simplicity First
- **Minimal code**: Write only what solves the explicit request. No speculative features, speculative flexibility, or unnecessary abstractions for single-use logic.
- **Keep it compact**: Avoid defensive error handling for impossible situations. If logic takes 200 lines but can be done cleanly in 50, use the simpler implementation.

### 3. Surgical Changes
- **Touch only what you must**: Do not modify, reformat, or refactor adjacent code, styles, or comments that are outside the requested change.
- **Match existing patterns**: Follow existing local idioms and conventions.
- **Own your cleanup**: Remove unused imports, variables, or functions that your changes introduced or orphaned. Do not delete pre-existing dead code unless requested.

### 4. Goal-Driven Execution
- **Verifiable success criteria**: Turn requests into checkable outcomes (e.g., reproduction test -> fix -> verification).
- **Execution steps**: On multi-step changes, state a concise checkable plan and verify each milestone before concluding.

## Git & GitHub Engineering Guidelines

Always follow safe, professional, and disciplined version control practices. Detailed operational manuals and cheat sheets are located in [`.agents/git/`](.agents/git/README.md).

### 1. Safety Gates
- **Explicit Consent**: Never commit or push without explicit user instruction. A request to "commit" is strictly NEVER permission to "push".
- **Inspect Status First**: Always run `git status` before staging, committing, or pushing.
- **Never Run Destructive Commands**: Never execute `git reset --hard`, `git clean -f`, or `git checkout -- .` without explaining the consequences and receiving explicit confirmation.
- **No Force-Pushes on Protected Branches**: Never run `git push --force` or `--force-with-lease` on `main` unless the user explicitly requested a history rewrite.
- **Targeted Staging Only**: Avoid `git add .` or `git add -A` when untracked scratch or unrelated files are present. Stage only task-specific files and inspect with `git diff --staged`.

### 2. Commit Message Standards (Simple Everyday 50/72 Rule)
Every commit message must be written in simple, natural everyday English with proper sentences, based strictly on the real task and actual code changes:
- **Check Facts First (No Guessing)**:
  - Run `git status` and read `git diff` for only the files in this task before writing a message. Never include unrelated or excluded files.
  - Match the real problem or request the user shared. Never invent a bug or fake reason just to fill space.
  - **Ask When Unsure**: If the problem, goal, or file grouping is unclear, ask the user before writing the commit message.
- **Title (Subject Line)**: $\le 50$ characters ($72$ max if needed), conventional prefix (`feat:`, `fix:`, `style:`, `refactor:`, `chore:`, `perf:`, `docs:`), start with a lowercase action word (`add`, `fix`, `show`, `stop`, `update`, `remove`), no trailing period.
- **Blank Line**: Exactly one empty line separating the title and the body.
- **Body**: Wrapped at $\le 72$ characters per line. Write **1 or 2 proper, complete sentences** in simple everyday words (or concise bullet points when listing multiple small details), without repeating the title.
  - *Prompt-based context*: Use the user's input prompt and the actual diff to explain the problem the user shared and what was implemented to fix or improve it.
  - *For bug fixes*: Sentence 1 = what was going wrong; Sentence 2 = what works properly now.
  - *For new features or updates*: Sentence 1 = what was missing or needed; Sentence 2 = what changed or works now.
- **Simple Everyday Words Only**: Write clean, properly punctuated sentences that anyone can understand. Never use hard technical words, corporate buzzwords, raw code/error names, or prompt/screenshot names.
  - Avoid: `cross-site`, `origin`, `spoof`, `mitigate`, `harmonize`, `orchestrate`, `dismissal`, `distorted`, `detect`, `trigger`, `mask`, `render`, `authentication`.
  - Use: `other websites`, `approved sites`, `fake`, `fix / stop`, `match`, `set up`, `closing accidentally`, `broke the layout`, `see`, `cause / open`, `hide with dots`, `show`, `login / password`.
- **Reference Examples (Gold Standard)**:
  ```text
  fix(auth): stop browsers from saving the passcode

  Browsers treated the passcode box like a normal login and asked to save it.
  Now the passcode hides with dots, and the save password popup never shows.
  ```
  ```text
  fix(tasks): show InProgress first in status notes

  Status notes showed Pending before InProgress.
  Now they show InProgress first, then Pending, and then Completed.
  ```
- **Pre-Commit Verification**: Always show the exact proposed commit title, body, and targeted files to the user in chat for confirmation before committing or pushing.

### 3. Logical Commit Separation & Decision-Making Rule
- **Keep Minor Changes Separate**: Never merge distinct minor fixes or separate user requests into one single commit. Each specific problem or small change should get its own commit so it stays easy to remember what issue was faced, what was fixed, and which files changed.
  - Only group multiple files into one commit when they strictly implement the *same* single fix or feature.
  - If unrelated or separate minor changes exist in the same file, use partial staging to separate them cleanly.
- **Analyze Before Staging**: Inspect `git status` and `git diff`, group changes by each specific problem/prompt, and explain the reasoning behind the proposed commit groups.
- **Present a Commit Plan**: Before staging or committing, present the task objective, files involved, grouping rationale, and the exact 50/72 layman subject and body for review.
- **Goal**: Maintain a clear, traceable Git history where every commit maps directly to one specific problem or improvement.

### 4. Secret & Repository Hygiene
- **Never Commit Secrets**: Strictly protect `.env`, `.env.local`, API keys, MongoDB URIs, and auth tokens.
- **Ignore Scratch Files**: Never commit files in `scratch/`, review JSON files, build outputs (`client/.next/`, `server/dist/`), or test artifacts.

### 5. Supporting Documentation Manuals
- [Overview & Quick Reference](.agents/git/README.md)
- [Commit Message Standards](.agents/git/commit-standards.md)
- [Branching & Workflow Guide](.agents/git/branching-and-workflows.md)
- [Repository Hygiene & Security](.agents/git/repository-hygiene-and-security.md)
- [GitHub Collaboration & Pull Requests](.agents/git/github-collaboration-and-prs.md)
- [Disaster Recovery & Troubleshooting](.agents/git/disaster-recovery.md)


