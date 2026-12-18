// The code editor is Monaco, the editor inside VS Code, so typing, selection
// (Shift+arrows, ⌥⇧ for words, ⌘D, multiple cursors) and undo behave as they do
// there. Highlighting is Monaco's own C++ tokenizer: the local Coach adds
// clangd for completion, which a static page has no server for.
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import type { Diagnostic } from './types';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

// VS Code's Dark+ colours.
const CONTROL = ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue',
  'return', 'goto', 'try', 'catch', 'throw', 'co_return', 'co_await', 'co_yield'];
const css = getComputedStyle(document.documentElement);
const bg = css.getPropertyValue('--editor').trim() || '#1e1e1e';
monaco.editor.defineTheme('coach-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6A9955' },
    { token: 'keyword', foreground: '569CD6' },
    ...CONTROL.map((k) => ({ token: `keyword.${k}`, foreground: 'C586C0' })),
    { token: 'keyword.directive', foreground: 'C586C0' },
    { token: 'string', foreground: 'CE9178' },
    { token: 'number', foreground: 'B5CEA8' },
    { token: 'identifier', foreground: 'D4D4D4' },
    { token: 'delimiter', foreground: 'D4D4D4' },
  ],
  colors: {
    'editor.background': bg,
    'editorGutter.background': bg,
    'minimap.background': bg,
    'editor.lineHighlightBackground': '#ffffff0a',
    'editor.lineHighlightBorder': '#00000000',
    'editorLineNumber.foreground': '#565d68',
    'editorLineNumber.activeForeground': '#c6c6c6',
    'editorStickyScroll.background': bg,
  },
});

const narrow = matchMedia('(max-width: 900px)');

export interface Editor {
  open(id: string, code: string): void;
  remember(id: string): void;
  replace(code: string): void;
  text(): string;
  setDiagnostics(list: Diagnostic[]): void;
  goto(line: number): void;
  focus(): void;
  destroy(): void;
}

export function createEditor(parent: HTMLElement, { onChange }: { onChange: (text: string) => void }): Editor {
  const editor = monaco.editor.create(parent, {
    model: null,
    theme: 'coach-dark',
    automaticLayout: true,
    fontFamily: "'JetBrains Mono', Menlo, Monaco, 'Courier New', monospace",
    fontSize: 13,
    lineHeight: 21,
    fontLigatures: false,
    tabSize: 2,
    insertSpaces: true,
    detectIndentation: false,
    minimap: { enabled: false },
    padding: { top: 12 },
    scrollBeyondLastLine: true,
    fixedOverflowWidgets: true,
    bracketPairColorization: { enabled: true },
    wordWrap: narrow.matches ? 'on' : 'off',
  });
  const wrap = () => editor.updateOptions({ wordWrap: narrow.matches ? 'on' : 'off' });
  narrow.addEventListener('change', wrap);
  document.fonts?.ready.then(() => monaco.editor.remeasureFonts());

  const models = new Map<string, monaco.editor.ITextModel>(); // each problem keeps its own undo history
  const views = new Map<string, monaco.editor.ICodeEditorViewState | null>();
  let current: string | null = null;
  editor.onDidChangeModelContent(() => onChange(editor.getValue()));

  return {
    open(id, code) {
      if (current) views.set(current, editor.saveViewState());
      let model = models.get(id);
      if (!model) {
        model = monaco.editor.createModel(code, 'cpp', monaco.Uri.parse(`file:///coach/${id}.cpp`));
        models.set(id, model);
      } else if (model.getValue() !== code) {
        model.setValue(code);
      }
      current = id;
      editor.setModel(model);
      const view = views.get(id);
      if (view) editor.restoreViewState(view);
    },
    remember(id) { if (id === current) views.set(id, editor.saveViewState()); },
    // Replace the text as one undoable edit, keeping the cursor where it was.
    replace(code) {
      const model = editor.getModel();
      if (!model) return;
      const selections = editor.getSelections() ?? undefined;
      editor.pushUndoStop();
      editor.executeEdits('sync', [{ range: model.getFullModelRange(), text: code }], selections);
      editor.pushUndoStop();
    },
    text: () => editor.getValue(),
    setDiagnostics(list) {
      const model = editor.getModel();
      if (!model) return;
      const markers = list
        .filter((d) => d.line >= 1 && d.line <= model.getLineCount())
        .map((d) => {
          const text = model.getLineContent(d.line);
          const col = Math.min(Math.max(1, d.col), text.length + 1);
          const word = /^[\w:~]+/.exec(text.slice(col - 1));
          return {
            startLineNumber: d.line, startColumn: col, endLineNumber: d.line,
            endColumn: col + (word ? word[0].length : 1),
            severity: d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
            message: d.message,
          };
        });
      monaco.editor.setModelMarkers(model, 'compiler', markers);
    },
    goto(lineNo) {
      const model = editor.getModel();
      if (!model) return;
      const line = Math.max(1, Math.min(lineNo, model.getLineCount()));
      editor.setPosition({ lineNumber: line, column: model.getLineFirstNonWhitespaceColumn(line) || 1 });
      editor.revealLineInCenter(line);
      editor.focus();
    },
    focus: () => editor.focus(),
    destroy() {
      narrow.removeEventListener('change', wrap);
      editor.dispose();
      for (const m of models.values()) m.dispose();
    },
  };
}
