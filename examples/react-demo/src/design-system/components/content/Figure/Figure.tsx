import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';

export type FigureProps = {
    /** The image's address (`import photo from "./photo.png"`, then `src={photo}`). */
    src: string;
    /** What it shows, for a reader who cannot see it; `""` for a decorative image, said by no one. */
    alt: string;
    /** A line under it, seen by everyone. Absent, none. */
    caption?: ReactNode;
    /** How wide, of the column — `"60%"`, `"320px"`. Absent, the whole column. */
    width?: string;
    /** How tall at most — `"50vh"`. Absent, no limit. */
    maxHeight?: string;
    /** Where it sits on its line: the start, the middle (the default) or the end — sides that mirror under RTL. */
    align?: 'start' | 'center' | 'end';
    /** Kept to `maxHeight` whole (`contain`, the default) or cropped to fill (`cover`). */
    fit?: 'contain' | 'cover';
    rounded?: boolean;
    border?: boolean;
    shadow?: boolean;
    /**
     * The image is a link to itself, full size, in the same tab — named by
     * `label` ("The diagram, full size"). Absent, it is no link.
     */
    fullSize?: { label: string };
    /** The figure's test id; the image is `<testId>-image`, the caption `-caption`, the link `-link`. */
    testId: string;
};

/**
 * **An image with its caption** — a `figure` of the image (loaded as it
 * comes into view) and a `figcaption` under it, as wide as `width` of the
 * column and no taller than `maxHeight`, at the start, middle or end of its
 * line, kept whole or cropped, rounded, bordered or shadowed; with
 * `fullSize`, a link to the image itself.
 */
function Figure({
    src,
    alt,
    caption,
    width,
    maxHeight,
    align = 'center',
    fit = 'contain',
    rounded = false,
    border = false,
    shadow = false,
    fullSize,
    testId,
}: FigureProps) {
    const image = (
        <Box
            component="img"
            src={src}
            alt={alt}
            loading="lazy"
            data-testid={`${testId}-image`}
            sx={{
                display: 'block',
                width: '100%',
                height: maxHeight === undefined ? 'auto' : '100%',
                maxHeight,
                objectFit: fit,
                borderRadius: rounded ? 2 : 0,
                border: border ? 1 : 0,
                borderColor: 'divider',
                boxShadow: shadow ? 3 : 'none',
            }}
        />
    );
    return (
        <Box
            component="figure"
            data-testid={testId}
            sx={{
                my: 2,
                mx: 0,
                width: width ?? '100%',
                maxWidth: '100%',
                marginInlineStart: align === 'start' ? 0 : 'auto',
                marginInlineEnd: align === 'end' ? 0 : 'auto',
            }}
        >
            {fullSize === undefined ? (
                image
            ) : (
                <Link href={src} aria-label={fullSize.label} data-testid={`${testId}-link`} sx={{ display: 'block' }}>
                    {image}
                </Link>
            )}
            {caption !== undefined && caption !== null && caption !== '' && (
                <Typography
                    component="figcaption"
                    variant="body2"
                    data-testid={`${testId}-caption`}
                    sx={{ mt: 0.75, color: 'text.secondary', textAlign: 'center' }}
                >
                    {caption}
                </Typography>
            )}
        </Box>
    );
}

export default Figure;
