import { useState } from 'react';
import type { Finding } from '@conversationjs/redact';

/*
  The Redact page's findings: each value masked (or kept), once, with what replaced it, how often, and where it first
  occurs, masked. A value is hidden until "Show": a shared screen shouldn't show it. Unticking keeps the value
  everywhere; ticking it again masks it again.
*/

export interface FindingRow {
    finding: Finding;
    /** Unticked: the value is kept (not masked) wherever it occurs. */
    kept: boolean;
}

interface Props {
    rows: readonly FindingRow[];
    onToggle: (value: string, mask: boolean) => void;
    /** Moves the player to the finding's first occurrence; undefined when it isn't shown in the player. */
    onGo: (finding: Finding) => (() => void) | undefined;
}

export const FindingsTable = ({ rows, onToggle, onGo }: Props) => {
    const [shown, setShown] = useState<ReadonlySet<string>>(new Set());
    if (rows.length === 0) return <p className="hint">Nothing masked: no rule found anything, and no value is kept.</p>;
    const toggleShown = (key: string) =>
        setShown((before) => {
            const next = new Set(before);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    return (
        <table className="findings">
            <caption className="visually-hidden">What was masked, each value once</caption>
            <thead>
                <tr>
                    <th scope="col">Masked</th>
                    <th scope="col">Rule</th>
                    <th scope="col">Shown as</th>
                    <th scope="col">Times</th>
                    <th scope="col">Where it first occurs</th>
                    <th scope="col">
                        <span className="visually-hidden">Actions</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                {rows.map(({ finding, kept }) => {
                    const key = `${finding.rule}\u0000${finding.value}`;
                    const go = kept ? undefined : onGo(finding);
                    return (
                        <tr key={key} className={kept ? 'is-kept' : undefined}>
                            <td>
                                <input
                                    type="checkbox"
                                    checked={!kept}
                                    aria-label={`Mask this ${finding.rule} value`}
                                    onChange={(event) => onToggle(finding.value, event.target.checked)}
                                />
                            </td>
                            <td>{finding.rule}</td>
                            <td>
                                <code>{kept ? '(kept)' : finding.marker}</code>
                                {shown.has(key) && (
                                    <>
                                        {' '}
                                        was <code className="finding-value">{finding.value}</code>
                                    </>
                                )}
                            </td>
                            <td>{finding.count}</td>
                            <td className="finding-context">{kept ? '' : finding.first.context}</td>
                            <td className="finding-actions">
                                <button type="button" onClick={() => toggleShown(key)} aria-pressed={shown.has(key)}>
                                    {shown.has(key) ? 'Hide' : 'Show'}
                                </button>
                                {go && (
                                    <button type="button" onClick={go}>
                                        Go to it
                                    </button>
                                )}
                            </td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
};
