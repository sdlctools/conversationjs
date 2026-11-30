import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { Annotation } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView } from '@codemirror/view';

/*
  The React code page's editor: CodeMirror 6 with TSX. The page replaces the whole code when an option changes
  (`replace`), as one ordinary edit, so Ctrl+Z brings the reader's own edits back (design decision 7). Every change,
  the reader's or a replacement, is reported with who made it.
*/

export interface CodeEditorHandle {
    /** Replace the whole code, undoably. */
    replace(code: string): void;
}

export interface CodeEditorProps {
    initial: string;
    onChange(code: string, by: 'reader' | 'page'): void;
    /** The accessible name of the editor. */
    label: string;
}

const ByPage = Annotation.define<boolean>();

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor({ initial, onChange, label }, ref) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const changed = useRef(onChange);
    changed.current = onChange;

    useEffect(() => {
        const editor = new EditorView({
            doc: initial,
            parent: host.current!,
            extensions: [
                basicSetup,
                javascript({ jsx: true, typescript: true }),
                oneDark,
                EditorView.contentAttributes.of({ 'aria-label': label }),
                EditorView.updateListener.of((update) => {
                    if (!update.docChanged) return;
                    const byPage = update.transactions.some((transaction) => transaction.annotation(ByPage));
                    changed.current(update.state.doc.toString(), byPage ? 'page' : 'reader');
                }),
            ],
        });
        view.current = editor;
        return () => editor.destroy();
        // The editor is made once; later code arrives through `replace`.
    }, []);

    useImperativeHandle(
        ref,
        () => ({
            replace(code) {
                const editor = view.current;
                if (!editor || editor.state.doc.toString() === code) return;
                editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: code }, annotations: ByPage.of(true) });
            },
        }),
        [],
    );

    return <div className="code-editor" ref={host} />;
});
