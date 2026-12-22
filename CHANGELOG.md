# Changelog

## 0.5.2 - 2026-12-22

- Add a self-contained web contribution guide, a bug report form and a pull request template with browser and accessibility checks.
- Add a web security policy and a private vulnerability report form with guidance on protecting browser and session data.
- Test registration, terms acceptance, horse records, care, reminders, session security and the Caddy proxy with Playwright.
- Share the API proxy and security headers between Vite development and preview, and test session and CSRF forwarding over HTTP.
- Run pnpm audits at every severity and Docker context checks on pushes, pull requests and weekly builds, configure Dependabot, and provide branch protection rules for import.
- Make the web README self-contained with screenshots, setup instructions, API troubleshooting and local guides to the application and tests.
- Explain when registration is unavailable and let visitors recheck availability without resending a link or blocking sign-in.
- Document how to serve the Railway demo on multiple domains while keeping API requests on the current origin.
- Scan frontend commit history and merges with Gitleaks on pushes and pull requests, failing CI on potential secrets or incomplete scans without logging sensitive details.
- Exclude sensitive files from Git and Docker builds and make Vite reject unexpected files or links in the public directory.
- Replace the personal email address in frontend commits and annotated tags with a GitHub noreply address while preserving file contents, messages, and dates.
- Reuse calendar previews for days with one or two reminders and streamline date formatting and horse lookups.
- Load horse photos immediately on detail pages and in forms while keeping list images lazy-loaded.
- Refresh horse revisions after adding care events or reminders, preserve drafts if the horse disappears, and verify general reminder coverage against the current horse list.
- Keep the displayed revision during deletion and require a fresh confirmation after conflicts on horses, care events, and reminders.
- Update React Router, TanStack Query, TypeScript, Vite, and frontend testing and linting tools, and refresh the pnpm lockfile.
- Preserve care and reminder drafts on edit conflicts and reload the latest revision on request.
- Preserve horse drafts on edit conflicts and let users reload the latest revision explicitly.
- Give ZIP downloads a dedicated timeout and explain export size, preparation time, and capacity limits in the browser.
- Expand French comments and public JSDoc across frontend modules, tests, styles, assets, and configuration without changing application logic.

## 0.5.1 - 2026-10-28

- Limit slow uploads at the proxy and explain request capacity, upload timeout, and busy-account errors without expiring sessions.
- Explain busy password processing without expiring sessions or clearing form drafts.
- Enforce the 8 MiB proxy body limit and explain oversized requests and busy photo processing.
- Stabilize reminder calendar tests across filter resets and immediate or delayed reloads.

## 0.5.0 - 2026-10-26

- Explain shared demo limits and preserve form drafts when storage or write quotas are reached.
- Add account data exports, confirmed deletion requests, and administrative cancellation of scheduled deletion.
- Prepare a Railway demo served through Caddy with visible notices and restricted personal account actions.
- Open horse, care, and terms creation in accessible dialogs with preserved drafts and focus restoration.

## 0.4.0 - 2026-10-26

- Add private horse photos with previews, replacement and removal, image-left cards, and sex-specific default portraits with a subtle pink mare background.
- Paginate horse lists with preserved filters and navigation and keep complete lightweight horse choices across care, reminders, and expenses.
- Open paginated care histories from annual and monthly expenses while preserving filters, periods, and detail navigation.
- Paginate reminder lists and daily agendas, load bounded monthly calendars, and preserve complete counters and navigation.
- Paginate care lists with preserved navigation and keep complete expense totals through server aggregates.
- Redesign the public welcome page with a responsive notebook preview, clearer feature summaries, and a collapsible service status.
- Update frontend dependencies and adopt TypeScript 7 with the official TypeScript 6 API compatibility package for ESLint.
- Align local scripts, CI, and Docker builds on Node 26.12.1 and pnpm 12.15.0 with locked runtimes and dependencies.
- Add horse search by name, breed, and notes with combined sex filters, URL state, and reset controls.
- Align reminder creation with the page title and keep view controls above the filters.
- Add admin terms versioning, explicit signup acceptance, renewed agreement screens, and private acceptance history.
- Keep the Administration title, size, and layout consistent across users and terms pages.
- Add user editing dialogs for roles and account status with confirmed saves and permission-aware cache refresh.
- Reject duplicate automatic reminders with clear editing guidance while preserving existing rules and form drafts.
- Add an admin-only user list with role and username or email filters, pagination, and cache cleanup when permissions change.
- Use one reminder creation button with a choice of one-off or automatic mode and preserved drafts.
- Open reminder forms in accessible, responsive dialogs with locked background scrolling and safe save handling.
- Add monthly reminder calendars with combined filters, horse views, and a unified automatic and one-off list.
- Open complete daily lists from calendar links in accessible dialogs with locked background scrolling and focus restoration.
- Add a private reminders page with separate automatic and one-off sections, combined filters, previews, and confirmed configuration.
- Add horse reminder tabs, general rules for all current and future horses, and specific overrides with automatic fallback after deletion.
- Add a private expenses page with monthly charts, exact euro totals, and combined horse, care type, and year filters.
- Provide accessible monthly details, distinguish free care from missing prices, and clear stale account caches after logout.
- Add care text search across notes, products, and professionals with combined filters, delayed reads, and preserved navigation.
- Unify general and horse care rows, omit the horse column in its tab, and center navigation chevrons.
- Add a dedicated care page with combined horse and type filters, horse care tabs, and complete care detail pages.
- Simplify care lists, add subtle colors for all eight care types, and align private page headings and actions.
- Add horse care forms, date-sorted history, type filters, editing, and confirmed deletion.
- Support optional euro prices and cure end dates with accessible validation and account-scoped caches protected from late responses.
- Warn that permanently deleting a horse also deletes its entire care history.

## 0.3.0 - 2026-10-11

- Add private horse listing, creation, editing, and permanent deletion with accessible confirmation and server-confirmed cache updates.
- Open My Horses after login, show age beside birth information, and simplify and align private pages and form fields.
- Normalize changelog list spacing and require consecutive bullets in agent instructions.

## 0.2.0 - 2026-10-08

- Show dismissible success toasts after password updates and fully confirmed email changes, with accessible announcements that persist across navigation.
- Add registration, email verification, login, recovery, session restoration, and visitor-only public routes.
- Add accessible password visibility controls and private password and email changes with confirmation states and cache cleanup.
- Automate linting, formatting, tests, and builds with GitHub Actions and locked pnpm installation.

## 0.1.0 - 2026-10-07

- Initialize the React and TypeScript frontend with Vite, TanStack Query, locked pnpm dependencies, and strict type checking.
- Add a connected welcome page with validated API readiness, loading and error states, retry, cancellation, and request timeouts.
- Add ESLint, Prettier, Vitest tests, and French comments throughout the scaffold.
- Record the connected web application scope and API caching with TanStack Query.
- Add agent instructions for validation commits and explicitly requested releases.
- Initialize the repository and document the planned Crin Serein React web application.
