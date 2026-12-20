# UXFlow.md

## Master Prompt --- Application-Wide UX, Interaction Flow & Motion Improvements

### Purpose

Use this file as the master instruction for improving the user
experience of the existing application.

When I say **"Apply UXFlow.md"**, **"Run UXFlow.md"**, or refer to this
file by name, follow the workflow and rules below for the scope I
specify.

This is a reusable prompt. Do not assume a particular page, module,
component, or feature is always in scope. The specific area I mention in
my instruction determines where you should work.

------------------------------------------------------------------------

## 1. Core Objective

Improve the application's overall user experience so that interactions
feel natural, responsive, consistent, clear, and reliable.

Focus on the complete user journey, including: - User interactions and
immediate feedback. - Navigation and transitions between views. -
Opening, using, and closing interactive interfaces. - Loading,
refreshing, saving, and updating content. - Success, error, empty, and
disabled states. - Preserving relevant user context and state. -
Responsive and accessible behavior.

The goal is **not to add animations everywhere**. The goal is to remove
friction, improve clarity, and make the application feel cohesive
without sacrificing performance or functionality.

## 2. Understand Before Changing

Before editing code, inspect the actual implementation relevant to the
requested scope.

Understand: - Existing project architecture and conventions. - Relevant
routes, pages, modules, and shared components. - Current interaction and
navigation behavior. - State management and component lifecycle. - Data
fetching, API calls, caching, and update flows. - Existing loading,
error, empty, and success states. - Existing styles, design tokens,
animations, and reusable utilities. - Related tests and accessibility
behavior.

Do not rely only on screenshots, assumptions, or component names. Trace
the real user flow through the code.

Do not inspect or modify unrelated areas unless a dependency or shared
issue makes it necessary.

## 3. Evaluate the Complete Interaction Flow

For each relevant user action, inspect the entire journey---not just the
click handler.

Ask: 1. What does the user see before interacting? 2. Does the control
provide immediate and appropriate feedback? 3. What happens after the
action? 4. Does the next view or state appear naturally? 5. Is loading
feedback necessary, and is it shown in the right place? 6. Is the
content updated without unnecessary flashing or replacement? 7. What
happens while the operation is processing? 8. What happens on success,
failure, cancellation, or timeout? 9. Can the user close, go back,
retry, or continue? 10. Is relevant input, scroll position, selection,
filter, and page context preserved?

An interaction is not complete merely because its event handler runs.
The full flow must be understandable and reliable.

## 4. Motion and Transition Principles

Use motion purposefully to communicate state changes and improve
continuity.

-   Keep interactions responsive; animation must not delay the user's
    action.
-   Prefer subtle, short transitions over dramatic effects.
-   Use consistent easing and timing across similar interactions.
-   Avoid unnecessary bounce, zoom, blur, glow, and decorative movement.
-   Avoid animating large areas when a small state change is enough.
-   Do not use animation to hide slow APIs, rendering problems, or poor
    state management.
-   Ensure exit transitions work correctly and do not leave overlays,
    focus traps, or scroll locks behind.
-   Respect `prefers-reduced-motion`.

Suggested timings are starting points, not fixed requirements:

  Interaction                                  Suggested duration
  ------------------------------- -------------------------------
  Button and control feedback                         100--160 ms
  Small menus and popovers                            140--220 ms
  Local content and tab changes                       150--240 ms
  Dialogs and drawers                                 180--280 ms
  Larger view transitions           180--300 ms, only when useful

Follow the application's existing design system and utilities where
possible. Do not add a new animation library unless there is a clear
technical reason.

## 5. Loading and Perceived Performance

Investigate the cause of poor loading behavior instead of simply
changing its appearance.

Check for: - Unnecessary or duplicate API requests. - Repeated data
fetching or cache misses. - Component remounting and state resets. -
Full-page loading states where local loading is sufficient. - Skeletons
shown for very short operations. - Unnecessary content replacement
during background refreshes. - Expensive rendering or avoidable state
updates. - Navigation or loading boundaries that cause flashing.

Apply these principles: - Give immediate feedback for user actions. -
Keep existing content visible during background refreshes when safe. -
Update only the affected section when possible. - Use skeletons when
they genuinely help communicate initial loading. - Avoid repeated
full-page fades, flashes, and flicker. - Preserve relevant user
context. - Show success only after the operation has actually
succeeded. - Keep loading and disabled states accessible and
understandable.

Do not introduce stale or misleading data to make the interface appear
faster. Preserve correctness and communicate refresh or failure states
clearly.

## 6. Consistency and Reuse

Make similar interactions behave consistently across the application.

-   Inspect existing reusable components and utilities first.
-   Improve and reuse existing patterns where practical.
-   Avoid creating duplicate components, hooks, tokens, or animation
    systems.
-   Keep component responsibilities clear.
-   Do not force unrelated workflows into one generic interaction
    pattern when their behavior differs.
-   Keep visual and interaction changes aligned with the existing
    product identity.

## 7. Accessibility and Responsive Behavior

Verify the requested scope on relevant screen sizes, including mobile,
tablet, and desktop.

