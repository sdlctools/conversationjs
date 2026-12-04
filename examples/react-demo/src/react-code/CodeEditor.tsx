import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { html } from '@codemirror/lang-html';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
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
    /** TSX (default) or HTML (HTML, Vue and Svelte files). */
    language?: 'tsx' | 'html';
    /** Shown, not edited (code the page can't run). */
    readOnly?: boolean;
}

const languageOf = (language: 'tsx' | 'html') => (language === 'html' ? html() : javascript({ jsx: true, typescript: true }));
const readOnlyOf = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

const ByPage = Annotation.define<boolean>();

export const CodeEditor = forwardRef<CodeEditorHandle, CodeEditorProps>(function CodeEditor(
    { initial, onChange, label, language = 'tsx', readOnly = false },
    ref,
) {
    const host = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    // The parts that change after the editor is made: its language and whether it can be edited.
    const languagePart = useRef(new Compartment());
    const readOnlyPart = useRef(new Compartment());
    const changed = useRef(onChange);
    changed.current = onChange;

    useEffect(() => {
        const editor = new EditorView({
            doc: initial,
            parent: host.current!,
            extensions: [
                basicSetup,
                languagePart.current.of(languageOf(language)),
                readOnlyPart.current.of(readOnlyOf(readOnly)),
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

    useEffect(() => {
        view.current?.dispatch({ effects: [languagePart.current.reconfigure(languageOf(language)), readOnlyPart.current.reconfigure(readOnlyOf(readOnly))] });
    }, [language, readOnly]);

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
