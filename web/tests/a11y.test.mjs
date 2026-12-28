// Accessibility checks that run without a browser. They catch regressions in the
// code (contrast of the hand-written CSS, JSX names, labels and toggle states).
// A real browser and screen reader pass is still needed: see ACCESSIBILITY.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ESLint } from 'eslint';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { checkCss } from './a11y-contrast.mjs';
import cssConfig from './a11y-config.mjs';

// Take the jsx-a11y plugin and the TypeScript parser from the lint config the repo
// already uses, so this test adds no dependencies of its own.
const jsxA11y = nextVitals.find(c => c.plugins?.['jsx-a11y']).plugins['jsx-a11y'];
const tsParser = nextTs.find(c => c.languageOptions?.parser)?.languageOptions.parser ?? nextVitals.find(c => c.languageOptions?.parser).languageOptions.parser;
const JSX_FILES = ['app/**/*.tsx', 'builder/**/*.tsx', 'components/*.tsx'];

test('text colours meet WCAG AA contrast (4.5:1, 3:1 for large text)', () => {
  const failures = Object.entries(cssConfig).flatMap(([file, opts]) => checkCss(file, opts).map(f => `${file} ${f.selector}${f.media ? ` (${f.media})` : ''}: ${f.color} on ${f.background} = ${f.ratio}:1, needs ${f.need}:1`));
  assert.deepEqual(failures, []);
});

test('JSX passes the strict jsx-a11y rules', async () => {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.tsx'],
      plugins: { 'jsx-a11y': jsxA11y },
      languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } } },
      rules: {
        ...jsxA11y.flatConfigs.strict.rules,
        // Modal dialogs move focus to their first field on open, as a native <dialog> would.
        'jsx-a11y/no-autofocus': 'off',
        'jsx-a11y/control-has-associated-label': ['error', { ignoreElements: ['input', 'select', 'textarea', 'option', 'td', 'th', 'tr', 'audio', 'video', 'canvas', 'embed', 'link'], depth: 4 }],
        'jsx-a11y/label-has-associated-control': ['error', { controlComponents: ['NameInput'], depth: 3 }],
        // A click on a <dialog>'s backdrop closes it; Escape and the Close button do the same from the keyboard.
        'jsx-a11y/no-noninteractive-element-interactions': ['error', { handlers: ['onClick', 'onMouseDown', 'onMouseUp', 'onKeyPress', 'onKeyDown', 'onKeyUp'], dialog: ['onClick'] }],
      },
    }],
  });
  const results = await eslint.lintFiles(JSX_FILES);
  const problems = [];
  for (const r of results) {
    const lines = fs.readFileSync(r.filePath, 'utf8').split('\n');
    for (const m of r.messages) {
      // Same backdrop-click exception as above: the rule has no per-element option.
      if (m.ruleId === 'jsx-a11y/click-events-have-key-events' && lines[m.line - 1].slice(m.column - 1).startsWith('<dialog')) continue;
      problems.push(`${r.filePath.replace(process.cwd() + '/', '')}:${m.line}:${m.column} ${m.ruleId ?? 'parse'} ${m.message}`);
    }
  }
  assert.ok(results.length > 5, 'lint found the JSX files');
  assert.deepEqual(problems, []);
});

test('buttons styled as selected also expose that state', () => {
  const files = ['app/page.tsx', 'builder/Studio.tsx', 'components/home-builder.tsx', 'builder/RoomRoutines.tsx'].filter(f => fs.existsSync(f));
  const missing = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<button\b[^>]*?className=\{[^>]*?\? ['`](?:active|selected)['`][^>]*>/g)) {
      if (!/aria-(pressed|current|selected|checked)=|role=/.test(m[0])) missing.push(`${file}: ${m[0].slice(0, 120)}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('pages declare a language and dialogs have a name', () => {
  assert.match(fs.readFileSync('app/layout.tsx', 'utf8'), /<html lang="[a-z]/);
  assert.match(fs.readFileSync('builder/index.html', 'utf8'), /<html lang="[a-z]/);
  for (const file of ['app/page.tsx', 'builder/Studio.tsx']) {
    for (const m of fs.readFileSync(file, 'utf8').matchAll(/<dialog\b[^>]*>/g)) assert.match(m[0], /aria-label(ledby)?=/, `${file}: ${m[0].slice(0, 80)}`);
  }
});

test('icon-only buttons and links have an accessible name', async () => {
  const { default: ts } = await import('typescript');
  const files = ['app/page.tsx', 'builder/Studio.tsx', 'builder/RoomRoutines.tsx', 'builder/NameInput.tsx', 'components/home-builder.tsx', 'components/device-inventory.tsx', 'components/google-button.tsx', 'components/connector-error.tsx'].filter(f => fs.existsSync(f));
  const unnamed = [];
  // Text is any JSX text, or an expression that is not itself an element (icons are capitalised components).
  const hasText = kids => kids.some(k => (ts.isJsxText(k) && k.getText().trim()) || (ts.isJsxExpression(k) && k.expression && !/^(<|[A-Z]\w*\s*[/>])/.test(k.expression.getText().trim())) || ((ts.isJsxElement(k) || ts.isJsxFragment(k)) && hasText(k.children)));
  for (const file of files) {
    const src = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = node => {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const open = ts.isJsxElement(node) ? node.openingElement : node, tag = open.tagName.getText();
        if (tag === 'button' || tag === 'a') {
          const named = open.attributes.properties.some(p => p.name && /^(aria-label|aria-labelledby|title)$/.test(p.name.getText()));
          if (!named && !(ts.isJsxElement(node) && hasText(node.children))) unnamed.push(`${file}:${src.getLineAndCharacterOfPosition(open.getStart()).line + 1} ${open.getText().slice(0, 100)}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  assert.deepEqual(unnamed, []);
});
