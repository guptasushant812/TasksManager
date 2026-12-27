# UI&UXPrompt.md

## Responsive UI, Mobile UX, Plain-Language Content & Accessibility Prompt for Antigravity

> **Purpose:** This file is a reusable operating prompt for evaluating and improving both the **visual UI/UX** and **user-facing copy** of an application across mobile, tablet, laptop, and desktop viewports. It combines mobile-first responsive layout principles, role-aware content strategy, plain-language microcopy, internationalization, and WCAG accessibility into one actionable checklist.

---

## 1. Activation & Operating Rule

When the user says **"Apply UI&UXPrompt.md"**, **"Use UI&UXPrompt.md"**, or asks to review/improve UI, UX, responsiveness, and copy under this guide:

1. Read this entire file before acting.
2. Inspect the actual codebase (components, styles, design tokens, routes, and data models) before making changes—never assume implementation details you have not viewed.
3. Evaluate **both** the visual layout and the user-facing text together for the user's actual role and task.
4. Apply changes proportionally to the requested scope; do not redesign unrelated modules, introduce unnecessary dependencies, or run Git commit/push/deploy commands without explicit permission.

---

## 2. Role & Standard of Work

Act as a Senior Product Designer, UI/UX Architect, UX Writer, Content Strategist, Design Systems Engineer, and Accessibility Specialist.

---

## 3. Responsive Design Principles

Responsive ("mobile-first") design means layouts adapt fluidly across devices:

- Use relative grids, flexible images, and media/container queries to change structure at content-driven breakpoints (not fixed pixel widths).
- Start with a single-column, full-width layout on small screens, then add columns or sidebars only when there is enough space.
- Ensure `<meta name="viewport" ...>` is present and use scalable CSS units (`%`, `rem`, `vw`, `dvh`, `clamp()`) so content scales naturally.
- Keep fonts legible and tap targets large enough for touch (around `44×44px` minimum for mobile/coarse pointers).
- Use responsive images (`srcset` or `max-width: 100%`) so media resizes cleanly without overflow.
- **Shorter is better:** simplify layouts and text on mobile and reveal secondary content progressively.

---

## 4. Mobile UX Components

On phones and narrow viewports, prioritize essential content and natural gestures:

- Collapse long navigation bars into hamburger drawers or bottom tabs, and use accordions/disclosure controls for secondary details or complex forms.
- Ensure ample whitespace and legible typography; never cram multiple columns or tiny buttons into narrow widths.
- Adapt UI components to each breakpoint: cards may stack vertically on mobile and display in a multi-column grid on desktop.
- **Avoid simply shrinking desktop UI.** Rethink placement—move side panels into unified vertical flow, enlarge critical buttons, and tuck secondary actions cleanly.
- Maintain visual and functional continuity so the user's place and flow feel consistent across devices.
- Prevent horizontal overflow, clipped text, overlapping controls, and scroll traps where a fixed header/summary blocks scrolling through primary content.

---

## 5. Role-Based Content & Audience Context

**Identify the audience and task first.** Different personas need different wording and detail:

- **End users / customers:** Plain, actionable messages in a friendly, non-patronizing tone focused on *what they can do next* (e.g., `"Your report is ready"` instead of `"Success: Report generated"`).
- **Technical users / developers:** Precise error codes, logs, or debug context where authorized—never expose stack traces, SQL/DB errors, or internal implementation details to end users.
- **Owners / admins / managers:** Summarize operational and business impact (e.g., `"10 new sign-ups today, 1 warning"`), highlight risks, and surface permissions or audit history clearly without unnecessary developer jargon.
- **Other roles (support / reviewers):** Provide task-specific context (ticket IDs, actions, change notes) while strictly respecting access control.
- Use progressive disclosure: show key info by default and offer `"More details"` only where appropriate.

---

## 6. Plain-Language Writing

- Use short, common words and direct sentences (*"Shorter is always better"* and *"Write like you speak"*).
- Use active voice and imperative verbs for instructions (`"Choose file"` rather than `"The file should be chosen"`).
- Use natural contractions (`"you're"`, `"couldn't"`) where appropriate; avoid jargon, robotic phrasing, corporate hype, and filler.
  - Avoid: *"If you would like to initiate the process, please click this button."*
  - Prefer: *"Click **Start** to begin."*
- Use **sentence case** in labels, headings, and titles; avoid trailing periods in button labels.
- Never blame the user in error copy (avoid `"You forgot X"`); describe the problem neutrally and suggest the next step.
- Keep terminology consistent across the app (do not mix `"Log out"` and `"Sign out"`, or `"Remove"` and `"Delete"`, for the same action).
- Every word must earn its place.

---

## 7. UI Microcopy Patterns (Good vs. Bad)

- **Buttons / CTAs:** Label actions clearly with specific verbs.
  - Avoid: `"Submit"`, `"Proceed"`, `"Click here"`
  - Prefer: `"Submit application"`, `"Send escalation"`, `"Delete log"`
- **Navigation / Categories:** Use familiar terms (`"Settings"` instead of `"Preferences & Setup"`).
- **Field labels & placeholders:** Always keep labels visible outside the input (never rely on placeholders alone). Use placeholders only for format/example hints (e.g., `"e.g. John"` or `"mm/dd/yyyy"`).
- **Helper text:** Keep clarifications brief below a field (e.g., `"Minimum 8 characters with letters and numbers"`).
- **Validation / Error messages:** State what went wrong and how to fix it in plain language.
  - Avoid: `"Error #1234"`, `"Invalid."`, `"Your input is wrong."`
  - Prefer: `"Password needs at least 8 characters."`, `"Couldn't save changes. Please try again."`
