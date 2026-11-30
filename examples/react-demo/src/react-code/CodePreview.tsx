import { Component, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import type { PreviewBridge } from './bridge';
import { compile, evaluate, type CodeError, type VirtualFiles } from './runner';

/*
  The React code page's preview: the editor's code, compiled and running. While the reader types it waits for a
  pause (`delay`); code that doesn't compile shows its error and leaves the last working preview on screen; code
  that throws while rendering shows its error in place of the preview.
*/

class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    render() {
        return this.state.error ? <ErrorNote error={{ message: this.state.error.message, stage: 'run' }} /> : this.props.children;
    }
}

const ErrorNote = ({ error, stale }: { error: CodeError; stale?: boolean }) => (
    <div className="code-error" role="alert">
        <strong>{error.stage === 'compile' ? "The code doesn't compile" : 'The code failed'}</strong>
        {error.line !== undefined && ` at line ${error.line}, column ${error.column}`}: {error.message.replace(/[^.!?]$/, '$&.')}
        {stale && <span className="hint"> The preview shows the last code that worked.</span>}
    </div>
);

export interface CodePreviewProps {
    code: string;
    files: VirtualFiles;
    /** Bump it when the files change, to run the code again with them. */
    filesRevision?: number;
    /** How long to wait after the last change (ms); the first run doesn't wait. */
    delay?: number;
    /** The page's link to the preview's player. */
    bridge?: PreviewBridge;
}

export const CodePreview = ({ code, files, filesRevision = 0, delay = 300, bridge }: CodePreviewProps) => {
    const [shown, setShown] = useState<{ Component: ComponentType; run: number } | null>(null);
    const [error, setError] = useState<CodeError | null>(null);
    const last = useRef<string | null>(null);
    const runs = useRef(0);

    useEffect(() => {
        const run = () => {
            const compiled = compile(code);
            if (!compiled.ok) return setError(compiled.error);
            const key = `${filesRevision}\n${compiled.js}`;
            if (key === last.current) return setError(null);
            const evaluated = evaluate(compiled.js, files, bridge);
            if (!evaluated.ok) return setError(evaluated.error);
            last.current = key;
            runs.current += 1;
            setError(null);
            setShown({ Component: evaluated.Component, run: runs.current });
        };
        if (runs.current === 0) {
            run();
            return undefined;
        }
        const timer = setTimeout(run, delay);
        return () => clearTimeout(timer);
    }, [code, files, filesRevision, delay, bridge]);

    const Shown = shown?.Component;
    return (
        <div className="code-preview">
            {Shown && (
                // A new run is a new component: the boundary and the component start over.
                <Boundary key={shown.run}>
                    <Shown />
                </Boundary>
            )}
            {error && <ErrorNote error={error} stale={Boolean(Shown)} />}
        </div>
    );
};
