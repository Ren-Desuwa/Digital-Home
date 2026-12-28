// Which surfaces plain text sits on, per stylesheet, for the contrast check.
// Decorative pieces (illustrations, glyph art, icons that sit next to a text label,
// separators hidden from screen readers) are skipped: WCAG 1.4.3 covers text and
// 1.4.11 only graphics that carry meaning.
const decorative = /sun-shape|plant|illustration|house-|reward-star|together-note>span|brand-dot|breadcrumb-sep|empty-icon|recipe-art|video-art|veg-art|shared-screen-art|>svg$| svg$|dialog-symbol|inspector-note|^\.(green|purple|peach)$|meal-symbol|inventory-icon/;
// Text inside the dark toasts sits on the toast colour, not on the page.
const toast = { '.toast': '#344d39', '.studio-toast': '#3e5539' };
const onToast = sel => Object.entries(toast).find(([k]) => sel.startsWith(k))?.[1];
// Text inside a tinted panel sits on that panel's colour.
const panels = [
  [/^\.(welcome-copy|banner-eyebrow)/, '#edf0df'], [/^\.auth-(story|kicker|illustration|footer)|^\.label-[ab]/, '#eaf0df'],
  [/^\.reward-banner/, '#f0ecd9'], [/^\.shared-banner/, '#ece7f0'], [/^\.connection-banner/, '#fbf1df'],
  [/^\.loading/, '#f4f6ec'], [/^\.household-chip/, '#e8ebe1'],
];
const onPanel = sel => panels.find(([re]) => re.test(sel))?.[1];
const sidebar = /sidebar|^nav|household-chip|household-mark|nav-caption|together-note|current-user|paired-label/;
export default {
  'app/globals.css': { surfaces: sel => onToast(sel) ? [onToast(sel)] : onPanel(sel) ? [onPanel(sel)] : sidebar.test(sel) ? ['#f1f2eb'] : ['#ffffff', '#f8f8f5'], skip: decorative },
  'builder/studio.css': { surfaces: sel => onToast(sel) ? [onToast(sel)] : ['#ffffff', '#f8f9f2'], skip: decorative },
  'builder/household.css': { surfaces: ['#ffffff', '#f8f9f2'], skip: decorative },
};
