import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { useRouter } from './next-navigation';

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  href: string | { pathname?: string };
  children?: ReactNode;
};

export default function Link({ href, children, onClick, ...props }: LinkProps) {
  const router = useRouter();
  const path = typeof href === 'string' ? href : href.pathname ?? '/dashboard';

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    router.push(path);
  }

  return <a {...props} href={`#${path}`} onClick={handleClick}>{children}</a>;
}
