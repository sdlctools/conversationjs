import { Navigate, useLocation } from 'react-router';
import { blogPageOf, blogPathOf } from './articles';
import BlogArticle from './BlogArticle';
import BlogIndex from './BlogIndex';

/** Every page of the Blog — what its one route, `/blog/*`, renders for the address. */
export default function BlogPage() {
    const { pathname, search, hash } = useLocation();
    const page = blogPageOf(blogPathOf(pathname));
    if (page.kind === 'redirect') return <Navigate to={{ pathname: `/blog/${page.to.path}`, search, hash }} replace />;
    return page.kind === 'folder' ? <BlogIndex /> : <BlogArticle />;
}
