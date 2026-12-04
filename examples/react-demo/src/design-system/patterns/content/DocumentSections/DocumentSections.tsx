import { useEffect, useRef, useState, type RefObject } from 'react';
import Box from '@mui/material/Box';
import Collapse from '@mui/material/Collapse';
import Drawer from '@mui/material/Drawer';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import type { PaperProps } from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ExpandLessRoundedIcon from '@mui/icons-material/ExpandLessRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';

import { IconAction } from '../../../components/toolbars';
import { usePrefersReducedMotion } from '../../../theme/reducedMotion';
import {
    assignHeadingIds,
    buildDocumentSections,
    expandableSectionIds,
    parentSectionIdOf,
    type DocumentHeadingInput,
    type DocumentSection,
} from './sectionTree';

const DRAWER_WIDTH = 288;

/** The words the panel says — the screen's catalog's. */
export type DocumentSectionsLabels = {
    /** The panel's heading: "On this page". */
    title: string;
    /** The navigation's (and the drawer's) name: "Sections". */
    sections: string;
    /** The close button's name: "Close sections". */
    close: string;
    /** A group's chevron while it is folded: "Expand Why". */
    expand: (name: string) => string;
    /** A group's chevron while it is open: "Collapse Why". */
    collapse: (name: string) => string;
};

export type DocumentSectionsProps = {
    /** The rendered document whose `h2`/`h3`s are the sections. */
    containerRef: RefObject<HTMLElement | null>;
    /** Which document it is (its path and language): a new one re-reads the headings and re-opens the groups. */
    documentKey: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** How many sections it found — the screen shows its toggle only when there are some. */
    onCountChange?: (count: number) => void;
    /** A narrow window: a temporary drawer over the page instead of a column beside the document. */
    compact: boolean;
    labels: DocumentSectionsLabels;
    /** Unique on the page: the drawer's id (the screen's toggle's `aria-controls`) and the test ids' prefix. */
    testId: string;
};

/**
 * **A document's sections — "On this page" — in a drawer at the inline
 * end**, read from the rendered document's own headings:
 *
 * - Wide (`compact` false): a **persistent** drawer that takes its width in
 *   the document's row, sticky while the document scrolls; closing it gives
 *   the width back.
 * - `compact`: a **temporary** drawer over the page (the backdrop and
 *   Escape close it), closed once a section is picked.
 * - One collapsible group per `h2`, its `h3`s under it. A row scrolls its
 *   heading into view and moves the focus to it; the chevron beside a group
 *   is its own toggle.
 *
 * The headings are read from `containerRef`, and read again while the
 * document is still mounting (a `MutationObserver`); each gets a unique slug
 * id. The section in view is kept selected (`aria-current="location"`) as
 * the reader scrolls. With reduced motion, the scroll jumps and the groups
 * open without sliding. The drawer's id is `testId`.
 */