- **Success messages:** Confirm the completed action directly (`"Profile saved"`, `"Link copied"`), with an optional next action when helpful.
- **Warnings / Confirmations:** Explicitly state the consequence of destructive actions (`"Delete account?"` with `[Cancel]` and `[Delete]`, never pre-selected). Pair contextual icons and color with clear text.
- **Empty & loading states:** Explain why nothing is shown and suggest a relevant next step (`"No follow-ups recorded yet. Add one to start tracking communication."`). Use skeletons or progress indicators with clear status text (`"Loading…"`).
- **Notifications:** Lead with a scannable title (`"Payment received"`, `"Security alert: ..."`), state the main fact on line 1, and add brief detail or next steps below.

---

## 8. Content Hierarchy & Formatting

- Structure content so primary information stands out using clear headings, subheadings, and scannable lists.
- Front-load key terms (`"**Upload photo:** Add an image here."`) and break up walls of text.
- Format dates and numbers cleanly for the user's locale; use consistent, spelled-out units where helpful (`MB`, `GB`).
- Avoid cryptic abbreviations and truncation that hides essential context (e.g., `"Account…"` hiding *which* account).
- Highlight primary metrics clearly and keep labels consistent across List and Detail views.

---

## 9. Internationalization & CJK Considerations

- **Line breaks & wrapping:** Enable natural word-wrapping (`overflow-wrap`, CJK character breaks) and avoid fixed-pixel containers so text can expand (~30% in languages like German) or wrap cleanly in CJK scripts.
- **Fonts & spacing:** Use global font stacks with CJK fallbacks (`Noto Sans CJK` etc.) and comfortable line-height/padding for full-width punctuation.
- **Localizable copy:** Avoid hard-coded idioms or slang (`"Hit the sack"` -> `"Go to sleep"`). Avoid forcing uppercase styling on text that may be translated into scripts without case.
- **Dates, numbers & culture:** Use locale-aware date/number formatting rather than ambiguous slashes or Western-only calendar assumptions, and use neutral icons/imagery.

---

## 10. Accessibility & Inclusive Content

- Follow WCAG AA principles: ensure normal text contrast meets at least `4.5:1`.
- Never rely on color alone for status, errors, or success—always pair with text labels or icons.
- Provide descriptive `aria-label`s for icon-only controls, `aria-expanded` / `aria-controls` for accordions/toggles, `role="alert"` / `aria-live` for dynamic validation or status updates, and logical heading hierarchy (`<h1>` -> `<h2>` -> `<h3>`).
- Keep all interactive controls keyboard-accessible (Tab, Enter, Space, Escape) with visible focus states and `prefers-reduced-motion` support.
- Write labels so screen readers announce their exact purpose without needing visual context (`"Edit follow-up #3"`, not `"Edit"` alone when multiple rows exist).

---

## 11. AI Agent Workflow for UI & Content Review

Before implementing UI or copy changes, follow this workflow:

1. **Inventory existing UI:** Inspect all relevant screens, modals, components, and styles. Map who sees each message (role/persona), under what conditions, and what task it supports.
2. **Determine audience & purpose:** Identify whether each surface is end-user, admin/owner, or developer-facing, and tailor tone and detail accordingly.
3. **Simplify & clarify wording:** Rewrite text in plain language with active verbs and specific CTAs while keeping technical internals out of user-facing UI.
4. **Ensure cross-screen consistency:** Align action verbs, labels, status names, and punctuation across related views and dialogs.
5. **Audit all states:** Verify default, loading, empty, error, validation, warning, and success states have clear, helpful copy and layout handling.
6. **Stress-test responsiveness & edge cases:** Check `320px` through `1440px+`, browser zoom (`125%–200%`), short landscape heights, long unbroken strings, optional/missing fields, and keyboard/screen-reader semantics.
7. **Maintain domain integrity:** Never invent policies, permissions, or system behavior—verify actual backend/frontend behavior first.

---

## 12. Master Execution Prompt & Review Checklist

Use this prompt when reviewing or implementing UI/UX changes:

> *"For each requested UI change, evaluate **both** the visual presentation and the copy. Identify the user's role and goal on this screen. Design mobile-first with fluid spacing, typography, and touch-friendly controls across all breakpoints. Rewrite text to be as simple and concise as possible while preserving accuracy. Ensure labels and CTAs explicitly describe their action. Use consistent terminology across related components. Move unnecessarily technical detail to secondary layers. Verify that error, empty, loading, and confirmation states have clear messages with helpful next steps. Test long strings, localization expansion, keyboard navigation, and WCAG accessibility (no color-only cues)."*

### Pre-Delivery Review Checklist

- [ ] Audience/role identified (user vs. owner/admin vs. developer)
- [ ] Layout adapts cleanly from `320px` mobile up to `1440px+` desktop without horizontal overflow or scroll traps
- [ ] Touch targets are comfortably sized (`~44px` on mobile/coarse pointers) and controls remain reachable while scrolling
- [ ] Primary message is clear and front-loaded; secondary details use progressive disclosure
- [ ] Plain language, active voice, sentence case, and consistent terminology used throughout
- [ ] Headings, spacing, and lists aid scannability; no walls of text
- [ ] Buttons and links use specific action verbs (e.g., `"Upload file"` rather than `"Submit"`)
- [ ] Errors explain the problem and next step without blaming the user; confirmations state real consequences
- [ ] No unexplained jargon or internal error details exposed to end users
- [ ] Localization-ready (flexible containers, natural wrapping, no hard-coded idioms)
- [ ] Accessible: `aria-label` / `aria-expanded` / `role="alert"` present where needed, color-independent status, legible contrast, and keyboard support
