import Typography from '@mui/material/Typography';
import { Link } from 'react-router';

/** Any address the site has no page for. */
export const NotFoundPage = () => (
    <main>
        <Typography variant="h1" sx={{ mb: 2 }}>
            Not found
        </Typography>
        <Typography>
            There is no page at this address. <Link to="/">Back to the player</Link>.
        </Typography>
    </main>
);