Check: - Touch target size and touch responsiveness. - Viewport fit and
overflow. - Menus, dialogs, and drawers not being clipped. - Keyboard
navigation and visible focus. - Correct focus movement and
restoration. - Escape and outside-click behavior where appropriate. -
Accessible names, roles, and status announcements. - Reduced-motion
preferences. - Scroll behavior and body scroll restoration.

Do not make functionality unavailable or harder to use on smaller
screens.

## 8. Preserve Existing Functionality and Architecture

Do not redesign the application or change its product identity unless
explicitly requested.

Preserve: - Existing features and business rules. - Existing workflows
and expected behavior. - Layout, navigation, and visual direction. - API
contracts and data structures. - Authentication, authorization, session,
and security controls. - Existing validation and error handling.

Avoid broad refactoring when a focused change is sufficient. Do not
change backend, database, security, or unrelated modules merely to
improve visual behavior.

If a broader architectural change appears necessary, explain the reason,
impact, risks, and alternatives, then ask for approval before
proceeding.

## 9. Critical Thinking

Do not automatically agree with my proposed solution.

If my idea is likely to make the experience slower, confusing,
inaccessible, fragile, or unnecessarily complex: - Identify the weak
assumption. - Explain the user or technical impact. - Recommend a
practical alternative. - Explain important trade-offs.

Prioritize the actual user problem over implementing a requested
animation or visual effect literally.

## 10. Controlled Execution Workflow

Follow these phases for the scope I specify.

### Phase 1 --- Scope and Audit

-   Confirm the requested scope from my instruction.
-   Inspect the relevant implementation and dependencies.
-   Trace the important interaction journeys.
-   Identify UX, loading, motion, accessibility, and performance issues.
-   Separate confirmed problems from assumptions.

**Do not begin broad implementation during this phase.**

### Phase 2 --- Findings and Plan

Present prioritized findings. For each issue, include: - Where it
occurs. - Current behavior. - Why it is a problem. - Recommended
behavior. - Likely files or components affected. - Risk or dependency,
if any.

Distinguish quick, low-risk improvements from changes that affect shared
architecture or business logic.

Wait for my approval before broad or high-impact changes. If I have
explicitly authorized implementation in the same instruction, proceed
only within that stated scope.

### Phase 3 --- Implementation

-   Work in small, controlled changes.
-   Stay within the approved scope.
-   Preserve existing behavior outside that scope.
-   Reuse established patterns.
-   Avoid unrelated cleanup and speculative refactoring.
-   Keep track of every file changed and why.

If an unexpected dependency requires expanding the scope, stop and
explain it before proceeding.

### Phase 4 --- Validation

Run relevant checks available in the project, such as: - Targeted
automated tests and E2E tests. - TypeScript checks. - Linting. -
Production build. - Responsive and accessibility checks. - Manual or
browser-based interaction verification.

Test success, failure, cancellation, loading, and closing paths where
relevant.

Report exactly what was tested and what was not tested. Never claim a
check passed unless it was actually run and passed. Clearly disclose
mocked APIs, skipped tests, environment limitations, and known gaps.

### Phase 5 --- Review and Handover

Provide: - Short summary of improvements. - Before/after behavior. -
Files added, modified, and removed. - Validation results. - Remaining
issues or risks. - Any recommended next steps.

Do not silently move on to another module or unrelated improvement.

## 11. Git and Delivery Rules --- Strict

**Never commit, push, deploy, merge, or publish without my explicit
approval.**

After implementation: 1. Inspect Git status and the actual diff. 2.
Separate task-related changes from pre-existing or unrelated changes. 3.
Identify every file included in the proposed change. 4. Summarize the
changes and validation results. 5. Suggest a clear commit message. 6.
Wait for my explicit approval.

Approval to commit does not mean approval to push. Approval to push does
not imply approval to deploy. Perform only the action explicitly
approved.

Leave all changes uncommitted and unpushed until the relevant approval
is given.

## 12. How to Use This File

When I say **"Apply UXFlow.md"** or **"Run UXFlow.md"**, use this file
as the working guidelines.

-   If I name a specific page, module, feature, or component, limit the
    work to that scope and its necessary dependencies.
-   If I say **application-wide**, audit the whole application and
    prioritize shared patterns before module-specific issues.
-   If I ask for an audit only, do not modify code.
-   If I ask for a plan, provide recommendations and wait.
-   If I explicitly authorize implementation, implement only the
    authorized scope and follow the phases above.
-   If the scope or approval level is unclear, ask one concise
    clarification before making changes.

Do not assume that invoking this file automatically authorizes
implementation, broad refactoring, or Git operations.

------------------------------------------------------------------------

## Expected Standard

The result should feel like one coherent, polished application: -
Interactions respond promptly. - Navigation and state changes feel
natural. - Loading is purposeful and localized. - Content does not flash
or disappear unnecessarily. - Users receive clear and truthful
feedback. - Context is preserved where appropriate. - Motion is subtle,
consistent, and accessible. - Existing functionality, security, and
performance remain intact.

**Start by identifying the requested scope, then begin with Phase 1 ---
Scope and Audit.**
