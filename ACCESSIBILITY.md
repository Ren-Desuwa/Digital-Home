# Accessibility

Audit of the household app (`web/app`, `web/components`) and Home Studio (`web/builder`), done in the code on 28 December 2026 against WCAG 2.2 AA. No browser or screen reader was available for this pass, so everything below was checked by reading the code and by the automated checks in `web/tests/a11y.test.mjs`.

## Already in place before this pass

- Every form field in the household app is labelled through the `Field` wrapper (`aria-labelledby`, hints through `aria-describedby`). Studio fields are labelled or carry `aria-label`.
- Icon-only buttons (close, dismiss, camera, zoom, remove meal, complete task) have names.
- Form errors use `role="alert"`; save state and toasts use `role="status"`.
- Dialogs are native `<dialog>` elements, so focus moves into them and Escape closes them. The household dialog is named by its heading.
- Visible focus rings on buttons, links and fields in both apps. `<html lang="en">` on both.
- The 3D canvas is labelled and points to the keyboard alternatives: the 2D plan and the "Precise placement & keyboard controls" panel in Studio, and the room/furniture controls under the household 3D view. Arrow keys nudge a selected piece; R rotates; Ctrl/Cmd+Z undoes.
- The phone menu marks the hidden half of the page `inert`.
- Transitions are switched off under `prefers-reduced-motion`.

## Fixed in this pass

| Area | Problem | Fix |
|---|---|---|
| Contrast (both apps) | 118 text colours were below 4.5:1 (3:1 for large text) on the surface they sit on, many near 2.5:1: muted labels, hints, tab and segmented buttons, badges, placeholders, banner text, Studio catalog and footer text. | Each colour darkened to the nearest shade of the same hue that passes (`web/app/globals.css`, `web/builder/studio.css`, `web/builder/household.css`). Only colour values changed. |
| Toggle state | 18 buttons showed "selected" only by colour: main navigation, chore filters, kitchen tabs, Everyone / Assigned to me, Studio Build/Explore, erase tools, furniture categories, 3D/plan switch, household view switch and room buttons. | `aria-current="page"` on the main navigation, `aria-pressed` on the rest. |
| Studio dialog | The Studio dialog (help, new home, versions) had no accessible name. | `aria-labelledby` pointing at the dialog's heading. |
| Skip link | Keyboard users had to tab through the whole sidebar on every page. | "Skip to main content" link, shown on focus, jumping to `#main-content`. |
| Decorative glyphs | Screen readers read out ✳ and "/" separators. | `aria-hidden` on the decorative glyphs and the breadcrumb separator. |
| Reduced motion | The 3D camera kept gliding after a drag even with reduced motion set. | OrbitControls damping is off when `prefers-reduced-motion: reduce` matches. |

## Automated checks (run with `npm test` in `web/`, and in CI)

`web/tests/a11y.test.mjs`:

1. Contrast of every text colour in the hand-written CSS, with the cascade applied per selector, against the rule's own background or the surfaces listed in `web/tests/a11y-config.mjs` (white and page background, sidebar, tinted banners, toasts). Decorative art and icons beside a text label are skipped.
2. The strict `jsx-a11y` rule set (from the repo's existing `eslint-config-next`) over all app, Studio and component JSX, with two documented exceptions: `autoFocus` on a dialog's first field, and backdrop clicks on `<dialog>`.
3. Buttons styled `active`/`selected` must expose `aria-pressed`, `aria-current` or a role.
4. Icon-only buttons and links must have `aria-label`, `aria-labelledby` or `title`.
5. Both pages declare a language and every `<dialog>` has a name.

These are static checks. They cannot see the rendered page, real backgrounds behind layered elements, focus order or what a screen reader announces.

## Still needs a real browser, device or screen reader

- Keyboard-only run through both apps: tab order, focus visible on every control, focus returning to the opening button after a dialog closes, skip link landing on the main content.
- Screen reader pass (NVDA or TalkBack on the household app; VoiceOver if an iPhone is used): page titles, headings, dialog names, toasts and save status being announced, the chore check buttons reading their names, and the toggle buttons reading their pressed or current state.
- Contrast of text over the 3D scene, gradients and semi-transparent panels, which the static check cannot measure.
- Zoom to 200% and 400% (reflow at 320 px wide) on both apps, and the phone layouts with large system text.
- Touch target size on a phone: several icon buttons are 27 to 31 px, which meets WCAG 2.2 AA (24 px) but is small for a family touchscreen.
- Studio's 3D editing on a touchscreen with a screen reader on; the 2D plan and placement panel are the intended route there.

## Open for a design decision

- Much of the interface text is 7 to 10 px (labels, hints, badges, the Studio catalog). It passes contrast now but is hard to read, especially on a shared home screen. Raising the smallest sizes to 12 px or more would change the look, so it is left for Ren to decide.
- Placeholder text was darkened to pass 4.5:1, so it is closer to typed text. The examples in placeholders ("e.g. …") keep it distinguishable.