function DocumentSections({ containerRef, documentKey, open, onOpenChange, onCountChange, compact, labels, testId }: DocumentSectionsProps) {
    const { direction } = useTheme();
    const reducedMotion = usePrefersReducedMotion();
    const [sections, setSections] = useState<DocumentSection[]>([]);
    const [activeId, setActiveId] = useState<string | undefined>(undefined);
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const headingsRef = useRef(new Map<string, HTMLElement>());
    const signatureRef = useRef('');
    // The latest callback, so a host passing a new function each render does not re-read the document.
    const countRef = useRef(onCountChange);
    useEffect(() => {
        countRef.current = onCountChange;
    });

    /* Read the headings out of the rendered document, and keep reading while
     it mounts. Giving a heading its id changes the DOM and fires the observer
     again; the signature makes that second pass a no-op. */
    useEffect(() => {
        const container = containerRef.current;
        if (container === null) return;
        signatureRef.current = '';
        setSections([]);
        setActiveId(undefined);
        countRef.current?.(0);
        const scan = () => {
            const elements = [...container.querySelectorAll<HTMLElement>('h2, h3')].filter((el) => (el.textContent ?? '').trim() !== '');
            const inputs: DocumentHeadingInput[] = elements.map((el) => ({
                level: el.tagName === 'H3' ? 3 : 2,
                text: (el.textContent ?? '').trim(),
                id: el.id === '' ? undefined : el.id,
            }));
            const withIds = assignHeadingIds(inputs);
            const signature = `${documentKey}\n${withIds.map((h) => `${h.level}:${h.id}:${h.text}`).join('\n')}`;
            if (signature === signatureRef.current) return;
            signatureRef.current = signature;
            headingsRef.current = new Map(elements.map((el, i) => [withIds[i]?.id ?? '', el]));
            elements.forEach((el, i) => {
                el.id = withIds[i]?.id ?? '';
                el.style.scrollMarginTop = '24px';
                if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
            });
            const tree = buildDocumentSections(withIds);
            setSections(tree);
            setExpanded(new Set(expandableSectionIds(tree)));
            countRef.current?.(tree.reduce((n, s) => n + 1 + s.children.length, 0));
        };
        scan();
        const observer = new MutationObserver(scan);
        observer.observe(container, { childList: true, subtree: true, characterData: true });
        return () => observer.disconnect();
    }, [containerRef, documentKey]);

    /* Keep the section in view selected — and its group open. */
    useEffect(() => {
        if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;
        const ordered = sections.flatMap((s) => [s, ...s.children]);
        const order = (entry: IntersectionObserverEntry) => ordered.findIndex((s) => s.id === (entry.target as HTMLElement).id);
        const observer = new IntersectionObserver(
            (entries) => {
                const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => order(a) - order(b))[0];
                if (hit === undefined) return;
                const id = (hit.target as HTMLElement).id;
                setActiveId(id);
                const parent = parentSectionIdOf(sections, id);
                if (parent !== undefined) setExpanded((prev) => (prev.has(parent) ? prev : new Set(prev).add(parent)));
            },
            // A heading counts as "in view" in the top 30% of the window.
            { rootMargin: '0px 0px -70% 0px' },
        );
        for (const section of ordered) {
            const el = headingsRef.current.get(section.id);
            if (el !== undefined) observer.observe(el);
        }
        return () => observer.disconnect();
    }, [sections]);

    const toggleGroup = (id: string) =>
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const goTo = (section: DocumentSection) => {
        const el = headingsRef.current.get(section.id);
        setActiveId(section.id);
        const parent = parentSectionIdOf(sections, section.id);
        if (parent !== undefined) setExpanded((prev) => new Set(prev).add(parent));
        if (el !== undefined) {
            el.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
            el.focus({ preventScroll: true });
        }
        if (compact) onOpenChange(false);
    };

    if (sections.length === 0) return null;

    const panel = (
        <Box data-testid={`${testId}-panel`} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, pt: 2, pb: 1 }}>
                <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 700, flexGrow: 1 }}>
                    {labels.title}
                </Typography>
                <IconAction label={labels.close} onClick={() => onOpenChange(false)} edge="end" testId={`${testId}-close`}>
                    <CloseRoundedIcon fontSize="small" />
                </IconAction>
            </Box>
            <Box component="nav" aria-label={labels.sections} sx={{ overflowY: 'auto', px: 1, pb: 2 }}>
                <List dense disablePadding>
                    {sections.map((section) => (
                        <SectionRow
                            key={section.id}
                            section={section}
                            activeId={activeId}
                            expanded={expanded}
                            reducedMotion={reducedMotion}
                            onToggle={toggleGroup}
                            onGo={goTo}
                            labels={labels}
                            testId={testId}
                        />
                    ))}
                </List>
            </Box>
        </Box>
    );

    if (compact) {
        // Portalled out of the mirrored tree: it carries the page's direction itself.
        const paper = {
            id: testId,
            dir: direction,
            'aria-label': labels.sections,
            'data-testid': testId,
            sx: { width: DRAWER_WIDTH, maxWidth: '85vw' },
        } as PaperProps;
        return (
            // `right` is the inline end: MUI's Drawer mirrors its anchor under a right-to-left theme.
            <Drawer anchor="right" variant="temporary" open={open} onClose={() => onOpenChange(false)} data-testid={`${testId}-root`} slotProps={{ paper }}>
                {panel}
            </Drawer>
        );
    }

    const paper = {
        id: testId,
        'aria-label': labels.sections,
        'data-testid': testId,
        sx: {
            width: DRAWER_WIDTH,
            position: 'relative',
            height: 'auto',
            maxHeight: 'calc(100vh - 140px)',
            overflowY: 'visible',
            borderInlineStart: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.paper',
        },
    } as PaperProps;
    return (
        <Drawer
            anchor="right"
            variant="persistent"
            open={open}
            data-testid={`${testId}-root`}
            slotProps={{ paper }}
            sx={(theme) => ({
                // The drawer itself is sticky, not the panel inside it: it is a flex item of the document's row, so it
                // sticks to the top of the scrolling page while the document scrolls (the paper is only as tall as
                // the panel, so a sticky panel inside it could not stick).
                position: 'sticky',
                top: 16,
                alignSelf: 'flex-start',
                maxHeight: 'calc(100vh - 140px)',
                width: open ? DRAWER_WIDTH : 0,
                flexShrink: 0,
                overflow: 'hidden',
                transition: theme.transitions.create('width', {
                    easing: theme.transitions.easing.sharp,
                    duration: open ? theme.transitions.duration.enteringScreen : theme.transitions.duration.leavingScreen,
                }),
                '& .MuiDrawer-paper': {
                    position: 'relative',
                    width: DRAWER_WIDTH,
                    height: 'auto',
                    maxHeight: 'calc(100vh - 140px)',
                    overflowY: 'visible',
                    boxSizing: 'border-box',
                },
            })}
        >
            {panel}
        </Drawer>
    );
}

