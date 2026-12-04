import type { ReactNode } from 'react';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardActionArea from '@mui/material/CardActionArea';
import Checkbox from '@mui/material/Checkbox';
import Typography from '@mui/material/Typography';

import { linkProps, type LinkTarget } from '../link';
import { nativeIndeterminate } from '../a11y';

/** The parts `RecordCard` and `FolderCard` share — so both stand the same height in one grid. */
export type CardShellProps = {
    /** The square at the top — the action area's content. */
    square: ReactNode;
    /** Open it — or give a `link`. With neither, the square is not a button (a record that will not open). */
    onOpen?: () => void;
    link?: LinkTarget;
    /** The action area's accessible name (the square alone has no words). */
    openLabel: string;
    name: ReactNode;
    /** The line under the name. Always takes its line, empty or not. */
    caption?: ReactNode;
    /**
     * A third line under the caption — a category, a status. Give every card of a grid one (a blank `" "` where there is
     * nothing to say) so they stay the same height. Absent, there is no third line.
     */
    detail?: ReactNode;
    actions?: ReactNode;
    /**
     * The card's pick. `indeterminate`: some, not all, of what the
     * card stands for — a folder card whose pick covers its whole subtree.
     */
    pick?: { checked: boolean; indeterminate?: boolean; onToggle: () => void; label: string };
    /**
     * The card is the chosen one of a grid it is picked from: a thick outline
     * in the primary colour and a check mark beside the name, so it is not
     * colour alone; told as the square's state — `aria-pressed` on a button,
     * `aria-current` on a link or a card that does nothing. `false`: a card
     * that could be chosen and is not (a button then says `aria-pressed="false"`).
     * Absent, the card is not chosen from.
     */
    selected?: boolean;
    testId: string;
    /** The action area's own test id, for a screen whose tests named it before. Absent, `<testId>-open`. */
    openTestId?: string;
    /** The pick's own test id. Absent, `<testId>-pick`. */
    pickTestId?: string;
    /** The name's own test id. Absent, `<testId>-name`. */
    nameTestId?: string;
};

/**
 * **The one card shape**: an outlined card, a **square** action
 * area on top, then a caption row — the name over its line, the actions, a
 * pick. The caption row's two lines are always there, so a folder card and
 * a record card side by side in a grid are the same height.
 */
export function CardShell({
    square,
    onOpen,
    link,
    openLabel,
    name,
    caption,
    detail,
    actions,
    pick,
    selected,
    testId,
    openTestId = `${testId}-open`,
    pickTestId = `${testId}-pick`,
    nameTestId = `${testId}-name`,
}: CardShellProps) {
    const face = <Box sx={{ aspectRatio: '1 / 1', width: '100%', overflow: 'hidden', borderRadius: 0.5 }}>{square}</Box>;
    const inert = onOpen === undefined && link === undefined;
    /** The chosen state, where it is read: a button's pressed; a link's, or a card's that does nothing, current. */
    const chosen =
        selected === undefined
            ? {}
            : onOpen !== undefined && link === undefined
              ? { 'aria-pressed': selected }
              : { 'aria-current': selected ? ('true' as const) : undefined };
    return (
        <Card
            variant="outlined"
            data-testid={testId}
            data-selected={selected === undefined ? undefined : String(selected)}
            {...(inert ? chosen : {})}
            sx={{
                display: 'flex',
                flexDirection: 'column',
                ...(selected === true ? { borderColor: 'primary.main', outline: '3px solid', outlineColor: 'primary.main', outlineOffset: 2 } : {}),
            }}
        >
            {inert ? (
                <Box data-testid={openTestId} sx={{ p: 1 }}>
                    {face}
                </Box>
            ) : (
                <CardActionArea onClick={onOpen} aria-label={openLabel} data-testid={openTestId} sx={{ p: 1 }} {...linkProps(link)} {...chosen}>
                    {face}
                </CardActionArea>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, pb: 0.75, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle2" dir="auto" noWrap data-testid={nameTestId} sx={{ fontWeight: 600 }}>
                        {name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="div" noWrap>
                        {caption ?? ' '}
                    </Typography>
                    {detail !== undefined && (
                        <Typography variant="caption" color="text.secondary" component="div" noWrap>
                            {detail}
                        </Typography>
                    )}
                </Box>
                {selected === true && <CheckCircleRoundedIcon color="primary" aria-hidden="true" data-testid={`${testId}-selected`} sx={{ flex: 'none' }} />}
                {actions}
                {pick !== undefined && (
                    <Checkbox
                        size="small"
                        checked={pick.checked}
                        indeterminate={pick.indeterminate}
                        onChange={pick.onToggle}
                        slotProps={{ input: { 'aria-label': pick.label, ref: nativeIndeterminate(pick.indeterminate ?? false) } as object }}
                        data-testid={pickTestId}
                    />
                )}
            </Box>
        </Card>
    );
}
