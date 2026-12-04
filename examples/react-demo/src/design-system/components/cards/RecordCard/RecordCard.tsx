import type { ReactNode } from 'react';

import type { LinkTarget } from '../../link';
import { CardShell } from '../cardShell';

export type RecordCardProps = {
    /** What fills the square — a preview image. */
    preview: ReactNode;
    /** The record's name — a reader's words, `dir="auto"`. */
    name: ReactNode;
    /** The line under it ("Report · 24 pages"). */
    caption?: ReactNode;
    /** A third line — see `FolderCard`'s, which a grid gives too so its cards stay one height. */
    detail?: ReactNode;
    /** Open it — or give a `link`. With neither, the preview is not a button (a record that will not read). */
    onOpen?: () => void;
    link?: LinkTarget;
    /** The square's accessible name ("Open Najdorf"). */
    openLabel: string;
    /** The record's actions (`IconAction`s). */
    actions?: ReactNode;
    pick?: { checked: boolean; onToggle: () => void; label: string };
    /**
     * The chosen card of a grid it is picked from (its `onOpen` chooses it):
     * outlined thick in the primary colour with a check mark beside the name,
     * and read as the square's state — `aria-pressed` on a button,
     * `aria-current` on a link or a card that does nothing. `false`: could be
     * chosen, is not. Absent, the card is not chosen from.
     */
    selected?: boolean;
    /** The card's test id; the parts are `-open`, `-name`, `-pick` and the check mark `-selected`. */
    testId: string;
    /** The square's own test id, for a screen whose tests named it before it moved onto this card. */
    openTestId?: string;
    /** The pick's and the name's own test ids. */
    pickTestId?: string;
    nameTestId?: string;
};

/**
 * **A saved record as a card** — a document, a project:
 * the preview in a square that opens it, the name and its line under it, the
 * actions and the pick.
 */
function RecordCard({ preview, ...props }: RecordCardProps) {
    return <CardShell square={preview} {...props} />;
}

export default RecordCard;