export default DocumentSections;

type SectionRowProps = {
    section: DocumentSection;
    activeId?: string;
    expanded: ReadonlySet<string>;
    reducedMotion: boolean;
    onToggle: (id: string) => void;
    onGo: (section: DocumentSection) => void;
    labels: DocumentSectionsLabels;
    testId: string;
};

function SectionRow({ section, activeId, expanded, reducedMotion, onToggle, onGo, labels, testId }: SectionRowProps) {
    const hasChildren = section.children.length > 0;
    const isOpen = expanded.has(section.id);
    const row = (item: DocumentSection, depth: number) => (
        <ListItemButton
            key={item.id}
            selected={activeId === item.id}
            aria-current={activeId === item.id ? 'location' : undefined}
            onClick={() => onGo(item)}
            data-testid={`${testId}-section-${item.id}`}
            sx={{ borderRadius: 1, paddingInlineStart: 2 + depth * 2, py: 0.5 }}
        >
            <ListItemText
                primary={item.text}
                slotProps={{ primary: { variant: 'body2', dir: 'auto', sx: { fontWeight: activeId === item.id ? 700 : depth === 0 ? 600 : 400 } } }}
            />
        </ListItemButton>
    );

    if (!hasChildren) return <ListItem disablePadding>{row(section, 0)}</ListItem>;

    return (
        <ListItem disablePadding sx={{ display: 'block' }}>
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>{row(section, 0)}</Box>
                <IconAction
                    label={isOpen ? labels.collapse(section.text) : labels.expand(section.text)}
                    expanded={isOpen}
                    onClick={() => onToggle(section.id)}
                    tooltipPlacement="start"
                    testId={`${testId}-toggle-${section.id}`}
                >
                    {isOpen ? <ExpandLessRoundedIcon fontSize="small" /> : <ExpandMoreRoundedIcon fontSize="small" />}
                </IconAction>
            </Box>
            <Collapse in={isOpen} timeout={reducedMotion ? 0 : 'auto'} unmountOnExit>
                <List dense disablePadding id={`${testId}-group-${section.id}`}>
                    {section.children.map((child) => (
                        <ListItem key={child.id} disablePadding>
                            {row(child, 1)}
                        </ListItem>
                    ))}
                </List>
            </Collapse>
        </ListItem>
    );
}
